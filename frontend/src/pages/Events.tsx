// frontend/src/pages/Events.tsx
//
// Lista de eventos polimórficos (assembleia/congresso/atuação de brigada/
// reunião — decisão 2 do docs/decisoes.md). Turmas não aparecem aqui: têm
// tela própria em Courses.tsx, já que dependem de matrícula/aulas.

import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { CalendarClock, Plus, Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageLayout } from '@/components/layout/PageLayout';
import { TrashButton } from '@/components/trash/TrashModal';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Segmented';
import { Field, Label, Input, Select, Textarea, ErrorText, Form, FormActions, FieldRow } from '@/components/ui/FormField';
import { Table, TableWrapper, Thead, Tr, Th, Td, EmptyState, Badge } from '@/components/ui/Table';
import { eventsApi, type AppEvent, type CreateEventInput } from '@/services/events';
import { toast } from '@/utils/toast';
import { formatAppDate } from '@/utils/datetime';
import { KIND_LABEL, STATUS_LABEL, STATUS_TONE, EVENT_STATUS_VALUES } from '@/utils/eventLabels';
import type { EventStatus } from '@/types';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/utils/permissions';

const schema = z.object({
    kind: z.enum(['ASSEMBLEIA', 'CONGRESSO', 'REUNIAO']),
    title: z.string().min(1, 'Informe o título'),
    location: z.string().optional(),
    startDate: z.string().min(1, 'Informe a data'),
    endDate: z.string().optional(),
    estimatedAudienceCount: z.string().optional(),
    notes: z.string().optional(),
    agenda: z.string().optional(),
});
type FormData = z.infer<typeof schema>;

type Period = 'upcoming' | 'past' | 'all';

const Filters = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    margin-bottom: 0.75rem;
`;

const SearchBox = styled.div`
    position: relative;
    flex: 1 1 220px;
    max-width: 340px;

    svg {
        position: absolute;
        left: 0.7rem;
        top: 50%;
        transform: translateY(-50%);
        color: ${({ theme }) => theme.colors.textMuted};
        pointer-events: none;
    }

    input {
        padding-left: 2.1rem;
    }
`;

const TitleLink = styled(Link)`
    color: ${({ theme }) => theme.colors.textDark};
    font-weight: 600;
    text-decoration: none;

    &:hover {
        color: ${({ theme }) => theme.colors.primary};
        text-decoration: underline;
    }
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

const dayKey = (iso: string) => formatAppDate(iso, 'yyyy-MM-dd');

/** "dd/MM/yyyy" ou, em evento de vários dias, "dd/MM – dd/MM/yyyy". */
function formatPeriod(event: Pick<AppEvent, 'startDate' | 'endDate'>): string {
    const start = formatAppDate(event.startDate, 'dd/MM/yyyy');
    if (!event.endDate || dayKey(event.endDate) === dayKey(event.startDate)) return start;
    const sameYear = dayKey(event.endDate).slice(0, 4) === dayKey(event.startDate).slice(0, 4);
    return `${sameYear ? formatAppDate(event.startDate, 'dd/MM') : start} – ${formatAppDate(event.endDate, 'dd/MM/yyyy')}`;
}

/** Evento que ainda não terminou (o dia do término conta como "hoje"). */
function isUpcoming(event: Pick<AppEvent, 'startDate' | 'endDate'>, todayKey: string): boolean {
    return dayKey(event.endDate ?? event.startDate) >= todayKey;
}

export default function Events() {
    const [modalOpen, setModalOpen] = useState(false);
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { user } = useAuth();
    // A página /events é aberta a toda a organização (reuniões/assembleias não são
    // um módulo administrativo, ver docs/decisoes.md), mas criar evento exige
    // `events:manage` no backend — sem esconder o botão, quem não tem a permissão
    // via um 403 inesperado do interceptor global ao tentar salvar.
    const canManageEvents = hasPermission(user, 'events:manage');

    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [kindFilter, setKindFilter] = useState<'' | AppEvent['kind']>('');
    const [statusFilter, setStatusFilter] = useState<'' | EventStatus>('');
    const [period, setPeriod] = useState<Period>('upcoming');

    // Busca no servidor (cobre eventos além dos 100 carregados), com um respiro enquanto digita.
    useEffect(() => {
        const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const { data, isLoading } = useQuery({
        queryKey: ['events', 'list', search],
        queryFn: () => eventsApi.list(undefined, search || undefined),
        placeholderData: (previous) => previous,
    });

    const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<FormData>({
        resolver: zodResolver(schema),
        defaultValues: { kind: 'ASSEMBLEIA' },
    });
    const kind = watch('kind');
    const isOperation = kind === 'ASSEMBLEIA' || kind === 'CONGRESSO';
    const isMeeting = kind === 'REUNIAO';

    const openCreate = () => {
        reset({ kind: 'ASSEMBLEIA', title: '', location: '', startDate: '', endDate: '', estimatedAudienceCount: '', notes: '', agenda: '' });
        setModalOpen(true);
    };

    const createMutation = useMutation({
        mutationFn: (input: CreateEventInput) => eventsApi.create(input),
        onSuccess: (event) => {
            toast.success('Evento criado com sucesso.');
            queryClient.invalidateQueries({ queryKey: ['events'] });
            setModalOpen(false);
            navigate(`/events/${event.id}`);
        },
        onError: (error: any) => toast.error(error?.response?.data?.message || 'Não foi possível criar o evento.'),
    });

    const onSubmit = (formData: FormData) => {
        createMutation.mutate({
            kind: formData.kind,
            title: formData.title,
            location: formData.location || undefined,
            startDate: formData.startDate,
            endDate: formData.endDate || undefined,
            estimatedAudienceCount: formData.estimatedAudienceCount ? Number(formData.estimatedAudienceCount) : undefined,
            notes: formData.notes || undefined,
            agenda: formData.agenda || undefined,
        });
    };

    const allEvents = useMemo(() => data?.data ?? [], [data]);
    const events = useMemo(() => {
        const todayKey = dayKey(new Date().toISOString());
        const filtered = allEvents
            .filter((e) => !kindFilter || e.kind === kindFilter)
            .filter((e) => !statusFilter || e.status === statusFilter)
            .filter((e) => period === 'all' || isUpcoming(e, todayKey) === (period === 'upcoming'));
        // Próximos: o mais perto primeiro. Passados e "todos": o mais recente primeiro.
        return filtered.sort((a, b) => (period === 'upcoming' ? +new Date(a.startDate) - +new Date(b.startDate) : +new Date(b.startDate) - +new Date(a.startDate)));
    }, [allEvents, kindFilter, statusFilter, period]);
    const hasFilters = !!search || !!kindFilter || !!statusFilter || period !== 'all';
    const clearFilters = () => { setSearchInput(''); setSearch(''); setKindFilter(''); setStatusFilter(''); setPeriod('all'); };

    return (
        <PageLayout
            title="Eventos"
            subtitle="Assembleias, congressos e atuações de brigada"
            icon={<CalendarClock size={16} />}
            actions={
                <>
                    <TrashButton entity="events" />
                    {canManageEvents && (
                        <Button onClick={openCreate}>
                            <Plus size={16} /> Novo evento
                        </Button>
                    )}
                </>
            }
        >
            <Filters>
                <SearchBox>
                    <Search size={15} />
                    <Input type="search" aria-label="Buscar evento pelo título" placeholder="Buscar evento pelo título" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
                </SearchBox>
                <Select aria-label="Filtrar por tipo" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as '' | AppEvent['kind'])} style={{ width: 'auto' }}>
                    <option value="">Todos os tipos</option>
                    {(Object.keys(KIND_LABEL) as AppEvent['kind'][]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </Select>
                <Select aria-label="Filtrar por status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as '' | EventStatus)} style={{ width: 'auto' }}>
                    <option value="">Todos os status</option>
                    {EVENT_STATUS_VALUES.map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
                </Select>
                <Segmented
                    ariaLabel="Período dos eventos"
                    value={period}
                    onChange={setPeriod}
                    options={[{ value: 'upcoming', label: 'Próximos' }, { value: 'past', label: 'Passados' }, { value: 'all', label: 'Todos' }]}
                />
            </Filters>

            <TableWrapper>
                <Table>
                    <Thead>
                        <tr>
                            <Th>Evento</Th>
                            <Th>Tipo</Th>
                            <Th>Período</Th>
                            <Th>Local</Th>
                            <Th>Status</Th>
                        </tr>
                    </Thead>
                    <tbody>
                        {events.map((event) => (
                            <Tr key={event.id} onClick={() => navigate(`/events/${event.id}`)} style={{ cursor: 'pointer' }}>
                                <Td><TitleLink to={`/events/${event.id}`} onClick={(e) => e.stopPropagation()}>{event.title}</TitleLink></Td>
                                <Td><Badge $tone="info">{KIND_LABEL[event.kind]}</Badge></Td>
                                <Td style={{ whiteSpace: 'nowrap' }}>{formatPeriod(event)}</Td>
                                <Td>{event.location || '—'}</Td>
                                <Td><Badge $tone={STATUS_TONE[event.status]}>{STATUS_LABEL[event.status]}</Badge></Td>
                            </Tr>
                        ))}
                    </tbody>
                </Table>
                {!isLoading && events.length === 0 && (
                    allEvents.length === 0 && !hasFilters ? (
                        <EmptyState>
                            Nenhum evento cadastrado ainda.
                            {canManageEvents && <>&nbsp;<LinkButton type="button" onClick={openCreate}>Criar o primeiro evento</LinkButton></>}
                        </EmptyState>
                    ) : (
                        <EmptyState>
                            Nenhum evento com esses filtros.&nbsp;
                            {period === 'upcoming' && !search && !kindFilter && !statusFilter ? (
                                <LinkButton type="button" onClick={() => setPeriod('all')}>Ver todos os eventos</LinkButton>
                            ) : (
                                <LinkButton type="button" onClick={clearFilters}>Limpar filtros</LinkButton>
                            )}
                        </EmptyState>
                    )
                )}
            </TableWrapper>
            {data && data.total > data.data.length && (
                <p style={{ fontSize: '0.75rem', margin: '0.5rem 0 0' }}>Mostrando os {data.data.length} mais recentes de {data.total} eventos. Use a busca para achar os demais.</p>
            )}

            <Modal open={modalOpen} onOpenChange={setModalOpen} title="Novo evento" width="560px">
                <Form onSubmit={handleSubmit(onSubmit)}>
                    <Field>
                        <Label htmlFor="kind">Tipo de evento</Label>
                        <Select id="kind" {...register('kind')}>
                            <option value="ASSEMBLEIA">Assembleia</option>
                            <option value="CONGRESSO">Congresso</option>
                            <option value="REUNIAO">Reunião (gera link do Google Meet automaticamente)</option>
                        </Select>
                    </Field>

                    <Field>
                        <Label htmlFor="title">Título</Label>
                        <Input id="title" {...register('title')} />
                        {errors.title && <ErrorText>{errors.title.message}</ErrorText>}
                    </Field>

                    <FieldRow>
                        <Field>
                            <Label htmlFor="startDate">Data/hora de início</Label>
                            <Input id="startDate" type="datetime-local" {...register('startDate')} />
                            {errors.startDate && <ErrorText>{errors.startDate.message}</ErrorText>}
                        </Field>
                        <Field>
                            <Label htmlFor="endDate">Data/hora de término (opcional)</Label>
                            <Input id="endDate" type="datetime-local" {...register('endDate')} />
                        </Field>
                    </FieldRow>

                    <Field>
                        <Label htmlFor="location">Local</Label>
                        <Input id="location" {...register('location')} />
                    </Field>

                    {isOperation && (
                        <>
                            <Field>
                                <Label htmlFor="estimatedAudienceCount">Estimativa de público (opcional)</Label>
                                <Input id="estimatedAudienceCount" type="number" min={0} {...register('estimatedAudienceCount')} />
                            </Field>
                            <Field>
                                <Label htmlFor="notes">Observações</Label>
                                <Textarea id="notes" {...register('notes')} />
                            </Field>
                        </>
                    )}

                    {isMeeting && (
                        <Field>
                            <Label htmlFor="agenda">Pauta</Label>
                            <Textarea id="agenda" {...register('agenda')} />
                        </Field>
                    )}

                    <FormActions>
                        <Button type="button" $variant="secondary" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button type="submit" disabled={createMutation.isPending}>
                            {createMutation.isPending ? 'Salvando...' : 'Criar evento'}
                        </Button>
                    </FormActions>
                </Form>
            </Modal>
        </PageLayout>
    );
}
