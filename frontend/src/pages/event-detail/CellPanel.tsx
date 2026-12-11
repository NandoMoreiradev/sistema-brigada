// frontend/src/pages/event-detail/CellPanel.tsx
//
// Painel de uma célula da matriz (posto × turno): quem está escalado ali, com situação, editar e
// remover, e o atalho para escalar mais gente — sem sair da matriz nem abrir o formulário completo.

import styled from 'styled-components';
import { Pencil, Trash2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PillSelect } from '@/components/ui/PillSelect';
import { Badge } from '@/components/ui/Table';
import type { Designation, DesignationStatus } from '@/services/events';

const STATUS_LABEL: Record<DesignationStatus, string> = { PENDING: 'Pendente', CONFIRMED: 'Confirmada', DECLINED: 'Recusada' };
const STATUS_TONE: Record<DesignationStatus, 'warning' | 'success' | 'danger'> = { PENDING: 'warning', CONFIRMED: 'success', DECLINED: 'danger' };

const List = styled.ul`
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
`;

const Item = styled.li<{ $declined: boolean }>`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.55rem 0;
    border-bottom: 1px solid ${({ theme }) => theme.colors.borderLight};
    opacity: ${({ $declined }) => ($declined ? 0.6 : 1)};

    .who {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        font-size: 0.875rem;
    }

    .who small {
        color: ${({ theme }) => theme.colors.textMuted};
    }
`;

const Summary = styled.p`
    margin: 0 0 0.5rem;
    font-size: 0.8125rem;
    color: ${({ theme }) => theme.colors.textMedium};
`;

interface CellPanelProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** "Portão A · sáb 26/09 Manhã 08:00–12:00" */
    title: string;
    capacity: number | null;
    /** Escalas daquela célula (inclui recusadas, em cinza). */
    designations: Designation[];
    canManage: boolean;
    currentUserId: string | undefined;
    onStatus: (designationId: string, status: DesignationStatus) => void;
    onEdit: (designation: Designation) => void;
    onRemove: (designation: Designation) => void;
    onAdd: () => void;
}

export function CellPanel({ open, onOpenChange, title, capacity, designations, canManage, currentUserId, onStatus, onEdit, onRemove, onAdd }: CellPanelProps) {
    const active = designations.filter((d) => d.status !== 'DECLINED').length;
    const missing = capacity != null ? capacity - active : 0;
    return (
        <Modal open={open} onOpenChange={onOpenChange} title={title} width="520px">
            <Summary>
                {capacity != null ? `${active} de ${capacity} pessoa(s)` : `${active} pessoa(s)`}
                {missing > 0 ? ` · faltam ${missing}` : missing < 0 ? ` · ${-missing} acima do necessário` : ''}
            </Summary>
            {designations.length === 0 ? (
                <Summary>Ninguém escalado aqui ainda.</Summary>
            ) : (
                <List>
                    {designations.map((d) => (
                        <Item key={d.id} $declined={d.status === 'DECLINED'}>
                            <span className="who">
                                <strong>{d.staffMember.user.name}</strong>
                                <small>{d.role}{d.team ? ` · ${d.team.name}` : ''}</small>
                            </span>
                            {canManage || d.staffMember.user.id === currentUserId ? (
                                <PillSelect $tone={STATUS_TONE[d.status]} aria-label={`Situação de ${d.staffMember.user.name}`} value={d.status} onChange={(e) => onStatus(d.id, e.target.value as DesignationStatus)}>
                                    <option value="PENDING">Pendente</option>
                                    <option value="CONFIRMED">Confirmada</option>
                                    <option value="DECLINED">Recusada</option>
                                </PillSelect>
                            ) : (
                                <Badge $tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                            )}
                            {canManage && (
                                <>
                                    <Button type="button" $variant="ghost" aria-label={`Editar escala de ${d.staffMember.user.name}`} title="Editar (trocar pessoa, turno ou posto)" onClick={() => onEdit(d)}><Pencil size={14} /></Button>
                                    <Button type="button" $variant="ghost" aria-label={`Remover escala de ${d.staffMember.user.name}`} title="Remover" onClick={() => onRemove(d)}><Trash2 size={14} /></Button>
                                </>
                            )}
                        </Item>
                    ))}
                </List>
            )}
            {canManage && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.9rem' }}>
                    <Button type="button" onClick={onAdd}><Plus size={16} /> Escalar mais pessoas aqui</Button>
                </div>
            )}
        </Modal>
    );
}
