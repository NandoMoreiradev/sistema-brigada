// frontend/src/pages/event-detail/CopyDayModal.tsx
//
// Copia a escala de um dia para outro (turnos casados por nome e horário). As cópias nascem
// pendentes; quem estiver em conflito ou sem certificado válido é pulado e listado no resultado.

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Label, Select, Form, FormActions, HelpText } from '@/components/ui/FormField';
import { designationsApi, type CopyDayResult } from '@/services/events';
import { apiErrorMessage } from '@/utils/apiError';
import { toast } from '@/utils/toast';
import type { DayBlock } from '@/utils/schedule';

interface CopyDayModalProps {
    eventId: string;
    days: DayBlock[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onDone: () => void;
}

export function CopyDayModal({ eventId, days, open, onOpenChange, onDone }: CopyDayModalProps) {
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [result, setResult] = useState<CopyDayResult | null>(null);

    const mutation = useMutation({
        mutationFn: () => designationsApi.copyDay(eventId, { fromDay: from, toDay: to }),
        onSuccess: (data) => { setResult(data); onDone(); },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível copiar a escala.')),
    });

    const close = (next: boolean) => {
        if (!next) { setResult(null); setFrom(''); setTo(''); }
        onOpenChange(next);
    };

    return (
        <Modal open={open} onOpenChange={close} title="Copiar escala de um dia" width="520px">
            {result ? (
                <>
                    <p style={{ margin: '0 0 0.5rem' }}><strong>{result.created}</strong> escala(s) copiada(s) como pendente(s).</p>
                    {result.unmatchedShifts > 0 && <HelpText>{result.unmatchedShifts} escala(s) ficaram de fora: o dia de destino não tem um turno igual (mesmo nome e horário).</HelpText>}
                    {result.skipped.length > 0 && (
                        <>
                            <p style={{ margin: '0.75rem 0 0.25rem', fontSize: '0.8125rem', fontWeight: 600 }}>{result.skipped.length} pulada(s):</p>
                            <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.75rem', maxHeight: 180, overflowY: 'auto' }}>
                                {result.skipped.map((s, i) => <li key={i}><strong>{s.name}</strong> — {s.reason}</li>)}
                            </ul>
                        </>
                    )}
                    <FormActions><Button type="button" onClick={() => close(false)}>Fechar</Button></FormActions>
                </>
            ) : (
                <Form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}>
                    <Field>
                        <Label htmlFor="copy-from">Copiar de</Label>
                        <Select id="copy-from" value={from} onChange={(e) => setFrom(e.target.value)}>
                            <option value="">Selecione o dia…</option>
                            {days.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                        </Select>
                    </Field>
                    <Field>
                        <Label htmlFor="copy-to">Para</Label>
                        <Select id="copy-to" value={to} onChange={(e) => setTo(e.target.value)}>
                            <option value="">Selecione o dia…</option>
                            {days.filter((d) => d.key !== from).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                        </Select>
                        <HelpText>Os turnos são casados por nome e horário. Cada pessoa vai para o mesmo posto e função, e precisa confirmar de novo.</HelpText>
                    </Field>
                    <FormActions>
                        <Button type="button" $variant="secondary" onClick={() => close(false)}>Cancelar</Button>
                        <Button type="submit" disabled={!from || !to || mutation.isPending}>{mutation.isPending ? 'Copiando...' : 'Copiar escala'}</Button>
                    </FormActions>
                </Form>
            )}
        </Modal>
    );
}
