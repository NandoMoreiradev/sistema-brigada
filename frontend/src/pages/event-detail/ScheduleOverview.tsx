// frontend/src/pages/event-detail/ScheduleOverview.tsx
//
// Topo da aba Escala: (1) checklist de preparação — turnos → postos → escalar —, que some quando
// tudo está pronto, e (2) resumo da escala (pessoas, pendentes, vagas abertas) com atalhos.

import styled from 'styled-components';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/Button';

const Steps = styled.ol`
    list-style: none;
    margin: 0 0 0.9rem;
    padding: 0.75rem 0.9rem;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.75rem;
    background: ${({ theme }) => theme.colors.white};
    border: 1px solid ${({ theme }) => theme.colors.borderLight};
    border-radius: ${({ theme }) => theme.radii.md};

    @media (max-width: 720px) {
        grid-template-columns: 1fr;
    }
`;

const Step = styled.li<{ $done: boolean; $current: boolean }>`
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
    opacity: ${({ $done, $current }) => ($done || $current ? 1 : 0.6)};

    .bullet {
        flex-shrink: 0;
        width: 1.5rem;
        height: 1.5rem;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.75rem;
        font-weight: 700;
        color: ${({ theme, $done }) => ($done ? theme.colors.white : theme.colors.textMedium)};
        background: ${({ theme, $done, $current }) => ($done ? theme.colors.success : $current ? theme.colors.primaryLight : theme.colors.lightGray)};
        border: 1px solid ${({ theme, $done, $current }) => ($done ? theme.colors.success : $current ? theme.colors.primary : theme.colors.border)};
    }

    .body {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        align-items: flex-start;
        font-size: 0.8125rem;
    }

    .body strong {
        color: ${({ theme }) => theme.colors.textDark};
    }

    .body span {
        color: ${({ theme }) => theme.colors.textMuted};
        font-size: 0.75rem;
    }
`;

export interface SetupStep {
    title: string;
    description: string;
    done: boolean;
    actionLabel: string;
    onAction: () => void;
}

/** Os passos que faltam para a escala funcionar; o primeiro incompleto ganha o botão de destaque. */
export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
    if (steps.every((s) => s.done)) return null;
    const currentIndex = steps.findIndex((s) => !s.done);
    return (
        <Steps aria-label="Como preparar a escala">
            {steps.map((step, i) => (
                <Step key={step.title} $done={step.done} $current={i === currentIndex}>
                    <span className="bullet" aria-hidden>{step.done ? <Check size={14} /> : i + 1}</span>
                    <div className="body">
                        <strong>{step.title}{step.done ? ' — pronto' : ''}</strong>
                        <span>{step.description}</span>
                        {!step.done && (
                            <Button type="button" $variant={i === currentIndex ? 'primary' : 'secondary'} onClick={step.onAction}>{step.actionLabel}</Button>
                        )}
                    </div>
                </Step>
            ))}
        </Steps>
    );
}

const Stats = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
`;

const Stat = styled.button<{ $tone?: 'warn' | 'ok'; $clickable: boolean }>`
    display: inline-flex;
    align-items: baseline;
    gap: 0.4rem;
    padding: 0.4rem 0.8rem;
    font: inherit;
    font-size: 0.8125rem;
    border-radius: ${({ theme }) => theme.radii.pill};
    border: 1px solid ${({ theme, $tone }) => ($tone === 'warn' ? theme.colors.warningDark : theme.colors.border)};
    background: ${({ theme, $tone }) => ($tone === 'warn' ? theme.colors.warningLight : theme.colors.white)};
    color: ${({ theme, $tone }) => ($tone === 'warn' ? theme.colors.warningDark : theme.colors.textMedium)};
    cursor: ${({ $clickable }) => ($clickable ? 'pointer' : 'default')};

    strong {
        font-size: 1rem;
        color: inherit;
    }

    &:hover:enabled {
        filter: ${({ $clickable }) => ($clickable ? 'brightness(0.97)' : 'none')};
    }
`;

export interface ScheduleStats {
    people: number;
    pending: number;
    openSlots: number;
    emptySlots: number;
}

interface ScheduleSummaryProps {
    stats: ScheduleStats;
    onShowPending: () => void;
    onShowHoles: () => void;
}

export function ScheduleSummary({ stats, onShowPending, onShowHoles }: ScheduleSummaryProps) {
    return (
        <Stats aria-label="Resumo da escala">
            <Stat type="button" disabled $clickable={false}><strong>{stats.people}</strong> pessoa{stats.people === 1 ? '' : 's'} escalada{stats.people === 1 ? '' : 's'}</Stat>
            <Stat type="button" $tone={stats.pending > 0 ? 'warn' : undefined} $clickable={stats.pending > 0} disabled={stats.pending === 0} onClick={onShowPending} title="Ver só as escalas aguardando confirmação">
                <strong>{stats.pending}</strong> aguardando confirmação
            </Stat>
            <Stat type="button" $tone={stats.openSlots > 0 ? 'warn' : 'ok'} $clickable={stats.openSlots > 0} disabled={stats.openSlots === 0} onClick={onShowHoles} title="Ver os buracos na cobertura">
                <strong>{stats.openSlots}</strong> vaga{stats.openSlots === 1 ? '' : 's'} aberta{stats.openSlots === 1 ? '' : 's'}
                {stats.emptySlots > 0 && ` (${stats.emptySlots} posto/turno sem ninguém)`}
            </Stat>
        </Stats>
    );
}
