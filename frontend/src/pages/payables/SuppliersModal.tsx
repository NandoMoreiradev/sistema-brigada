// Fornecedores: lista com busca, cadastro/edição e desativação. Quem já tem conta lançada não é
// excluído, só desativado (o histórico de contas mantém o nome de quem foi pago).

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Label, Input, Textarea, Form, FormActions, FieldRow, ErrorText, CheckboxField, HelpText } from '@/components/ui/FormField';
import { Table, TableWrapper, Thead, Tr, Th, Td, EmptyState, Badge } from '@/components/ui/Table';
import { payablesApi, type Supplier } from '@/services/payables';
import { toast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';
import { documentMask } from './format';

interface FormData {
    name: string;
    document: string;
    email: string;
    phone: string;
    paymentInfo: string;
    notes: string;
}

function SupplierForm({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
    const queryClient = useQueryClient();
    const { register, handleSubmit, formState: { errors } } = useForm<FormData>({
        defaultValues: {
            name: supplier?.name ?? '',
            document: documentMask(supplier?.document),
            email: supplier?.email ?? '',
            phone: supplier?.phone ?? '',
            paymentInfo: supplier?.paymentInfo ?? '',
            notes: supplier?.notes ?? '',
        },
    });

    const mutation = useMutation({
        mutationFn: (data: FormData) => {
            // Na edição, "" vira null (limpa o campo); na criação, "" vira ausente.
            const clean = (value: string) => (supplier ? value.trim() || null : value.trim() || undefined);
            const payload = {
                name: data.name.trim(),
                document: clean(data.document),
                email: clean(data.email),
                phone: clean(data.phone),
                paymentInfo: clean(data.paymentInfo),
                notes: clean(data.notes),
            };
            return supplier ? payablesApi.suppliers.update(supplier.id, payload) : payablesApi.suppliers.create(payload);
        },
        onSuccess: () => {
            toast.success(supplier ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.');
            queryClient.invalidateQueries({ queryKey: ['payables'] });
            onClose();
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível salvar o fornecedor.')),
    });

    return (
        <Modal open onOpenChange={(open) => !open && onClose()} title={supplier ? 'Editar fornecedor' : 'Novo fornecedor'} width="520px">
            <Form onSubmit={handleSubmit((data) => mutation.mutate(data))}>
                <Field>
                    <Label htmlFor="sup-name">Nome</Label>
                    <Input id="sup-name" maxLength={120} autoFocus {...register('name', { required: 'Informe o nome do fornecedor.', validate: (v) => !!v.trim() || 'Informe o nome do fornecedor.' })} />
                    {errors.name && <ErrorText>{errors.name.message}</ErrorText>}
                </Field>
                <FieldRow>
                    <Field>
                        <Label htmlFor="sup-doc">CPF / CNPJ</Label>
                        <Input id="sup-doc" maxLength={20} {...register('document')} />
                    </Field>
                    <Field>
                        <Label htmlFor="sup-phone">Telefone</Label>
                        <Input id="sup-phone" maxLength={30} {...register('phone')} />
                    </Field>
                </FieldRow>
                <Field>
                    <Label htmlFor="sup-email">E-mail</Label>
                    <Input id="sup-email" type="email" {...register('email')} />
                </Field>
                <Field>
                    <Label htmlFor="sup-pay">Dados para pagamento</Label>
                    <Textarea id="sup-pay" rows={2} maxLength={1000} placeholder="Chave PIX, banco, agência e conta" {...register('paymentInfo')} />
                </Field>
                <Field>
                    <Label htmlFor="sup-notes">Observações</Label>
                    <Textarea id="sup-notes" rows={2} maxLength={2000} {...register('notes')} />
                </Field>
                <FormActions>
                    <Button type="button" $variant="secondary" onClick={onClose}>Cancelar</Button>
                    <Button type="submit" disabled={mutation.isPending}>{mutation.isPending ? 'Salvando…' : 'Salvar'}</Button>
                </FormActions>
            </Form>
        </Modal>
    );
}

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function SuppliersModal({ open, onOpenChange }: Props) {
    const queryClient = useQueryClient();
    const [search, setSearch] = useState('');
    const [showInactive, setShowInactive] = useState(false);
    const [editing, setEditing] = useState<Supplier | 'new' | null>(null);

    const { data: suppliers = [], isLoading } = useQuery({
        queryKey: ['payables', 'suppliers', { search, showInactive }],
        queryFn: () => payablesApi.suppliers.list({ search: search.trim() || undefined, includeInactive: showInactive }),
        enabled: open,
    });

    const refresh = () => queryClient.invalidateQueries({ queryKey: ['payables'] });
    const activeMutation = useMutation({
        mutationFn: ({ id, active }: { id: string; active: boolean }) => payablesApi.suppliers.update(id, { active }),
        onSuccess: (_, { active }) => { toast.success(active ? 'Fornecedor reativado.' : 'Fornecedor desativado.'); refresh(); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível alterar o fornecedor.')),
    });
    const removeMutation = useMutation({
        mutationFn: (id: string) => payablesApi.suppliers.remove(id),
        onSuccess: () => { toast.success('Fornecedor excluído.'); refresh(); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível excluir o fornecedor.')),
    });

    return (
        <Modal open={open} onOpenChange={onOpenChange} title="Fornecedores" width="760px">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                <Field style={{ flex: '1 1 220px', marginBottom: 0 }}>
                    <Input type="search" aria-label="Buscar fornecedor" placeholder="Buscar por nome ou CPF/CNPJ" value={search} onChange={(e) => setSearch(e.target.value)} />
                </Field>
                <CheckboxField style={{ fontWeight: 500 }}>
                    <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar inativos
                </CheckboxField>
                <Button type="button" onClick={() => setEditing('new')}><Plus size={14} /> Novo fornecedor</Button>
            </div>
            <TableWrapper>
                <Table>
                    <Thead>
                        <tr>
                            <Th>Nome</Th>
                            <Th>CPF / CNPJ</Th>
                            <Th>Contato</Th>
                            <Th>Contas</Th>
                            <Th></Th>
                        </tr>
                    </Thead>
                    <tbody>
                        {suppliers.map((supplier) => {
                            const used = supplier._count?.payables ?? 0;
                            return (
                                <Tr key={supplier.id}>
                                    <Td>
                                        {supplier.name} {!supplier.active && <Badge $tone="neutral">Inativo</Badge>}
                                    </Td>
                                    <Td>{documentMask(supplier.document) || '—'}</Td>
                                    <Td>{supplier.phone || supplier.email || '—'}</Td>
                                    <Td>{used}</Td>
                                    <Td>
                                        <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'flex-end' }}>
                                            <Button type="button" $variant="ghost" aria-label={`Editar ${supplier.name}`} onClick={() => setEditing(supplier)}><Pencil size={14} /></Button>
                                            <Button type="button" $variant="ghost" disabled={activeMutation.isPending} onClick={() => activeMutation.mutate({ id: supplier.id, active: !supplier.active })}>
                                                {supplier.active ? 'Desativar' : 'Reativar'}
                                            </Button>
                                            <Button
                                                type="button"
                                                $variant="ghost"
                                                aria-label={`Excluir ${supplier.name}`}
                                                title={used > 0 ? 'Tem contas lançadas: desative em vez de excluir' : 'Excluir fornecedor'}
                                                disabled={used > 0 || removeMutation.isPending}
                                                onClick={() => { if (window.confirm(`Excluir o fornecedor "${supplier.name}"?`)) removeMutation.mutate(supplier.id); }}
                                            >
                                                <Trash2 size={14} />
                                            </Button>
                                        </div>
                                    </Td>
                                </Tr>
                            );
                        })}
                    </tbody>
                </Table>
                {!isLoading && suppliers.length === 0 && <EmptyState>{search ? 'Nenhum fornecedor encontrado.' : 'Nenhum fornecedor cadastrado ainda.'}</EmptyState>}
            </TableWrapper>
            <HelpText style={{ display: 'block', marginTop: '0.5rem' }}>Fornecedor com contas lançadas não pode ser excluído — desative-o.</HelpText>

            {editing && <SupplierForm supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
        </Modal>
    );
}
