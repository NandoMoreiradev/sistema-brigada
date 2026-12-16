// backend/src/payables/payable.utils.ts
//
// Regras puras do contas a pagar (sem banco), pra poder testar sem mock de Prisma.
//
// Dinheiro: o banco guarda Decimal(14,2); aqui a conta é feita em CENTAVOS inteiros pra nunca
// somar erro de ponto flutuante (0.1 + 0.2). Datas de vencimento/pagamento são "só dia" e trafegam
// como 'YYYY-MM-DD' — sempre lidas/escritas em UTC, igual às colunas @db.Date do Prisma, pra o
// dia não escorregar com o fuso do servidor.

import { BadRequestException } from '@nestjs/common';
import { PayableGroupKind, PayableStatus, Prisma } from '@prisma/client';

export type PayableDisplayStatus = 'OPEN' | 'PARTIAL' | 'OVERDUE' | 'PAID' | 'CANCELLED';

export const MAX_GROUP_COUNT = 60;

/* ---------- dinheiro ---------- */

export function toCents(value: number): number {
    return Math.round(value * 100);
}

export function fromCents(cents: number): number {
    return cents / 100;
}

/** Decimal do Prisma (ou número) -> número com 2 casas. */
export function toMoney(value: Prisma.Decimal | number | null | undefined): number {
    if (value === null || value === undefined) return 0;
    return fromCents(toCents(Number(value)));
}

/**
 * Divide `totalCents` em `parts` parcelas. A diferença de centavos vai uma a uma para as
 * primeiras parcelas (R$ 100,00 em 3 = 33,34 + 33,33 + 33,33), então a soma fecha sempre.
 */
export function splitInCents(totalCents: number, parts: number): number[] {
    const base = Math.floor(totalCents / parts);
    const remainder = totalCents - base * parts;
    return Array.from({ length: parts }, (_, index) => base + (index < remainder ? 1 : 0));
}

/* ---------- datas ---------- */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' -> Date à meia-noite UTC. Rejeita 2026-02-30. */
export function parseDateOnly(value: string, label = 'Data'): Date {
    const match = DATE_ONLY.exec(value);
    if (!match) throw new BadRequestException(`${label} inválida (use AAAA-MM-DD).`);
    const [, year, month, day] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) {
        throw new BadRequestException(`${label} inválida.`);
    }
    return date;
}

export function formatDateOnly(date: Date | null | undefined): string | null {
    return date ? date.toISOString().slice(0, 10) : null;
}

/** Soma meses mantendo o dia; se o mês de destino é mais curto, usa o último dia (31/01 + 1 = 28/02). */
export function addMonthsClamped(base: Date, months: number): Date {
    const year = base.getUTCFullYear();
    const month = base.getUTCMonth() + months;
    const day = base.getUTCDate();
    const lastDayOfTarget = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(day, lastDayOfTarget)));
}

export function addDays(base: Date, days: number): Date {
    return new Date(base.getTime() + days * 86_400_000);
}

/** "2026-11" + 2 -> "2027-01". */
export function shiftCompetence(competence: string, months: number): string {
    const [year, month] = competence.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1 + months, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/* ---------- status ---------- */

export interface StatusInput {
    status: PayableStatus;
    amount: Prisma.Decimal | number;
    paidAmount: Prisma.Decimal | number;
    dueDate: Date;
}

/** Status mostrado: vencida/parcial não são gravados, saem do vencimento e do quanto já foi pago. */
export function derivePayableStatus(payable: StatusInput, today: Date): PayableDisplayStatus {
    if (payable.status === PayableStatus.CANCELLED) return 'CANCELLED';
    if (payable.status === PayableStatus.PAID) return 'PAID';
    if (payable.dueDate.getTime() < today.getTime()) return 'OVERDUE';
    return toCents(Number(payable.paidAmount)) > 0 ? 'PARTIAL' : 'OPEN';
}

/* ---------- recorrência / parcelamento ---------- */

export interface GroupItemPlan {
    index: number;
    amountCents: number;
    dueDate: Date;
    competence: string | null;
}

/**
 * Plano de contas de um parcelamento (total dividido) ou de uma recorrência mensal (mesmo valor
 * todo mês). A 1ª sempre vence na data informada; as demais, mês a mês.
 */
export function planGroup(params: {
    kind: PayableGroupKind;
    count: number;
    amountCents: number;
    firstDueDate: Date;
    competence: string | null;
}): GroupItemPlan[] {
    const { kind, count, amountCents, firstDueDate, competence } = params;
    if (!Number.isInteger(count) || count < 2 || count > MAX_GROUP_COUNT) {
        throw new BadRequestException(`A quantidade de repetições deve ficar entre 2 e ${MAX_GROUP_COUNT}.`);
    }
    const amounts = kind === PayableGroupKind.INSTALLMENT ? splitInCents(amountCents, count) : Array.from({ length: count }, () => amountCents);
    if (amounts.some((cents) => cents <= 0)) {
        throw new BadRequestException('O valor é pequeno demais para dividir nesse número de parcelas.');
    }
    return amounts.map((cents, index) => ({
        index: index + 1,
        amountCents: cents,
        dueDate: addMonthsClamped(firstDueDate, index),
        competence: competence ? shiftCompetence(competence, index) : null,
    }));
}

/* ---------- documento (CPF/CNPJ) ---------- */

export function onlyDigits(value: string): string {
    return value.replace(/\D/g, '');
}

function isCpf(digits: string): boolean {
    if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
    for (const size of [9, 10]) {
        const sum = digits
            .slice(0, size)
            .split('')
            .reduce((acc, digit, index) => acc + Number(digit) * (size + 1 - index), 0);
        const check = ((sum * 10) % 11) % 10;
        if (check !== Number(digits[size])) return false;
    }
    return true;
}

function isCnpj(digits: string): boolean {
    if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
    for (const size of [12, 13]) {
        const weights = size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        const sum = digits
            .slice(0, size)
            .split('')
            .reduce((acc, digit, index) => acc + Number(digit) * weights[index], 0);
        const remainder = sum % 11;
        const check = remainder < 2 ? 0 : 11 - remainder;
        if (check !== Number(digits[size])) return false;
    }
    return true;
}

/** Devolve só os dígitos de um CPF/CNPJ válido; vazio vira null; inválido lança 400. */
export function normalizeDocument(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const digits = onlyDigits(value);
    if (!digits) return null;
    if (!isCpf(digits) && !isCnpj(digits)) {
        throw new BadRequestException('CPF ou CNPJ inválido.');
    }
    return digits;
}
