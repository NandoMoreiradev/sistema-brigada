// frontend/src/pages/event-detail/CoverageMatrix.tsx
//
// Matriz de cobertura: postos (linhas) × turnos (colunas, agrupados por dia). É a visão que mostra
// os buracos e os excessos de uma vez — e cada célula é um atalho para escalar alguém ali.
// Tem legenda, filtro "só buracos" e um botão que leva ao próximo buraco.

import { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Plus, ArrowDownToLine } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { isRangeName, type CoverageState, type Schedule } from '@/utils/schedule';

const TINT: Record<CoverageState, string> = {
    empty: '#fff0e6',
    partial: '#fff9db',
    full: '#ebfbee',
    over: '#f3f0ff',
    open: '#e7f5ff',
};

const INK: Record<CoverageState, string> = {
    empty: '#d9480f',
    partial: '#b36b00',
    full: '#2b8a3e',
    over: '#5f3dc4',
    open: '#1864ab',
};

const LEGEND: { state: CoverageState; label: string }[] = [
    { state: 'empty', label: 'Sem ninguém' },
    { state: 'partial', label: 'Faltam pessoas' },
    { state: 'full', label: 'Completo' },
    { state: 'over', label: 'Acima do necessário' },
    { state: 'open', label: 'Sem quantidade definida' },
];

/** Altura fixa da 1ª linha do cabeçalho: a 2ª gruda logo abaixo dela ao rolar. */
const HEAD_ROW = '2rem';

const Scroll = styled.div`
    overflow: auto;
    max-height: 70vh;
    border: 1px solid ${({ theme }) => theme.colors.borderLight};
    border-radius: ${({ theme }) => theme.radii.md};
    background: ${({ theme }) => theme.colors.white};
`;

const Grid = styled.table`
    border-collapse: separate;
    border-spacing: 0;
    font-size: 0.75rem;
    min-width: 100%;

    th,
    td {
        border-right: 1px solid ${({ theme }) => theme.colors.borderLight};
        border-bottom: 1px solid ${({ theme }) => theme.colors.borderLight};
        padding: 0.4rem 0.55rem;
        vertical-align: top;
        text-align: left;
    }

    thead th {
        position: sticky;
        z-index: 2;
        background: ${({ theme }) => theme.colors.lightGray};
        font-size: 0.6875rem;
        text-transform: uppercase;
        letter-spacing: 0.02em;
        color: ${({ theme }) => theme.colors.textMedium};
    }

    thead tr:first-child th {
        top: 0;
        height: ${HEAD_ROW};
        box-sizing: border-box;
    }

    thead tr:nth-child(2) th {
        top: ${HEAD_ROW};
    }

    th.corner,
    td.post {
        position: sticky;
        left: 0;
        z-index: 1;
        background: ${({ theme }) => theme.colors.white};
        min-width: 140px;
    }

    thead th.corner {
        z-index: 3;
        background: ${({ theme }) => theme.colors.lightGray};
    }

    td.post strong {
        display: block;
        font-size: 0.8125rem;
    }

    td.post span {
        color: ${({ theme }) => theme.colors.textMuted};
    }

    .day {
        text-align: center;
        border-left: 2px solid ${({ theme }) => theme.colors.border};
    }

    .day-start {
        border-left: 2px solid ${({ theme }) => theme.colors.border};
    }
`;

const Cell = styled.div<{ $state: CoverageState; $clickable: boolean; $highlight: boolean; $dropTarget: boolean }>`
    display: block;
    box-sizing: border-box;
    width: 100%;
    min-width: 120px;
    text-align: left;
    border: none;
    border-radius: 4px;
    padding: 0.3rem 0.4rem;
    background: ${({ $state }) => TINT[$state]};
    color: inherit;
    font: inherit;
    cursor: ${({ $clickable }) => ($clickable ? 'pointer' : 'default')};
    outline: ${({ $highlight, $dropTarget, $state }) => ($dropTarget ? `3px dashed ${INK[$state]}` : $highlight ? `3px solid ${INK[$state]}` : 'none')};
    outline-offset: 1px;

    &:hover {
        outline: ${({ $clickable, $state }) => ($clickable ? `2px solid ${INK[$state]}` : 'none')};
    }

    &:focus-visible {
        outline: 3px solid ${({ theme }) => theme.colors.primary};
    }

    .count {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.4rem;
        font-weight: 700;
        color: ${({ $state }) => INK[$state]};
        margin-bottom: 2px;
    }

    /* Texto ao lado do número: o estado não depende só da cor. */
    .hint {
        font-weight: 600;
        font-size: 0.6875rem;
    }

    .name {
        display: block;
        line-height: 1.35;
    }

    .name[draggable='true'] {
        cursor: grab;
    }

    .name[draggable='true']:hover {
        text-decoration: underline dotted;
    }

    .pending {
        color: #868e96;
    }
`;

const Legend = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.9rem;
    margin-top: 0.5rem;
    font-size: 0.7rem;
    color: ${({ theme }) => theme.colors.textMuted};
`;

const Swatch = styled.span<{ $state: CoverageState }>`
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;

    &::before {
        content: '';
        width: 0.8rem;
        height: 0.8rem;
        border-radius: 3px;
        background: ${({ $state }) => TINT[$state]};
        border: 1px solid ${({ $state }) => INK[$state]};
    }
`;

const Bar = styled.div`
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    margin-bottom: 0.5rem;
    font-size: 0.8125rem;

    .alert {
        color: ${({ theme }) => theme.colors.warningDark};
        font-weight: 600;
    }

    .ok {
        color: ${({ theme }) => theme.colors.success};
        font-weight: 600;
    }

    label {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        cursor: pointer;
    }
`;

interface CoverageMatrixProps {
    schedule: Schedule;
    canManage: boolean;
    /** Clique numa célula: escalar alguém naquele turno/posto. */
    onCellClick: (shiftId: string, postId: string | null) => void;
    /** Soltar uma pessoa (arrastada de outra célula) nesta célula. Sem isso, não há arrastar. */
    onMovePerson?: (designationId: string, shiftId: string, postId: string | null) => void;
}

const cellId = (shiftId: string, postId: string | null) => `cov-${shiftId}-${postId ?? 'none'}`;

/** Célula com vaga a preencher: vazia, ou abaixo da quantidade necessária. */
const hasHole = (state: CoverageState, post: unknown) => post !== null && (state === 'empty' || state === 'partial');

export function CoverageMatrix({ schedule, canManage, onCellClick, onMovePerson }: CoverageMatrixProps) {
    const [dropId, setDropId] = useState<string | null>(null);
    const canDrag = canManage && !!onMovePerson;
    const [onlyHoles, setOnlyHoles] = useState(false);
    const [highlight, setHighlight] = useState<string | null>(null);
    const holeIndex = useRef(-1);
    const highlightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

    useEffect(() => () => clearTimeout(highlightTimer.current), []);

    const shifts = schedule.days.flatMap((day) => day.shifts.map((block) => ({ day, block })));

    // Buracos na ordem em que aparecem (turno a turno, posto a posto) — é a ordem do botão "próximo".
    const holes = useMemo(
        () => shifts.flatMap(({ block }) => block.slots.filter((slot) => hasHole(slot.state, slot.post)).map((slot) => ({ shiftId: block.shift.id, postId: slot.post!.id }))),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [schedule],
    );
    const emptyCells = shifts.reduce((sum, { block }) => sum + block.slots.filter((s) => s.post && s.state === 'empty').length, 0);

    if (shifts.length === 0) return null;

    // Linhas: todos os postos (na ordem de cadastro) + "Sem posto" se alguém estiver escalado sem posto.
    const first = shifts[0].block;
    const rows = first.slots.map((slot) => slot.post?.id ?? null);
    const hasNoPostRow = shifts.some(({ block }) => block.slots.some((slot) => slot.post === null));
    const postRows = rows.filter((id): id is string => id !== null);
    const allRows: (string | null)[] = hasNoPostRow ? [...postRows, null] : postRows;

    const holeRows = new Set(holes.map((h) => h.postId));
    const visibleRows = onlyHoles ? allRows.filter((id) => id !== null && holeRows.has(id)) : allRows;

    const goToNextHole = () => {
        if (holes.length === 0) return;
        holeIndex.current = (holeIndex.current + 1) % holes.length;
        const hole = holes[holeIndex.current];
        const id = cellId(hole.shiftId, hole.postId);
        setHighlight(id);
        clearTimeout(highlightTimer.current);
        highlightTimer.current = setTimeout(() => setHighlight(null), 2500);
        // Espera o React pintar (o filtro "só buracos" pode ter acabado de mudar as linhas).
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }));
    };

    return (
        <div>
            <Bar>
                {holes.length === 0 ? (
                    <span className="ok">Todos os postos estão com a quantidade necessária.</span>
                ) : (
                    <>
                        <span className="alert">
                            {emptyCells > 0 ? `${emptyCells} posto(s)/turno(s) sem ninguém` : null}
                            {emptyCells > 0 && holes.length > emptyCells ? ' · ' : null}
                            {holes.length > emptyCells ? `${holes.length - emptyCells} com vagas abertas` : null}
                        </span>
                        <Button type="button" $variant="secondary" onClick={goToNextHole}>
                            <ArrowDownToLine size={14} /> Próximo buraco ({holes.length})
                        </Button>
                        <label>
                            <input type="checkbox" checked={onlyHoles} onChange={(e) => setOnlyHoles(e.target.checked)} />
                            Só postos com buraco
                        </label>
                    </>
                )}
            </Bar>
            <Scroll>
                <Grid>
                    <thead>
                        <tr>
                            <th className="corner" rowSpan={2}>Posto</th>
                            {schedule.days.map((day) => (
                                <th key={day.key} className="day" colSpan={day.shifts.length}>{day.label}</th>
                            ))}
                        </tr>
                        <tr>
                            {shifts.map(({ day, block }, i) => (
                                <th key={block.shift.id} className={i === 0 || shifts[i - 1].day.key !== day.key ? 'day-start' : undefined}>
                                    {isRangeName(block.shift.name) ? (
                                        block.range
                                    ) : (
                                        <>
                                            {block.shift.name}
                                            <br />
                                            <span style={{ fontWeight: 500 }}>{block.range}</span>
                                        </>
                                    )}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {visibleRows.map((postId) => {
                            const label = postId === null ? { name: 'Sem posto', cap: null, plan: null as string | null } : (() => {
                                const slot = first.slots.find((s) => s.post?.id === postId)!;
                                return { name: slot.post!.name, cap: slot.capacity, plan: slot.plan?.name ?? null };
                            })();
                            return (
                                <tr key={postId ?? 'none'}>
                                    <td className="post">
                                        <strong>{label.name}</strong>
                                        {(label.plan || label.cap != null) && <span>{[label.plan, label.cap != null ? `precisa de ${label.cap}` : null].filter(Boolean).join(' · ')}</span>}
                                    </td>
                                    {shifts.map(({ day, block }, i) => {
                                        const slot = block.slots.find((s) => (s.post?.id ?? null) === postId);
                                        const people = slot?.people ?? [];
                                        const state: CoverageState = slot?.state ?? 'empty';
                                        // Quem gerencia clica em qualquer posto; células com gente abrem o painel para todos.
                                        const clickable = (canManage && postId !== null) || people.length > 0;
                                        const id = cellId(block.shift.id, postId);
                                        const missing = label.cap != null ? label.cap - people.length : 0;
                                        const hint = state === 'empty' ? 'vazio' : state === 'partial' ? `falta ${missing}` : state === 'over' ? `+${-missing}` : null;
                                        return (
                                            <td key={block.shift.id} className={i === 0 || shifts[i - 1].day.key !== day.key ? 'day-start' : undefined}>
                                                <Cell
                                                    id={id}
                                                    role="button"
                                                    tabIndex={clickable ? 0 : -1}
                                                    aria-disabled={!clickable}
                                                    $state={state}
                                                    $clickable={clickable}
                                                    $highlight={highlight === id}
                                                    $dropTarget={dropId === id}
                                                    onClick={() => clickable && onCellClick(block.shift.id, postId)}
                                                    onKeyDown={(e) => { if (clickable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onCellClick(block.shift.id, postId); } }}
                                                    onDragOver={canDrag ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropId !== id) setDropId(id); } : undefined}
                                                    onDragLeave={canDrag ? () => setDropId((cur) => (cur === id ? null : cur)) : undefined}
                                                    onDrop={canDrag ? (e) => {
                                                        e.preventDefault();
                                                        setDropId(null);
                                                        const designationId = e.dataTransfer.getData('text/designation-id');
                                                        if (designationId) onMovePerson?.(designationId, block.shift.id, postId);
                                                    } : undefined}
                                                    aria-label={`${label.name}, ${day.label}, ${block.shift.name}: ${people.length} pessoa(s)${clickable ? (canManage ? '. Clique para ver ou escalar.' : '. Clique para ver.') : ''}`}
                                                >
                                                    <span className="count">
                                                        <span>
                                                            {label.cap != null ? `${people.length}/${label.cap}` : people.length}
                                                            {hint && <span className="hint"> · {hint}</span>}
                                                        </span>
                                                        {canManage && postId !== null && people.length < (label.cap ?? 1) && <Plus size={12} />}
                                                    </span>
                                                    {people.map((p) => (
                                                        <span
                                                            key={p.designationId}
                                                            className={`name${p.status === 'PENDING' ? ' pending' : ''}`}
                                                            draggable={canDrag}
                                                            onDragStart={canDrag ? (e) => { e.dataTransfer.setData('text/designation-id', p.designationId); e.dataTransfer.effectAllowed = 'move'; } : undefined}
                                                            onDragEnd={() => setDropId(null)}
                                                            title={canDrag ? 'Arraste para outro posto ou turno' : undefined}
                                                        >
                                                            {p.name}
                                                            {p.status === 'PENDING' ? ' *' : ''}
                                                        </span>
                                                    ))}
                                                </Cell>
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                        <tr>
                            <td className="post"><strong>Total escalado</strong></td>
                            {shifts.map(({ day, block }, i) => (
                                <td key={block.shift.id} className={i === 0 || shifts[i - 1].day.key !== day.key ? 'day-start' : undefined}>
                                    <strong>{block.total}</strong>
                                </td>
                            ))}
                        </tr>
                    </tbody>
                </Grid>
            </Scroll>
            <Legend>
                {LEGEND.map(({ state, label }) => <Swatch key={state} $state={state}>{label}</Swatch>)}
                <span>* aguardando confirmação · quem recusou não aparece aqui</span>
            </Legend>
        </div>
    );
}
