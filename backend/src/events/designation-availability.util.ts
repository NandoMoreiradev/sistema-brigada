// backend/src/events/designation-availability.util.ts
//
// Pré-checagem de quem pode ser escalado em quais turnos — as MESMAS regras que o createBulk aplica
// (conflito de horário, qualificação válida no dia do turno), mas devolvidas por pessoa e por turno
// para a tela mostrar o bloqueio antes de enviar, em vez de falhar o lote inteiro no envio.
//
// Função pura (sem Prisma) para poder ser testada.

import { windowsOverlap } from './designation-conflicts.util';
import { qualificationCoversShift } from './qualification-validity.util';
import { formatAppDate } from '../common/datetime';

export type AvailabilityReason = 'conflict' | 'unqualified';

export interface AvailabilityBlock {
    reason: AvailabilityReason;
    message: string;
}

/** staffMemberId → shiftId → motivo do bloqueio. Quem está livre não aparece. */
export type AvailabilityMap = Record<string, Record<string, AvailabilityBlock>>;

export interface AvailabilityShift {
    id: string;
    start: Date;
    end: Date;
}

export interface AvailabilityPerson {
    staffMemberId: string;
    userId: string;
}

export interface BusyWindow {
    staffMemberId: string;
    start: Date;
    end: Date;
    eventTitle: string;
    /** Já é uma escala deste mesmo evento. */
    sameEvent: boolean;
}

export function computeAvailability(
    shifts: AvailabilityShift[],
    people: AvailabilityPerson[],
    busy: BusyWindow[],
    /** userId → vencimentos das qualificações (null = sem vencimento). Sem entrada/lista vazia = nada a checar. */
    qualifications: Map<string, (Date | null)[]>,
): AvailabilityMap {
    const result: AvailabilityMap = {};
    const block = (staffMemberId: string, shiftId: string, value: AvailabilityBlock) => {
        (result[staffMemberId] ??= {})[shiftId] ??= value;
    };

    for (const person of people) {
        const mine = busy.filter((b) => b.staffMemberId === person.staffMemberId);
        const quals = qualifications.get(person.userId) ?? [];
        for (const shift of shifts) {
            const clash = mine.find((b) => windowsOverlap(b, shift));
            if (clash) {
                block(person.staffMemberId, shift.id, {
                    reason: 'conflict',
                    message: clash.sameEvent ? 'Já escalado(a) neste turno ou em um que se sobrepõe' : `Já escalado(a) em "${clash.eventTitle}" neste horário`,
                });
                continue;
            }
            if (quals.length > 0 && !quals.some((expiresAt) => qualificationCoversShift(expiresAt, shift))) {
                const latest = quals.reduce<Date | null>((best, q) => (q && (!best || q > best) ? q : best), null);
                block(person.staffMemberId, shift.id, {
                    reason: 'unqualified',
                    message: latest ? `Certificado vence em ${formatAppDate(latest)}, antes do turno` : 'Sem certificado válido no dia do turno',
                });
            }
        }
    }
    return result;
}
