// Detalhe de uma conta: dados, linha digitável (copiar com um clique), anexos, histórico de baixas
// (com estorno) e as ações — pagar, editar, cancelar/reabrir.

import { useRef, useState } from 'react';
import styled from 'styled-components';
import { Ban, Copy, FileText, Paperclip, Pencil, RotateCcw, Trash2, Undo2, Wallet } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Label, Textarea, Form, FormActions, CheckboxField, HelpText } from '@/components/ui/FormField';
import { Table, TableWrapper, Thead, Tr, Th, Td, Badge } from '@/components/ui/Table';
import { payablesApi, type PayableDetail } from '@/services/payables';
import { mediaApi } from '@/services/media';
import { toast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';
import { formatInTimeZone } from 'date-fns-tz';
import { APP_TIME_ZONE } from '@/utils/datetime';
import { EVENT_KIND_LABEL, METHOD_LABEL, STATUS_LABEL, STATUS_TONE, copyToClipboard, documentMask, formatCompetence, formatDay, formatMoney } from './format';
import { PaymentModal } from './PaymentModal';
import { PayableFormModal } from './PayableFormModal';

const Grid = styled.dl`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem 1.25rem;
    margin: 0 0 1rem;

    @media (max-width: 560px) {
        grid-template-columns: 1fr;
    }

    dt {
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: ${({ theme }) => theme.colors.textMuted};
        margin: 0;
    }
    dd {
        margin: 0.1rem 0 0;
        font-size: 0.875rem;
        color: ${({ theme }) => theme.colors.textDark};
        word-break: break-word;
    }
`;

const Section = styled.h3`
    font-size: 0.8125rem;
    font-weight: 700;
    margin: 1.25rem 0 0.5rem;
    color: ${({ theme }) => theme.colors.textDark};
`;

const Code = styled.code`
    font-size: 0.8rem;
    background: ${({ theme }) => theme.colors.lightGray};
    padding: 0.2rem 0.4rem;
    border-radius: 6px;
    word-break: break-all;
`;

const ActionBar = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-bottom: 1rem;
`;

const FileRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0;
    border-bottom: 1px solid ${({ theme }) => theme.colors.borderLight};
    font-size: 0.8125rem;

    a {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: ${({ theme }) => theme.colors.primary};
    }
`;

function formatDateTime(iso: string) {
    return formatInTimeZone(new Date(iso), APP_TIME_ZONE, 'dd/MM/yyyy HH:mm');
}

function CancelModal({ payable, onClose }: { payable: PayableDetail; onClose: () => void }) {
    const queryClient = useQueryClient();
    const [reason, setReason] = useState('');
    const [following, setFollowing] = useState(false);
    const inGroup = !!payable.groupId;

    const mutation = useMutation({
        mutationFn: () => payablesApi.cancel(payable.id, { reason: reason.trim() || undefined, scope: following ? 'FOLLOWING' : 'ONE' }),
        onSuccess: ({ cancelled }) => {
            toast.success(cancelled > 1 ? `${cancelled} contas canceladas.` : 'Conta cancelada.');
            queryClient.invalidateQueries({ queryKey: ['payables'] });
            onClose();
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível cancelar a conta.')),
    });

    return (
        <Modal open onOpenChange={(open) => !open && onClose()} title="Cancelar conta" width="460px">
            <Form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}>
                <HelpText>
                    <strong>{payable.description}</strong> ({formatMoney(payable.amount)}) deixa de contar como dívida, mas continua no histórico e pode ser reaberta.
                </HelpText>
                <Field>
                    <Label htmlFor="cancel-reason">Motivo (opcional)</Label>
                    <Textarea id="cancel-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
                {inGroup && (
                    <CheckboxField style={{ fontWeight: 500 }}>
                        <input type="checkbox" checked={following} onChange={(e) => setFollowing(e.target.checked)} />
                        Cancelar também as próximas em aberto ({payable.groupIndex}/{payable.groupCount} em diante)
                    </CheckboxField>
                )}
                <FormActions>
                    <Button type="button" $variant="secondary" onClick={onClose}>Voltar</Button>
                    <Button type="submit" $variant="danger" disabled={mutation.isPending}>{mutation.isPending ? 'Cancelando…' : 'Cancelar conta'}</Button>
                </FormActions>
            </Form>
        </Modal>
    );
}

interface Props {
    payableId: string;
    onClose: () => void;
}

export function PayableDetailModal({ payableId, onClose }: Props) {
    const queryClient = useQueryClient();
    const fileInput = useRef<HTMLInputElement>(null);
    const [paying, setPaying] = useState(false);
    const [editing, setEditing] = useState(false);
    const [cancelling, setCancelling] = useState(false);

    const { data: payable, isLoading } = useQuery({ queryKey: ['payables', 'detail', payableId], queryFn: () => payablesApi.get(payableId) });

    const refresh = () => queryClient.invalidateQueries({ queryKey: ['payables'] });
    const onError = (fallback: string) => (error: unknown) => toast.error(apiErrorMessage(error, fallback));

    const reopenMutation = useMutation({
        mutationFn: () => payablesApi.reopen(payableId),
        onSuccess: () => { toast.success('Conta reaberta.'); refresh(); },
        onError: onError('Não foi possível reabrir a conta.'),
    });
    const reverseMutation = useMutation({
        mutationFn: ({ paymentId, reason }: { paymentId: string; reason?: string }) => payablesApi.reversePayment(payableId, paymentId, reason),
        onSuccess: () => { toast.success('Pagamento estornado.'); refresh(); },
        onError: onError('Não foi possível estornar o pagamento.'),
    });
    const uploadMutation = useMutation({
        mutationFn: async (file: File) => {
            const { storageKey, fileUrl } = await mediaApi.upload(file, 'payable-files');
            return payablesApi.addFile(payableId, { name: file.name, storageKey, url: fileUrl, mimeType: file.type || undefined });
        },
        onSuccess: () => { toast.success('Anexo adicionado.'); refresh(); },
        onError: onError('Não foi possível enviar o anexo.'),
    });
    const removeFileMutation = useMutation({
        mutationFn: (fileId: string) => payablesApi.removeFile(payableId, fileId),
        onSuccess: () => { toast.success('Anexo removido.'); refresh(); },
        onError: onError('Não foi possível remover o anexo.'),
    });

    const copyValue = async (text: string, what: string) => {
        const ok = await copyToClipboard(text);
        if (ok) toast.success(`${what} copiado.`);
        else toast.error('Não foi possível copiar. Selecione o texto e copie manualmente.');
    };
    const isOpen = payable?.status === 'OPEN';

    return (
        <>
            <Modal open onOpenChange={(next) => !next && onClose()} title="Conta a pagar" width="760px">
                {isLoading && <HelpText>Carregando…</HelpText>}
                {payable && (
                    <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{payable.description}</h2>
                            <Badge $tone={STATUS_TONE[payable.displayStatus]}>{STATUS_LABEL[payable.displayStatus]}</Badge>
                            {payable.groupId && (
                                <Badge $tone="neutral">
                                    {payable.groupKind === 'INSTALLMENT' ? 'Parcela' : 'Mensal'} {payable.groupIndex}/{payable.groupCount}
                                </Badge>
                            )}
                        </div>

                        <ActionBar>
                            {isOpen && <Button onClick={() => setPaying(true)}><Wallet size={14} /> Registrar pagamento</Button>}
                            {payable.status !== 'CANCELLED' && <Button $variant="secondary" onClick={() => setEditing(true)}><Pencil size={14} /> Editar</Button>}
                            {payable.status === 'OPEN' && payable.paidAmount === 0 && <Button $variant="danger" onClick={() => setCancelling(true)}><Ban size={14} /> Cancelar conta</Button>}
                            {payable.status === 'CANCELLED' && (
                                <Button $variant="secondary" disabled={reopenMutation.isPending} onClick={() => reopenMutation.mutate()}><RotateCcw size={14} /> Reabrir conta</Button>
                            )}
                        </ActionBar>

                        <Grid>
                            <div><dt>Valor</dt><dd>{formatMoney(payable.amount)}</dd></div>
                            <div><dt>Em aberto</dt><dd>{formatMoney(payable.remaining)}{payable.paidAmount > 0 && ` · já pago ${formatMoney(payable.paidAmount)}`}</dd></div>
                            <div><dt>Vencimento</dt><dd>{formatDay(payable.dueDate)}</dd></div>
                            <div><dt>Emissão / competência</dt><dd>{formatDay(payable.issueDate)} · {formatCompetence(payable.competence)}</dd></div>
                            <div>
                                <dt>Fornecedor</dt>
                                <dd>
                                    {payable.supplier?.name ?? '—'}
                                    {payable.supplier?.document && <div style={{ fontSize: '0.75rem', color: '#6c757d' }}>{documentMask(payable.supplier.document)}</div>}
                                </dd>
                            </div>
                            <div><dt>Categoria</dt><dd>{payable.category?.name ?? '—'}</dd></div>
                            <div><dt>Turma / evento</dt><dd>{payable.event ? `${EVENT_KIND_LABEL[payable.event.kind]} · ${payable.event.title}` : 'Despesa geral'}</dd></div>
                            <div><dt>Nº do documento</dt><dd>{payable.documentNumber ?? '—'}</dd></div>
                        </Grid>

                        {payable.barcode && (
                            <>
                                <Section>Linha digitável do boleto</Section>
                                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                    <Code>{payable.barcode}</Code>
                                    <Button $variant="secondary" onClick={() => copyValue(payable.barcode!, 'Linha digitável')}><Copy size={14} /> Copiar</Button>
                                </div>
                            </>
                        )}

                        {payable.supplier?.paymentInfo && (
                            <>
                                <Section>Dados para pagamento do fornecedor</Section>
                                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                                    <div style={{ flex: 1, minWidth: 200, whiteSpace: 'pre-wrap', fontSize: '0.85rem' }}>{payable.supplier.paymentInfo}</div>
                                    <Button $variant="secondary" onClick={() => copyValue(payable.supplier!.paymentInfo!, 'Dados de pagamento')}><Copy size={14} /> Copiar</Button>
                                </div>
                            </>
                        )}

                        {payable.notes && (
                            <>
                                <Section>Observações</Section>
                                <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.85rem' }}>{payable.notes}</div>
                            </>
                        )}

                        {payable.status === 'CANCELLED' && (
                            <HelpText style={{ display: 'block', marginTop: '0.75rem' }}>
                                Cancelada{payable.cancelledAt ? ` em ${formatDateTime(payable.cancelledAt)}` : ''}{payable.cancelReason ? ` — ${payable.cancelReason}` : ''}.
                            </HelpText>
                        )}

                        <Section>Anexos</Section>
                        {payable.files.map((file) => (
                            <FileRow key={file.id}>
                                <FileText size={14} />
                                <a href={file.url} target="_blank" rel="noreferrer">{file.name}</a>
                                <Button $variant="ghost" aria-label={`Remover ${file.name}`} disabled={removeFileMutation.isPending} onClick={() => { if (window.confirm(`Remover o anexo "${file.name}"?`)) removeFileMutation.mutate(file.id); }}>
                                    <Trash2 size={14} />
                                </Button>
                            </FileRow>
                        ))}
                        {payable.files.length === 0 && <HelpText>Nenhum anexo.</HelpText>}
                        <div style={{ marginTop: '0.5rem' }}>
                            <input
                                ref={fileInput}
                                type="file"
                                accept="application/pdf,image/*"
                                hidden
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) uploadMutation.mutate(file);
                                    e.target.value = '';
                                }}
                            />
                            <Button $variant="secondary" disabled={uploadMutation.isPending} onClick={() => fileInput.current?.click()}>
                                <Paperclip size={14} /> {uploadMutation.isPending ? 'Enviando…' : 'Anexar boleto ou nota'}
                            </Button>
                        </div>

                        <Section>Pagamentos</Section>
                        {payable.payments.length === 0 ? (
                            <HelpText>Nenhum pagamento registrado.</HelpText>
                        ) : (
                            <TableWrapper>
                                <Table>
                                    <Thead>
                                        <tr>
                                            <Th>Data</Th>
                                            <Th>Valor</Th>
                                            <Th>Juros / desconto</Th>
                                            <Th>Forma</Th>
                                            <Th>Por</Th>
                                            <Th></Th>
                                        </tr>
                                    </Thead>
                                    <tbody>
                                        {payable.payments.map((payment) => (
                                            <Tr key={payment.id} style={payment.reversedAt ? { opacity: 0.6 } : undefined}>
                                                <Td>{formatDay(payment.paidAt)}</Td>
                                                <Td>
                                                    <span style={payment.reversedAt ? { textDecoration: 'line-through' } : undefined}>{formatMoney(payment.amount)}</span>
                                                    {payment.totalPaid !== payment.amount && <div style={{ fontSize: '0.7rem', color: '#6c757d' }}>saiu {formatMoney(payment.totalPaid)}</div>}
                                                </Td>
                                                <Td>
                                                    {payment.interest > 0 && <div>+ {formatMoney(payment.interest)}</div>}
                                                    {payment.discount > 0 && <div>− {formatMoney(payment.discount)}</div>}
                                                    {payment.interest === 0 && payment.discount === 0 && '—'}
                                                </Td>
                                                <Td>
                                                    {METHOD_LABEL[payment.method]}
                                                    {payment.proofUrl && (
                                                        <div><a href={payment.proofUrl} target="_blank" rel="noreferrer" style={{ fontSize: '0.75rem' }}>comprovante</a></div>
                                                    )}
                                                </Td>
                                                <Td>
                                                    {payment.createdByName ?? '—'}
                                                    {payment.reversedAt && (
                                                        <div style={{ fontSize: '0.7rem', color: '#e03131' }}>
                                                            Estornado em {formatDateTime(payment.reversedAt)}{payment.reversedByName ? ` por ${payment.reversedByName}` : ''}
                                                            {payment.reverseReason ? ` — ${payment.reverseReason}` : ''}
                                                        </div>
                                                    )}
                                                </Td>
                                                <Td>
                                                    {!payment.reversedAt && (
                                                        <Button
                                                            $variant="ghost"
                                                            disabled={reverseMutation.isPending}
                                                            title="Estornar este pagamento"
                                                            onClick={() => {
                                                                if (!window.confirm(`Estornar o pagamento de ${formatMoney(payment.amount)}? O valor volta a ficar em aberto.`)) return;
                                                                const reason = window.prompt('Motivo do estorno (opcional):') ?? undefined;
                                                                reverseMutation.mutate({ paymentId: payment.id, reason: reason?.trim() || undefined });
                                                            }}
                                                        >
                                                            <Undo2 size={14} /> Estornar
                                                        </Button>
                                                    )}
                                                </Td>
                                            </Tr>
                                        ))}
                                    </tbody>
                                </Table>
                            </TableWrapper>
                        )}

                        <HelpText style={{ display: 'block', marginTop: '1rem' }}>
                            Lançada {payable.createdByName ? `por ${payable.createdByName} ` : ''}em {formatDateTime(payable.createdAt)}.
                        </HelpText>
                    </>
                )}
            </Modal>

            {paying && payable && (
                <PaymentModal
                    payable={{ id: payable.id, description: payable.description, remaining: payable.remaining, supplierName: payable.supplier?.name }}
                    onClose={() => setPaying(false)}
                />
            )}
            {editing && payable && <PayableFormModal payable={payable} onClose={() => setEditing(false)} />}
            {cancelling && payable && <CancelModal payable={payable} onClose={() => setCancelling(false)} />}
        </>
    );
}
