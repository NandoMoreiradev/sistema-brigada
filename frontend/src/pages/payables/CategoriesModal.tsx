// Categorias de despesa (Aluguel, Material...). Mesmo desenho do catálogo de categorias da equipe.

import { useState } from 'react';
import styled from 'styled-components';
import { Check, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Label, Input, Form, FormActions, HelpText } from '@/components/ui/FormField';
import { payablesApi } from '@/services/payables';
import { toast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';

const Row = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0;
    border-bottom: 1px solid ${({ theme }) => theme.colors.borderLight};
`;

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function CategoriesModal({ open, onOpenChange }: Props) {
    const queryClient = useQueryClient();
    const [newName, setNewName] = useState('');
    const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

    const { data: categories = [] } = useQuery({ queryKey: ['payables', 'categories'], queryFn: () => payablesApi.categories.list(), enabled: open });

    const done = (message: string) => {
        toast.success(message);
        queryClient.invalidateQueries({ queryKey: ['payables'] });
    };

    const createMutation = useMutation({
        mutationFn: () => payablesApi.categories.create(newName.trim()),
        onSuccess: () => { setNewName(''); done('Categoria criada.'); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível criar a categoria.')),
    });
    const renameMutation = useMutation({
        mutationFn: ({ id, name }: { id: string; name: string }) => payablesApi.categories.rename(id, name.trim()),
        onSuccess: () => { setEditing(null); done('Categoria renomeada.'); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível renomear a categoria.')),
    });
    const removeMutation = useMutation({
        mutationFn: (id: string) => payablesApi.categories.remove(id),
        onSuccess: () => done('Categoria excluída.'),
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível excluir a categoria.')),
    });
    const suggestedMutation = useMutation({
        mutationFn: () => payablesApi.categories.addSuggested(),
        onSuccess: ({ created }) => done(created > 0 ? `${created} categoria${created === 1 ? '' : 's'} adicionada${created === 1 ? '' : 's'}.` : 'Você já tem todas as categorias sugeridas.'),
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível adicionar as categorias sugeridas.')),
    });

    return (
        <Modal open={open} onOpenChange={onOpenChange} title="Categorias de despesa" width="520px">
            <HelpText>Classifique as contas (aluguel, material, combustível...) para saber onde o dinheiro está indo.</HelpText>
            <div style={{ margin: '0.75rem 0' }}>
                {categories.map((category) => {
                    const used = category._count?.payables ?? 0;
                    return (
                        <Row key={category.id}>
                            {editing?.id === category.id ? (
                                <>
                                    <Input aria-label="Novo nome da categoria" autoFocus value={editing.name} maxLength={60} onChange={(e) => setEditing({ id: category.id, name: e.target.value })} style={{ flex: 1 }} />
                                    <Button type="button" $variant="ghost" aria-label="Salvar nome" disabled={!editing.name.trim() || renameMutation.isPending} onClick={() => renameMutation.mutate(editing)}><Check size={14} /></Button>
                                </>
                            ) : (
                                <>
                                    <span style={{ flex: 1 }}>
                                        <strong>{category.name}</strong>{' '}
                                        <span style={{ color: '#6c757d', fontSize: '0.75rem' }}>{used} conta{used === 1 ? '' : 's'}</span>
                                    </span>
                                    <Button type="button" $variant="ghost" aria-label={`Renomear ${category.name}`} onClick={() => setEditing({ id: category.id, name: category.name })}><Pencil size={14} /></Button>
                                    <Button
                                        type="button"
                                        $variant="ghost"
                                        aria-label={`Excluir ${category.name}`}
                                        title={used > 0 ? 'Categoria em uso por contas lançadas' : 'Excluir categoria'}
                                        disabled={used > 0 || removeMutation.isPending}
                                        onClick={() => { if (window.confirm(`Excluir a categoria "${category.name}"?`)) removeMutation.mutate(category.id); }}
                                    >
                                        <Trash2 size={14} />
                                    </Button>
                                </>
                            )}
                        </Row>
                    );
                })}
                {categories.length === 0 && <HelpText>Nenhuma categoria criada ainda.</HelpText>}
            </div>
            <Button type="button" $variant="secondary" disabled={suggestedMutation.isPending} onClick={() => suggestedMutation.mutate()}>
                <Sparkles size={14} /> Adicionar categorias sugeridas
            </Button>
            <Form onSubmit={(e) => { e.preventDefault(); if (newName.trim()) createMutation.mutate(); }} style={{ marginTop: '1rem' }}>
                <Field>
                    <Label htmlFor="new-expense-category">Nova categoria</Label>
                    <Input id="new-expense-category" placeholder="ex: Uniformes" maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
                </Field>
                <FormActions>
                    <Button type="button" $variant="secondary" onClick={() => onOpenChange(false)}>Fechar</Button>
                    <Button type="submit" disabled={!newName.trim() || createMutation.isPending}><Plus size={14} /> Adicionar</Button>
                </FormActions>
            </Form>
        </Modal>
    );
}
