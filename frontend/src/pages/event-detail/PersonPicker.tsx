// frontend/src/pages/event-detail/PersonPicker.tsx
//
// Escolha das pessoas a escalar. Com turnos marcados, consulta o servidor e já mostra quem está
// bloqueado (conflito de horário ou certificado vencido no dia) — essas pessoas não podem ser
// marcadas, em vez de derrubar o lote inteiro só depois do envio.

import { useMemo, useState } from 'react';
import styled from 'styled-components';
import { Search, AlertTriangle } from 'lucide-react';
import { Label, Input, Select, Field } from '@/components/ui/FormField';
import type { AvailabilityMap, AvailabilityBlock } from '@/services/events';
import type { StaffMember } from '@/services/staff';

const CheckList = styled.div`
    max-height: 260px;
    overflow-y: auto;
    border: 1px solid ${({ theme }) => theme.colors.borderLight};
    border-radius: ${({ theme }) => theme.radii.sm};
    padding: 0.5rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.8125rem;
`;

const Header = styled.div`
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.35rem;

    button {
        background: none;
        border: none;
        color: ${({ theme }) => theme.colors.primary};
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
        padding: 0;
    }
`;

const Row = styled.label<{ $blocked: boolean }>`
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    cursor: ${({ $blocked }) => ($blocked ? 'not-allowed' : 'pointer')};
    opacity: ${({ $blocked }) => ($blocked ? 0.65 : 1)};

    input {
        margin-top: 0.15rem;
    }

    .muted {
        color: ${({ theme }) => theme.colors.textMuted};
        font-size: 0.75rem;
    }

    .why {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        color: ${({ theme }) => theme.colors.warningDark};
        font-size: 0.75rem;
    }
`;

const SearchBox = styled.div`
    position: relative;
    margin-bottom: 0.4rem;

    svg {
        position: absolute;
        left: 0.6rem;
        top: 50%;
        transform: translateY(-50%);
        color: ${({ theme }) => theme.colors.textMuted};
        pointer-events: none;
    }

    input {
        padding-left: 2rem;
    }
`;

/** Primeiro bloqueio da pessoa entre os turnos marcados (ou `null` se está livre em todos). */
export function blockOf(availability: AvailabilityMap | undefined, staffMemberId: string, shiftIds: string[]): { block: AvailabilityBlock; count: number } | null {
    const mine = availability?.[staffMemberId];
    if (!mine) return null;
    const hits = shiftIds.map((id) => mine[id]).filter((b): b is AvailabilityBlock => !!b);
    return hits.length > 0 ? { block: hits[0], count: hits.length } : null;
}

interface PersonPickerProps {
    staff: StaffMember[];
    selectedIds: string[];
    onToggle: (staffMemberId: string) => void;
    onSelectMany: (ids: string[]) => void;
    onClear: () => void;
    shiftIds: string[];
    availability: AvailabilityMap | undefined;
    checking: boolean;
}

export function PersonPicker({ staff, selectedIds, onToggle, onSelectMany, onClear, shiftIds, availability, checking }: PersonPickerProps) {
    const [search, setSearch] = useState('');
    const [categoryId, setCategoryId] = useState('');

    const categories = useMemo(() => {
        const byId = new Map<string, { name: string; count: number }>();
        staff.forEach((s) => {
            if (!s.category) return;
            const entry = byId.get(s.category.id) ?? { name: s.category.name, count: 0 };
            entry.count += 1;
            byId.set(s.category.id, entry);
        });
        return [...byId.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'pt-BR'));
    }, [staff]);

    const rows = useMemo(() => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return staff
            .filter((s) => !categoryId || s.category?.id === categoryId)
            .filter((s) => !term || s.user.name.toLocaleLowerCase('pt-BR').includes(term) || s.user.email.toLocaleLowerCase('pt-BR').includes(term))
            .map((s) => ({ person: s, blocked: blockOf(availability, s.id, shiftIds) }))
            // Quem está livre vem primeiro; dentro de cada grupo, a ordem original (alfabética) é mantida.
            .sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked));
    }, [staff, categoryId, search, availability, shiftIds]);

    const free = rows.filter((r) => !r.blocked);
    const blockedCount = rows.length - free.length;
    const filtering = !!categoryId || !!search.trim();

    return (
        <Field>
            <Header>
                <Label>Pessoas ({selectedIds.length} selecionada{selectedIds.length === 1 ? '' : 's'})</Label>
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button type="button" onClick={() => onSelectMany(free.map((r) => r.person.id))}>
                        {filtering ? `Selecionar os ${free.length} livres listados` : blockedCount > 0 ? `Selecionar os ${free.length} livres` : 'Selecionar todos'}
                    </button>
                    <button type="button" onClick={onClear}>Limpar</button>
                </div>
            </Header>
            <SearchBox>
                <Search size={14} />
                <Input type="search" aria-label="Buscar pessoa pelo nome" placeholder="Buscar pessoa pelo nome" value={search} onChange={(e) => setSearch(e.target.value)} />
            </SearchBox>
            {categories.length > 0 && (
                <Select aria-label="Filtrar pessoas por categoria" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} style={{ width: 'auto', padding: '0.4rem 0.6rem', fontSize: '0.8125rem', marginBottom: '0.4rem' }}>
                    <option value="">Todas as categorias</option>
                    {categories.map(([id, { name, count }]) => <option key={id} value={id}>{name} ({count})</option>)}
                </Select>
            )}
            <CheckList aria-busy={checking}>
                {rows.map(({ person, blocked }) => (
                    <Row key={person.id} $blocked={!!blocked} title={blocked?.block.message}>
                        <input type="checkbox" checked={selectedIds.includes(person.id) && !blocked} disabled={!!blocked} onChange={() => onToggle(person.id)} />
                        <span>
                            {person.user.name}
                            {person.category && <span className="muted"> · {person.category.name}</span>}
                            {blocked && (
                                <span className="why">
                                    <AlertTriangle size={12} aria-hidden />
                                    {blocked.block.message}{blocked.count > 1 ? ` (+${blocked.count - 1} turno${blocked.count > 2 ? 's' : ''})` : ''}
                                </span>
                            )}
                        </span>
                    </Row>
                ))}
                {staff.length === 0 && <span>Nenhuma pessoa ativa na equipe de brigada. Promova pessoas em Equipe.</span>}
                {staff.length > 0 && rows.length === 0 && <span>Ninguém encontrado com esse filtro.</span>}
            </CheckList>
            {shiftIds.length === 0 ? (
                <span className="muted" style={{ fontSize: '0.75rem' }}>Marque os turnos para ver quem está disponível.</span>
            ) : (
                <span style={{ fontSize: '0.75rem', opacity: 0.75 }}>
                    {checking ? 'Verificando disponibilidade…' : blockedCount > 0 ? `${blockedCount} pessoa(s) indisponível(is) nos turnos marcados (conflito de horário ou certificado vencido).` : 'Todos os listados estão disponíveis nos turnos marcados.'}
                </span>
            )}
        </Field>
    );
}
