// Baixa (pagamento) de uma conta, total ou parcial. O valor já vem com o saldo em aberto; juros/multa
// e desconto entram à parte, e o total que saiu do caixa é mostrado antes de confirmar.

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Label, Input, Select, Textarea, Form, FormActions, FieldRow, ErrorText, HelpText } from '@/components/ui/FormField';
import { payablesApi, type PaymentMethod } from '@/services/payables';
import { mediaApi } from '@/services/media';
import { toast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';
import { METHOD_LABEL, formatMoney, parseAmount, todayInput } from './format';

interface Props {
    payable: { id: string; description: string; remaining: number; supplierName?: string | null };
    onClose: () => void;
}

interface FormData {
    amount: string;
    interest: string;
    discount: string;
    paidAt: string;
    method: PaymentMethod;
    notes: string;
}

export function PaymentModal({ payable, onClose }: Props) {
    const queryClient = useQueryClient();
    const [file, setFile] = useState<File | null>(null);
    const { register, handleSubmit, watch, formState: { errors } } = useForm<FormData>({
        defaultValues: { amount: payable.remaining.toFixed(2), interest: '', discount: '', paidAt: todayInput(), method: 'PIX', notes: '' },
    });

    const amount = parseAmount(watch('amount')) ?? 0;
    const interest = parseAmount(watch('interest')) ?? 0;
    const discount = parseAmount(watch('discount')) ?? 0;
    const cashOut = Math.round((amount + interest - discount) * 100) / 100;

    const mutation = useMutation({
        mutationFn: async (data: FormData) => {
            let proof: { proofKey: string; proofUrl: string; proofName: string } | undefined;
            if (file) {
                const { storageKey, fileUrl } = await mediaApi.upload(file, 'payable-files');
                proof = { proofKey: storageKey, proofUrl: fileUrl, proofName: file.name };
            }
            return payablesApi.addPayment(payable.id, {
                amount: parseAmount(data.amount) ?? 0,
                interest: parseAmount(data.interest),
                discount: parseAmount(data.discount),
                paidAt: data.paidAt,
                method: data.method,
                notes: data.notes.trim() || undefined,
                ...proof,
            });
        },
        onSuccess: (updated) => {
            toast.success(updated.status === 'PAID' ? 'Conta paga.' : 'Pagamento parcial registrado.');
            queryClient.invalidateQueries({ queryKey: ['payables'] });
            onClose();
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível registrar o pagamento.')),
    });

    return (
        <Modal open onOpenChange={(open) => !open && onClose()} title="Registrar pagamento" width="520px">
            <HelpText style={{ display: 'block', marginBottom: '0.75rem' }}>
                <strong>{payable.description}</strong>
                {payable.supplierName ? ` — ${payable.supplierName}` : ''} · em aberto: <strong>{formatMoney(payable.remaining)}</strong>
            </HelpText>
            <Form onSubmit={handleSubmit((data) => mutation.mutate(data))}>
                <FieldRow>
                    <Field>
                        <Label htmlFor="pay-amount">Valor pago do título (R$)</Label>
                        <Input
                            id="pay-amount"
                            type="number"
                            step="0.01"
                            min="0.01"
                            max={payable.remaining}
                            {...register('amount', {
                                required: 'Informe o valor.',
                                validate: (value) => {
                                    const parsed = parseAmount(value);
                                    if (!parsed || parsed <= 0) return 'Informe um valor maior que zero.';
                                    if (parsed > payable.remaining) return 'Passa do saldo em aberto.';
                                    return true;
                                },
                            })}
                        />
                        {errors.amount && <ErrorText>{errors.amount.message}</ErrorText>}
                    </Field>
                    <Field>
                        <Label htmlFor="pay-date">Data do pagamento</Label>
                        <Input id="pay-date" type="date" {...register('paidAt', { required: 'Informe a data.' })} />
                        {errors.paidAt && <ErrorText>{errors.paidAt.message}</ErrorText>}
                    </Field>
                </FieldRow>
                <FieldRow>
                    <Field>
                        <Label htmlFor="pay-interest">Juros / multa (R$)</Label>
                        <Input id="pay-interest" type="number" step="0.01" min="0" placeholder="0,00" {...register('interest')} />
                    </Field>
                    <Field>
                        <Label htmlFor="pay-discount">Desconto (R$)</Label>
                        <Input id="pay-discount" type="number" step="0.01" min="0" placeholder="0,00" {...register('discount')} />
                    </Field>
                </FieldRow>
                <HelpText>
                    Total que sai do caixa: <strong>{formatMoney(cashOut)}</strong>
                    {amount < payable.remaining && amount > 0 ? ` · restará ${formatMoney(payable.remaining - amount)} em aberto` : ''}
                </HelpText>
                <Field>
                    <Label htmlFor="pay-method">Forma de pagamento</Label>
                    <Select id="pay-method" {...register('method')}>
                        {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((method) => (
                            <option key={method} value={method}>{METHOD_LABEL[method]}</option>
                        ))}
                    </Select>
                </Field>
                <Field>
                    <Label htmlFor="pay-proof">Comprovante (opcional)</Label>
                    <Input id="pay-proof" type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </Field>
                <Field>
                    <Label htmlFor="pay-notes">Observações</Label>
                    <Textarea id="pay-notes" rows={2} maxLength={1000} {...register('notes')} />
                </Field>
                <FormActions>
                    <Button type="button" $variant="secondary" onClick={onClose}>Cancelar</Button>
                    <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Salvando…' : 'Confirmar pagamento'}</Button>
                </FormActions>
            </Form>
        </Modal>
    );
}
