// backend/src/payables/payables.service.ts
//
// Contas a pagar (decisão 80 do docs/decisoes.md). Lançamento direto, sem aprovação; vale para
// toda academia (não depende de `Organization.enabledModules`); permissão `payables:manage`.
//
// Modelo de status: só OPEN/PAID/CANCELLED são gravados. "Vencida" e "parcial" são derivados do
// vencimento e de `paidAmount` (ver payable.utils.ts). `paidAmount` é mantido em transação a cada
// baixa/estorno (soma de PayablePayment.amount não estornados).
//
// Nada é apagado: conta errada é CANCELADA (e pode ser reaberta), baixa errada é ESTORNADA.

import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PayableGroupKind, PayableStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { appTodayAsDateOnly } from '../common/datetime';
import { CreatePayableDto } from './dto/create-payable.dto';
import { UpdatePayableDto } from './dto/update-payable.dto';
import { CancelPayableDto } from './dto/cancel-payable.dto';
import { ListPayablesDto } from './dto/list-payables.dto';
import { CreatePayablePaymentDto } from './dto/payable-payment.dto';
import { CreatePayableFileDto } from './dto/create-payable-file.dto';
import {
    addDays,
    derivePayableStatus,
    formatDateOnly,
    fromCents,
    parseDateOnly,
    planGroup,
    toCents,
    toMoney,
} from './payable.utils';

/** Contexto de upload do anexo/comprovante (media/dto/generate-presigned-url.dto.ts). */
const FILE_CONTEXT = 'payable-files';

const listInclude = {
    supplier: { select: { id: true, name: true } },
    category: { select: { id: true, name: true } },
    event: { select: { id: true, title: true, kind: true } },
    _count: { select: { files: true } },
} satisfies Prisma.PayableInclude;

const detailInclude = {
    supplier: { select: { id: true, name: true, document: true, email: true, phone: true, paymentInfo: true } },
    category: { select: { id: true, name: true } },
    event: { select: { id: true, title: true, kind: true } },
    payments: { orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }] },
    files: { orderBy: { createdAt: 'desc' } },
} satisfies Prisma.PayableInclude;

type ListRow = Prisma.PayableGetPayload<{ include: typeof listInclude }>;
type DetailRow = Prisma.PayableGetPayload<{ include: typeof detailInclude }>;
type Tx = Prisma.TransactionClient;

type Totals = { count: number; amount: number; paid: number; remaining: number };

@Injectable()
export class PayablesService {
    constructor(private readonly prisma: PrismaService) {}

    /* ===================== leitura ===================== */

    async findAll(organizationId: string, query: ListPayablesDto) {
        const today = appTodayAsDateOnly();
        const where = this.buildWhere(organizationId, query, today);
        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        const order = query.order ?? (query.status === 'PAID' || query.status === 'CANCELLED' ? 'desc' : 'asc');

        const [rows, total, totals] = await Promise.all([
            this.prisma.payable.findMany({
                where,
                include: listInclude,
                orderBy: [{ dueDate: order }, { createdAt: order }],
                skip: (page - 1) * limit,
                take: limit,
            }),
            this.prisma.payable.count({ where }),
            this.computeTotals(where, query.status === 'CANCELLED'),
        ]);

        return {
            items: rows.map((row) => this.serializeListRow(row, today)),
            total,
            page,
            limit,
            totals,
        };
    }

    /** Cartões do topo da tela: o que exige atenção, sem depender dos filtros da lista. */
    async summary(organizationId: string) {
        const today = appTodayAsDateOnly();
        const open: Prisma.PayableWhereInput = { organizationId, status: PayableStatus.OPEN };
        const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
        const nextMonthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));

        const [overdue, dueToday, next7Days, paid] = await Promise.all([
            this.computeTotals({ ...open, dueDate: { lt: today } }),
            this.computeTotals({ ...open, dueDate: today }),
            this.computeTotals({ ...open, dueDate: { gt: today, lte: addDays(today, 7) } }),
            this.prisma.payablePayment.aggregate({
                where: { reversedAt: null, paidAt: { gte: monthStart, lt: nextMonthStart }, payable: { organizationId } },
                _sum: { amount: true, interest: true, discount: true },
                _count: true,
            }),
        ]);

        const cashOut = toCents(toMoney(paid._sum.amount)) + toCents(toMoney(paid._sum.interest)) - toCents(toMoney(paid._sum.discount));
        return {
            overdue,
            dueToday,
            next7Days,
            paidThisMonth: { count: paid._count, amount: fromCents(cashOut) },
        };
    }

    /**
     * O que o aviso diário precisa saber: vencidas, vencem hoje e vencem nos próximos `daysAhead` dias
     * (sem contar as de hoje). Só contas em aberto, no mesmo critério dos cartões da tela.
     */
    async attentionTotals(organizationId: string, daysAhead: number, today = appTodayAsDateOnly()) {
        const open: Prisma.PayableWhereInput = { organizationId, status: PayableStatus.OPEN };
        const [overdue, dueToday, upcoming] = await Promise.all([
            this.computeTotals({ ...open, dueDate: { lt: today } }),
            this.computeTotals({ ...open, dueDate: today }),
            daysAhead > 0 ? this.computeTotals({ ...open, dueDate: { gt: today, lte: addDays(today, daysAhead) } }) : Promise.resolve(null),
        ]);
        return { overdue, dueToday, upcoming };
    }

    /** Turmas e eventos da academia, pra escolher o centro de custo. */
    async listCostCenters(organizationId: string, search?: string) {
        const events = await this.prisma.event.findMany({
            where: {
                organizationId,
                ...(search?.trim() ? { title: { contains: search.trim(), mode: 'insensitive' } } : {}),
            },
            select: { id: true, title: true, kind: true, startDate: true },
            orderBy: { startDate: 'desc' },
            take: 100,
        });
        return events.map((event) => ({ ...event, startDate: event.startDate.toISOString() }));
    }

    async findOne(id: string, organizationId: string) {
        const row = await this.prisma.payable.findFirst({ where: { id, organizationId }, include: detailInclude });
        if (!row) throw new NotFoundException('Conta não encontrada.');
        return this.serializeDetail(row);
    }

    /* ===================== criação ===================== */

    async create(organizationId: string, userId: string, dto: CreatePayableDto) {
        await this.assertReferences(organizationId, dto);
        const dueDate = parseDateOnly(dto.dueDate, 'Vencimento');
        const issueDate = dto.issueDate ? parseDateOnly(dto.issueDate, 'Emissão') : null;
        if (issueDate && issueDate.getTime() > dueDate.getTime()) {
            throw new BadRequestException('A emissão não pode ser depois do vencimento.');
        }

        const common = {
            organizationId,
            supplierId: dto.supplierId ?? null,
            categoryId: dto.categoryId ?? null,
            eventId: dto.eventId ?? null,
            description: dto.description.trim(),
            documentNumber: dto.documentNumber?.trim() || null,
            barcode: dto.barcode?.replace(/\s+/g, ' ').trim() || null,
            issueDate,
            notes: dto.notes?.trim() || null,
            createdByUserId: userId,
        };
        const amountCents = toCents(dto.amount);

        if (!dto.repeat) {
            const created = await this.prisma.payable.create({
                data: { ...common, amount: fromCents(amountCents), dueDate, competence: dto.competence ?? null },
                include: listInclude,
            });
            return [this.serializeListRow(created, appTodayAsDateOnly())];
        }

        const plan = planGroup({
            kind: dto.repeat.kind as PayableGroupKind,
            count: dto.repeat.count,
            amountCents,
            firstDueDate: dueDate,
            competence: dto.competence ?? null,
        });
        const groupId = randomUUID();
        const today = appTodayAsDateOnly();

        const created = await this.prisma.$transaction(
            plan.map((item) =>
                this.prisma.payable.create({
                    data: {
                        ...common,
                        amount: fromCents(item.amountCents),
                        dueDate: item.dueDate,
                        competence: item.competence,
                        groupId,
                        groupKind: dto.repeat!.kind as PayableGroupKind,
                        groupIndex: item.index,
                        groupCount: plan.length,
                    },
                    include: listInclude,
                }),
            ),
        );
        return created.map((row) => this.serializeListRow(row, today));
    }

    /* ===================== edição / cancelamento ===================== */

    async update(id: string, organizationId: string, dto: UpdatePayableDto) {
        const payable = await this.requirePayable(id, organizationId);
        if (payable.status === PayableStatus.CANCELLED) {
            throw new ConflictException('Conta cancelada não pode ser editada. Reabra a conta primeiro.');
        }
        const touchesMoneyOrDate = dto.amount !== undefined || dto.dueDate !== undefined;
        if (payable.status === PayableStatus.PAID && touchesMoneyOrDate) {
            throw new ConflictException('Conta paga: estorne o pagamento antes de alterar o valor ou o vencimento.');
        }
        await this.assertReferences(organizationId, dto);

        const scope = dto.scope ?? 'ONE';
        if (scope === 'FOLLOWING' && (!payable.groupId || payable.groupIndex === null)) {
            throw new BadRequestException('Esta conta não faz parte de um grupo de parcelas ou recorrência.');
        }

        const own: Prisma.PayableUncheckedUpdateInput = {};
        const shared: Prisma.PayableUncheckedUpdateInput = {};
        if (dto.description !== undefined) shared.description = dto.description.trim();
        if (dto.supplierId !== undefined) shared.supplierId = dto.supplierId;
        if (dto.categoryId !== undefined) shared.categoryId = dto.categoryId;
        if (dto.eventId !== undefined) shared.eventId = dto.eventId;
        if (dto.notes !== undefined) shared.notes = dto.notes?.trim() || null;
        if (dto.documentNumber !== undefined) own.documentNumber = dto.documentNumber?.trim() || null;
        if (dto.barcode !== undefined) own.barcode = dto.barcode?.replace(/\s+/g, ' ').trim() || null;
        if (dto.competence !== undefined) own.competence = dto.competence;
        if (dto.issueDate !== undefined) own.issueDate = dto.issueDate ? parseDateOnly(dto.issueDate, 'Emissão') : null;
        if (dto.dueDate !== undefined) own.dueDate = parseDateOnly(dto.dueDate, 'Vencimento');

        const dueDate = (own.dueDate as Date | undefined) ?? payable.dueDate;
        const issueDate = own.issueDate !== undefined ? (own.issueDate as Date | null) : payable.issueDate;
        if (issueDate && issueDate.getTime() > dueDate.getTime()) {
            throw new BadRequestException('A emissão não pode ser depois do vencimento.');
        }

        await this.prisma.$transaction(async (tx) => {
            await this.applyEdit(tx, payable, { ...own, ...shared }, dto.amount);

            if (scope === 'FOLLOWING') {
                const followers = await tx.payable.findMany({
                    where: {
                        organizationId,
                        groupId: payable.groupId!,
                        groupIndex: { gt: payable.groupIndex! },
                        status: PayableStatus.OPEN,
                    },
                });
                // O valor só acompanha nas recorrências; numa compra parcelada cada parcela tem o seu.
                const followerAmount = payable.groupKind === PayableGroupKind.RECURRING ? dto.amount : undefined;
                for (const follower of followers) {
                    const amountFits = followerAmount === undefined || toCents(followerAmount) >= toCents(Number(follower.paidAmount));
                    await this.applyEdit(tx, follower, shared, amountFits ? followerAmount : undefined);
                }
            }
        });

        return this.findOne(id, organizationId);
    }

    async cancel(id: string, organizationId: string, dto: CancelPayableDto) {
        const payable = await this.requirePayable(id, organizationId);
        if (payable.status === PayableStatus.CANCELLED) throw new ConflictException('Esta conta já está cancelada.');
        if (toCents(Number(payable.paidAmount)) > 0) {
            throw new ConflictException('Esta conta tem pagamentos. Estorne os pagamentos antes de cancelar.');
        }
        const scope = dto.scope ?? 'ONE';
        if (scope === 'FOLLOWING' && (!payable.groupId || payable.groupIndex === null)) {
            throw new BadRequestException('Esta conta não faz parte de um grupo de parcelas ou recorrência.');
        }

        const data = { status: PayableStatus.CANCELLED, cancelledAt: new Date(), cancelReason: dto.reason?.trim() || null };
        const cancelled = await this.prisma.$transaction(async (tx) => {
            await tx.payable.update({ where: { id }, data });
            if (scope !== 'FOLLOWING') return 1;
            // Só as em aberto e sem nenhum pagamento: nunca cancela por baixo de uma baixa.
            const followers = await tx.payable.updateMany({
                where: {
                    organizationId,
                    groupId: payable.groupId!,
                    groupIndex: { gt: payable.groupIndex! },
                    status: PayableStatus.OPEN,
                    paidAmount: 0,
                },
                data,
            });
            return 1 + followers.count;
        });

        return { cancelled, payable: await this.findOne(id, organizationId) };
    }

    async reopen(id: string, organizationId: string) {
        const payable = await this.requirePayable(id, organizationId);
        if (payable.status !== PayableStatus.CANCELLED) throw new ConflictException('Só uma conta cancelada pode ser reaberta.');
        await this.prisma.payable.update({
            where: { id },
            data: { status: PayableStatus.OPEN, cancelledAt: null, cancelReason: null },
        });
        return this.findOne(id, organizationId);
    }

    /* ===================== baixas ===================== */

    async addPayment(id: string, organizationId: string, userId: string, dto: CreatePayablePaymentDto) {
        const paidAt = parseDateOnly(dto.paidAt, 'Data do pagamento');
        const amountCents = toCents(dto.amount);
        const interestCents = toCents(dto.interest ?? 0);
        const discountCents = toCents(dto.discount ?? 0);
        if (discountCents > amountCents + interestCents) {
            throw new BadRequestException('O desconto não pode ser maior que o valor pago somado aos juros.');
        }
        if (dto.proofKey) this.assertOwnFile(dto.proofKey, organizationId);

        await this.prisma.$transaction(async (tx) => {
            // Relê dentro da transação: o saldo que vale é o de agora, não o da tela de quem abriu o modal.
            const payable = await tx.payable.findFirst({ where: { id, organizationId } });
            if (!payable) throw new NotFoundException('Conta não encontrada.');
            if (payable.status === PayableStatus.CANCELLED) throw new ConflictException('Conta cancelada não recebe pagamento.');
            if (payable.status === PayableStatus.PAID) throw new ConflictException('Esta conta já está paga.');

            const remainingCents = toCents(Number(payable.amount)) - toCents(Number(payable.paidAmount));
            if (amountCents > remainingCents) {
                throw new BadRequestException(`O valor pago passa do saldo em aberto (R$ ${fromCents(remainingCents).toFixed(2).replace('.', ',')}).`);
            }

            await tx.payablePayment.create({
                data: {
                    payableId: id,
                    amount: fromCents(amountCents),
                    interest: fromCents(interestCents),
                    discount: fromCents(discountCents),
                    paidAt,
                    method: dto.method,
                    notes: dto.notes?.trim() || null,
                    proofKey: dto.proofKey ?? null,
                    proofUrl: dto.proofKey ? (dto.proofUrl ?? null) : null,
                    proofName: dto.proofKey ? (dto.proofName ?? null) : null,
                    createdByUserId: userId,
                },
            });
            await tx.payable.update({
                where: { id },
                data: {
                    paidAmount: fromCents(toCents(Number(payable.paidAmount)) + amountCents),
                    status: amountCents === remainingCents ? PayableStatus.PAID : PayableStatus.OPEN,
                },
            });
        });

        return this.findOne(id, organizationId);
    }

    async reversePayment(id: string, paymentId: string, organizationId: string, userId: string, reason?: string) {
        await this.prisma.$transaction(async (tx) => {
            const payable = await tx.payable.findFirst({ where: { id, organizationId } });
            if (!payable) throw new NotFoundException('Conta não encontrada.');
            const payment = await tx.payablePayment.findFirst({ where: { id: paymentId, payableId: id } });
            if (!payment) throw new NotFoundException('Pagamento não encontrado.');
            if (payment.reversedAt) throw new ConflictException('Este pagamento já foi estornado.');

            await tx.payablePayment.update({
                where: { id: paymentId },
                data: { reversedAt: new Date(), reversedByUserId: userId, reverseReason: reason?.trim() || null },
            });
            const newPaidCents = Math.max(0, toCents(Number(payable.paidAmount)) - toCents(Number(payment.amount)));
            await tx.payable.update({
                where: { id },
                data: {
                    paidAmount: fromCents(newPaidCents),
                    // Cancelada continua cancelada; paga volta a ficar em aberto.
                    status: payable.status === PayableStatus.CANCELLED ? PayableStatus.CANCELLED : PayableStatus.OPEN,
                },
            });
        });

        return this.findOne(id, organizationId);
    }

    /* ===================== anexos ===================== */

    async addFile(id: string, organizationId: string, userId: string, dto: CreatePayableFileDto) {
        await this.requirePayable(id, organizationId);
        this.assertOwnFile(dto.storageKey, organizationId);
        await this.prisma.payableFile.create({
            data: { payableId: id, name: dto.name.trim(), storageKey: dto.storageKey, url: dto.url, mimeType: dto.mimeType ?? null, uploadedByUserId: userId },
        });
        return this.findOne(id, organizationId);
    }

    async removeFile(id: string, fileId: string, organizationId: string) {
        await this.requirePayable(id, organizationId);
        const file = await this.prisma.payableFile.findFirst({ where: { id: fileId, payableId: id } });
        if (!file) throw new NotFoundException('Anexo não encontrado.');
        await this.prisma.payableFile.delete({ where: { id: fileId } });
        return this.findOne(id, organizationId);
    }

    /* ===================== internos ===================== */

    private async requirePayable(id: string, organizationId: string) {
        const payable = await this.prisma.payable.findFirst({ where: { id, organizationId } });
        if (!payable) throw new NotFoundException('Conta não encontrada.');
        return payable;
    }

    /**
     * Aplica uma edição a uma conta, cuidando do valor: não pode ficar abaixo do que já foi pago,
     * e igualar o pago a quita (ou, ao subir o valor de uma paga, reabre).
     */
    private async applyEdit(tx: Tx, payable: Prisma.PayableGetPayload<object>, data: Prisma.PayableUncheckedUpdateInput, newAmount?: number) {
        const patch: Prisma.PayableUncheckedUpdateInput = { ...data };
        if (newAmount !== undefined) {
            const newCents = toCents(newAmount);
            const paidCents = toCents(Number(payable.paidAmount));
            if (newCents < paidCents) {
                throw new BadRequestException(`O valor não pode ser menor que o já pago (R$ ${fromCents(paidCents).toFixed(2).replace('.', ',')}).`);
            }
            patch.amount = fromCents(newCents);
            patch.status = paidCents > 0 && newCents === paidCents ? PayableStatus.PAID : PayableStatus.OPEN;
        }
        if (Object.keys(patch).length === 0) return;
        await tx.payable.update({ where: { id: payable.id }, data: patch });
    }

    /** Fornecedor, categoria e centro de custo precisam ser desta academia. */
    private async assertReferences(organizationId: string, refs: { supplierId?: string | null; categoryId?: string | null; eventId?: string | null }) {
        const [supplier, category, event] = await Promise.all([
            refs.supplierId ? this.prisma.supplier.findFirst({ where: { id: refs.supplierId, organizationId }, select: { id: true, active: true } }) : null,
            refs.categoryId ? this.prisma.expenseCategory.findFirst({ where: { id: refs.categoryId, organizationId }, select: { id: true } }) : null,
            refs.eventId ? this.prisma.event.findFirst({ where: { id: refs.eventId, organizationId }, select: { id: true } }) : null,
        ]);
        if (refs.supplierId && !supplier) throw new BadRequestException('Fornecedor não encontrado nesta organização.');
        if (refs.supplierId && supplier && !supplier.active) throw new BadRequestException('Este fornecedor está inativo. Reative-o para lançar novas contas.');
        if (refs.categoryId && !category) throw new BadRequestException('Categoria não encontrada nesta organização.');
        if (refs.eventId && !event) throw new BadRequestException('Turma ou evento não encontrado nesta organização.');
    }

    /** A chave do arquivo carrega a organização (`payable-files/<orgId>/...`): impede apontar pro arquivo de outra academia. */
    private assertOwnFile(storageKey: string, organizationId: string) {
        if (!storageKey.startsWith(`${FILE_CONTEXT}/${organizationId}/`)) {
            throw new BadRequestException('Arquivo inválido.');
        }
    }

    private buildWhere(organizationId: string, query: ListPayablesDto, today: Date): Prisma.PayableWhereInput {
        const and: Prisma.PayableWhereInput[] = [];

        switch (query.status) {
            case 'OPEN':
                and.push({ status: PayableStatus.OPEN });
                break;
            case 'OVERDUE':
                and.push({ status: PayableStatus.OPEN, dueDate: { lt: today } });
                break;
            case 'PAID':
                and.push({ status: PayableStatus.PAID });
                break;
            case 'CANCELLED':
                and.push({ status: PayableStatus.CANCELLED });
                break;
        }

        if (query.dueFrom || query.dueTo) {
            and.push({
                dueDate: {
                    ...(query.dueFrom ? { gte: parseDateOnly(query.dueFrom, 'Vencimento inicial') } : {}),
                    ...(query.dueTo ? { lte: parseDateOnly(query.dueTo, 'Vencimento final') } : {}),
                },
            });
        }
        if (query.supplierId) and.push({ supplierId: query.supplierId });
        if (query.categoryId) and.push({ categoryId: query.categoryId });
        if (query.eventId) and.push({ eventId: query.eventId });

        const search = query.search?.trim();
        if (search) {
            and.push({
                OR: [
                    { description: { contains: search, mode: 'insensitive' } },
                    { documentNumber: { contains: search, mode: 'insensitive' } },
                    { supplier: { name: { contains: search, mode: 'insensitive' } } },
                ],
            });
        }

        return { organizationId, AND: and };
    }

    /** Totais do conjunto filtrado. Cancelada não conta como dívida (só quando é o filtro escolhido). */
    private async computeTotals(where: Prisma.PayableWhereInput, onlyCancelled = false): Promise<Totals> {
        const scoped: Prisma.PayableWhereInput = onlyCancelled ? where : { AND: [where, { status: { not: PayableStatus.CANCELLED } }] };
        const result = await this.prisma.payable.aggregate({ where: scoped, _sum: { amount: true, paidAmount: true }, _count: true });
        const amount = toCents(toMoney(result._sum.amount));
        const paid = onlyCancelled ? 0 : toCents(toMoney(result._sum.paidAmount));
        return { count: result._count, amount: fromCents(amount), paid: fromCents(paid), remaining: fromCents(amount - paid) };
    }

    private serializeListRow(row: ListRow, today: Date) {
        const { _count, ...rest } = row;
        const amount = toMoney(row.amount);
        const paidAmount = toMoney(row.paidAmount);
        return {
            ...rest,
            amount,
            paidAmount,
            remaining: row.status === PayableStatus.CANCELLED ? 0 : fromCents(toCents(amount) - toCents(paidAmount)),
            dueDate: formatDateOnly(row.dueDate),
            issueDate: formatDateOnly(row.issueDate),
            displayStatus: derivePayableStatus(row, today),
            filesCount: _count.files,
        };
    }

    private async serializeDetail(row: DetailRow) {
        const today = appTodayAsDateOnly();
        const userIds = [row.createdByUserId, ...row.payments.flatMap((p) => [p.createdByUserId, p.reversedByUserId]), ...row.files.map((f) => f.uploadedByUserId)].filter(
            (value): value is string => !!value,
        );
        const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, name: true } });
        const nameOf = (userId: string | null) => (userId ? (users.find((user) => user.id === userId)?.name ?? null) : null);

        const amount = toMoney(row.amount);
        const paidAmount = toMoney(row.paidAmount);
        return {
            ...row,
            amount,
            paidAmount,
            remaining: row.status === PayableStatus.CANCELLED ? 0 : fromCents(toCents(amount) - toCents(paidAmount)),
            dueDate: formatDateOnly(row.dueDate),
            issueDate: formatDateOnly(row.issueDate),
            displayStatus: derivePayableStatus(row, today),
            createdByName: nameOf(row.createdByUserId),
            payments: row.payments.map((payment) => {
                const paymentAmount = toMoney(payment.amount);
                const interest = toMoney(payment.interest);
                const discount = toMoney(payment.discount);
                return {
                    ...payment,
                    amount: paymentAmount,
                    interest,
                    discount,
                    /** O que saiu do caixa: valor abatido + juros/multa - desconto. */
                    totalPaid: fromCents(toCents(paymentAmount) + toCents(interest) - toCents(discount)),
                    paidAt: formatDateOnly(payment.paidAt),
                    createdByName: nameOf(payment.createdByUserId),
                    reversedByName: nameOf(payment.reversedByUserId),
                };
            }),
            files: row.files.map((file) => ({ ...file, uploadedByName: nameOf(file.uploadedByUserId) })),
        };
    }
}
