// frontend/src/pages/Payables.tsx
//
// Contas a pagar (decisão 80 do docs/decisoes.md). Lançamento direto, sem aprovação, para toda
// academia; gated por `payables:manage` em Router.tsx.
//
// Topo: o que exige atenção (vencidas, vencem hoje, próximos 7 dias, pago no mês) — cada cartão
// aplica o filtro correspondente. Abaixo, a lista filtrável com totais do que está filtrado.

import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Bell, Building2, ChevronLeft, ChevronRight, Plus, Tags, Wallet } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PageLayout } from '@/components/layout/PageLayout';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Field, Input, Select } from '@/components/ui/FormField';
import { Table, TableWrapper, Thead, Tr, Th, Td, EmptyState, Badge } from '@/components/ui/Table';
import { payablesApi, type ListPayablesParams, type PayableListStatus } from '@/services/payables';
import { EVENT_KIND_LABEL, STATUS_LABEL, STATUS_TONE, addDaysInput, formatDay, formatMoney, todayInput } from './payables/format';
import { PayableFormModal } from './payables/PayableFormModal';
import { PayableDetailModal } from './payables/PayableDetailModal';
import { PaymentModal } from './payables/PaymentModal';
import { SuppliersModal } from './payables/SuppliersModal';
import { CategoriesModal } from './payables/CategoriesModal';
import { AlertSettingsModal } from './payables/AlertSettingsModal';

type StatusFilter = PayableListStatus | 'ALL';

const PAGE_SIZE = 20;

const Cards = styled.div`
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.75rem;

    @media (max-width: 900px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
`;

const StatCard = styled.button<{ $tone: 'danger' | 'warning' | 'info' | 'success'; $active?: boolean }>`
    text-align: left;
    background: ${({ theme }) => theme.colors.white};
    border: 1px solid ${({ theme, $active }) => ($active ? theme.colors.primary : theme.colors.borderLight)};
    border-left: 4px solid
        ${({ theme, $tone }) => ({ danger: theme.colors.danger, warning: theme.colors.warning, info: theme.colors.info, success: theme.colors.success })[$tone]};
    border-radius: ${({ theme }) => theme.radii.md};
    padding: 0.7rem 0.9rem;
    cursor: pointer;
    font-family: inherit;
    box-shadow: ${({ theme }) => theme.shadows.e1};

    &:hover {
        box-shadow: ${({ theme }) => theme.shadows.e2};
    }

    span {
        display: block;
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: ${({ theme }) => theme.colors.textMuted};
    }
    strong {
        display: block;
        font-size: 1.15rem;
        margin-top: 0.15rem;
        color: ${({ theme }) => theme.colors.textDark};
    }
    small {
        color: ${({ theme }) => theme.colors.textMuted};
        font-size: 0.75rem;
    }
`;

const Filters = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
`;

const TotalsBar = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.5rem;
    justify-content: flex-end;
    padding: 0.6rem 0.25rem;
    font-size: 0.8125rem;
    color: ${({ theme }) => theme.colors.textMedium};

    strong {
        color: ${({ theme }) => theme.colors.textDark};
    }
`;

const Pager = styled.div`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 0.25rem 0 1rem;
    font-size: 0.8125rem;
    color: ${({ theme }) => theme.colors.textMedium};
`;

const RowTitle = styled.div`
    font-weight: 600;

    small {
        display: block;
        font-weight: 400;
        color: ${({ theme }) => theme.colors.textMuted};
        font-size: 0.75rem;
    }
`;

export default function Payables() {
    const [status, setStatus] = useState<StatusFilter>('OPEN');
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [supplierId, setSupplierId] = useState('');
    const [categoryId, setCategoryId] = useState('');
    const [eventId, setEventId] = useState('');
    const [dueFrom, setDueFrom] = useState('');
    const [dueTo, setDueTo] = useState('');
    const [page, setPage] = useState(1);

    const [creating, setCreating] = useState(false);
    const [suppliersOpen, setSuppliersOpen] = useState(false);
    const [categoriesOpen, setCategoriesOpen] = useState(false);
    const [alertsOpen, setAlertsOpen] = useState(false);
    const [detailId, setDetailId] = useState<string | null>(null);
    const [payingId, setPayingId] = useState<string | null>(null);

    // Link do sino ("/payables?situacao=OVERDUE"): aplica a situação e limpa o endereço.
    const [searchParams, setSearchParams] = useSearchParams();
    useEffect(() => {
        const requested = searchParams.get('situacao');
        if (!requested) return;
        if (['OPEN', 'OVERDUE', 'PAID', 'CANCELLED', 'ALL'].includes(requested)) {
            setStatus(requested as StatusFilter);
            setDueFrom('');
            setDueTo('');
            setPage(1);
        }
        setSearchParams({}, { replace: true });
    }, [searchParams, setSearchParams]);

    // Busca com atraso, pra não consultar a cada tecla.
    useEffect(() => {
        const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => setPage(1), [status, search, supplierId, categoryId, eventId, dueFrom, dueTo]);

    const params: ListPayablesParams = {
        status: status === 'ALL' ? undefined : status,
        search: search || undefined,
        supplierId: supplierId || undefined,
        categoryId: categoryId || undefined,
        eventId: eventId || undefined,
        dueFrom: dueFrom || undefined,
        dueTo: dueTo || undefined,
        page,
        limit: PAGE_SIZE,
    };

    const { data, isLoading, isFetching } = useQuery({ queryKey: ['payables', 'list', params], queryFn: () => payablesApi.list(params), placeholderData: (previous) => previous });
    const { data: summary } = useQuery({ queryKey: ['payables', 'summary'], queryFn: () => payablesApi.summary(), refetchInterval: 120_000 });
    const { data: suppliers = [] } = useQuery({ queryKey: ['payables', 'suppliers', 'active'], queryFn: () => payablesApi.suppliers.list() });
    const { data: categories = [] } = useQuery({ queryKey: ['payables', 'categories'], queryFn: () => payablesApi.categories.list() });
    const { data: costCenters = [] } = useQuery({ queryKey: ['payables', 'cost-centers'], queryFn: () => payablesApi.costCenters(), staleTime: 60_000 });

    const items = data?.items ?? [];
    const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
    const payingItem = items.find((item) => item.id === payingId) ?? null;

    const today = todayInput();
    const clearDates = () => { setDueFrom(''); setDueTo(''); };
    const applyOverdue = () => { setStatus('OVERDUE'); clearDates(); };
    const applyToday = () => { setStatus('OPEN'); setDueFrom(today); setDueTo(today); };
    const applyNext7 = () => { setStatus('OPEN'); setDueFrom(addDaysInput(today, 1)); setDueTo(addDaysInput(today, 7)); };
    const applyPaid = () => { setStatus('PAID'); clearDates(); };

    const filtered = !!(search || supplierId || categoryId || eventId || dueFrom || dueTo);

    return (
        <PageLayout
            title="Contas a pagar"
            subtitle="Despesas da academia: vencimentos, pagamentos e fornecedores"
            icon={<Wallet size={16} />}
            actions={
                <>
                    <Button $variant="secondary" onClick={() => setSuppliersOpen(true)}><Building2 size={16} /> Fornecedores</Button>
                    <Button $variant="secondary" onClick={() => setCategoriesOpen(true)}><Tags size={16} /> Categorias</Button>
                    <Button $variant="secondary" aria-label="Avisos de vencimento" title="Avisos de vencimento" onClick={() => setAlertsOpen(true)}><Bell size={16} /></Button>
                    <Button onClick={() => setCreating(true)}><Plus size={16} /> Nova conta</Button>
                </>
            }
        >
            <Cards>
                <StatCard type="button" $tone="danger" $active={status === 'OVERDUE'} onClick={applyOverdue}>
                    <span>Vencidas</span>
                    <strong>{formatMoney(summary?.overdue.remaining ?? 0)}</strong>
                    <small>{summary?.overdue.count ?? 0} conta{summary?.overdue.count === 1 ? '' : 's'}</small>
                </StatCard>
                <StatCard type="button" $tone="warning" $active={status === 'OPEN' && dueFrom === today && dueTo === today} onClick={applyToday}>
                    <span>Vencem hoje</span>
                    <strong>{formatMoney(summary?.dueToday.remaining ?? 0)}</strong>
                    <small>{summary?.dueToday.count ?? 0} conta{summary?.dueToday.count === 1 ? '' : 's'}</small>
                </StatCard>
                <StatCard type="button" $tone="info" $active={status === 'OPEN' && dueFrom === addDaysInput(today, 1)} onClick={applyNext7}>
                    <span>Próximos 7 dias</span>
                    <strong>{formatMoney(summary?.next7Days.remaining ?? 0)}</strong>
                    <small>{summary?.next7Days.count ?? 0} conta{summary?.next7Days.count === 1 ? '' : 's'}</small>
                </StatCard>
                <StatCard type="button" $tone="success" $active={status === 'PAID'} onClick={applyPaid}>
                    <span>Pago neste mês</span>
                    <strong>{formatMoney(summary?.paidThisMonth.amount ?? 0)}</strong>
                    <small>{summary?.paidThisMonth.count ?? 0} pagamento{summary?.paidThisMonth.count === 1 ? '' : 's'}</small>
                </StatCard>
            </Cards>

            <Filters>
                <Segmented<StatusFilter>
                    ariaLabel="Situação das contas"
                    value={status}
                    onChange={setStatus}
                    options={[
                        { value: 'OPEN', label: 'Em aberto' },
                        { value: 'OVERDUE', label: 'Vencidas' },
                        { value: 'PAID', label: 'Pagas' },
                        { value: 'CANCELLED', label: 'Canceladas' },
                        { value: 'ALL', label: 'Todas' },
                    ]}
                />
            </Filters>
            <Filters>
                <Field style={{ flex: '1 1 240px', maxWidth: 360, minWidth: 0 }}>
                    <Input type="search" aria-label="Buscar conta" placeholder="Buscar por descrição, documento ou fornecedor" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
                </Field>
                <Field style={{ flex: '1 1 160px', maxWidth: 220, minWidth: 0 }}>
                    <Select aria-label="Filtrar por fornecedor" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                        <option value="">Todos os fornecedores</option>
                        {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                    </Select>
                </Field>
                <Field style={{ flex: '1 1 160px', maxWidth: 220, minWidth: 0 }}>
                    <Select aria-label="Filtrar por categoria" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                        <option value="">Todas as categorias</option>
                        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </Select>
                </Field>
                <Field style={{ flex: '1 1 160px', maxWidth: 240, minWidth: 0 }}>
                    <Select aria-label="Filtrar por turma ou evento" value={eventId} onChange={(e) => setEventId(e.target.value)}>
                        <option value="">Todas as turmas e eventos</option>
                        {costCenters.map((center) => <option key={center.id} value={center.id}>{EVENT_KIND_LABEL[center.kind]} · {center.title}</option>)}
                    </Select>
                </Field>
                <Field style={{ flexDirection: 'row', alignItems: 'center', gap: '0.4rem' }}>
                    <Input type="date" aria-label="Vencimento a partir de" value={dueFrom} onChange={(e) => setDueFrom(e.target.value)} />
                    <span style={{ color: '#6c757d', fontSize: '0.8rem' }}>até</span>
                    <Input type="date" aria-label="Vencimento até" value={dueTo} onChange={(e) => setDueTo(e.target.value)} />
                </Field>
                {filtered && (
                    <Button
                        $variant="ghost"
                        onClick={() => { setSearchInput(''); setSupplierId(''); setCategoryId(''); setEventId(''); clearDates(); }}
                    >
                        Limpar filtros
                    </Button>
                )}
            </Filters>

            <TableWrapper>
                <Table>
                    <Thead>
                        <tr>
                            <Th>Vencimento</Th>
                            <Th>Descrição</Th>
                            <Th>Valor</Th>
                            <Th>Em aberto</Th>
                            <Th>Situação</Th>
                            <Th></Th>
                        </tr>
                    </Thead>
                    <tbody>
                        {items.map((item) => (
                            <Tr key={item.id} onClick={() => setDetailId(item.id)} style={{ cursor: 'pointer' }}>
                                <Td>{formatDay(item.dueDate)}</Td>
                                <Td>
                                    <RowTitle>
                                        {item.description}
                                        {item.groupId && ` (${item.groupIndex}/${item.groupCount})`}
                                        <small>
                                            {[item.supplier?.name, item.category?.name, item.event ? `${EVENT_KIND_LABEL[item.event.kind]}: ${item.event.title}` : null].filter(Boolean).join(' · ') || 'Sem fornecedor'}
                                        </small>
                                    </RowTitle>
                                </Td>
                                <Td>{formatMoney(item.amount)}</Td>
                                <Td>{item.status === 'CANCELLED' ? '—' : formatMoney(item.remaining)}</Td>
                                <Td><Badge $tone={STATUS_TONE[item.displayStatus]} style={{ whiteSpace: 'nowrap' }}>{STATUS_LABEL[item.displayStatus]}</Badge></Td>
                                <Td onClick={(e) => e.stopPropagation()}>
                                    {item.status === 'OPEN' && (
                                        <Button $variant="secondary" onClick={() => setPayingId(item.id)}><Wallet size={14} /> Pagar</Button>
                                    )}
                                </Td>
                            </Tr>
                        ))}
                    </tbody>
                </Table>
                {!isLoading && items.length === 0 && (
                    <EmptyState>
                        {filtered || status !== 'ALL' ? 'Nenhuma conta encontrada com esses filtros.' : 'Nenhuma conta lançada ainda. Clique em "Nova conta" para começar.'}
                    </EmptyState>
                )}
            </TableWrapper>

            {data && data.total > 0 && (
                <>
                    <TotalsBar>
                        <span>{data.totals.count} conta{data.totals.count === 1 ? '' : 's'}</span>
                        <span>Total: <strong>{formatMoney(data.totals.amount)}</strong></span>
                        {status !== 'CANCELLED' && <span>Pago: <strong>{formatMoney(data.totals.paid)}</strong></span>}
                        {status !== 'CANCELLED' && <span>Em aberto: <strong>{formatMoney(data.totals.remaining)}</strong></span>}
                    </TotalsBar>
                    {totalPages > 1 && (
                        <Pager>
                            <Button $variant="secondary" aria-label="Página anterior" disabled={page <= 1 || isFetching} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={14} /></Button>
                            <span>Página {page} de {totalPages}</span>
                            <Button $variant="secondary" aria-label="Próxima página" disabled={page >= totalPages || isFetching} onClick={() => setPage((p) => p + 1)}><ChevronRight size={14} /></Button>
                        </Pager>
                    )}
                </>
            )}

            {creating && <PayableFormModal onClose={() => setCreating(false)} onSaved={(id) => setDetailId(id)} />}
            {detailId && <PayableDetailModal payableId={detailId} onClose={() => setDetailId(null)} />}
            {payingItem && (
                <PaymentModal
                    payable={{ id: payingItem.id, description: payingItem.description, remaining: payingItem.remaining, supplierName: payingItem.supplier?.name }}
                    onClose={() => setPayingId(null)}
                />
            )}
            <SuppliersModal open={suppliersOpen} onOpenChange={setSuppliersOpen} />
            <CategoriesModal open={categoriesOpen} onOpenChange={setCategoriesOpen} />
            <AlertSettingsModal open={alertsOpen} onOpenChange={setAlertsOpen} />
        </PageLayout>
    );
}
