// backend/src/payables/expense-categories.service.ts
//
// Categorias de despesa, catálogo por academia (mesmo desenho de StaffCategory). Começa vazio:
// "Adicionar sugeridas" cria as de uso comum que ainda não existem, sem apagar nem duplicar nada.

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const SUGGESTED_EXPENSE_CATEGORIES = [
    'Aluguel',
    'Água, luz e internet',
    'Material de consumo',
    'Equipamentos de combate a incêndio',
    'Recarga e manutenção de extintores',
    'Manutenção e reparos',
    'Combustível e transporte',
    'Alimentação',
    'Serviços de terceiros',
    'Marketing',
    'Impostos e taxas',
    'Outros',
] as const;

const include = { _count: { select: { payables: true } } } as const;

@Injectable()
export class ExpenseCategoriesService {
    constructor(private readonly prisma: PrismaService) {}

    list(organizationId: string) {
        return this.prisma.expenseCategory.findMany({ where: { organizationId }, include, orderBy: { name: 'asc' } });
    }

    async create(organizationId: string, name: string) {
        await this.assertNameFree(organizationId, name.trim());
        return this.prisma.expenseCategory.create({ data: { organizationId, name: name.trim() }, include });
    }

    async rename(id: string, organizationId: string, name: string) {
        await this.require(id, organizationId);
        await this.assertNameFree(organizationId, name.trim(), id);
        return this.prisma.expenseCategory.update({ where: { id }, data: { name: name.trim() }, include });
    }

    async remove(id: string, organizationId: string) {
        const category = await this.prisma.expenseCategory.findFirst({ where: { id, organizationId }, include });
        if (!category) throw new NotFoundException('Categoria não encontrada.');
        if (category._count.payables > 0) {
            throw new ConflictException('Esta categoria está em uso por contas lançadas. Renomeie-a ou mude a categoria das contas antes de excluir.');
        }
        await this.prisma.expenseCategory.delete({ where: { id } });
        return { id };
    }

    async addSuggested(organizationId: string) {
        const existing = await this.prisma.expenseCategory.findMany({ where: { organizationId }, select: { name: true } });
        const taken = new Set(existing.map((category) => category.name.toLowerCase()));
        const missing = SUGGESTED_EXPENSE_CATEGORIES.filter((name) => !taken.has(name.toLowerCase()));
        if (missing.length > 0) {
            await this.prisma.expenseCategory.createMany({ data: missing.map((name) => ({ organizationId, name })), skipDuplicates: true });
        }
        return { created: missing.length };
    }

    private async require(id: string, organizationId: string) {
        const category = await this.prisma.expenseCategory.findFirst({ where: { id, organizationId } });
        if (!category) throw new NotFoundException('Categoria não encontrada.');
        return category;
    }

    private async assertNameFree(organizationId: string, name: string, exceptId?: string) {
        const existing = await this.prisma.expenseCategory.findFirst({
            where: { organizationId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
            select: { id: true },
        });
        if (existing) throw new ConflictException('Já existe uma categoria com esse nome.');
    }
}
