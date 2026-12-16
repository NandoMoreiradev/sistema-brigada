// frontend/src/services/payables.ts
//
// Cliente do contas a pagar (backend/src/payables). Valores monetários chegam como número com
// 2 casas; datas "só dia" (vencimento, emissão, pagamento) chegam como 'AAAA-MM-DD'.

import { api } from './api';

export type PayableDisplayStatus = 'OPEN' | 'PARTIAL' | 'OVERDUE' | 'PAID' | 'CANCELLED';
export type PayableListStatus = 'OPEN' | 'OVERDUE' | 'PAID' | 'CANCELLED';
export type PaymentMethod = 'PIX' | 'BOLETO' | 'TRANSFER' | 'CASH' | 'CARD' | 'OTHER';
export type PayableGroupKind = 'INSTALLMENT' | 'RECURRING';
export type EditScope = 'ONE' | 'FOLLOWING';

export interface Supplier {
    id: string;
    name: string;
    document: string | null;
    email: string | null;
    phone: string | null;
    paymentInfo: string | null;
    notes: string | null;
    active: boolean;
    _count?: { payables: number };
}

export interface ExpenseCategory {
    id: string;
    name: string;
    _count?: { payables: number };
}

export interface CostCenter {
    id: string;
    title: string;
    kind: 'TURMA' | 'ASSEMBLEIA' | 'CONGRESSO' | 'REUNIAO';
    startDate: string;
}

export interface PayableTotals {
    count: number;
    amount: number;
    paid: number;
    remaining: number;
}

export interface PayablesSummary {
    overdue: PayableTotals;
    dueToday: PayableTotals;
    next7Days: PayableTotals;
    paidThisMonth: { count: number; amount: number };
}

interface PayableBase {
    id: string;
    description: string;
    documentNumber: string | null;
    barcode: string | null;
    amount: number;
    paidAmount: number;
    remaining: number;
    dueDate: string;
    issueDate: string | null;
    competence: string | null;
    notes: string | null;
    status: 'OPEN' | 'PAID' | 'CANCELLED';
    displayStatus: PayableDisplayStatus;
    cancelledAt: string | null;
    cancelReason: string | null;
    groupId: string | null;
    groupKind: PayableGroupKind | null;
    groupIndex: number | null;
    groupCount: number | null;
    supplier: { id: string; name: string } | null;
    category: { id: string; name: string } | null;
    event: { id: string; title: string; kind: CostCenter['kind'] } | null;
}

export interface PayableListItem extends PayableBase {
    filesCount: number;
}

export interface PayablePayment {
    id: string;
    amount: number;
    interest: number;
    discount: number;
    /** O que saiu do caixa: amount + interest - discount. */
    totalPaid: number;
    paidAt: string;
    method: PaymentMethod;
    notes: string | null;
    proofUrl: string | null;
    proofName: string | null;
    createdAt: string;
    createdByName: string | null;
    reversedAt: string | null;
    reversedByName: string | null;
    reverseReason: string | null;
}

export interface PayableFile {
    id: string;
    name: string;
    url: string;
    mimeType: string | null;
    createdAt: string;
    uploadedByName: string | null;
}

export interface PayableDetail extends PayableBase {
    supplier: (Pick<Supplier, 'id' | 'name' | 'document' | 'email' | 'phone' | 'paymentInfo'>) | null;
    createdByName: string | null;
    createdAt: string;
    payments: PayablePayment[];
    files: PayableFile[];
}

export interface ListPayablesParams {
    status?: PayableListStatus;
    dueFrom?: string;
    dueTo?: string;
    supplierId?: string;
    categoryId?: string;
    eventId?: string;
    search?: string;
    order?: 'asc' | 'desc';
    page?: number;
    limit?: number;
}

export interface PayablesPage {
    items: PayableListItem[];
    total: number;
    page: number;
    limit: number;
    totals: PayableTotals;
}

export interface CreatePayableInput {
    description: string;
    amount: number;
    dueDate: string;
    issueDate?: string;
    competence?: string;
    supplierId?: string;
    categoryId?: string;
    eventId?: string;
    documentNumber?: string;
    barcode?: string;
    notes?: string;
    repeat?: { kind: PayableGroupKind; count: number };
}

/** `null` limpa o campo; ausente mantém. */
export interface UpdatePayableInput {
    description?: string;
    amount?: number;
    dueDate?: string;
    issueDate?: string | null;
    competence?: string | null;
    supplierId?: string | null;
    categoryId?: string | null;
    eventId?: string | null;
    documentNumber?: string | null;
    barcode?: string | null;
    notes?: string | null;
    scope?: EditScope;
}

export interface CreatePaymentInput {
    amount: number;
    interest?: number;
    discount?: number;
    paidAt: string;
    method: PaymentMethod;
    notes?: string;
    proofKey?: string;
    proofUrl?: string;
    proofName?: string;
}

export interface SupplierInput {
    name: string;
    document?: string | null;
    email?: string | null;
    phone?: string | null;
    paymentInfo?: string | null;
    notes?: string | null;
    active?: boolean;
}

export interface PayableAlertSettings {
    enabled: boolean;
    /** Hora do envio (0–23), no fuso de Brasília. */
    sendHour: number;
    /** Avisa as contas que vencem nos próximos N dias; as vencidas sempre entram. */
    daysAhead: number;
    emailEnabled: boolean;
    /** true enquanto a academia nunca salvou: vale o padrão. */
    isDefault: boolean;
}

export const payablesApi = {
    list: async (params: ListPayablesParams) => {
        const { data } = await api.get<PayablesPage>('/payables', { params });
        return data;
    },
    summary: async () => {
        const { data } = await api.get<PayablesSummary>('/payables/summary');
        return data;
    },
    costCenters: async (search?: string) => {
        const { data } = await api.get<CostCenter[]>('/payables/cost-centers', { params: { search } });
        return data;
    },
    get: async (id: string) => {
        const { data } = await api.get<PayableDetail>(`/payables/${id}`);
        return data;
    },
    create: async (input: CreatePayableInput) => {
        const { data } = await api.post<PayableListItem[]>('/payables', input);
        return data;
    },
    update: async (id: string, input: UpdatePayableInput) => {
        const { data } = await api.patch<PayableDetail>(`/payables/${id}`, input);
        return data;
    },
    cancel: async (id: string, input: { reason?: string; scope?: EditScope }) => {
        const { data } = await api.post<{ cancelled: number; payable: PayableDetail }>(`/payables/${id}/cancel`, input);
        return data;
    },
    reopen: async (id: string) => {
        const { data } = await api.post<PayableDetail>(`/payables/${id}/reopen`);
        return data;
    },
    addPayment: async (id: string, input: CreatePaymentInput) => {
        const { data } = await api.post<PayableDetail>(`/payables/${id}/payments`, input);
        return data;
    },
    reversePayment: async (id: string, paymentId: string, reason?: string) => {
        const { data } = await api.post<PayableDetail>(`/payables/${id}/payments/${paymentId}/reverse`, { reason });
        return data;
    },
    addFile: async (id: string, input: { name: string; storageKey: string; url: string; mimeType?: string }) => {
        const { data } = await api.post<PayableDetail>(`/payables/${id}/files`, input);
        return data;
    },
    removeFile: async (id: string, fileId: string) => {
        const { data } = await api.delete<PayableDetail>(`/payables/${id}/files/${fileId}`);
        return data;
    },

    suppliers: {
        list: async (params: { search?: string; includeInactive?: boolean } = {}) => {
            const { data } = await api.get<Supplier[]>('/payable-suppliers', { params });
            return data;
        },
        create: async (input: SupplierInput) => {
            const { data } = await api.post<Supplier>('/payable-suppliers', input);
            return data;
        },
        update: async (id: string, input: Partial<SupplierInput>) => {
            const { data } = await api.patch<Supplier>(`/payable-suppliers/${id}`, input);
            return data;
        },
        remove: async (id: string) => {
            const { data } = await api.delete<{ id: string }>(`/payable-suppliers/${id}`);
            return data;
        },
    },

    alertSettings: {
        get: async () => {
            const { data } = await api.get<PayableAlertSettings>('/payables/alert-settings');
            return data;
        },
        save: async (values: Omit<PayableAlertSettings, 'isDefault'>) => {
            const { data } = await api.put<PayableAlertSettings>('/payables/alert-settings', values);
            return data;
        },
    },

    categories: {
        list: async () => {
            const { data } = await api.get<ExpenseCategory[]>('/payable-categories');
            return data;
        },
        create: async (name: string) => {
            const { data } = await api.post<ExpenseCategory>('/payable-categories', { name });
            return data;
        },
        rename: async (id: string, name: string) => {
            const { data } = await api.patch<ExpenseCategory>(`/payable-categories/${id}`, { name });
            return data;
        },
        remove: async (id: string) => {
            const { data } = await api.delete<{ id: string }>(`/payable-categories/${id}`);
            return data;
        },
        addSuggested: async () => {
            const { data } = await api.post<{ created: number }>('/payable-categories/suggested');
            return data;
        },
    },
};
