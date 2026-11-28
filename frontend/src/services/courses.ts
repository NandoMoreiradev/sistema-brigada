// frontend/src/services/courses.ts
// Cliente da API de turmas/matrícula/presença (backend/src/courses).

import { api } from './api';
import type {
    Course,
    Room,
    ClassSession,
    ClassLogEntry,
    Enrollment,
    AttendanceRosterEntry,
    AttendanceStatus,
    EventStatus,
    Paginated,
} from '@/types';

export interface CreateCourseInput {
    title: string;
    location?: string;
    startDate: string;
    endDate?: string;
    category?: string;
    vacancies?: number;
    /** Critério de emissão automática do certificado (decisão 17, docs/decisoes.md). */
    minAttendancePercent?: number;
    requireAllLessonsWatched?: boolean;
    /** false = a academia emite os certificados manualmente. */
    autoIssueCertificates?: boolean;
    /** Validade em meses do certificado emitido nesta turma (decisão 19). */
    recyclingValidityMonths?: number;
    /** Curso sugerido para reciclagem quando o certificado desta turma vencer (decisão 19). */
    recommendedRecyclingCourseId?: string;
    /** Conteúdo programático (texto livre) — vira a 2ª página do PDF do certificado quando preenchido. */
    syllabus?: string;
    /** Nome do curso como sai no certificado; vazio = usa o título da turma. */
    certificateTitle?: string;
    /** Carga horária em horas, impressa no certificado. */
    workloadHours?: number;
    /** Modelo de certificado da turma; vazio = o padrão da academia. */
    certificateDesignId?: string;
    /** Sala pré-selecionada ao agendar uma aula nova desta turma. */
    defaultRoomId?: string;
    instructorUserIds?: string[];
}

/**
 * Na edição, `null` limpa o campo no backend (ex.: tirar a validade do certificado ou o limite
 * de vagas); `undefined` deixa como está.
 */
export type UpdateCourseInput = {
    [K in Exclude<keyof CreateCourseInput, 'instructorUserIds'>]?: CreateCourseInput[K] | null;
} & { status?: EventStatus };

/** Resumo do que há para copiar de uma turma e do que a turma de destino já tem. */
export interface CourseCopyPreview {
    source: {
        title: string;
        sessions: number;
        groups: number;
        activities: number;
        scheduleDays: number;
        modules: number;
        lessons: number;
        videos: number;
        files: number;
        /** Primeiro dia com algo datado (aula avulsa ou programação), `YYYY-MM-DD`. */
        firstDate: string | null;
    };
    target: { sessions: number; activities: number; modules: number };
}

export interface CourseCopyInput {
    sourceCourseId: string;
    startDate?: string;
    sessions: boolean;
    schedule: boolean;
    lessons: boolean;
}

export interface CourseCopyResult {
    sessions: { copied: number; skipped: number };
    schedule: { groups: number; activities: number; days: number };
    lessons: { modules: number; lessons: number };
    warnings: string[];
}

export const coursesApi = {
    list: async (search?: string) => {
        const { data } = await api.get<Paginated<Course>>('/courses', { params: { search, limit: 100 } });
        return data;
    },
    get: async (id: string) => {
        const { data } = await api.get<Course & { sessions: ClassSession[] }>(`/courses/${id}`);
        return data;
    },
    create: async (input: CreateCourseInput) => {
        const { data } = await api.post<Course>('/courses', input);
        return data;
    },
    update: async (id: string, input: UpdateCourseInput) => {
        const { data } = await api.patch<Course>(`/courses/${id}`, input);
        return data;
    },
    remove: async (id: string) => {
        await api.delete(`/courses/${id}`);
    },
    copyPreview: async (id: string, sourceCourseId: string) => {
        const { data } = await api.get<CourseCopyPreview>(`/courses/${id}/copy-preview`, { params: { sourceCourseId } });
        return data;
    },
    copyFrom: async (id: string, input: CourseCopyInput) => {
        const { data } = await api.post<CourseCopyResult>(`/courses/${id}/copy-from`, input);
        return data;
    },
    assignInstructor: async (id: string, userId: string) => {
        const { data } = await api.post<Course>(`/courses/${id}/instructors`, { userId });
        return data;
    },
    removeInstructor: async (id: string, userId: string) => {
        const { data } = await api.delete<Course>(`/courses/${id}/instructors/${userId}`);
        return data;
    },
};

export const roomsApi = {
    list: async () => {
        const { data } = await api.get<Room[]>('/rooms');
        return data;
    },
    create: async (input: { name: string; capacity?: number }) => {
        const { data } = await api.post<Room>('/rooms', input);
        return data;
    },
    /** Sem exclusão: "remover" é `active: false` (a sala pode ter aulas antigas). */
    update: async (id: string, input: { name?: string; capacity?: number | null; active?: boolean }) => {
        const { data } = await api.patch<Room>(`/rooms/${id}`, input);
        return data;
    },
};

export interface SessionInput {
    date: string;
    startTime: string;
    endTime: string;
    /** Na edição, `null` tira a sala da aula. */
    roomId?: string | null;
    /** Grupo da turma; `null` = turma inteira. */
    groupId?: string | null;
    /** Assunto da aula; string vazia limpa. */
    topic?: string;
    /** Professores escalados (subconjunto dos instrutores da turma); lista vazia = qualquer instrutor. */
    instructorIds?: string[];
}

export const classSessionsApi = {
    list: async (courseId: string) => {
        const { data } = await api.get<ClassSession[]>(`/courses/${courseId}/sessions`);
        return data;
    },
    create: async (courseId: string, input: SessionInput) => {
        const { data } = await api.post<ClassSession>(`/courses/${courseId}/sessions`, input);
        return data;
    },
    update: async (courseId: string, sessionId: string, input: Partial<SessionInput>) => {
        const { data } = await api.patch<ClassSession>(`/courses/${courseId}/sessions/${sessionId}`, input);
        return data;
    },
    remove: async (courseId: string, sessionId: string) => {
        await api.delete(`/courses/${courseId}/sessions/${sessionId}`);
    },
    upsertLog: async (courseId: string, sessionId: string, content: string) => {
        const { data } = await api.put<ClassLogEntry>(`/courses/${courseId}/sessions/${sessionId}/log`, { content });
        return data;
    },
    getAttendance: async (courseId: string, sessionId: string) => {
        const { data } = await api.get<AttendanceRosterEntry[]>(`/courses/${courseId}/sessions/${sessionId}/attendance`);
        return data;
    },
    markAttendance: async (
        courseId: string,
        sessionId: string,
        records: { enrollmentId: string; status: AttendanceStatus }[],
    ) => {
        const { data } = await api.put<AttendanceRosterEntry[]>(
            `/courses/${courseId}/sessions/${sessionId}/attendance`,
            { records },
        );
        return data;
    },
};

export interface CourseLesson {
    id: string;
    moduleId: string;
    title: string;
    content: string | null;
    duration: number | null;
    order: number;
    progress: Array<{ completed: boolean; watchedVideoIds: string[] }>;
    /** Vídeos da aula, em ordem. */
    videos: CourseLessonVideo[];
    /** Material de apoio (PDF, slides, planilha...). */
    files: CourseLessonFile[];
}

export interface CourseLessonVideo {
    id: string;
    lessonId: string;
    title: string | null;
    url: string;
    /** Presente = arquivo enviado (player embutido); ausente = link externo. */
    storageKey: string | null;
    order: number;
}

export interface CourseLessonVideoInput {
    id?: string;
    title?: string;
    url: string;
    storageKey?: string;
}

export interface CourseLessonFile {
    id: string;
    lessonId: string;
    name: string;
    storageKey: string | null;
    externalUrl: string | null;
    mimeType: string | null;
    size: number | null;
    createdAt: string;
}

export interface ModuleInstructor {
    userId: string;
    user: { id: string; name: string };
}

export interface CourseLessonInput {
    moduleId: string;
    title: string;
    content?: string;
    /** Lista completa: no update, substitui os vídeos da aula. */
    videos?: CourseLessonVideoInput[];
    duration?: number;
}

export interface CourseModuleWithLessons {
    id: string;
    courseId: string;
    title: string;
    order: number;
    /** Professores responsáveis. Vazio = qualquer instrutor da turma edita as aulas do módulo. */
    instructors: ModuleInstructor[];
    lessons: CourseLesson[];
}

export const courseModulesApi = {
    list: async (courseId: string) => {
        const { data } = await api.get<CourseModuleWithLessons[]>(`/courses/${courseId}/modules`);
        return data;
    },
    create: async (courseId: string, input: { title: string; order?: number }) => {
        const { data } = await api.post<CourseModuleWithLessons>(`/courses/${courseId}/modules`, input);
        return data;
    },
    update: async (courseId: string, moduleId: string, input: { title?: string; order?: number }) => {
        const { data } = await api.patch<CourseModuleWithLessons>(`/courses/${courseId}/modules/${moduleId}`, input);
        return data;
    },
    /** `ids`: todos os módulos da turma, na nova ordem. */
    reorder: async (courseId: string, ids: string[]) => {
        await api.put(`/courses/${courseId}/modules/reorder`, { ids });
    },
    setInstructors: async (courseId: string, moduleId: string, userIds: string[]) => {
        const { data } = await api.put<{ instructors: ModuleInstructor[] }>(`/courses/${courseId}/modules/${moduleId}/instructors`, { userIds });
        return data;
    },
    remove: async (courseId: string, moduleId: string) => {
        await api.delete(`/courses/${courseId}/modules/${moduleId}`);
    },
};

export const courseLessonsApi = {
    /** `ids`: todas as aulas ativas do módulo, na nova ordem. */
    reorder: async (courseId: string, moduleId: string, ids: string[]) => {
        await api.put(`/courses/${courseId}/lessons/reorder`, { moduleId, ids });
    },
    create: async (courseId: string, input: CourseLessonInput) => {
        const { data } = await api.post<CourseLesson>(`/courses/${courseId}/lessons`, input);
        return data;
    },
    update: async (courseId: string, lessonId: string, input: Partial<Omit<CourseLessonInput, 'moduleId'>>) => {
        const { data } = await api.patch<CourseLesson>(`/courses/${courseId}/lessons/${lessonId}`, input);
        return data;
    },
    remove: async (courseId: string, lessonId: string) => {
        await api.delete(`/courses/${courseId}/lessons/${lessonId}`);
    },
    markProgress: async (courseId: string, lessonId: string, completed: boolean) => {
        const { data } = await api.put(`/courses/${courseId}/lessons/${lessonId}/progress`, { completed });
        return data;
    },
    /** Vídeo enviado tocou até o fim; o backend conclui a aula quando todos os vídeos enviados foram vistos. */
    markVideoWatched: async (courseId: string, lessonId: string, videoId: string) => {
        const { data } = await api.put(`/courses/${courseId}/lessons/${lessonId}/progress`, { watchedVideoId: videoId });
        return data;
    },
    addFile: async (courseId: string, lessonId: string, input: { name: string; storageKey?: string; externalUrl?: string; mimeType?: string; size?: number }) => {
        const { data } = await api.post<CourseLessonFile>(`/courses/${courseId}/lessons/${lessonId}/files`, input);
        return data;
    },
    removeFile: async (courseId: string, lessonId: string, fileId: string) => {
        await api.delete(`/courses/${courseId}/lessons/${lessonId}/files/${fileId}`);
    },
};

export const enrollmentsApi = {
    list: async (courseId: string) => {
        const { data } = await api.get<Enrollment[]>(`/courses/${courseId}/enrollments`);
        return data;
    },
    enroll: async (courseId: string, userId: string) => {
        const { data } = await api.post<Enrollment>(`/courses/${courseId}/enrollments`, { userId });
        return data;
    },
    enrollBulk: async (courseId: string, userIds: string[]) => {
        const { data } = await api.post<Enrollment[]>(`/courses/${courseId}/enrollments/bulk`, { userIds });
        return data;
    },
    updateStatus: async (courseId: string, enrollmentId: string, status: string) => {
        const { data } = await api.patch<Enrollment>(`/courses/${courseId}/enrollments/${enrollmentId}`, { status });
        return data;
    },
    remove: async (courseId: string, enrollmentId: string) => {
        await api.delete(`/courses/${courseId}/enrollments/${enrollmentId}`);
    },
};
