// Aviso diário de vencimento: quem tem acesso às contas recebe um resumo no sino (e, se ligado, por e-mail).

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Label, Select, Form, FormActions, FieldRow, CheckboxField, HelpText } from '@/components/ui/FormField';
import { payablesApi } from '@/services/payables';
import { toast } from '@/utils/toast';
import { apiErrorMessage } from '@/utils/apiError';

interface FormValues {
    enabled: boolean;
    sendHour: number;
    daysAhead: number;
    emailEnabled: boolean;
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const DAYS_AHEAD = [0, 1, 2, 3, 5, 7, 10, 15, 30];

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function AlertSettingsModal({ open, onOpenChange }: Props) {
    const queryClient = useQueryClient();
    const { data: settings } = useQuery({ queryKey: ['payables', 'alert-settings'], queryFn: () => payablesApi.alertSettings.get(), enabled: open });
    const { register, handleSubmit, reset, watch } = useForm<FormValues>({
        defaultValues: { enabled: true, sendHour: 8, daysAhead: 3, emailEnabled: false },
    });

    useEffect(() => {
        if (settings) reset({ enabled: settings.enabled, sendHour: settings.sendHour, daysAhead: settings.daysAhead, emailEnabled: settings.emailEnabled });
    }, [settings, reset]);

    const saveMutation = useMutation({
        mutationFn: (values: FormValues) =>
            payablesApi.alertSettings.save({
                enabled: values.enabled,
                sendHour: Number(values.sendHour),
                daysAhead: Number(values.daysAhead),
                emailEnabled: values.emailEnabled,
            }),
        onSuccess: () => {
            toast.success('Aviso de vencimento salvo.');
            queryClient.invalidateQueries({ queryKey: ['payables', 'alert-settings'] });
            onOpenChange(false);
        },
        onError: (error: unknown) => toast.error(apiErrorMessage(error, 'Não foi possível salvar o aviso.')),
    });

    const enabled = watch('enabled');

    return (
        <Modal open={open} onOpenChange={onOpenChange} title="Aviso de vencimento" width="480px">
            <Form onSubmit={handleSubmit((values) => saveMutation.mutate(values))}>
                <HelpText>
                    Uma vez por dia, quem tem acesso às contas a pagar recebe um resumo no sino: o que está vencido, o que vence hoje e o que vence nos
                    próximos dias. Se não houver nada a avisar, nada é enviado.
                </HelpText>
                <CheckboxField style={{ fontWeight: 600 }}>
                    <input type="checkbox" {...register('enabled')} /> Avisar sobre vencimentos
                </CheckboxField>
                <FieldRow>
                    <Field>
                        <Label htmlFor="alert-hour">Horário do aviso</Label>
                        <Select id="alert-hour" disabled={!enabled} {...register('sendHour')}>
                            {HOURS.map((hour) => (
                                <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
                            ))}
                        </Select>
                    </Field>
                    <Field>
                        <Label htmlFor="alert-days">Incluir contas que vencem em</Label>
                        <Select id="alert-days" disabled={!enabled} {...register('daysAhead')}>
                            {DAYS_AHEAD.map((days) => (
                                <option key={days} value={days}>{days === 0 ? 'só hoje' : days === 1 ? 'até 1 dia' : `até ${days} dias`}</option>
                            ))}
                        </Select>
                    </Field>
                </FieldRow>
                <CheckboxField style={{ fontWeight: 500 }}>
                    <input type="checkbox" disabled={!enabled} {...register('emailEnabled')} /> Enviar também por e-mail
                </CheckboxField>
                <HelpText>Horário de Brasília. As contas vencidas entram no aviso todos os dias até serem pagas ou canceladas.</HelpText>
                <FormActions>
                    <Button type="button" $variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
                    <Button type="submit" disabled={saveMutation.isPending}>Salvar</Button>
                </FormActions>
            </Form>
        </Modal>
    );
}
