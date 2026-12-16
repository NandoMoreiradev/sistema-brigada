import { Prisma } from '@prisma/client';
import { AttentionTotals, PayableAlertsService, buildAlertMessage } from './payable-alerts.service';

const bucket = (count: number, remaining = count * 100) => ({ count, remaining });
const totals = (overdue = 0, dueToday = 0, upcoming: number | null = 0): AttentionTotals => ({
    overdue: bucket(overdue),
    dueToday: bucket(dueToday),
    upcoming: upcoming === null ? null : bucket(upcoming),
});
// 11:00 UTC = 8h em Brasília (sem horário de verão desde 2019).
const AT_8AM = new Date('2026-12-16T11:00:00Z');

describe('buildAlertMessage', () => {
    it('não avisa quando não há nada', () => {
        expect(buildAlertMessage(totals(), 3)).toBeNull();
        expect(buildAlertMessage(totals(0, 0, null), 0)).toBeNull();
    });

    it('vencida vira o título e leva o link já filtrado', () => {
        const alert = buildAlertMessage(totals(2, 1, 3), 3)!;
        expect(alert.title).toBe('Contas a pagar: 2 vencidas');
        expect(alert.link).toBe('/payables?situacao=OVERDUE');
        expect(alert.message).toContain('2 vencidas');
        expect(alert.message).toContain('1 vence hoje');
        expect(alert.message).toContain('3 vencem nos próximos 3 dias');
    });

    it('sem vencidas, destaca as de hoje e abre a lista padrão', () => {
        const alert = buildAlertMessage(totals(0, 2, 0), 3)!;
        expect(alert.title).toBe('Contas a pagar: 2 vencem hoje');
        expect(alert.link).toBe('/payables');
    });

    it('só a vencer: título neutro, singular e "amanhã" para 1 dia', () => {
        const alert = buildAlertMessage(totals(0, 0, 1), 1)!;
        expect(alert.title).toBe('Contas a pagar a vencer');
        expect(alert.message).toContain('1 vence amanhã');
    });

    it('mostra o valor em aberto em reais', () => {
        const alert = buildAlertMessage({ overdue: bucket(1, 1500.5), dueToday: bucket(0), upcoming: bucket(0) }, 3)!;
        expect(alert.message.replace(/\s/g, ' ')).toContain('R$ 1.500,50');
    });
});

describe('PayableAlertsService.runScheduled', () => {
    function setup(options: { settings?: Array<Record<string, unknown>>; open?: string[]; attention?: AttentionTotals; claim?: number; settingsRowExists?: boolean; recipients?: Array<{ id: string; email: string }> } = {}) {
        const prisma = {
            payable: { findMany: jest.fn().mockResolvedValue((options.open ?? ['org-1']).map((organizationId) => ({ organizationId }))) },
            payableAlertSettings: {
                findMany: jest.fn().mockResolvedValue(options.settings ?? []),
                findUnique: jest.fn().mockResolvedValue(options.settingsRowExists === false ? null : { id: 'cfg' }),
                create: jest.fn().mockResolvedValue({}),
                updateMany: jest.fn().mockResolvedValue({ count: options.claim ?? 1 }),
            },
            user: { findMany: jest.fn().mockResolvedValue(options.recipients ?? [{ id: 'u1', email: 'a@x.com' }, { id: 'u2', email: 'b@x.com' }]) },
            organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ name: 'Academia' }) },
        };
        const payables = { attentionTotals: jest.fn().mockResolvedValue(options.attention ?? totals(1, 0, 0)) };
        const notifications = { create: jest.fn().mockResolvedValue({}) };
        const email = { sendOrganizationInternalEmail: jest.fn().mockResolvedValue(true) };
        const config = { get: jest.fn().mockReturnValue('http://app.test') };
        const service = new PayableAlertsService(prisma as never, payables as never, notifications as never, email as never, config as never);
        return { service, prisma, payables, notifications, email };
    }

    it('manda um aviso por pessoa que tem a permissão, e só um por academia', async () => {
        const { service, notifications, email } = setup();
        const result = await service.runScheduled(AT_8AM);
        expect(result).toEqual({ organizations: 1, recipients: 2 });
        expect(notifications.create).toHaveBeenCalledTimes(2);
        expect(notifications.create).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'u1', organizationId: 'org-1', type: 'PAYABLE_DUE', link: '/payables?situacao=OVERDUE' }),
        );
        expect(email.sendOrganizationInternalEmail).not.toHaveBeenCalled(); // e-mail vem desligado por padrão
    });

    it('não envia fora da hora escolhida pela academia', async () => {
        const { service, notifications } = setup({ settings: [{ organizationId: 'org-1', enabled: true, sendHour: 9, daysAhead: 3, emailEnabled: false }] });
        expect(await service.runScheduled(AT_8AM)).toEqual({ organizations: 0, recipients: 0 });
        expect(notifications.create).not.toHaveBeenCalled();
    });

    it('respeita a academia que desligou o aviso', async () => {
        const { service, notifications } = setup({ settings: [{ organizationId: 'org-1', enabled: false, sendHour: 8, daysAhead: 3, emailEnabled: false }] });
        await service.runScheduled(AT_8AM);
        expect(notifications.create).not.toHaveBeenCalled();
    });

    it('não toma a trava nem envia quando não há nada a avisar', async () => {
        const { service, prisma, notifications } = setup({ attention: totals() });
        await service.runScheduled(AT_8AM);
        expect(prisma.payableAlertSettings.updateMany).not.toHaveBeenCalled();
        expect(notifications.create).not.toHaveBeenCalled();
    });

    it('já enviado hoje (trava não pega): não repete', async () => {
        const { service, notifications } = setup({ claim: 0 });
        expect(await service.runScheduled(AT_8AM)).toEqual({ organizations: 0, recipients: 0 });
        expect(notifications.create).not.toHaveBeenCalled();
    });

    it('primeiro envio da academia: cria a linha de configuração já com a trava tomada', async () => {
        const { service, prisma, notifications } = setup({ claim: 0, settingsRowExists: false });
        await service.runScheduled(AT_8AM);
        expect(prisma.payableAlertSettings.create).toHaveBeenCalledWith({ data: { organizationId: 'org-1', lastSentAt: AT_8AM } });
        expect(notifications.create).toHaveBeenCalledTimes(2);
    });

    it('duas instâncias no primeiro envio (P2002 ao criar): só uma envia', async () => {
        const { service, prisma, notifications } = setup({ claim: 0, settingsRowExists: false });
        prisma.payableAlertSettings.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
        expect(await service.runScheduled(AT_8AM)).toEqual({ organizations: 0, recipients: 0 });
        expect(notifications.create).not.toHaveBeenCalled();
    });

    it('caso comum (linha já existe): só o UPDATE condicional, sem tentar criar', async () => {
        const { service, prisma } = setup();
        await service.runScheduled(AT_8AM);
        expect(prisma.payableAlertSettings.create).not.toHaveBeenCalled();
    });

    it('com e-mail ligado, manda o e-mail para cada pessoa', async () => {
        const { service, prisma, email } = setup({ settings: [{ organizationId: 'org-1', enabled: true, sendHour: 8, daysAhead: 3, emailEnabled: true }] });
        (prisma as unknown as { payable: { findMany: jest.Mock } }).payable.findMany
            .mockResolvedValueOnce([{ organizationId: 'org-1' }])
            .mockResolvedValueOnce([
                { description: 'Aluguel <b>', dueDate: new Date('2026-12-10T00:00:00Z'), amount: new Prisma.Decimal('2500.50'), paidAmount: new Prisma.Decimal('1000'), supplier: { name: 'Imob & Cia' } },
            ]);
        await service.runScheduled(AT_8AM);
        expect(email.sendOrganizationInternalEmail).toHaveBeenCalledTimes(2);
        const html = email.sendOrganizationInternalEmail.mock.calls[0][4] as string;
        expect(html).toContain('10/12/2026');
        expect(html).toContain('(vencida)');
        expect(html).toContain('Aluguel &lt;b&gt;'); // escapado
        expect(html).toContain('Imob &amp; Cia');
        expect(html.replace(/\s/g, ' ')).toContain('R$ 1.500,50'); // em aberto = valor - já pago
    });

    it('um erro em uma academia não impede as outras', async () => {
        const { service, payables, notifications } = setup({ open: ['org-1', 'org-2'] });
        payables.attentionTotals.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(totals(1));
        const result = await service.runScheduled(AT_8AM);
        expect(result.organizations).toBe(1);
        expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-2' }));
    });
});
