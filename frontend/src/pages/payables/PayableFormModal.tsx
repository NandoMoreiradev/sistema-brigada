// Lançamento/edição de conta a pagar. Ao criar, dá pra repetir: parcelado (o valor é o total, dividido
// em N) ou mensal fixo (o valor é o de cada mês). Ao editar uma conta de grupo, escolhe-se se a
// mudança vale só pra ela ou também pras próximas em aberto.

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Label, Input, Select, Textarea, Form, FormActions, FieldRow, ErrorText, HelpText } from '@/components/ui/FormField';
import { payablesApi, type EditScope, type PayableDetail, type PayableGroupKind } from '@/services/payables';
import { mediaApi } from '@/services/media';
import { toast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';
import { EVENT_KIND_LABEL, formatMoney, parseAmount, todayInput } from './format';

interface Props {
    /** Sem `payable` = nova conta. */
    payable?: PayableDetail | null;
    onClose: () => void;
    onSaved?: (id: string) => void;
}

interface FormData {
    description: string;
    amount: string;
    dueDate: string;
    issueDate: string;
    competence: string;
    supplierId: string;
    categoryId: string;
    eventId: string;
    documentNumber: string;
    barcode: string;
    notes: string;
    repeatKind: 'NONE' | PayableGroupKind;
    repeatCount: string;
    scope: EditScope;
}

export function PayableFormModal({ payable, onClose, onSaved }: Props) {
    const queryClient = useQueryClient();
    const editing = !!payable;
    const isPaid = payable?.status === 'PAID';
    const inGroup = !!payable?.groupId;
    const [file, setFile] = useState<File | null>(null);

    const { data: suppliers = [] } = useQuery({ queryKey: ['payables', 'suppliers', 'active'], queryFn: () => payablesApi.suppliers.list() });
    const { data: categories = [] } = useQuery({ queryKey: ['payables', 'categories'], queryFn: () => payablesApi.categories.list() });
    const { data: costCenters = [] } = useQuery({ queryKey: ['payables', 'cost-centers'], queryFn: () => payablesApi.costCenters(), staleTime: 60_000 });

    const { register, handleSubmit, watch, formState: { errors } } = useForm<FormData>({
        defaultValues: {
            description: payable?.description ?? '',
            amount: payable ? payable.amount.toFixed(2) : '',
            dueDate: payable?.dueDate ?? todayInput(),
            issueDate: payable?.issueDate ?? '',
            competence: payable?.competence ?? '',
            supplierId: payable?.supplier?.id ?? '',
            categoryId: payable?.category?.id ?? '',
            eventId: payable?.event?.id ?? '',
            documentNumber: payable?.documentNumber ?? '',
            barcode: payable?.barcode ?? '',
            notes: payable?.notes ?? '',
            repeatKind: 'NONE',
            repeatCount: '12',
            scope: 'ONE',
        },
    });

    const repeatKind = watch('repeatKind');
    const repeatCount = parseInt(watch('repeatCount'), 10) || 0;
    const amount = parseAmount(watch('amount')) ?? 0;
    const scope = watch('scope');

    // Fornecedor/categoria/centro de custo atuais podem não estar nas listas (inativo, evento antigo).
    const supplierOptions = payable?.supplier && !suppliers.some((s) => s.id === payable.supplier!.id) ? [...suppliers, { ...payable.supplier, active: false }] : suppliers;
    const costCenterOptions = payable?.event && !costCenters.some((c) => c.id === payable.event!.id)
        ? [...costCenters, { id: payable.event.id, title: payable.event.title, kind: payable.event.kind, startDate: '' }]
        : costCenters;

    const mutation = useMutation({
        mutationFn: async (data: FormData) => {
            const common = {
                description: data.description.trim(),
                amount: parseAmount(data.amount) ?? 0,
                dueDate: data.dueDate,
            };
            if (payable) {
                const updated = await payablesApi.update(payable.id, {
                    description: common.description,
                    ...(isPaid ? {} : { amount: common.amount, dueDate: common.dueDate }),
                    issueDate: data.issueDate || null,
                    competence: data.competence || null,
                    supplierId: data.supplierId || null,
                    categoryId: data.categoryId || null,
                    eventId: data.eventId || null,
                    documentNumber: data.documentNumber.trim() || null,
                    barcode: data.barcode.trim() || null,
                    notes: data.notes.trim() || null,
                    scope: inGroup ? data.scope : undefined,
                });
                return updated.id;
            }

            const created = await payablesApi.create({
                ...common,
                issueDate: data.issueDate || undefined,
                competence: data.competence || undefined,
                supplierId: data.supplierId || undefined,
                categoryId: data.categoryId || undefined,
                eventId: data.eventId || undefined,
                documentNumber: data.documentNumber.trim() || undefined,
                barcode: data.barcode.trim() || undefined,
                notes: data.notes.trim() || undefined,
                repeat: data.repeatKind === 'NONE' ? undefined : { kind: data.repeatKind, count: parseInt(data.repeatCount, 10) },
            });
            // Anexo só quando é uma conta única: cada parcela tem o seu boleto.
            if (file && created.length === 1) {
                try {
                    const { storageKey, fileUrl } = await mediaApi.upload(file, 'payable-files');
                    await payablesApi.addFile(created[0].id, { name: file.name, storageKey, url: fileUrl, mimeType: file.type || undefined });
                } catch (error) {
                    toast.warning(apiErrorMessage(error, 'A conta foi lançada, mas o anexo não pôde ser enviado. Anexe-o pela conta.'));
                }
            }
            return created[0].id;
        },
        onSuccess: (id) => {
            toast.success(editing ? 'Conta atualizada.' : repeatKind === 'NONE' ? 'Conta lançada.' : `${repeatCount} contas lançadas.`);
            queryClient.invalidateQueries({ queryKey: ['payables'] });
            onSaved?.(id);
            onClose();
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível salvar a conta.')),
    });

    const perInstallment = repeatKind === 'INSTALLMENT' && repeatCount >= 2 && amount > 0 ? amount / repeatCount : null;

    return (
        <Modal open onOpenChange={(open) => !open && onClose()} title={editing ? 'Editar conta' : 'Nova conta a pagar'} width="680px">
            <Form onSubmit={handleSubmit((data) => mutation.mutate(data))}>
                <Field>
                    <Label htmlFor="pf-desc">Descrição</Label>
                    <Input id="pf-desc" maxLength={200} autoFocus placeholder="ex: Aluguel do galpão" {...register('description', { required: 'Informe a descrição.', validate: (v) => !!v.trim() || 'Informe a descrição.' })} />
                    {errors.description && <ErrorText>{errors.description.message}</ErrorText>}
                </Field>

                <FieldRow>
                    <Field>
                        <Label htmlFor="pf-supplier">Fornecedor</Label>
                        <Select id="pf-supplier" {...register('supplierId')}>
                            <option value="">Sem fornecedor</option>
                            {supplierOptions.map((supplier) => (
                                <option key={supplier.id} value={supplier.id}>{supplier.name}{supplier.active ? '' : ' (inativo)'}</option>
                            ))}
                        </Select>
                    </Field>
                    <Field>
                        <Label htmlFor="pf-category">Categoria</Label>
                        <Select id="pf-category" {...register('categoryId')}>
                            <option value="">Sem categoria</option>
                            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                        </Select>
                    </Field>
                </FieldRow>

                <Field>
                    <Label htmlFor="pf-event">Turma ou evento (centro de custo)</Label>
                    <Select id="pf-event" {...register('eventId')}>
                        <option value="">Despesa geral da academia</option>
                        {costCenterOptions.map((center) => (
                            <option key={center.id} value={center.id}>{EVENT_KIND_LABEL[center.kind]} · {center.title}</option>
                        ))}
                    </Select>
                </Field>

                <FieldRow>
                    <Field>
                        <Label htmlFor="pf-amount">
                            {repeatKind === 'INSTALLMENT' ? 'Valor total (R$)' : repeatKind === 'RECURRING' ? 'Valor de cada mês (R$)' : 'Valor (R$)'}
                        </Label>
                        <Input
                            id="pf-amount"
                            type="number"
                            step="0.01"
                            min="0.01"
                            disabled={isPaid}
                            {...register('amount', {
                                required: 'Informe o valor.',
                                validate: (value) => {
                                    const parsed = parseAmount(value);
                                    if (!parsed || parsed <= 0) return 'Informe um valor maior que zero.';
                                    if (payable && parsed < payable.paidAmount) return `Não pode ser menor que o já pago (${formatMoney(payable.paidAmount)}).`;
                                    return true;
                                },
                            })}
                        />
                        {errors.amount && <ErrorText>{errors.amount.message}</ErrorText>}
                    </Field>
                    <Field>
                        <Label htmlFor="pf-due">{repeatKind === 'NONE' || editing ? 'Vencimento' : 'Primeiro vencimento'}</Label>
                        <Input id="pf-due" type="date" disabled={isPaid} {...register('dueDate', { required: 'Informe o vencimento.' })} />
                        {errors.dueDate && <ErrorText>{errors.dueDate.message}</ErrorText>}
                    </Field>
                </FieldRow>
                {isPaid && <HelpText>Conta paga: para mudar o valor ou o vencimento, estorne o pagamento primeiro.</HelpText>}

                {!editing && (
                    <FieldRow>
                        <Field>
                            <Label htmlFor="pf-repeat">Repetição</Label>
                            <Select id="pf-repeat" {...register('repeatKind')}>
                                <option value="NONE">Conta única</option>
                                <option value="INSTALLMENT">Parcelada (divide o valor total)</option>
                                <option value="RECURRING">Mensal fixa (repete o valor todo mês)</option>
                            </Select>
                        </Field>
                        {repeatKind !== 'NONE' && (
                            <Field>
                                <Label htmlFor="pf-count">{repeatKind === 'INSTALLMENT' ? 'Nº de parcelas' : 'Nº de meses'}</Label>
                                <Input
                                    id="pf-count"
                                    type="number"
                                    min={2}
                                    max={60}
                                    {...register('repeatCount', {
                                        validate: (value) => (parseInt(value, 10) >= 2 && parseInt(value, 10) <= 60) || 'Entre 2 e 60.',
                                    })}
                                />
                                {errors.repeatCount && <ErrorText>{errors.repeatCount.message}</ErrorText>}
                            </Field>
                        )}
                    </FieldRow>
                )}
                {perInstallment !== null && <HelpText>{repeatCount} parcelas de cerca de {formatMoney(perInstallment)}, uma por mês.</HelpText>}
                {!editing && repeatKind === 'RECURRING' && repeatCount >= 2 && amount > 0 && (
                    <HelpText>Serão lançadas {repeatCount} contas de {formatMoney(amount)}, uma por mês, a partir do primeiro vencimento.</HelpText>
                )}

                <FieldRow>
                    <Field>
                        <Label htmlFor="pf-issue">Emissão</Label>
                        <Input id="pf-issue" type="date" {...register('issueDate')} />
                    </Field>
                    <Field>
                        <Label htmlFor="pf-comp">Competência</Label>
                        <Input id="pf-comp" type="month" {...register('competence')} />
                    </Field>
                </FieldRow>

                <FieldRow>
                    <Field>
                        <Label htmlFor="pf-doc">Nº do documento / nota fiscal</Label>
                        <Input id="pf-doc" maxLength={60} {...register('documentNumber')} />
                    </Field>
                    <Field>
                        <Label htmlFor="pf-barcode">Linha digitável do boleto</Label>
                        <Input id="pf-barcode" maxLength={100} inputMode="numeric" disabled={!editing && repeatKind !== 'NONE'} {...register('barcode')} />
                    </Field>
                </FieldRow>
                {!editing && repeatKind !== 'NONE' && <HelpText>Cada parcela tem o seu boleto: informe a linha digitável e anexe o boleto depois, na própria conta.</HelpText>}

                <Field>
                    <Label htmlFor="pf-notes">Observações</Label>
                    <Textarea id="pf-notes" rows={2} maxLength={2000} {...register('notes')} />
                </Field>

                {!editing && repeatKind === 'NONE' && (
                    <Field>
                        <Label htmlFor="pf-file">Anexo (boleto ou nota fiscal)</Label>
                        <Input id="pf-file" type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                    </Field>
                )}

                {editing && inGroup && (
                    <Field>
                        <Label htmlFor="pf-scope">
                            Esta conta é {payable.groupKind === 'INSTALLMENT' ? 'a parcela' : 'o mês'} {payable.groupIndex}/{payable.groupCount}. Aplicar a mudança em:
                        </Label>
                        <Select id="pf-scope" {...register('scope')}>
                            <option value="ONE">Só esta conta</option>
                            <option value="FOLLOWING">Esta e as próximas em aberto</option>
                        </Select>
                        {scope === 'FOLLOWING' && (
                            <HelpText>
                                Vale para descrição, fornecedor, categoria, centro de custo e observações
                                {payable.groupKind === 'RECURRING' ? ' e valor' : ''}. Vencimento, documento e boleto são sempre só desta conta.
                            </HelpText>
                        )}
                    </Field>
                )}

                <FormActions>
                    <Button type="button" $variant="secondary" onClick={onClose}>Cancelar</Button>
                    <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Salvando…' : editing ? 'Salvar' : 'Lançar conta'}</Button>
                </FormActions>
            </Form>
        </Modal>
    );
}
