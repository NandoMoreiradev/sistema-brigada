import { PayableGroupKind, PayableStatus } from '@prisma/client';
import {
    addMonthsClamped,
    derivePayableStatus,
    normalizeDocument,
    parseDateOnly,
    planGroup,
    shiftCompetence,
    splitInCents,
    toCents,
    toMoney,
} from './payable.utils';

const day = (value: string) => parseDateOnly(value);

describe('dinheiro', () => {
    it('converte para centavos sem erro de ponto flutuante', () => {
        expect(toCents(0.1 + 0.2)).toBe(30);
        expect(toCents(19.99)).toBe(1999);
        expect(toMoney(33.335)).toBe(33.34);
    });

    it('divide em parcelas somando exatamente o total', () => {
        expect(splitInCents(10000, 3)).toEqual([3334, 3333, 3333]);
        expect(splitInCents(10000, 4)).toEqual([2500, 2500, 2500, 2500]);
        for (const [total, parts] of [[99999, 7], [1, 1], [100, 12]] as const) {
            expect(splitInCents(total, parts).reduce((a, b) => a + b, 0)).toBe(total);
        }
    });
});

describe('datas', () => {
    it('lê AAAA-MM-DD em UTC e rejeita datas impossíveis', () => {
        expect(day('2026-12-16').toISOString()).toBe('2026-12-16T00:00:00.000Z');
        expect(() => parseDateOnly('2026-02-30')).toThrow();
        expect(() => parseDateOnly('16/12/2026')).toThrow();
    });

    it('soma meses preservando o dia e usando o último dia do mês quando não existe', () => {
        expect(addMonthsClamped(day('2026-01-31'), 1).toISOString().slice(0, 10)).toBe('2026-02-28');
        expect(addMonthsClamped(day('2028-01-31'), 1).toISOString().slice(0, 10)).toBe('2028-02-29');
        expect(addMonthsClamped(day('2026-11-15'), 3).toISOString().slice(0, 10)).toBe('2027-02-15');
        // A partir da data original (não encadeado): 31/01 + 2 = 31/03, não 28/03.
        expect(addMonthsClamped(day('2026-01-31'), 2).toISOString().slice(0, 10)).toBe('2026-03-31');
    });

    it('desloca a competência virando o ano', () => {
        expect(shiftCompetence('2026-11', 2)).toBe('2027-01');
        expect(shiftCompetence('2026-01', 0)).toBe('2026-01');
    });
});

describe('derivePayableStatus', () => {
    const today = day('2026-12-16');
    const base = { status: PayableStatus.OPEN, amount: 100, paidAmount: 0 };

    it('classifica pelo vencimento e pelo que já foi pago', () => {
        expect(derivePayableStatus({ ...base, dueDate: day('2026-12-16') }, today)).toBe('OPEN');
        expect(derivePayableStatus({ ...base, dueDate: day('2026-12-15') }, today)).toBe('OVERDUE');
        expect(derivePayableStatus({ ...base, paidAmount: 40, dueDate: day('2026-12-20') }, today)).toBe('PARTIAL');
        expect(derivePayableStatus({ ...base, paidAmount: 40, dueDate: day('2026-12-01') }, today)).toBe('OVERDUE');
    });

    it('paga e cancelada nunca viram vencidas', () => {
        expect(derivePayableStatus({ ...base, status: PayableStatus.PAID, paidAmount: 100, dueDate: day('2026-01-01') }, today)).toBe('PAID');
        expect(derivePayableStatus({ ...base, status: PayableStatus.CANCELLED, dueDate: day('2026-01-01') }, today)).toBe('CANCELLED');
    });
});

describe('planGroup', () => {
    it('parcelamento divide o total e vence mês a mês', () => {
        const plan = planGroup({ kind: PayableGroupKind.INSTALLMENT, count: 3, amountCents: 10000, firstDueDate: day('2026-12-31'), competence: '2026-12' });
        expect(plan.map((p) => p.amountCents)).toEqual([3334, 3333, 3333]);
        expect(plan.map((p) => p.dueDate.toISOString().slice(0, 10))).toEqual(['2026-12-31', '2027-01-31', '2027-02-28']);
        expect(plan.map((p) => p.competence)).toEqual(['2026-12', '2027-01', '2027-02']);
    });

    it('recorrência repete o mesmo valor', () => {
        const plan = planGroup({ kind: PayableGroupKind.RECURRING, count: 12, amountCents: 250000, firstDueDate: day('2026-12-05'), competence: null });
        expect(plan).toHaveLength(12);
        expect(new Set(plan.map((p) => p.amountCents))).toEqual(new Set([250000]));
        expect(plan[11].dueDate.toISOString().slice(0, 10)).toBe('2027-11-05');
        expect(plan[0].competence).toBeNull();
    });

    it('rejeita quantidade fora do limite e valor que não divide', () => {
        const params = { kind: PayableGroupKind.INSTALLMENT, amountCents: 10000, firstDueDate: day('2026-12-05'), competence: null };
        expect(() => planGroup({ ...params, count: 1 })).toThrow();
        expect(() => planGroup({ ...params, count: 61 })).toThrow();
        expect(() => planGroup({ ...params, count: 2, amountCents: 1 })).toThrow();
    });
});

describe('normalizeDocument', () => {
    it('aceita CPF e CNPJ válidos, com ou sem máscara', () => {
        expect(normalizeDocument('529.982.247-25')).toBe('52998224725');
        expect(normalizeDocument('11.222.333/0001-81')).toBe('11222333000181');
    });

    it('vazio vira null; inválido ou repetido lança', () => {
        expect(normalizeDocument('')).toBeNull();
        expect(normalizeDocument(undefined)).toBeNull();
        expect(() => normalizeDocument('111.111.111-11')).toThrow();
        expect(() => normalizeDocument('529.982.247-24')).toThrow();
        expect(() => normalizeDocument('123')).toThrow();
    });
});
