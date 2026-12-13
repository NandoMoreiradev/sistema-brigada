// frontend/src/pages/event-detail/OccurrencesTab.tsx
//
// Aba Ocorrências: lista compacta (uma linha por relatório, com filtro por tipo) e ações atrás de
// um "⋯". Registrar é aberto a todos; editar exige ser o autor ou `events:manage`; remover exige
// `events:manage`.

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Paperclip, Pencil, Trash2, Volume2, ExternalLink, Stethoscope, ShieldAlert, Users, FileText, Image, Video, Eye, X, Printer, type LucideIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { ActionMenu, MoreButton, type MenuEntry } from '@/components/ui/ActionMenu';
import { Modal } from '@/components/ui/Modal';
import { Field, Label, Input, Select, Textarea, Form, FormActions, HelpText } from '@/components/ui/FormField';
import { Table, TableWrapper, Thead, Tr, Th, Td, EmptyState } from '@/components/ui/Table';
import { AudioRecorder } from '@/components/media/AudioRecorder';
import { occurrenceReportsApi, occurrenceReportFilesApi, type OccurrenceReport, type OccurrenceReportFile } from '@/services/events';
import { mediaApi } from '@/services/media';
import { toast } from '@/utils/toast';
import { useAuth } from '@/contexts/AuthContext';
import { hasPermission } from '@/utils/permissions';
import { formatAppDate } from '@/utils/datetime';
import { FilterChip } from '@/pages/course-detail/styles';
import { OccurrenceReportPrint } from './OccurrenceReportPrint';
import { OccurrenceDetailModal } from './OccurrenceDetailModal';
import { TabBar, BarGroup, CompactList, CompactRow, RowMain, InlineAction, TypeIcon } from './ListParts';

const OCCURRENCE_TYPES = [
    { value: 'MEDICAL', label: 'Médica' },
    { value: 'SAFETY', label: 'Segurança' },
    { value: 'BEHAVIORAL', label: 'Comportamental' },
    { value: 'GENERAL', label: 'Geral' },
];

const TYPE_ICON: Record<string, LucideIcon> = { MEDICAL: Stethoscope, SAFETY: ShieldAlert, BEHAVIORAL: Users, GENERAL: FileText };

function OccurrenceAudioPlayer({ url }: { url: string }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <InlineAction type="button" onClick={() => setOpen(true)}>
                <Volume2 size={13} /> Ouvir
            </InlineAction>
            <Modal open={open} onOpenChange={setOpen} title="Áudio da ocorrência">
                <audio src={url} controls style={{ width: '100%' }} />
            </Modal>
        </>
    );
}

const OCCURRENCE_FILE_ALLOWED_TYPES = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/x-matroska',
];
const OCCURRENCE_FILE_MAX_SIZE = 100 * 1024 * 1024; // 100MB — mesmo padrão de media.service.ts

function formatFileSize(bytes: number) {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentTypeIcon({ mimeType }: { mimeType?: string | null }) {
    if (mimeType?.startsWith('image/')) return <Image size={14} />;
    if (mimeType?.startsWith('video/')) return <Video size={14} />;
    return <FileText size={14} />;
}

function OccurrenceMediaPreview({ file }: { file: OccurrenceReportFile }) {
    const [open, setOpen] = useState(false);
    const isImage = file.mimeType?.startsWith('image/');
    const isVideo = file.mimeType?.startsWith('video/');
    if (!file.externalUrl || (!isImage && !isVideo)) return null;

    return (
        <>
            <InlineAction type="button" onClick={() => setOpen(true)}>
                <Eye size={13} /> Visualizar
            </InlineAction>
            <Modal open={open} onOpenChange={setOpen} title={file.name}>
                {isImage && (
                    <img
                        src={file.externalUrl}
                        alt={file.name}
                        style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: 8, display: 'block', margin: '0 auto' }}
                    />
                )}
                {isVideo && (
                    <video
                        src={file.externalUrl}
                        controls
                        style={{ width: '100%', maxHeight: '70vh', borderRadius: 8 }}
                    />
                )}
            </Modal>
        </>
    );
}

export function OccurrencesTab({ eventId }: { eventId: string }) {
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<OccurrenceReport | null>(null);
    const [audioFile, setAudioFile] = useState<File | null>(null);
    const [isUploadingAudio, setIsUploadingAudio] = useState(false);
    const [pendingFiles, setPendingFiles] = useState<File[]>([]);
    const [isUploadingPendingFiles, setIsUploadingPendingFiles] = useState(false);
    const pendingFileInputRef = useRef<HTMLInputElement | null>(null);
    const [typeFilter, setTypeFilter] = useState<string>('all');
    const [printing, setPrinting] = useState(false);
    const [viewing, setViewing] = useState<OccurrenceReport | null>(null);
    const [attachmentsFor, setAttachmentsFor] = useState<OccurrenceReport | null>(null);
    const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
    const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
    const queryClient = useQueryClient();
    const { user } = useAuth();
    // Registrar é aberto a todo mundo (quem está em campo percebe o incidente), mas
    // remover um relatório já registrado exige events:manage no backend.
    const canRemove = hasPermission(user, 'events:manage');
    const canEditReport = (r: OccurrenceReport) => r.createdByUserId === user?.id || canRemove;
    const { data: reports } = useQuery({ queryKey: ['events', eventId, 'occurrence-reports'], queryFn: () => occurrenceReportsApi.list(eventId) });
    const { register, handleSubmit, reset } = useForm<{ type: string; title: string; description: string }>();

    // Link direto (?ocorrencia=<id>): abre a ocorrência assim que a lista carrega e limpa o parâmetro,
    // para fechar o modal não reabri-lo.
    const [searchParams, setSearchParams] = useSearchParams();
    const linkedId = searchParams.get('ocorrencia');
    useEffect(() => {
        if (!linkedId || !reports) return;
        const found = reports.find((r) => r.id === linkedId);
        if (found) setViewing(found);
        else toast.error('Esta ocorrência não existe mais.');
        setSearchParams((prev) => { prev.delete('ocorrencia'); return prev; }, { replace: true });
    }, [linkedId, reports, setSearchParams]);

    const handleSelectPendingFiles = (fileList: FileList | null) => {
        if (!fileList || fileList.length === 0) return;
        const valid: File[] = [];
        for (const file of Array.from(fileList)) {
            if (!OCCURRENCE_FILE_ALLOWED_TYPES.includes(file.type)) {
                toast.error(`"${file.name}": tipo não permitido. Envie imagem, vídeo, PDF, DOC ou DOCX.`);
                continue;
            }
            if (file.size > OCCURRENCE_FILE_MAX_SIZE) {
                toast.error(`"${file.name}": tamanho máximo de 100MB.`);
                continue;
            }
            valid.push(file);
        }
        if (valid.length > 0) {
            setPendingFiles((prev) => [...prev, ...valid]);
        }
        if (pendingFileInputRef.current) {
            pendingFileInputRef.current.value = '';
        }
    };

    const saveMutation = useMutation({
        mutationFn: async (input: { type: string; title: string; description?: string }) => {
            let audioUrl = editing?.audioUrl ?? undefined;
            if (audioFile) {
                setIsUploadingAudio(true);
                try {
                    const { fileUrl } = await mediaApi.upload(audioFile, 'occurrence-audio');
                    audioUrl = fileUrl;
                } finally {
                    setIsUploadingAudio(false);
                }
            }
            const savedReport = editing
                ? await occurrenceReportsApi.update(eventId, editing.id, { ...input, audioUrl })
                : await occurrenceReportsApi.create(eventId, { ...input, audioUrl });

            if (pendingFiles.length > 0) {
                setIsUploadingPendingFiles(true);
                try {
                    for (const file of pendingFiles) {
                        const { fileUrl, storageKey } = await mediaApi.upload(file, 'occurrence-files');
                        await occurrenceReportFilesApi.create(eventId, savedReport.id, {
                            name: file.name,
                            storageKey,
                            externalUrl: fileUrl,
                            mimeType: file.type,
                        });
                    }
                } finally {
                    setIsUploadingPendingFiles(false);
                }
            }

            return savedReport;
        },
        onSuccess: (savedReport) => {
            toast.success(editing ? 'Relatório atualizado.' : 'Relatório registrado.');
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports'] });
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports', savedReport.id, 'files'] });
            setModalOpen(false);
            setAudioFile(null);
            setPendingFiles([]);
            setEditing(null);
        },
        onError: (error: any) => {
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports'] });
            toast.error(error?.response?.data?.message || error?.message || (editing ? 'Não foi possível atualizar o relatório.' : 'Não foi possível registrar o relatório.'));
        },
    });

    const removeMutation = useMutation({
        mutationFn: (reportId: string) => occurrenceReportsApi.remove(eventId, reportId),
        onSuccess: () => {
            toast.success('Relatório removido.');
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports'] });
        },
        onError: (error: any) => toast.error(error?.response?.data?.message || 'Não foi possível remover o relatório.'),
    });

    const { data: attachments } = useQuery({
        queryKey: ['events', eventId, 'occurrence-reports', attachmentsFor?.id, 'files'],
        queryFn: () => occurrenceReportFilesApi.list(eventId, attachmentsFor!.id),
        enabled: !!attachmentsFor,
    });

    const addAttachmentMutation = useMutation({
        mutationFn: async () => {
            if (!attachmentFile || !attachmentsFor) throw new Error('Selecione um arquivo.');
            if (!OCCURRENCE_FILE_ALLOWED_TYPES.includes(attachmentFile.type)) {
                throw new Error('Tipo de arquivo não permitido. Envie imagem, vídeo, PDF, DOC ou DOCX.');
            }
            if (attachmentFile.size > OCCURRENCE_FILE_MAX_SIZE) {
                throw new Error('O arquivo deve ter no máximo 100MB.');
            }
            setIsUploadingAttachment(true);
            try {
                const { fileUrl, storageKey } = await mediaApi.upload(attachmentFile, 'occurrence-files');
                return occurrenceReportFilesApi.create(eventId, attachmentsFor.id, {
                    name: attachmentFile.name,
                    storageKey,
                    externalUrl: fileUrl,
                    mimeType: attachmentFile.type,
                });
            } finally {
                setIsUploadingAttachment(false);
            }
        },
        onSuccess: () => {
            toast.success('Arquivo anexado.');
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports'] });
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports', attachmentsFor?.id, 'files'] });
            setAttachmentFile(null);
        },
        onError: (error: any) => toast.error(error?.response?.data?.message || error?.message || 'Não foi possível anexar o arquivo.'),
    });

    const removeAttachmentMutation = useMutation({
        mutationFn: (fileId: string) => occurrenceReportFilesApi.remove(eventId, attachmentsFor!.id, fileId),
        onSuccess: () => {
            toast.success('Anexo removido.');
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports'] });
            queryClient.invalidateQueries({ queryKey: ['events', eventId, 'occurrence-reports', attachmentsFor?.id, 'files'] });
        },
        onError: (error: any) => toast.error(error?.response?.data?.message || 'Não foi possível remover o anexo.'),
    });

    const canEditAttachments = attachmentsFor ? canEditReport(attachmentsFor) : false;

    const all = reports ?? [];
    const countByType = (type: string) => all.filter((r) => r.type === type).length;
    const listed = typeFilter === 'all' ? all : all.filter((r) => r.type === typeFilter);

    const openNew = () => {
        reset({ type: 'GENERAL', title: '', description: '' });
        setAudioFile(null);
        setPendingFiles([]);
        setEditing(null);
        setModalOpen(true);
    };
    const openEdit = (r: OccurrenceReport) => {
        reset({ type: r.type, title: r.title, description: r.description ?? '' });
        setAudioFile(null);
        setPendingFiles([]);
        setEditing(r);
        setModalOpen(true);
    };

    return (
        <>
            <TabBar>
                <BarGroup>
                    {all.length > 0 && (
                        <>
                            <FilterChip type="button" $active={typeFilter === 'all'} onClick={() => setTypeFilter('all')}>Todas ({all.length})</FilterChip>
                            {OCCURRENCE_TYPES.filter((t) => countByType(t.value) > 0).map((t) => (
                                <FilterChip key={t.value} type="button" $active={typeFilter === t.value} onClick={() => setTypeFilter(t.value)}>
                                    {t.label} ({countByType(t.value)})
                                </FilterChip>
                            ))}
                        </>
                    )}
                </BarGroup>
                <BarGroup>
                    {listed.length > 0 && (
                        <Button $variant="secondary" onClick={() => setPrinting(true)} disabled={printing}>
                            <Printer size={16} /> {printing ? 'Preparando…' : 'Relatório final'}
                        </Button>
                    )}
                    <Button onClick={openNew}><Plus size={16} /> Novo relatório</Button>
                </BarGroup>
            </TabBar>

            {all.length === 0 ? (
                <EmptyState>Nenhum relatório de ocorrência registrado.</EmptyState>
            ) : (
                <CompactList>
                    {listed.map((r) => {
                        const Icon = TYPE_ICON[r.type] ?? FileText;
                        const entries: MenuEntry[] = [{ label: 'Visualizar', icon: <Eye size={14} />, onSelect: () => setViewing(r) }, { label: 'Anexos', icon: <Paperclip size={14} />, onSelect: () => setAttachmentsFor(r) }];
                        if (canEditReport(r)) entries.push({ label: 'Editar', icon: <Pencil size={14} />, onSelect: () => openEdit(r) });
                        if (canRemove) {
                            entries.push({
                                label: 'Remover',
                                icon: <Trash2 size={14} />,
                                danger: true,
                                onSelect: () => { if (window.confirm(`Remover o relatório "${r.title}"?`)) removeMutation.mutate(r.id); },
                            });
                        }
                        return (
                            <CompactRow key={r.id}>
                                <TypeIcon title={OCCURRENCE_TYPES.find((t) => t.value === r.type)?.label ?? r.type}><Icon size={16} /></TypeIcon>
                                <RowMain onClick={() => setViewing(r)} style={{ cursor: 'pointer' }} title="Ver ocorrência">
                                    <span className="title">{r.title}</span>
                                    {r.description && <span className="desc">{r.description}</span>}
                                    <span className="meta">
                                        {OCCURRENCE_TYPES.find((t) => t.value === r.type)?.label ?? r.type} · {r.createdBy.name} · {formatAppDate(r.createdAt, 'dd/MM/yyyy HH:mm')}
                                    </span>
                                </RowMain>
                                {(r._count?.files ?? 0) > 0 && (
                                    <InlineAction type="button" onClick={() => setAttachmentsFor(r)} title="Ver anexos">
                                        <Paperclip size={13} /> {r._count!.files}
                                    </InlineAction>
                                )}
                                {r.audioUrl && <OccurrenceAudioPlayer url={r.audioUrl} />}
                                <ActionMenu trigger={<MoreButton label={`Ações de ${r.title}`} />} entries={entries} />
                            </CompactRow>
                        );
                    })}
                    {listed.length === 0 && <CompactRow><RowMain><span className="meta">Nenhuma ocorrência desse tipo.</span></RowMain></CompactRow>}
                </CompactList>
            )}

            {printing && (
                <OccurrenceReportPrint
                    eventId={eventId}
                    reports={listed}
                    typeLabel={(type) => OCCURRENCE_TYPES.find((t) => t.value === type)?.label ?? type}
                    onFinished={() => setPrinting(false)}
                />
            )}

            <OccurrenceDetailModal
                eventId={eventId}
                report={viewing}
                typeLabel={OCCURRENCE_TYPES.find((t) => t.value === viewing?.type)?.label ?? viewing?.type ?? ''}
                TypeIconComponent={TYPE_ICON[viewing?.type ?? ''] ?? FileText}
                onClose={() => setViewing(null)}
                onEdit={viewing && canEditReport(viewing) ? () => { const r = viewing; setViewing(null); openEdit(r); } : undefined}
                onManageAttachments={viewing && canEditReport(viewing) ? () => { const r = viewing; setViewing(null); setAttachmentsFor(r); } : undefined}
            />

            <Modal
                open={modalOpen}
                onOpenChange={setModalOpen}
                title={editing ? 'Editar relatório de ocorrência' : 'Novo relatório de ocorrência'}
            >
                <Form onSubmit={handleSubmit((data) => saveMutation.mutate(data))}>
                    <Field>
                        <Label htmlFor="type">Tipo</Label>
                        <Select id="type" {...register('type', { required: true })}>
                            {OCCURRENCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </Select>
                    </Field>
                    <Field>
                        <Label htmlFor="title">Título</Label>
                        <Input id="title" {...register('title', { required: true })} />
                    </Field>
                    <Field>
                        <Label htmlFor="description">Descrição</Label>
                        <Textarea id="description" {...register('description')} />
                    </Field>
                    <Field>
                        <Label>Áudio (opcional)</Label>
                        {editing?.audioUrl && !audioFile && (
                            <div style={{ marginBottom: 8 }}>
                                <OccurrenceAudioPlayer url={editing.audioUrl} />
                                <HelpText>Grave um novo áudio abaixo para substituir o atual.</HelpText>
                            </div>
                        )}
                        <AudioRecorder onRecorded={setAudioFile} disabled={saveMutation.isPending} />
                    </Field>
                    <Field>
                        <Label>Imagens, vídeos ou documentos (opcional)</Label>
                        <input
                            ref={pendingFileInputRef}
                            type="file"
                            multiple
                            accept={OCCURRENCE_FILE_ALLOWED_TYPES.join(',')}
                            style={{ display: 'none' }}
                            onChange={(e) => handleSelectPendingFiles(e.target.files)}
                            disabled={saveMutation.isPending}
                        />
                        <div>
                            <Button
                                type="button"
                                $variant="secondary"
                                disabled={saveMutation.isPending}
                                onClick={() => pendingFileInputRef.current?.click()}
                            >
                                <Paperclip size={16} /> Anexar foto, vídeo ou arquivo
                            </Button>
                        </div>
                        <HelpText>Imagens, vídeos (MP4, MOV, WebM, MKV), PDF, DOC ou DOCX, até 100MB cada.</HelpText>
                        {editing && (editing._count?.files ?? 0) > 0 && (
                            <HelpText>
                                Este relatório já possui {editing._count!.files} anexo(s). Novos arquivos serão adicionados a ele.
                            </HelpText>
                        )}
                        {pendingFiles.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                                {pendingFiles.map((file, idx) => (
                                    <div
                                        key={`${file.name}-${file.size}-${idx}`}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 8,
                                            padding: '6px 10px',
                                            borderRadius: 6,
                                            border: '1px solid #e2e8f0',
                                            fontSize: '0.8125rem',
                                        }}
                                    >
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
                                            <AttachmentTypeIcon mimeType={file.type} />
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                {file.name}
                                            </span>
                                            <span style={{ color: '#64748b', flexShrink: 0 }}>({formatFileSize(file.size)})</span>
                                        </span>
                                        <Button
                                            type="button"
                                            $variant="ghost"
                                            disabled={saveMutation.isPending}
                                            onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                                            title="Remover arquivo"
                                        >
                                            <X size={14} />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </Field>
                    <FormActions>
                        <Button type="button" $variant="secondary" onClick={() => setModalOpen(false)}>Cancelar</Button>
                        <Button type="submit" disabled={saveMutation.isPending}>
                            {isUploadingAudio
                                ? 'Enviando áudio...'
                                : isUploadingPendingFiles
                                  ? 'Enviando anexos...'
                                  : saveMutation.isPending
                                    ? 'Salvando...'
                                    : editing
                                      ? 'Salvar'
                                      : 'Registrar'}
                        </Button>
                    </FormActions>
                </Form>
            </Modal>

            <Modal
                open={!!attachmentsFor}
                onOpenChange={(open) => !open && setAttachmentsFor(null)}
                title={`Anexos — ${attachmentsFor?.title ?? ''}`}
            >
                <TableWrapper>
                    <Table>
                        <Thead><tr><Th>Nome</Th><Th>Link</Th>{canEditAttachments && <Th></Th>}</tr></Thead>
                        <tbody>
                            {(attachments ?? []).map((f: OccurrenceReportFile) => (
                                <Tr key={f.id}>
                                    <Td>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                            <AttachmentTypeIcon mimeType={f.mimeType} />
                                            {f.name}
                                        </span>
                                    </Td>
                                    <Td>
                                        {f.externalUrl ? (
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                                                <OccurrenceMediaPreview file={f} />
                                                <a href={f.externalUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                                    Abrir <ExternalLink size={12} />
                                                </a>
                                            </span>
                                        ) : '—'}
                                    </Td>
                                    {canEditAttachments && (
                                        <Td>
                                            <Button
                                                $variant="ghost"
                                                onClick={() => {
                                                    if (window.confirm(`Remover o anexo "${f.name}"?`)) {
                                                        removeAttachmentMutation.mutate(f.id);
                                                    }
                                                }}
                                            >
                                                <Trash2 size={14} />
                                            </Button>
                                        </Td>
                                    )}
                                </Tr>
                            ))}
                        </tbody>
                    </Table>
                    {(attachments ?? []).length === 0 && <EmptyState>Nenhum arquivo anexado ainda.</EmptyState>}
                </TableWrapper>

                {canEditAttachments && (
                    <Form onSubmit={(e) => { e.preventDefault(); addAttachmentMutation.mutate(); }} style={{ marginTop: '1rem' }}>
                        <Field>
                            <Label htmlFor="attachment-file">Anexar novo arquivo</Label>
                            <input
                                id="attachment-file"
                                type="file"
                                accept={OCCURRENCE_FILE_ALLOWED_TYPES.join(',')}
                                onChange={(e) => setAttachmentFile(e.target.files?.[0] ?? null)}
                            />
                            <HelpText>Imagens, vídeos (MP4, MOV, WebM, MKV), PDF, DOC ou DOCX, até 100MB.</HelpText>
                        </Field>
                        <FormActions>
                            <Button type="submit" disabled={!attachmentFile || addAttachmentMutation.isPending}>
                                {isUploadingAttachment ? 'Enviando...' : addAttachmentMutation.isPending ? 'Salvando...' : 'Anexar'}
                            </Button>
                        </FormActions>
                    </Form>
                )}
            </Modal>
        </>
    );
}
