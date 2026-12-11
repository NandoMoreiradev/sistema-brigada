// frontend/src/pages/event-detail/ScheduleList.tsx
//
// Lista da escala, agrupável por turno ou por posto, com seleção de várias linhas para agir em lote
// (confirmar, voltar a pendente, remover).

import { Fragment, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ActionMenu, MoreButton } from '@/components/ui/ActionMenu';
import { PillSelect } from '@/components/ui/PillSelect';
import { Table, TableWrapper, Thead, Tr, Th, Td, EmptyState, Badge } from '@/components/ui/Table';
import { ScrollX } from '@/pages/course-detail/styles';
import type { Designation, DesignationStatus } from '@/services/events';

export type GroupBy = 'none' | 'shift' | 'post';

const STATUS_LABEL: Record<DesignationStatus, string> = { PENDING: 'Pendente', CONFIRMED: 'Confirmada', DECLINED: 'Recusada' };
const STATUS_TONE: Record<DesignationStatus, 'warning' | 'success' | 'danger'> = { PENDING: 'warning', CONFIRMED: 'success', DECLINED: 'danger' };

const Sub = styled.div`
    font-size: 0.75rem;
    color: ${({ theme }) => theme.colors.textMuted};
`;

const GroupCell = styled.td`
    padding: 0.5rem 1rem;
    background: ${({ theme }) => theme.colors.lightGray};
    border-top: 1px solid ${({ theme }) => theme.colors.borderLight};
    font-size: 0.8125rem;
    font-weight: 700;
    color: ${({ theme }) => theme.colors.textDark};

    small {
        font-weight: 500;
        color: ${({ theme }) => theme.colors.textMuted};
        margin-left: 0.4rem;
    }
`;

const BatchBar = styled.div`
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    margin-bottom: 0.5rem;
    background: ${({ theme }) => theme.colors.primaryLight};
    border: 1px solid ${({ theme }) => theme.colors.primary};
    border-radius: ${({ theme }) => theme.radii.sm};
    font-size: 0.8125rem;
    font-weight: 600;
`;

interface Group {
    key: string;
    title: string;
    detail?: string;
    items: Designation[];
}

interface ScheduleListProps {
    /** Já filtradas e ordenadas por horário. */
    designations: Designation[];
    /** Há designações no evento, mas o filtro escondeu todas. */
    filteredOut: boolean;
    groupBy: GroupBy;
    canManage: boolean;
    currentUserId: string | undefined;
    shiftParts: (d: Designation) => { day: string; title: string };
    planNameOf: (post: Designation['post']) => string | null;
    onStatus: (designationId: string, status: DesignationStatus) => void;
    onEdit: (d: Designation) => void;
    onRemove: (items: Designation[]) => void;
    onStatusMany: (items: Designation[], status: DesignationStatus) => void;
}

export function ScheduleList({ designations, filteredOut, groupBy, canManage, currentUserId, shiftParts, planNameOf, onStatus, onEdit, onRemove, onStatusMany }: ScheduleListProps) {
    const [selected, setSelected] = useState<Set<string>>(new Set());

    // Some da seleção o que saiu da lista (filtro, remoção).
    useEffect(() => {
        setSelected((prev) => {
            const visible = new Set(designations.map((d) => d.id));
            const next = new Set([...prev].filter((id) => visible.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [designations]);

    const groups: Group[] = useMemo(() => {
        if (groupBy === 'none') return [{ key: 'all', title: '', items: designations }];
        const map = new Map<string, Group>();
        for (const d of designations) {
            const key = groupBy === 'shift' ? (d.shiftId ?? 'none') : (d.post?.id ?? 'none');
            if (!map.has(key)) {
                if (groupBy === 'shift') {
                    const parts = shiftParts(d);
                    map.set(key, { key, title: parts.day, detail: parts.title, items: [] });
                } else {
                    map.set(key, { key, title: d.post?.name ?? 'Sem posto', detail: planNameOf(d.post) ?? undefined, items: [] });
                }
            }
            map.get(key)!.items.push(d);
        }
        const list = [...map.values()];
        // Por turno a ordem cronológica já vem da lista; por posto, ordem alfabética ("Sem posto" no fim).
        if (groupBy === 'post') list.sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.title.localeCompare(b.title, 'pt-BR')));
        return list;
    }, [designations, groupBy, shiftParts, planNameOf]);

    const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    const toggleMany = (items: Designation[]) => setSelected((prev) => {
        const next = new Set(prev);
        const all = items.every((d) => next.has(d.id));
        items.forEach((d) => (all ? next.delete(d.id) : next.add(d.id)));
        return next;
    });
    const chosen = designations.filter((d) => selected.has(d.id));

    const showShift = groupBy !== 'shift';
    const showPost = groupBy !== 'post';
    const columns = 3 + (showShift ? 1 : 0) + (showPost ? 1 : 0) + (canManage ? 2 : 0);

    return (
        <>
            {canManage && chosen.length > 0 && (
                <BatchBar role="region" aria-label="Ações em lote">
                    <span>{chosen.length} selecionada{chosen.length === 1 ? '' : 's'}</span>
                    <Button type="button" $variant="secondary" onClick={() => { onStatusMany(chosen, 'CONFIRMED'); setSelected(new Set()); }}>Marcar como confirmada</Button>
                    <Button type="button" $variant="secondary" onClick={() => { onStatusMany(chosen, 'PENDING'); setSelected(new Set()); }}>Voltar para pendente</Button>
                    <Button type="button" $variant="danger" onClick={() => { onRemove(chosen); setSelected(new Set()); }}><Trash2 size={14} /> Remover</Button>
                    <div style={{ flex: 1 }} />
                    <Button type="button" $variant="ghost" onClick={() => setSelected(new Set())}>Limpar seleção</Button>
                </BatchBar>
            )}
            <TableWrapper>
                <ScrollX>
                    <Table>
                        <Thead>
                            <tr>
                                {canManage && (
                                    <Th style={{ width: 1 }}>
                                        <input type="checkbox" aria-label="Selecionar todas as escalas listadas" checked={designations.length > 0 && chosen.length === designations.length} onChange={() => toggleMany(designations)} />
                                    </Th>
                                )}
                                {showShift && <Th>Turno</Th>}
                                {showPost && <Th>Posto</Th>}
                                <Th>Pessoa</Th>
                                <Th>Dupla/trio</Th>
                                <Th>Situação</Th>
                                {canManage && <Th style={{ width: 1 }} aria-label="Ações"></Th>}
                            </tr>
                        </Thead>
                        <tbody>
                            {groups.map((group) => (
                                <Fragment key={group.key}>
                                    {groupBy !== 'none' && (
                                        <tr>
                                            <GroupCell colSpan={columns}>
                                                {canManage && (
                                                    <input type="checkbox" aria-label={`Selecionar o grupo ${group.title}`} checked={group.items.every((d) => selected.has(d.id))} onChange={() => toggleMany(group.items)} style={{ marginRight: '0.6rem' }} />
                                                )}
                                                {group.title}
                                                {group.detail && <small>{group.detail}</small>}
                                                <small>· {group.items.length} escala{group.items.length === 1 ? '' : 's'}</small>
                                            </GroupCell>
                                        </tr>
                                    )}
                                    {group.items.map((d) => {
                                        const parts = shiftParts(d);
                                        return (
                                            <Tr key={d.id} style={d.status === 'DECLINED' ? { opacity: 0.6 } : undefined}>
                                                {canManage && (
                                                    <Td><input type="checkbox" aria-label={`Selecionar ${d.staffMember.user.name}`} checked={selected.has(d.id)} onChange={() => toggle(d.id)} /></Td>
                                                )}
                                                {showShift && (
                                                    <Td style={{ whiteSpace: 'nowrap' }}>
                                                        <strong>{parts.day}</strong>
                                                        <Sub>{parts.title}</Sub>
                                                    </Td>
                                                )}
                                                {showPost && <Td>{d.post?.name ?? '—'}{planNameOf(d.post) && <Sub>{planNameOf(d.post)}</Sub>}</Td>}
                                                <Td>
                                                    <strong>{d.staffMember.user.name}</strong>
                                                    <Sub>{d.role}</Sub>
                                                </Td>
                                                <Td style={{ whiteSpace: 'nowrap' }}>{d.team ? <Badge $tone="info">{d.team.name}</Badge> : '—'}</Td>
                                                <Td style={{ whiteSpace: 'nowrap' }}>
                                                    {/* updateStatus só deixa quem tem events:manage OU é o próprio staff alterar. */}
                                                    {canManage || d.staffMember.user.id === currentUserId ? (
                                                        <PillSelect $tone={STATUS_TONE[d.status]} aria-label={`Situação de ${d.staffMember.user.name}`} value={d.status} onChange={(e) => onStatus(d.id, e.target.value as DesignationStatus)}>
                                                            <option value="PENDING">Pendente</option>
                                                            <option value="CONFIRMED">Confirmada</option>
                                                            <option value="DECLINED">Recusada</option>
                                                        </PillSelect>
                                                    ) : (
                                                        <Badge $tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                                                    )}
                                                </Td>
                                                {canManage && (
                                                    <Td>
                                                        <ActionMenu
                                                            trigger={<MoreButton label={`Ações de ${d.staffMember.user.name}`} />}
                                                            entries={[
                                                                { label: 'Editar', icon: <Pencil size={14} />, onSelect: () => onEdit(d) },
                                                                { label: 'Remover', icon: <Trash2 size={14} />, danger: true, onSelect: () => onRemove([d]) },
                                                            ]}
                                                        />
                                                    </Td>
                                                )}
                                            </Tr>
                                        );
                                    })}
                                </Fragment>
                            ))}
                        </tbody>
                    </Table>
                </ScrollX>
                {designations.length === 0 && <EmptyState>{filteredOut ? 'Nenhuma escala com esse filtro.' : 'Ninguém foi escalado ainda.'}</EmptyState>}
            </TableWrapper>
        </>
    );
}
