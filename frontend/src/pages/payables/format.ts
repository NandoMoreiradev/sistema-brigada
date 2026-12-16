// Formatação e rótulos do contas a pagar.

import { formatInTimeZone } from 'date-fns-tz';
import { APP_TIME_ZONE } from '@/utils/datetime';
import type { PayableDisplayStatus, PaymentMethod } from '@/services/payables';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatMoney = (value: number) => currency.format(value);

/** 'AAAA-MM-DD' -> '16/12/2026' sem passar por Date (evita o dia escorregar com o fuso). */
export function formatDay(value: string | null | undefined): string {
    if (!value) return '—';
    const [year, month, day] = value.slice(0, 10).split('-');
    return `${day}/${month}/${year}`;
}

/** '2026-12' -> '12/2026'. */
export function formatCompetence(value: string | null | undefined): string {
    if (!value) return '—';
    const [year, month] = value.split('-');
    return `${month}/${year}`;
}

/** Hoje, no fuso da academia, como 'AAAA-MM-DD'. */
export function todayInput(): string {
    return formatInTimeZone(new Date(), APP_TIME_ZONE, 'yyyy-MM-dd');
}

export function addDaysInput(day: string, days: number): string {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

export const STATUS_LABEL: Record<PayableDisplayStatus, string> = {
    OPEN: 'A vencer',
    PARTIAL: 'Parcial',
    OVERDUE: 'Vencida',
    PAID: 'Paga',
    CANCELLED: 'Cancelada',
};

export const STATUS_TONE: Record<PayableDisplayStatus, 'neutral' | 'success' | 'warning' | 'danger' | 'info'> = {
    OPEN: 'info',
    PARTIAL: 'warning',
    OVERDUE: 'danger',
    PAID: 'success',
    CANCELLED: 'neutral',
};

export const METHOD_LABEL: Record<PaymentMethod, string> = {
    PIX: 'PIX',
    BOLETO: 'Boleto',
    TRANSFER: 'Transferência',
    CASH: 'Dinheiro',
    CARD: 'Cartão',
    OTHER: 'Outro',
};

export const EVENT_KIND_LABEL = { TURMA: 'Turma', ASSEMBLEIA: 'Assembleia', CONGRESSO: 'Congresso', REUNIAO: 'Reunião' } as const;

export function documentMask(digits: string | null | undefined): string {
    if (!digits) return '';
    if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    return digits;
}

export async function copyToClipboard(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

/** Valor digitado ('' / NaN) -> undefined; senão número com 2 casas. */
export function parseAmount(value: unknown): number | undefined {
    const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(',', '.'));
    return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : undefined;
}
