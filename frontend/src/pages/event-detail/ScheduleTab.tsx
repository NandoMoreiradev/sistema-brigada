// frontend/src/pages/event-detail/ScheduleTab.tsx
//
// Aba "Escala" (assembleia/congresso). Duas visões dos mesmos dados: LISTA (quem está onde, agrupável,
// com ações em lote) e COBERTURA (matriz postos × turnos, mostra buracos e excessos; clicar numa
// célula com gente abre o painel dela). Escalar é por turno: uma pessoa pode ser marcada em vários
// turnos de uma vez; o seletor já mostra quem está indisponível. Texto e impressão saem do mesmo
// modelo do mapa (utils/schedule.ts).

import { useMemo, useState } from 'react';
import styled from 'styled-components';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Copy, CopyPlus, Printer, Clock, Share2, ChevronDown, User } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { Segmented } from '@/components/ui/Segmented';
import { Modal } from '@/components/ui/Modal';
import { Field, Label, Input, Select, Form, FormActions, HelpText } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Table';
import { designationsApi, type Designation, type DesignationStatus, type EventPost } from '@/services/events';
import { staffApi } from '@/services/staff';
import { toast, hotToast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/utils/permissions';
import { buildSchedule, filterSchedule, listPeople, shiftRange, shiftTitle, dayKeyOf, shortDayLabel, type Schedule } from '@/utils/schedule';
import { useEventSchedule } from './useEventSchedule';
import { CoverageMatrix } from './CoverageMatrix';
import { ExportModal } from './ExportModal';
import { ShiftPicker } from './ShiftPicker';
import { ShiftsManager } from './ShiftsManager';
import { PrintPortal } from './PrintPortal';
import { SetupChecklist, ScheduleSummary, type ScheduleStats } from './ScheduleOverview';
import { PersonPicker, blockOf } from './PersonPicker';
import { CellPanel } from './CellPanel';
import { ScheduleList, type GroupBy } from './ScheduleList';
import { CopyDayModal } from './CopyDayModal';

const Sub = styled.span`
    font-size: 0.75rem;
    color: ${({ theme }) => theme.colors.textMuted};
`;

const Notice = styled.div`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    padding: 0.6rem 0.8rem;
    margin-bottom: 0.75rem;
    background: ${({ theme }) => theme.colors.warningLight};
    border-radius: ${({ theme }) => theme.radii.sm};
    font-size: 0.8125rem;
    color: ${({ theme }) => theme.colors.warningDark};
`;

const LinkButton = styled.button`
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: ${({ theme }) => theme.colors.primary};
    cursor: pointer;
`;

const Toolbar = styled.div`
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    margin-bottom: 0.75rem;
`;

const UndoButton = styled.button`
    margin-left: 0.6rem;
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    font-weight: 700;
    color: #1971c2;
    cursor: pointer;
`;

const PrintDoc = styled.div`
    width: 100%;
    color: #000;
    background: #fff;
    font-size: 12px;

    h1 {
        margin: 0;
        font-size: 18px;
    }

    .sub {
        margin: 2px 0 10px;
        color: #495057;
    }

    .day {
        break-after: page;
        page-break-after: always;
    }

    .day:last-child {
        break-after: auto;
        page-break-after: auto;
    }

    h2 {
        margin: 0 0 6px;
        padding: 3px 6px;
        background: #e9ecef;
        font-size: 14px;
    }

    h3 {
        margin: 10px 0 4px;
        font-size: 13px;
    }

    table {
        width: 100%;
        border-collapse: collapse;
        break-inside: avoid;
    }

    th,
    td {
        border: 1px solid #868e96;
        padding: 3px 6px;
        text-align: left;
        vertical-align: top;
    }

    th {
        background: #f1f3f5;
        width: 26%;
    }

    .pending {
        color: #6c757d;
    }

    .stamp {
        margin-top: 8px;
        font-size: 10px;
        color: #495057;
    }
`;

interface CreateFormData {
    role: string;
    postId: string;
    teamName: string;
}

interface EditFormData {
    staffMemberId: string;
    role: string;
    shiftId: string;
    postId: string;
}

type CreateVars = { data: CreateFormData; keepOpen: boolean };

/** Rótulo do posto no seletor: ocupação no turno mais cheio dos marcados (ou a quantidade necessária, sem turno). */
function postOptionLabel(post: EventPost, planName: string | null, occupancy: (postId: string, shiftIds: string[]) => number, shiftIds: string[]): string {
    const where = planName ? ` · ${planName}` : '';
    if (post.capacity == null) return `${post.name}${where}`;
    if (shiftIds.length === 0) return `${post.name}${where} — precisa de ${post.capacity}`;
    const used = occupancy(post.id, shiftIds);
    return `${post.name}${where} — ${used}/${post.capacity}${used >= post.capacity ? ' (completo)' : ` (faltam ${post.capacity - used})`}`;
}

export function ScheduleTab({ eventId, onGoToTab }: { eventId: string; /** Troca a aba da página (ex.: 'map' para cadastrar os postos). */ onGoToTab?: (tab: string) => void }) {
    const queryClient = useQueryClient();
    const { user } = useAuth();
    // Criar/editar escala exige `events:manage`; quem só vê o evento vê a escala em leitura.
    const canManage = hasPermission(user, 'events:manage');

    const { event, shifts, posts, designations, schedule } = useEventSchedule(eventId);
    /** Nome da planta do posto — só quando o evento tem mais de uma. */
    const planNameOf = (post: { floorPlanId: string | null } | null) => (schedule.plans.length > 1 && post ? (schedule.plans.find((p) => p.id === post.floorPlanId)?.name ?? null) : null);
    const { data: staff } = useQuery({ queryKey: ['staff'], queryFn: () => staffApi.list(), enabled: canManage });
    const activeStaff = useMemo(() => (staff ?? []).filter((s) => s.status === 'ACTIVE'), [staff]);

    // Com turnos e postos prontos a matriz de cobertura é a visão mais útil; antes disso, a lista.
    const [viewChoice, setViewChoice] = useState<'list' | 'coverage' | null>(null);
    const view = viewChoice ?? (shifts.length > 0 && posts.length > 0 ? 'coverage' : 'list');
    const setView = setViewChoice;
    const [dayFilter, setDayFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState<'all' | DesignationStatus>('all');
    const [groupBy, setGroupBy] = useState<GroupBy>('none');
    // Filtro de planta: só existe com 2+ plantas ('all' = todas).
    const [planFilter, setPlanFilter] = useState('all');
    const [createOpen, setCreateOpen] = useState(false);
    const [editing, setEditing] = useState<Designation | null>(null);
    const [cell, setCell] = useState<{ shiftId: string; postId: string | null } | null>(null);
    const [shiftsOpen, setShiftsOpen] = useState(false);
    const [copyOpen, setCopyOpen] = useState(false);
    const [exportOpen, setExportOpen] = useState(false);
    const [exportMode, setExportMode] = useState<'group' | 'person'>('group');
    const [printIds, setPrintIds] = useState<string[] | null>(null);
    const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
    const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
    const [asTeam, setAsTeam] = useState(false);
    /** Muda a cada abertura do formulário para o seletor de pessoas recomeçar sem busca/filtro. */
    const [pickerKey, setPickerKey] = useState(0);

    const { register, handleSubmit, reset, getValues, setValue } = useForm<CreateFormData>();
    const editForm = useForm<EditFormData>();
    const editShiftId = editForm.watch('shiftId');

    const invalidate = () => {
        queryClient.invalidateQueries({ queryKey: ['events', eventId, 'designations'] });
        queryClient.invalidateQueries({ queryKey: ['events', eventId] });
    };

    // Quem não pode ser escalado nos turnos marcados (conflito/certificado) — consultado ao marcar turnos.
    const shiftKey = [...selectedShiftIds].sort().join(',');
    const { data: availability, isFetching: checkingAvailability } = useQuery({
        queryKey: ['events', eventId, 'availability', shiftKey],
        queryFn: () => designationsApi.availability(eventId, selectedShiftIds),
        enabled: canManage && createOpen && selectedShiftIds.length > 0,
        staleTime: 0,
    });
    const blockedSelected = selectedStaffIds.filter((id) => blockOf(availability, id, selectedShiftIds)).length;
    /** O que de fato será enviado: o servidor recusa o lote inteiro se houver alguém bloqueado. */
    const effectiveStaffIds = selectedStaffIds.filter((id) => !blockOf(availability, id, selectedShiftIds));

    const createMutation = useMutation({
        mutationFn: ({ data: input }: CreateVars) =>
            designationsApi.createBulk(eventId, {
                staffMemberIds: effectiveStaffIds,
                role: input.role,
                shiftIds: selectedShiftIds,
                postId: input.postId || undefined,
                asTeam: asTeam && effectiveStaffIds.length >= 2,
                teamName: input.teamName || undefined,
            }),
        onSuccess: (created, { keepOpen }) => {
            toast.success(created.length > 1 ? `${created.length} escalas criadas.` : 'Escala criada.');
            invalidate();
            if (keepOpen) {
                // Mantém turnos, posto e função: só recomeça a escolha das pessoas.
                setSelectedStaffIds([]);
                setAsTeam(false);
                setValue('teamName', '');
            } else {
                setCreateOpen(false);
            }
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível escalar.')),
    });

    const statusMutation = useMutation({
        mutationFn: ({ designationId, status }: { designationId: string; status: DesignationStatus }) => designationsApi.updateStatus(eventId, designationId, status),
        onSuccess: invalidate,
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível atualizar.')),
    });

    const statusManyMutation = useMutation({
        mutationFn: ({ items, status }: { items: Designation[]; status: DesignationStatus }) => Promise.all(items.map((d) => designationsApi.updateStatus(eventId, d.id, status))),
        onSuccess: (_r, { items }) => { toast.success(`${items.length} escala(s) atualizada(s).`); invalidate(); },
        onError: (error: unknown) => { toast.error(apiErrorMessage(error, 'Não foi possível atualizar todas as escalas.')); invalidate(); },
    });

    /** Recria o que foi removido (a dupla/trio não volta; a pessoa é avisada de novo). */
    const restoreMutation = useMutation({
        mutationFn: async (items: Designation[]) => {
            const results = await Promise.allSettled(
                items.map(async (d) => {
                    if (!d.shiftId) throw new Error('sem turno');
                    const created = await designationsApi.create(eventId, { staffMemberId: d.staffMember.id, role: d.role, shiftId: d.shiftId, postId: d.post?.id });
                    if (d.status !== 'PENDING') await designationsApi.updateStatus(eventId, created.id, d.status);
                }),
            );
            return results.filter((r) => r.status === 'rejected').length;
        },
        onSuccess: (failed, items) => {
            invalidate();
            if (failed > 0) toast.warning(`${items.length - failed} escala(s) restaurada(s); ${failed} não puderam voltar (horário já ocupado?).`);
            else toast.success('Escala restaurada.');
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível desfazer.')),
    });

    const removeMutation = useMutation({
        mutationFn: async (items: Designation[]) => {
            await Promise.all(items.map((d) => designationsApi.remove(eventId, d.id)));
            return items;
        },
        onSuccess: (items) => {
            invalidate();
            hotToast(
                (t) => (
                    <span>
                        {items.length === 1 ? `Escala de ${items[0].staffMember.user.name} removida.` : `${items.length} escalas removidas.`}
                        <UndoButton type="button" onClick={() => { hotToast.dismiss(t.id); restoreMutation.mutate(items); }}>Desfazer</UndoButton>
                    </span>
                ),
                { duration: 8000 },
            );
        },
        onError: (error: unknown) => { toast.error(apiErrorMessage(error, 'Não foi possível remover a escala.')); invalidate(); },
    });

    /** Uma escala remove na hora (com "Desfazer"); várias pedem confirmação antes. */
    const requestRemove = (items: Designation[]) => {
        if (items.length > 1 && !window.confirm(`Remover ${items.length} escalas?`)) return;
        removeMutation.mutate(items);
    };

    /** Arrastar uma pessoa para outra célula da matriz: muda turno e/ou posto (mesmas regras de conflito do editar). */
    const moveMutation = useMutation({
        mutationFn: ({ designationId, shiftId, postId }: { designationId: string; shiftId: string; postId: string | null }) =>
            designationsApi.update(eventId, designationId, { shiftId, postId }),
        onSuccess: () => { toast.success('Escala movida.'); invalidate(); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível mover a escala.')),
    });
    const onMovePerson = (designationId: string, shiftId: string, postId: string | null) => {
        const d = designations.find((x) => x.id === designationId);
        if (!d || (d.shiftId === shiftId && (d.post?.id ?? null) === postId)) return;
        moveMutation.mutate({ designationId, shiftId, postId });
    };

    const updateMutation = useMutation({
        mutationFn: (input: EditFormData) =>
            designationsApi.update(eventId, editing!.id, {
                staffMemberId: input.staffMemberId,
                role: input.role,
                shiftId: input.shiftId,
                // `null` tira a pessoa do posto (antes, esvaziar o campo mantinha o posto antigo).
                postId: input.postId || null,
            }),
        onSuccess: () => { toast.success('Escala atualizada.'); invalidate(); setEditing(null); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível atualizar a escala.')),
    });

    /** Abre o modal de escalar; a matriz já entrega turno e posto preenchidos. */
    const openCreate = (prefill?: { shiftId?: string; postId?: string | null }) => {
        reset({ role: '', postId: prefill?.postId ?? '', teamName: '' });
        setSelectedStaffIds([]);
        setSelectedShiftIds(prefill?.shiftId ? [prefill.shiftId] : []);
        setAsTeam(false);
        setPickerKey((k) => k + 1);
        setCreateOpen(true);
    };

    /** Marca/desmarca uma pessoa. Com a função ainda em branco, sugere a categoria dela (editável). */
    const toggleStaff = (staffMemberId: string) => {
        const adding = !selectedStaffIds.includes(staffMemberId);
        setSelectedStaffIds((prev) => (adding ? [...prev, staffMemberId] : prev.filter((x) => x !== staffMemberId)));
        const category = activeStaff.find((s) => s.id === staffMemberId)?.category;
        if (adding && category && !getValues('role').trim()) setValue('role', category.name, { shouldValidate: true });
    };

    const openEdit = (d: Designation) => {
        editForm.reset({ staffMemberId: d.staffMember.id, role: d.role, shiftId: d.shiftId ?? '', postId: d.post?.id ?? '' });
        setCell(null);
        setEditing(d);
    };

    const shiftById = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
    /** Dia (ex.: "sáb 26/09") e turno ("Manhã 08:00–12:00") para as duas linhas da coluna Turno. */
    const shiftParts = useMemo(() => (d: Designation) => {
        const shift = d.shiftId ? shiftById.get(d.shiftId) : undefined;
        return shift
            ? { day: shortDayLabel(dayKeyOf(shift.start)), title: shiftTitle(shift.name, shiftRange(shift)) }
            : { day: d.shiftStart.slice(0, 10).split('-').reverse().join('/'), title: '(sem turno)' };
    }, [shiftById]);

    /** Quantas pessoas (sem recusadas) o posto tem no turno mais cheio dentre `shiftIds`. */
    const occupancy = (postId: string, shiftIds: string[]) =>
        Math.max(0, ...shiftIds.map((id) => schedule.days.flatMap((d) => d.shifts).find((b) => b.shift.id === id)?.slots.find((s) => s.post?.id === postId)?.people.length ?? 0));
    const postOptions = (shiftIds: string[]) =>
        posts.map((p) => <option key={p.id} value={p.id}>{postOptionLabel(p, planNameOf(p), occupancy, shiftIds)}</option>);

    const multiPlan = schedule.plans.length > 1;
    const activePlan = multiPlan && schedule.plans.some((pl) => pl.id === planFilter) ? planFilter : 'all';
    /** Cobertura só com os postos da planta escolhida (e o total recalculado). */
    const planSchedule: Schedule = useMemo(() => {
        if (activePlan === 'all') return schedule;
        return {
            ...schedule,
            days: schedule.days.map((day) => ({
                ...day,
                shifts: day.shifts.map((b) => {
                    const slots = b.slots.filter((sl) => sl.post?.floorPlanId === activePlan);
                    return { ...b, slots, total: slots.reduce((n, sl) => n + sl.people.length, 0) };
                }),
            })),
        };
    }, [schedule, activePlan]);

    const listed = useMemo(() => {
        const startOf = (d: Designation) => +new Date(d.shift?.start ?? d.shiftStart);
        return designations
            .filter((d) => statusFilter === 'all' || d.status === statusFilter)
            .filter((d) => activePlan === 'all' || d.post?.floorPlanId === activePlan)
            .filter((d) => dayFilter === 'all' || dayKeyOf(d.shift?.start ?? d.shiftStart) === dayFilter)
            .sort((a, b) => startOf(a) - startOf(b) || (a.post?.name ?? '~').localeCompare(b.post?.name ?? '~', 'pt-BR') || a.staffMember.user.name.localeCompare(b.staffMember.user.name, 'pt-BR'));
    }, [designations, statusFilter, dayFilter, activePlan]);

    const counts = useMemo(() => {
        const base = { all: designations.length, PENDING: 0, CONFIRMED: 0, DECLINED: 0 };
        designations.forEach((d) => { base[d.status] += 1; });
        return base;
    }, [designations]);

    const hasDesignations = designations.length > 0;
    const hasDesignationsOrPosts = hasDesignations || posts.length > 0;
    const stats: ScheduleStats = useMemo(() => {
        const slots = schedule.days.flatMap((d) => d.shifts.flatMap((b) => b.slots)).filter((slot) => slot.post);
        return {
            people: listPeople(schedule).length,
            pending: counts.PENDING,
            openSlots: slots.reduce((sum, slot) => sum + Math.max(0, (slot.capacity ?? (slot.people.length === 0 ? 1 : 0)) - slot.people.length), 0),
            emptySlots: slots.filter((slot) => slot.state === 'empty').length,
        };
    }, [schedule, counts.PENDING]);
    const showPending = () => { setViewChoice('list'); setStatusFilter('PENDING'); setDayFilter('all'); };
    const printSchedule: Schedule | null = useMemo(
        () => (printIds ? filterSchedule(buildSchedule({ shifts, posts, designations }), new Set(printIds)) : null),
        [printIds, shifts, posts, designations],
    );

    // Painel da célula da matriz.
    const cellBlock = cell ? schedule.days.flatMap((d) => d.shifts).find((b) => b.shift.id === cell.shiftId) : undefined;
    const cellSlot = cell ? cellBlock?.slots.find((s) => (s.post?.id ?? null) === cell.postId) : undefined;
    const cellDesignations = cell ? designations.filter((d) => d.shiftId === cell.shiftId && (d.post?.id ?? null) === cell.postId) : [];
    const cellTitle = cellBlock ? `${cellSlot?.post?.name ?? 'Sem posto'} · ${shortDayLabel(dayKeyOf(cellBlock.shift.start))} ${cellBlock.title}` : 'Escala';
    const onCellClick = (shiftId: string, postId: string | null) => {
        const hasPeople = designations.some((d) => d.shiftId === shiftId && (d.post?.id ?? null) === postId);
        if (hasPeople || !canManage || postId === null) setCell({ shiftId, postId });
        else openCreate({ shiftId, postId });
    };

    const submitCreate = (keepOpen: boolean) => handleSubmit((data) => createMutation.mutate({ data, keepOpen }))();
    const canSubmit = effectiveStaffIds.length > 0 && selectedShiftIds.length > 0 && !createMutation.isPending;

    return (
        <>
            <Toolbar>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    {canManage && (
                        <Button onClick={() => openCreate()}><Plus size={16} /> Escalar pessoas</Button>
                    )}
                    <Segmented
                        ariaLabel="Visão da escala"
                        value={view}
                        onChange={setView}
                        options={[{ value: 'list', label: 'Lista' }, { value: 'coverage', label: 'Cobertura' }]}
                    />
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <ActionMenu
                        trigger={<Button $variant="secondary" disabled={!hasDesignations}><Share2 size={14} /> Exportar <ChevronDown size={14} /></Button>}
                        entries={[
                            { label: 'Copiar para o grupo', icon: <Copy size={14} />, hint: 'escala inteira', onSelect: () => { setExportMode('group'); setExportOpen(true); } },
                            { label: 'Copiar por pessoa', icon: <User size={14} />, hint: 'só os turnos de cada um', onSelect: () => { setExportMode('person'); setExportOpen(true); } },
                            { type: 'separator' },
                            { label: 'Imprimir lista', icon: <Printer size={14} />, onSelect: () => setPrintIds(schedule.days.flatMap((d) => d.shifts.map((s) => s.shift.id))) },
                        ]}
                    />
                    {canManage && schedule.days.length > 1 && hasDesignations && (
                        <Button $variant="ghost" onClick={() => setCopyOpen(true)} title="Copiar a escala de um dia para outro"><CopyPlus size={14} /> Copiar dia</Button>
                    )}
                    {canManage && (
                        <Button $variant="ghost" onClick={() => setShiftsOpen(true)} title="Criar e editar os turnos do evento"><Clock size={14} /> Turnos ({shifts.length})</Button>
                    )}
                </div>
            </Toolbar>

            {canManage ? (
                <SetupChecklist
                    steps={[
                        { title: '1. Criar os turnos', description: 'Ex.: Manhã e Tarde de cada dia do evento.', done: shifts.length > 0, actionLabel: 'Criar turnos', onAction: () => setShiftsOpen(true) },
                        { title: '2. Cadastrar os postos', description: 'Os locais que precisam de gente (Portão, Palco…), na aba Mapa.', done: posts.length > 0, actionLabel: 'Ir para o Mapa', onAction: () => onGoToTab?.('map') },
                        { title: '3. Escalar as pessoas', description: 'Escolha quem trabalha em cada posto e turno.', done: hasDesignations, actionLabel: 'Escalar pessoas', onAction: () => openCreate() },
                    ]}
                />
            ) : (
                shifts.length === 0 && <Notice>Este evento ainda não tem turnos.</Notice>
            )}

            {shifts.length > 0 && (
                <ScheduleSummary stats={stats} onShowPending={showPending} onShowHoles={() => setView('coverage')} />
            )}

            {multiPlan && hasDesignationsOrPosts && (
                <div style={{ marginBottom: '0.75rem' }}>
                <Segmented
                    ariaLabel="Filtrar por planta"
                    value={activePlan}
                    onChange={setPlanFilter}
                    options={[{ value: 'all', label: 'Todas as plantas' }, ...schedule.plans.map((pl) => ({ value: pl.id, label: pl.name }))]}
                />
                </div>
            )}

            {view === 'coverage' ? (
                schedule.days.length === 0 ? (
                    <EmptyState>Crie os turnos do evento para ver a cobertura dos postos.</EmptyState>
                ) : posts.length === 0 && !hasDesignations ? (
                    <EmptyState>
                        Cadastre os postos para ver a cobertura.&nbsp;<LinkButton type="button" onClick={() => onGoToTab?.('map')}>Ir para o Mapa</LinkButton>
                    </EmptyState>
                ) : (
                    <CoverageMatrix schedule={planSchedule} canManage={canManage && shifts.length > 0} onCellClick={onCellClick} onMovePerson={canManage ? onMovePerson : undefined} />
                )
            ) : (
                <>
                    {designations.length > 0 && (
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                            {/* Com um dia só, filtrar por dia não faz sentido: o seletor some. */}
                            {schedule.days.length > 1 && (
                                <Select aria-label="Filtrar por dia" value={dayFilter} onChange={(e) => setDayFilter(e.target.value)} style={{ width: 'auto', padding: '0.4rem 0.6rem', fontSize: '0.8125rem' }}>
                                    <option value="all">Todos os dias</option>
                                    {schedule.days.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                                </Select>
                            )}
                            <Select aria-label="Filtrar por situação" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | DesignationStatus)} style={{ width: 'auto', padding: '0.4rem 0.6rem', fontSize: '0.8125rem' }}>
                                <option value="all">Todas as situações ({counts.all})</option>
                                <option value="PENDING">Pendentes ({counts.PENDING})</option>
                                <option value="CONFIRMED">Confirmadas ({counts.CONFIRMED})</option>
                                <option value="DECLINED">Recusadas ({counts.DECLINED})</option>
                            </Select>
                            <Select aria-label="Agrupar a lista" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} style={{ width: 'auto', padding: '0.4rem 0.6rem', fontSize: '0.8125rem' }}>
                                <option value="none">Sem agrupamento</option>
                                <option value="shift">Agrupar por turno</option>
                                <option value="post">Agrupar por posto</option>
                            </Select>
                        </div>
                    )}
                    <ScheduleList
                        designations={listed}
                        filteredOut={designations.length > 0}
                        groupBy={groupBy}
                        canManage={canManage}
                        currentUserId={user?.id}
                        shiftParts={shiftParts}
                        planNameOf={planNameOf}
                        onStatus={(designationId, status) => statusMutation.mutate({ designationId, status })}
                        onEdit={openEdit}
                        onRemove={requestRemove}
                        onStatusMany={(items, status) => statusManyMutation.mutate({ items, status })}
                    />
                </>
            )}

            <CellPanel
                open={!!cell}
                onOpenChange={(open) => !open && setCell(null)}
                title={cellTitle}
                capacity={cellSlot?.capacity ?? null}
                designations={cellDesignations}
                canManage={canManage}
                currentUserId={user?.id}
                onStatus={(designationId, status) => statusMutation.mutate({ designationId, status })}
                onEdit={openEdit}
                onRemove={(d) => requestRemove([d])}
                onAdd={() => { const target = cell; setCell(null); if (target) openCreate({ shiftId: target.shiftId, postId: target.postId }); }}
            />

            {/* Escalar: pessoas × turnos */}
            <Modal open={createOpen} onOpenChange={setCreateOpen} title="Escalar pessoas" width="660px">
                <Form onSubmit={(e) => { e.preventDefault(); void submitCreate(false); }}>
                    <Field>
                        <Label>Turnos ({selectedShiftIds.length} selecionado{selectedShiftIds.length === 1 ? '' : 's'})</Label>
                        {schedule.days.length === 0 ? (
                            <HelpText>
                                O evento não tem turnos.{' '}
                                <LinkButton type="button" onClick={() => setShiftsOpen(true)}>Criar turnos</LinkButton>
                            </HelpText>
                        ) : (
                            <ShiftPicker days={schedule.days} value={selectedShiftIds} onChange={setSelectedShiftIds} />
                        )}
                        <HelpText>Marque todos os turnos em que a(s) pessoa(s) atua. Turnos seguidos (manhã e tarde) podem ser marcados juntos.</HelpText>
                    </Field>

                    <PersonPicker
                        key={pickerKey}
                        staff={activeStaff}
                        selectedIds={selectedStaffIds}
                        onToggle={toggleStaff}
                        onSelectMany={(ids) => setSelectedStaffIds((prev) => [...new Set([...prev, ...ids])])}
                        onClear={() => setSelectedStaffIds([])}
                        shiftIds={selectedShiftIds}
                        availability={availability}
                        checking={checkingAvailability}
                    />

                    <Field>
                        <Label htmlFor="des-role">Função no evento</Label>
                        <Input id="des-role" placeholder="ex: Brigadista, Bombeiro Civil, Coordenador" {...register('role', { required: true })} />
                    </Field>

                    <Field>
                        <Label htmlFor="des-post">Posto de atuação (opcional)</Label>
                        <Select id="des-post" {...register('postId')}>
                            <option value="">Sem posto definido</option>
                            {postOptions(selectedShiftIds)}
                        </Select>
                        {selectedShiftIds.length > 1 && <HelpText>A ocupação mostrada é a do turno mais cheio entre os marcados.</HelpText>}
                    </Field>

                    {effectiveStaffIds.length >= 2 && (
                        <>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8125rem' }}>
                                <input type="checkbox" checked={asTeam} onChange={(e) => setAsTeam(e.target.checked)} />
                                Tratar como dupla/trio — agrupa essas pessoas com um rótulo em comum
                            </label>
                            {asTeam && (
                                <Field>
                                    <Label htmlFor="des-team">Nome da dupla/trio (opcional)</Label>
                                    <Input id="des-team" placeholder="ex: Dupla 1 — deixe em branco pra gerar automático" {...register('teamName')} />
                                </Field>
                            )}
                        </>
                    )}

                    <FormActions>
                        <Sub style={{ marginRight: 'auto', alignSelf: 'center' }}>
                            {effectiveStaffIds.length} pessoa(s) × {selectedShiftIds.length} turno(s) = {effectiveStaffIds.length * selectedShiftIds.length} escala(s)
                            {blockedSelected > 0 && ` · ${blockedSelected} indisponível(is) fora da conta`}
                        </Sub>
                        <Button type="button" $variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
                        <Button type="button" $variant="secondary" disabled={!canSubmit} onClick={() => void submitCreate(true)} title="Salva e mantém o formulário aberto, com os turnos, o posto e a função preenchidos">
                            Escalar e continuar
                        </Button>
                        <Button type="submit" disabled={!canSubmit}>
                            {createMutation.isPending ? 'Salvando...' : 'Escalar'}
                        </Button>
                    </FormActions>
                </Form>
            </Modal>

            {/* Editar */}
            <Modal open={!!editing} onOpenChange={(open) => !open && setEditing(null)} title="Editar escala" width="560px">
                <Form onSubmit={editForm.handleSubmit((data) => updateMutation.mutate(data))}>
                    <Field>
                        <Label htmlFor="edit-staff">Pessoa</Label>
                        <Select id="edit-staff" {...editForm.register('staffMemberId', { required: true })}>
                            {editing && !activeStaff.some((s) => s.id === editing.staffMember.id) && <option value={editing.staffMember.id}>{editing.staffMember.user.name}</option>}
                            {activeStaff.map((s) => <option key={s.id} value={s.id}>{s.user.name}</option>)}
                        </Select>
                    </Field>
                    <Field>
                        <Label htmlFor="edit-role">Função no evento</Label>
                        <Input id="edit-role" {...editForm.register('role', { required: true })} />
                    </Field>
                    <Field>
                        <Label htmlFor="edit-shift">Turno</Label>
                        <Select id="edit-shift" {...editForm.register('shiftId', { required: true })}>
                            {!editing?.shiftId && <option value="">Selecione o turno…</option>}
                            {schedule.days.map((day) => (
                                <optgroup key={day.key} label={day.label}>
                                    {day.shifts.map(({ shift, title }) => <option key={shift.id} value={shift.id}>{title}</option>)}
                                </optgroup>
                            ))}
                        </Select>
                    </Field>
                    <Field>
                        <Label htmlFor="edit-post">Posto de atuação (opcional)</Label>
                        <Select id="edit-post" {...editForm.register('postId')}>
                            <option value="">Sem posto definido</option>
                            {postOptions(editShiftId ? [editShiftId] : [])}
                        </Select>
                    </Field>
                    <FormActions>
                        <Button type="button" $variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button>
                        <Button type="submit" disabled={updateMutation.isPending}>{updateMutation.isPending ? 'Salvando...' : 'Salvar'}</Button>
                    </FormActions>
                </Form>
            </Modal>

            {canManage && event && (
                <ShiftsManager eventId={eventId} eventStart={event.startDate} eventEnd={event.endDate} shifts={shifts} open={shiftsOpen} onOpenChange={setShiftsOpen} />
            )}

            {canManage && <CopyDayModal eventId={eventId} days={schedule.days} open={copyOpen} onOpenChange={setCopyOpen} onDone={invalidate} />}

            {event && <ExportModal event={event} designations={designations} open={exportOpen} initialMode={exportMode} onOpenChange={setExportOpen} onPrintList={setPrintIds} />}

            {printSchedule && event && (
                <PrintPortal active orientation="portrait" onFinished={() => setPrintIds(null)}>
                    <PrintDoc>
                        {printSchedule.days.map((day) => (
                            <div key={day.key} className="day">
                                <h1>Escala — {event.title}</h1>
                                <p className="sub">{[event.location, day.label].filter(Boolean).join(' · ')}</p>
                                <h2>{day.label}</h2>
                                {day.shifts.map((block) => (
                                    <div key={block.shift.id}>
                                        <h3>{block.title} ({block.total} pessoa{block.total === 1 ? '' : 's'})</h3>
                                        <table>
                                            <tbody>
                                                {block.slots.filter((slot) => slot.post || slot.people.length > 0).map((slot) => (
                                                    <tr key={slot.post?.id ?? 'none'}>
                                                        <th>{slot.post?.name ?? 'Sem posto'}{slot.plan ? ` — ${slot.plan.name}` : ''}{slot.capacity != null ? ` (${slot.people.length}/${slot.capacity})` : ''}</th>
                                                        <td>
                                                            {slot.people.length === 0 ? <em>— sem ninguém —</em> : slot.people.map((p, i) => (
                                                                <span key={p.designationId} className={p.status === 'PENDING' ? 'pending' : undefined}>
                                                                    {i > 0 ? '; ' : ''}{p.name}{p.role ? ` (${p.role})` : ''}{p.teamName ? ` — ${p.teamName}` : ''}{p.status === 'PENDING' ? ' *' : ''}
                                                                </span>
                                                            ))}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ))}
                                <p className="stamp">* aguardando confirmação · quem recusou não consta · gerada em {new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</p>
                            </div>
                        ))}
                    </PrintDoc>
                </PrintPortal>
            )}
        </>
    );
}
