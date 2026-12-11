import { computeAvailability } from './designation-availability.util';

const shift = (id: string, start: string, end: string) => ({ id, start: new Date(start), end: new Date(end) });
const manha = shift('manha', '2026-10-20T08:00:00-03:00', '2026-10-20T12:00:00-03:00');
const tarde = shift('tarde', '2026-10-20T12:00:00-03:00', '2026-10-20T18:00:00-03:00');
const people = [
    { staffMemberId: 'sm1', userId: 'u1' },
    { staffMemberId: 'sm2', userId: 'u2' },
];

describe('computeAvailability', () => {
    it('quem está livre não aparece', () => {
        expect(computeAvailability([manha, tarde], people, [], new Map())).toEqual({});
    });

    it('conflito com outro evento bloqueia só o turno que se sobrepõe (turnos encostados não conflitam)', () => {
        const busy = [{ staffMemberId: 'sm1', start: manha.start, end: manha.end, eventTitle: 'Outro congresso', sameEvent: false }];
        const result = computeAvailability([manha, tarde], people, busy, new Map());
        expect(Object.keys(result.sm1)).toEqual(['manha']);
        expect(result.sm1.manha.reason).toBe('conflict');
        expect(result.sm1.manha.message).toContain('Outro congresso');
        expect(result.sm2).toBeUndefined();
    });

    it('já escalado neste mesmo evento não cita título', () => {
        const busy = [{ staffMemberId: 'sm2', start: tarde.start, end: tarde.end, eventTitle: 'Este', sameEvent: true }];
        expect(computeAvailability([tarde], people, busy, new Map()).sm2.tarde.message).toContain('neste turno');
    });

    it('certificado que vence antes do turno bloqueia; sem qualificação nenhuma não bloqueia', () => {
        const quals = new Map<string, (Date | null)[]>([['u1', [new Date('2026-10-10T12:00:00-03:00')]]]);
        const result = computeAvailability([manha], people, [], quals);
        expect(result.sm1.manha.reason).toBe('unqualified');
        expect(result.sm2).toBeUndefined();
    });

    it('certificado válido no dia do turno libera', () => {
        const quals = new Map<string, (Date | null)[]>([['u1', [new Date('2026-10-20T12:00:00-03:00')]]]);
        expect(computeAvailability([manha], people, [], quals)).toEqual({});
    });
});
