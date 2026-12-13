// frontend/src/pages/event-detail/OccurrenceDetailModal.tsx
//
// Visualização (somente leitura) de uma ocorrência: descrição completa, áudio e anexos
// (imagens em miniatura, vídeos reproduzíveis, documentos como link). Editar/gerenciar anexos
// ficam como ações opcionais — quem chama decide se o usuário pode.

import { useState } from 'react';
import styled from 'styled-components';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Paperclip, ExternalLink, FileText, type LucideIcon } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Table';
import { occurrenceReportsApi, type OccurrenceReport, type OccurrenceReportFile } from '@/services/events';
import { formatAppDate } from '@/utils/datetime';

const Header = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
    margin-bottom: 0.9rem;
`;

const TypeBadge = styled.span`
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.15rem 0.6rem;
    border-radius: ${({ theme }) => theme.radii.pill};
    background: ${({ theme }) => theme.colors.primaryLight};
    color: ${({ theme }) => theme.colors.primary};
    font-size: 0.75rem;
    font-weight: 700;
`;

const Meta = styled.span`
    font-size: 0.8125rem;
    color: ${({ theme }) => theme.colors.textMuted};
`;

const Title = styled.h3`
    margin: 0 0 0.6rem;
    font-size: 1.125rem;
    color: ${({ theme }) => theme.colors.textDark};
`;

const Description = styled.p`
    margin: 0 0 1.1rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 0.9375rem;
    line-height: 1.5;
    color: ${({ theme }) => theme.colors.text};
`;

const SectionLabel = styled.div`
    margin: 0 0 0.4rem;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: ${({ theme }) => theme.colors.textMuted};
`;

const Section = styled.div`
    margin-bottom: 1.1rem;
`;

const Gallery = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 0.6rem;
`;

const Thumb = styled.button`
    padding: 0;
    border: 1px solid ${({ theme }) => theme.colors.borderLight};
    border-radius: ${({ theme }) => theme.radii.sm};
    background: ${({ theme }) => theme.colors.lightGray};
    overflow: hidden;
    cursor: pointer;
    aspect-ratio: 4 / 3;

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }
`;

const VideoBox = styled.video`
    width: 100%;
    max-height: 60vh;
    border-radius: ${({ theme }) => theme.radii.sm};
    background: #000;
`;

const DocLink = styled.a`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.7rem;
    border: 1px solid ${({ theme }) => theme.colors.borderLight};
    border-radius: ${({ theme }) => theme.radii.sm};
    color: ${({ theme }) => theme.colors.text};
    text-decoration: none;
    font-size: 0.8125rem;

    span {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    &:hover {
        background: ${({ theme }) => theme.colors.lightGray};
    }
`;

const Stack = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const Actions = styled.div`
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    flex-wrap: wrap;
`;

interface Props {
    eventId: string;
    /** Relatório aberto (da lista); `null` fecha o modal. */
    report: OccurrenceReport | null;
    typeLabel: string;
    TypeIconComponent: LucideIcon;
    onClose: () => void;
    /** Presente só se o usuário pode editar este relatório. */
    onEdit?: () => void;
    onManageAttachments?: () => void;
}

export function OccurrenceDetailModal({ eventId, report, typeLabel, TypeIconComponent, onClose, onEdit, onManageAttachments }: Props) {
    const [zoomed, setZoomed] = useState<OccurrenceReportFile | null>(null);
    const { data: detail, isLoading, isError } = useQuery({
        queryKey: ['events', eventId, 'occurrence-reports', report?.id, 'detail'],
        queryFn: () => occurrenceReportsApi.get(eventId, report!.id),
        enabled: !!report,
    });

    const files = detail?.files ?? [];
    const images = files.filter((f) => f.externalUrl && f.mimeType?.startsWith('image/'));
    const videos = files.filter((f) => f.externalUrl && f.mimeType?.startsWith('video/'));
    const documents = files.filter((f) => f.externalUrl && !f.mimeType?.startsWith('image/') && !f.mimeType?.startsWith('video/'));
    // Mostra já o que veio da lista; o detalhe só completa com os anexos.
    const shown = detail ?? report;

    return (
        <>
            <Modal open={!!report} onOpenChange={(open) => !open && onClose()} title="Ocorrência" width="640px">
                {shown && (
                    <>
                        <Header>
                            <TypeBadge><TypeIconComponent size={13} /> {typeLabel}</TypeBadge>
                            <Meta>{shown.createdBy.name} · {formatAppDate(shown.createdAt, 'dd/MM/yyyy HH:mm')}</Meta>
                        </Header>
                        <Title>{shown.title}</Title>
                        {shown.description ? <Description>{shown.description}</Description> : <Description><Meta>Sem descrição.</Meta></Description>}

                        {shown.audioUrl && (
                            <Section>
                                <SectionLabel>Áudio</SectionLabel>
                                <audio src={shown.audioUrl} controls style={{ width: '100%' }} />
                            </Section>
                        )}

                        {isLoading && (shown._count?.files ?? 0) > 0 && <Meta>Carregando anexos…</Meta>}
                        {isError && <Meta>Não foi possível carregar os anexos.</Meta>}

                        {images.length > 0 && (
                            <Section>
                                <SectionLabel>Imagens ({images.length})</SectionLabel>
                                <Gallery>
                                    {images.map((f) => (
                                        <Thumb key={f.id} type="button" onClick={() => setZoomed(f)} title={f.name}>
                                            <img src={f.externalUrl!} alt={f.name} loading="lazy" />
                                        </Thumb>
                                    ))}
                                </Gallery>
                            </Section>
                        )}

                        {videos.length > 0 && (
                            <Section>
                                <SectionLabel>Vídeos ({videos.length})</SectionLabel>
                                <Stack>
                                    {videos.map((f) => <VideoBox key={f.id} src={f.externalUrl!} controls preload="metadata" />)}
                                </Stack>
                            </Section>
                        )}

                        {documents.length > 0 && (
                            <Section>
                                <SectionLabel>Documentos ({documents.length})</SectionLabel>
                                <Stack>
                                    {documents.map((f) => (
                                        <DocLink key={f.id} href={f.externalUrl!} target="_blank" rel="noreferrer">
                                            <FileText size={16} />
                                            <span>{f.name}</span>
                                            <ExternalLink size={13} />
                                        </DocLink>
                                    ))}
                                </Stack>
                            </Section>
                        )}

                        {detail && files.length === 0 && !shown.audioUrl && <EmptyState>Sem anexos.</EmptyState>}

                        {(onEdit || onManageAttachments) && (
                            <Actions>
                                {onManageAttachments && (
                                    <Button type="button" $variant="secondary" onClick={onManageAttachments}><Paperclip size={14} /> Gerenciar anexos</Button>
                                )}
                                {onEdit && <Button type="button" onClick={onEdit}><Pencil size={14} /> Editar</Button>}
                            </Actions>
                        )}
                    </>
                )}
            </Modal>

            <Modal open={!!zoomed} onOpenChange={(open) => !open && setZoomed(null)} title={zoomed?.name ?? ''} width="900px">
                {zoomed && (
                    <img
                        src={zoomed.externalUrl!}
                        alt={zoomed.name}
                        style={{ maxWidth: '100%', maxHeight: '70vh', display: 'block', margin: '0 auto', borderRadius: 8 }}
                    />
                )}
            </Modal>
        </>
    );
}
