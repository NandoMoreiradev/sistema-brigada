import { BadRequestException, ConflictException } from '@nestjs/common';
import { PayableStatus } from '@prisma/client';
import { PayablesService } from './payables.service';

const ORG = 'org-1';
const USER = 'user-1';

/** Prisma falso em memória: só o que PayablesService usa nestes cenários. */
function createFakePrisma() {
    const payables: any[] = [];
    const payments: any[] = [];
    let seq = 0;
    const id = (prefix: string) => `${prefix}-${++seq}`;

    const matches = (row: any, where: any = {}) =>
        Object.entries(where).every(([key, value]) => {
            if (value && typeof value === 'object' && !(value instanceof Date)) {
                const v = value as any;
                if ('gt' in v) return row[key] > v.gt;
                if ('not' in v) return row[key] !== v.not;
                return true;
            }
            return row[key] === value;
        });

    const payable = {
        create: async ({ data }: any) => {
            const row = { id: id('pay'), status: PayableStatus.OPEN, paidAmount: 0, cancelledAt: null, cancelReason: null, ...data };
            payables.push(row);
            return { ...row, supplier: null, category: null, event: null, _count: { files: 0 } };
        },
        findFirst: async ({ where }: any) => payables.find((row) => matches(row, where)) ?? null,
        findMany: async ({ where }: any) => payables.filter((row) => matches(row, where)),
        update: async ({ where, data }: any) => {
            const row = payables.find((p) => p.id === where.id)!;
            Object.assign(row, data);
            return row;
        },
        updateMany: async ({ where, data }: any) => {
            const rows = payables.filter((row) => matches(row, where));
            rows.forEach((row) => Object.assign(row, data));
            return { count: rows.length };
        },
    };
    const payablePayment = {
        create: async ({ data }: any) => {
            const row = { id: id('pm'), reversedAt: null, createdAt: new Date(), ...data };
            payments.push(row);
            return row;
        },
        findFirst: async ({ where }: any) => payments.find((row) => matches(row, where)) ?? null,
        update: async ({ where, data }: any) => {
            const row = payments.find((p) => p.id === where.id)!;
            Object.assign(row, data);
            return row;
        },
    };

    const client: any = {
        payable,
        payablePayment,
        supplier: { findFirst: async () => ({ id: 's1', active: true }) },
        expenseCategory: { findFirst: async () => ({ id: 'c1' }) },
        event: { findFirst: async () => ({ id: 'e1' }) },
        user: { findMany: async () => [{ id: USER, name: 'Maria' }] },
        $transaction: async (arg: any) => (typeof arg === 'function' ? arg(client) : Promise.all(arg)),
    };
    return { client, payables, payments };
}

const baseDto = { description: 'Aluguel', amount: 1000, dueDate: '2027-01-10' };
const pay = (amount: number, extra: object = {}) => ({ amount, paidAt: '2026-12-16', method: 'PIX' as const, ...extra });

describe('PayablesService', () => {
    let fake: ReturnType<typeof createFakePrisma>;
    let service: PayablesService;

    beforeEach(() => {
        fake = createFakePrisma();
        // O detalhe (`findOne`) usa include/orderBy que o falso ignora — o que importa é o estado gravado.
        service = new PayablesService(fake.client);
        jest.spyOn(service, 'findOne').mockImplementation(async (payableId: string) => fake.payables.find((p) => p.id === payableId));
    });

    describe('criação', () => {
        it('uma conta simples fica em aberto, sem grupo', async () => {
            const [created] = await service.create(ORG, USER, baseDto);
            expect(fake.payables).toHaveLength(1);
            expect(created.displayStatus).toBeDefined();
            expect(fake.payables[0]).toMatchObject({ amount: 1000, status: 'OPEN' });
            expect(fake.payables[0].groupId).toBeUndefined();
        });

        it('parcelamento: a soma das parcelas é o total e todas dividem o grupo', async () => {
            await service.create(ORG, USER, { ...baseDto, amount: 100, repeat: { kind: 'INSTALLMENT', count: 3 } });
            expect(fake.payables.map((p) => p.amount)).toEqual([33.34, 33.33, 33.33]);
            expect(new Set(fake.payables.map((p) => p.groupId)).size).toBe(1);
            expect(fake.payables.map((p) => `${p.groupIndex}/${p.groupCount}`)).toEqual(['1/3', '2/3', '3/3']);
        });

        it('recorrência: mesmo valor todo mês', async () => {
            await service.create(ORG, USER, { ...baseDto, repeat: { kind: 'RECURRING', count: 4 } });
            expect(fake.payables.map((p) => p.amount)).toEqual([1000, 1000, 1000, 1000]);
        });

        it('emissão depois do vencimento é recusada', async () => {
            await expect(service.create(ORG, USER, { ...baseDto, issueDate: '2027-02-01' })).rejects.toThrow(BadRequestException);
        });
    });

    describe('baixas', () => {
        let payableId: string;
        beforeEach(async () => {
            await service.create(ORG, USER, baseDto);
            payableId = fake.payables[0].id;
        });

        it('pagamento parcial abate o saldo e mantém em aberto', async () => {
            await service.addPayment(payableId, ORG, USER, pay(400));
            expect(fake.payables[0]).toMatchObject({ paidAmount: 400, status: 'OPEN' });
        });

        it('quitar o saldo marca como paga', async () => {
            await service.addPayment(payableId, ORG, USER, pay(400));
            await service.addPayment(payableId, ORG, USER, pay(600, { interest: 12.5 }));
            expect(fake.payables[0]).toMatchObject({ paidAmount: 1000, status: 'PAID' });
            expect(fake.payments[1]).toMatchObject({ amount: 600, interest: 12.5 });
        });

        it('juros e desconto não mudam o saldo do título', async () => {
            await service.addPayment(payableId, ORG, USER, pay(1000, { discount: 50 }));
            expect(fake.payables[0]).toMatchObject({ paidAmount: 1000, status: 'PAID' });
        });

        it('recusa pagar mais que o saldo', async () => {
            await service.addPayment(payableId, ORG, USER, pay(900));
            await expect(service.addPayment(payableId, ORG, USER, pay(100.01))).rejects.toThrow(BadRequestException);
            expect(fake.payables[0].paidAmount).toBe(900);
        });

        it('recusa desconto maior que o valor pago mais juros', async () => {
            await expect(service.addPayment(payableId, ORG, USER, pay(10, { discount: 11 }))).rejects.toThrow(BadRequestException);
        });

        it('recusa pagar conta já paga', async () => {
            await service.addPayment(payableId, ORG, USER, pay(1000));
            await expect(service.addPayment(payableId, ORG, USER, pay(1))).rejects.toThrow(ConflictException);
        });

        it('recusa comprovante de outra academia', async () => {
            await expect(
                service.addPayment(payableId, ORG, USER, pay(10, { proofKey: 'payable-files/outra-org/x.pdf', proofUrl: 'http://x' })),
            ).rejects.toThrow(BadRequestException);
        });

        it('aceita comprovante da própria academia', async () => {
            await service.addPayment(payableId, ORG, USER, pay(10, { proofKey: `payable-files/${ORG}/x.pdf`, proofUrl: 'http://x/x.pdf', proofName: 'x.pdf' }));
            expect(fake.payments[0]).toMatchObject({ proofKey: `payable-files/${ORG}/x.pdf`, proofName: 'x.pdf' });
        });

        it('estornar uma baixa devolve o saldo e reabre a conta paga', async () => {
            await service.addPayment(payableId, ORG, USER, pay(1000));
            await service.reversePayment(payableId, fake.payments[0].id, ORG, USER, 'valor errado');
            expect(fake.payables[0]).toMatchObject({ paidAmount: 0, status: 'OPEN' });
            expect(fake.payments[0].reversedAt).toBeInstanceOf(Date);
            await expect(service.reversePayment(payableId, fake.payments[0].id, ORG, USER)).rejects.toThrow(ConflictException);
        });
    });

    describe('cancelamento', () => {
        it('conta com pagamento não cancela até estornar', async () => {
            await service.create(ORG, USER, baseDto);
            const payableId = fake.payables[0].id;
            await service.addPayment(payableId, ORG, USER, pay(100));
            await expect(service.cancel(payableId, ORG, {})).rejects.toThrow(ConflictException);
        });

        it('cancelar "esta e as próximas" não toca em parcela já paga nem na anterior', async () => {
            await service.create(ORG, USER, { ...baseDto, repeat: { kind: 'RECURRING', count: 4 } });
            const [first, second, third, fourth] = fake.payables;
            await service.addPayment(fourth.id, ORG, USER, pay(1000));

            await service.cancel(second.id, ORG, { scope: 'FOLLOWING', reason: 'contrato encerrado' });

            expect([first, second, third, fourth].map((p) => p.status)).toEqual(['OPEN', 'CANCELLED', 'CANCELLED', 'PAID']);
            expect(second.cancelReason).toBe('contrato encerrado');
        });

        it('reabrir só vale para conta cancelada', async () => {
            await service.create(ORG, USER, baseDto);
            const payableId = fake.payables[0].id;
            await expect(service.reopen(payableId, ORG)).rejects.toThrow(ConflictException);
            await service.cancel(payableId, ORG, {});
            await service.reopen(payableId, ORG);
            expect(fake.payables[0]).toMatchObject({ status: 'OPEN', cancelledAt: null });
        });
    });

    describe('edição', () => {
        it('não deixa baixar o valor abaixo do que já foi pago', async () => {
            await service.create(ORG, USER, baseDto);
            const payableId = fake.payables[0].id;
            await service.addPayment(payableId, ORG, USER, pay(600));
            await expect(service.update(payableId, ORG, { amount: 500 })).rejects.toThrow(BadRequestException);
        });

        it('conta paga não muda valor nem vencimento', async () => {
            await service.create(ORG, USER, baseDto);
            const payableId = fake.payables[0].id;
            await service.addPayment(payableId, ORG, USER, pay(1000));
            await expect(service.update(payableId, ORG, { amount: 2000 })).rejects.toThrow(ConflictException);
            await expect(service.update(payableId, ORG, { description: 'Aluguel de janeiro' })).resolves.toBeDefined();
        });

        it('"esta e as próximas" propaga só os campos compartilhados e o valor da recorrência', async () => {
            await service.create(ORG, USER, { ...baseDto, repeat: { kind: 'RECURRING', count: 3 } });
            const [first, second, third] = fake.payables;
            await service.update(second.id, ORG, { scope: 'FOLLOWING', amount: 1200, description: 'Novo aluguel', dueDate: '2027-02-20' });

            expect([first.amount, second.amount, third.amount]).toEqual([1000, 1200, 1200]);
            expect([first.description, second.description, third.description]).toEqual(['Aluguel', 'Novo aluguel', 'Novo aluguel']);
            // vencimento é só da própria conta
            expect(third.dueDate.toISOString().slice(0, 10)).toBe('2027-03-10');
            expect(second.dueDate.toISOString().slice(0, 10)).toBe('2027-02-20');
        });

        it('em parcelamento, o valor não é propagado', async () => {
            await service.create(ORG, USER, { ...baseDto, amount: 300, repeat: { kind: 'INSTALLMENT', count: 3 } });
            const [, second, third] = fake.payables;
            await service.update(second.id, ORG, { scope: 'FOLLOWING', amount: 150, notes: 'obs' });
            expect([second.amount, third.amount]).toEqual([150, 100]);
            expect(third.notes).toBe('obs');
        });

        it('escopo FOLLOWING numa conta avulsa é recusado', async () => {
            await service.create(ORG, USER, baseDto);
            await expect(service.update(fake.payables[0].id, ORG, { scope: 'FOLLOWING', description: 'x' })).rejects.toThrow(BadRequestException);
        });
    });
});
