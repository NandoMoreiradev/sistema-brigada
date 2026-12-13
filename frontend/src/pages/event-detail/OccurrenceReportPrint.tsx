// frontend/src/pages/event-detail/OccurrenceReportPrint.tsx
//
// Relatório final de ocorrências do evento, para imprimir ou salvar em PDF (impressão do
// navegador, via PrintPortal). Busca o detalhe de cada ocorrência para trazer as imagens anexadas;
// áudio, vídeos e documentos só são contados (não cabem no papel).

import { useEffect } from 'react';
import styled from 'styled-components';
import { useQuery } from '@tanstack/react-query';
import { eventsApi, occurrenceReportsApi, type OccurrenceReport } from '@/services/events';
import { formatAppDate } from '@/utils/datetime';
import { toast } from '@/utils/toast';
import { PrintPortal } from './PrintPortal';

const Doc = styled.div`
    font-family: Arial, Helvetica, sans-serif;
    font-size: 11pt;
    color: #111;

    h1 { font-size: 18pt; margin: 0 0 2mm; }
    .sub { margin: 0 0 4mm; color: #444; font-size: 10pt; }
    h2 { font-size: 12pt; margin: 6mm 0 2mm; border-bottom: 1px solid #999; padding-bottom: 1mm; }

    .summary { margin: 0 0 4mm; font-size: 10pt; }

    .item { break-inside: avoid; margin: 0 0 6mm; padding: 3mm; border: 1px solid #bbb; border-radius: 2mm; }
    .item h3 { margin: 0 0 1mm; font-size: 12pt; }
    .item .meta { margin: 0 0 2mm; color: #555; font-size: 9pt; }
    .item .desc { margin: 0 0 2mm; white-space: pre-wrap; overflow-wrap: anywhere; }
    .item .extra { margin: 2mm 0 0; color: #555; font-size: 9pt; font-style: italic; }

    .photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; margin-top: 2mm; }
    .photos img { width: 100%; height: 45mm; object-fit: cover; border: 1px solid #ccc; }

    .stamp { margin-top: 6mm; color: #666; font-size: 8pt; }
`;

interface Props {
    eventId: string;
    reports: OccurrenceReport[];
    typeLabel: (type: string) => string;
    onFinished: () => void;
}

export function OccurrenceReportPrint({ eventId, reports, typeLabel, onFinished }: Props) {
    const { data: event } = useQuery({ queryKey: ['events', eventId], queryFn: () => eventsApi.get(eventId) });
    const { data: details, isError } = useQuery({
        queryKey: ['events', eventId, 'occurrence-reports', 'print', reports.map((r) => r.id).join(',')],
        queryFn: () => Promise.all(reports.map((r) => occurrenceReportsApi.get(eventId, r.id))),
        staleTime: 0,
    });

    useEffect(() => {
        if (isError) {
            toast.error('Não foi possível gerar o relatório.');
            onFinished();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isError]);

    if (!event || !details) return null;

    const ordered = [...details].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const counts = new Map<string, number>();
    for (const r of ordered) counts.set(r.type, (counts.get(r.type) ?? 0) + 1);
    const summary = [...counts.entries()].map(([type, n]) => `${typeLabel(type)}: ${n}`).join(' · ');

    return (
        <PrintPortal active orientation="portrait" onFinished={onFinished}>
            <Doc>
                <h1>Relatório de ocorrências — {event.title}</h1>
                <p className="sub">
                    {[formatAppDate(event.startDate, 'dd/MM/yyyy HH:mm'), event.location].filter(Boolean).join(' · ')}
                </p>
                <p className="summary">
                    <strong>{ordered.length} ocorrência{ordered.length === 1 ? '' : 's'}</strong>
                    {summary && ` — ${summary}`}
                </p>

                {ordered.map((r, i) => {
                    const images = r.files.filter((f) => f.externalUrl && f.mimeType?.startsWith('image/'));
                    const others = r.files.length - images.length + (r.audioUrl ? 1 : 0);
                    return (
                        <div key={r.id} className="item">
                            <h3>{i + 1}. {r.title}</h3>
                            <p className="meta">
                                {typeLabel(r.type)} · {r.createdBy.name} · {formatAppDate(r.createdAt, 'dd/MM/yyyy HH:mm')}
                            </p>
                            {r.description && <p className="desc">{r.description}</p>}
                            {images.length > 0 && (
                                <div className="photos">
                                    {images.map((f) => <img key={f.id} src={f.externalUrl!} alt={f.name} />)}
                                </div>
                            )}
                            {others > 0 && <p className="extra">{others} anexo{others === 1 ? '' : 's'} (áudio, vídeo ou documento) não impresso{others === 1 ? '' : 's'} — ver no sistema.</p>}
                        </div>
                    );
                })}

                <p className="stamp">Gerado em {new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</p>
            </Doc>
        </PrintPortal>
    );
}
