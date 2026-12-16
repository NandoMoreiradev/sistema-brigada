// backend/src/payables/payable-alerts.service.ts
//
// Aviso diário de contas a pagar (decisão 80). Uma vez por dia, na hora que a academia escolher,
// quem tem `payables:manage` recebe UMA notificação no sino (e, se ligado, um e-mail) resumindo
// o que está vencido, vence hoje e vence nos próximos N dias. Não é um aviso por conta: com
// dezenas de títulos isso viraria ruído e a pessoa passaria a ignorar o sino.
//
// - Dia sem nada a avisar: não envia nada (nem e-mail vazio).
// - Trava `lastSentAt` (updateMany condicional): um envio por dia, mesmo com duas instâncias
//   do servidor rodando o cron — mesmo desenho do resumo de certificados.
// - Quem recebe: admins da academia/grupo, ou quem tem a permissão por cargo ou direta.

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PayableStatus, Role } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { TransactionalEmailService } from '../transactional-email/transactional-email.service';
import { APP_TIME_ZONE, appTodayAsDateOnly } from '../common/datetime';
import { PayablesService } from './payables.service';
import { PayableAlertSettingsDto } from './dto/payable-alert-settings.dto';
import { addDays, formatDateOnly, fromCents, toCents, toMoney } from './payable.utils';

export const DEFAULT_ALERT_SETTINGS = { enabled: true, sendHour: 8, daysAhead: 3, emailEnabled: false };

const EMAIL_LIST_LIMIT = 15;

interface Bucket {
    count: number;
    remaining: number;
}
export interface AttentionTotals {
    overdue: Bucket;
    dueToday: Bucket;
    upcoming: Bucket | null;
}

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const escapeHtml = (value: string) =>
    value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const brDate = (dateOnly: string) => dateOnly.split('-').reverse().join('/');

/** Texto do sino. Devolve null quando não há nada a avisar. */
export function buildAlertMessage(totals: AttentionTotals, daysAhead: number) {
    const { overdue, dueToday, upcoming } = totals;
    const parts: string[] = [];
    if (overdue.count) parts.push(`${plural(overdue.count, 'vencida', 'vencidas')} (${brl(overdue.remaining)})`);
    if (dueToday.count) parts.push(`${plural(dueToday.count, 'vence hoje', 'vencem hoje')} (${brl(dueToday.remaining)})`);
    if (upcoming?.count) {
        const window = daysAhead === 1 ? 'amanhã' : `nos próximos ${daysAhead} dias`;
        parts.push(`${plural(upcoming.count, 'vence', 'vencem')} ${window} (${brl(upcoming.remaining)})`);
    }
    if (!parts.length) return null;

    const title = overdue.count
        ? `Contas a pagar: ${plural(overdue.count, 'vencida', 'vencidas')}`
        : dueToday.count
          ? `Contas a pagar: ${plural(dueToday.count, 'vence hoje', 'vencem hoje')}`
          : 'Contas a pagar a vencer';
    return { title, message: parts.join(' · '), link: overdue.count ? '/payables?situacao=OVERDUE' : '/payables' };
}

@Injectable()
export class PayableAlertsService {
    private readonly logger = new Logger(PayableAlertsService.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly payablesService: PayablesService,
        private readonly notificationsService: NotificationsService,
        private readonly transactionalEmailService: TransactionalEmailService,
        private readonly configService: ConfigService,
    ) {}

    private get frontendUrl() {
        return this.configService.get<string>('FRONTEND_URL') || 'http://localhost:5173';
    }

    // ------------------------------------------------------------------ configuração

    async getSettings(organizationId: string) {
        const saved = await this.prisma.payableAlertSettings.findUnique({ where: { organizationId } });
        return saved
            ? { enabled: saved.enabled, sendHour: saved.sendHour, daysAhead: saved.daysAhead, emailEnabled: saved.emailEnabled, isDefault: false }
            : { ...DEFAULT_ALERT_SETTINGS, isDefault: true };
    }

    async saveSettings(organizationId: string, dto: PayableAlertSettingsDto) {
        const data = { enabled: dto.enabled, sendHour: dto.sendHour, daysAhead: dto.daysAhead, emailEnabled: dto.emailEnabled };
        await this.prisma.payableAlertSettings.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
        return { ...data, isDefault: false };
    }

    // ------------------------------------------------------------------ rodada agendada

    /** Chamado de hora em hora: processa as academias cujo horário de envio é a hora atual. */
    async runScheduled(now = new Date()): Promise<{ organizations: number; recipients: number }> {
        const hour = Number(now.toLocaleString('en-US', { timeZone: APP_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' }));
        const result = { organizations: 0, recipients: 0 };

        const [withOpen, allSettings] = await Promise.all([
            this.prisma.payable.findMany({ where: { status: PayableStatus.OPEN }, distinct: ['organizationId'], select: { organizationId: true } }),
            this.prisma.payableAlertSettings.findMany(),
        ]);
        const settingsByOrganization = new Map(allSettings.map((settings) => [settings.organizationId, settings]));

        for (const { organizationId } of withOpen) {
            const settings = settingsByOrganization.get(organizationId) ?? DEFAULT_ALERT_SETTINGS;
            if (!settings.enabled || settings.sendHour !== hour) continue;
            try {
                const recipients = await this.processOrganization(organizationId, settings, now);
                if (recipients > 0) {
                    result.organizations++;
                    result.recipients += recipients;
                }
            } catch (error) {
                this.logger.error(`Falha no aviso de contas a pagar da academia ${organizationId}: ${(error as Error).message}`, (error as Error).stack);
            }
        }
        return result;
    }

    /** Devolve quantas pessoas foram avisadas (0 = nada a avisar, já enviado hoje ou ninguém para receber). */
    private async processOrganization(
        organizationId: string,
        settings: { daysAhead: number; emailEnabled: boolean },
        now: Date,
    ): Promise<number> {
        const today = appTodayAsDateOnly(now);
        const totals = await this.payablesService.attentionTotals(organizationId, settings.daysAhead, today);
        const alert = buildAlertMessage(totals, settings.daysAhead);
        if (!alert) return 0;

        if (!(await this.claimToday(organizationId, now))) return 0;

        const recipients = await this.findRecipients(organizationId);
        if (!recipients.length) return 0;

        await Promise.all(
            recipients.map((recipient) =>
                this.notificationsService.create({
                    userId: recipient.id,
                    organizationId,
                    type: 'PAYABLE_DUE',
                    title: alert.title,
                    message: alert.message,
                    link: alert.link,
                }),
            ),
        );

        if (settings.emailEnabled) {
            const organization = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
            const body = await this.renderEmailBody(organizationId, alert.message, settings.daysAhead, today);
            await Promise.all(
                recipients.map((recipient) =>
                    this.transactionalEmailService.sendOrganizationInternalEmail(recipient.email, organizationId, organization.name, alert.title, body),
                ),
            );
        }
        return recipients.length;
    }

    /**
     * Trava de um envio por dia. No caso comum (a academia já tem a linha de configuração) é um único
     * UPDATE condicional. Na primeira vez a linha ainda não existe: cria já com a trava tomada.
     */
    private async claimToday(organizationId: string, now: Date): Promise<boolean> {
        const todayStart = fromZonedTime(`${now.toLocaleDateString('en-CA', { timeZone: APP_TIME_ZONE })}T00:00:00`, APP_TIME_ZONE);
        const { count } = await this.prisma.payableAlertSettings.updateMany({
            where: { organizationId, OR: [{ lastSentAt: null }, { lastSentAt: { lt: todayStart } }] },
            data: { lastSentAt: now },
        });
        if (count > 0) return true;

        const exists = await this.prisma.payableAlertSettings.findUnique({ where: { organizationId }, select: { id: true } });
        if (exists) return false; // já enviado hoje

        try {
            await this.prisma.payableAlertSettings.create({ data: { organizationId, lastSentAt: now } });
            return true;
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false; // outra instância chegou primeiro
            throw error;
        }
    }

    /** Admins de organização/grupo da academia, ou quem tem 'payables:manage' por cargo, por acesso à unidade ou direto. */
    private findRecipients(organizationId: string) {
        const permission = 'payables:manage';
        return this.prisma.user.findMany({
            where: {
                isActive: true,
                deletedAt: null,
                OR: [
                    { organizationId, role: { in: [Role.GROUP_ADMIN, Role.ORG_ADMIN] } },
                    { organizationId, directPermissions: { has: permission } },
                    { organizationId, roleAssignments: { some: { organizationId, permissions: { some: { id: permission } } } } },
                    { role: Role.GROUP_ADMIN, allowedOrganizations: { some: { organizationId } } },
                    { allowedOrganizations: { some: { organizationId, roleAssignment: { permissions: { some: { id: permission } } } } } },
                ],
            },
            select: { id: true, email: true },
        });
    }

    private async renderEmailBody(organizationId: string, summary: string, daysAhead: number, today: Date): Promise<string> {
        const rows = await this.prisma.payable.findMany({
            where: { organizationId, status: PayableStatus.OPEN, dueDate: { lte: addDays(today, daysAhead) } },
            orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
            take: EMAIL_LIST_LIMIT + 1,
            select: { description: true, dueDate: true, amount: true, paidAmount: true, supplier: { select: { name: true } } },
        });
        const shown = rows.slice(0, EMAIL_LIST_LIMIT);
        const todayLabel = formatDateOnly(today)!;

        const cell = 'padding:6px 8px;border-bottom:1px solid #eee;';
        const lines = shown
            .map((row) => {
                const due = formatDateOnly(row.dueDate)!;
                const remaining = fromCents(toCents(toMoney(row.amount)) - toCents(toMoney(row.paidAmount)));
                const status = due < todayLabel ? ' <strong style="color:#c0392b;">(vencida)</strong>' : due === todayLabel ? ' <strong>(hoje)</strong>' : '';
                return `<tr>
                    <td style="${cell}white-space:nowrap;">${brDate(due)}${status}</td>
                    <td style="${cell}">${escapeHtml(row.description)}${row.supplier ? `<br><span style="color:#6c757d;font-size:12px;">${escapeHtml(row.supplier.name)}</span>` : ''}</td>
                    <td style="${cell}text-align:right;white-space:nowrap;">${brl(remaining)}</td>
                </tr>`;
            })
            .join('');

        return `
            <p>${escapeHtml(summary)}</p>
            <table style="width:100%;border-collapse:collapse;font-size:14px;">
                <tr style="text-align:left;color:#6c757d;"><th style="padding:6px 8px;">Vencimento</th><th style="padding:6px 8px;">Conta</th><th style="padding:6px 8px;text-align:right;">Em aberto</th></tr>
                ${lines}
            </table>
            ${rows.length > EMAIL_LIST_LIMIT ? '<p style="color:#6c757d;font-size:13px;">Há mais contas na lista completa.</p>' : ''}
            <p style="text-align:center;margin:24px 0;">
                <a href="${this.frontendUrl}/payables" style="display:inline-block;background-color:#007bff;color:#ffffff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">Abrir contas a pagar</a>
            </p>
        `;
    }
}
