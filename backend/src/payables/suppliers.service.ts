// backend/src/payables/suppliers.service.ts
//
// Fornecedores (quem recebe o pagamento). Fornecedor com conta lançada nunca é excluído — só
// desativado —, pra o histórico de contas não perder o nome de quem foi pago.

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSupplierDto, UpdateSupplierDto } from './dto/supplier.dto';
import { normalizeDocument } from './payable.utils';

const blankToNull = (value: string | null | undefined) => value?.trim() || null;

@Injectable()
export class SuppliersService {
    constructor(private readonly prisma: PrismaService) {}

    findAll(organizationId: string, options: { search?: string; includeInactive?: boolean } = {}) {
        const search = options.search?.trim();
        // CPF/CNPJ é guardado só com dígitos: busca por documento só quando o termo tem algum dígito.
        const searchDigits = search?.replace(/\D/g, '');
        return this.prisma.supplier.findMany({
            where: {
                organizationId,
                ...(options.includeInactive ? {} : { active: true }),
                ...(search
                    ? {
                          OR: [
                              { name: { contains: search, mode: 'insensitive' } },
                              ...(searchDigits ? [{ document: { contains: searchDigits } }] : []),
                          ],
                      }
                    : {}),
            },
            include: { _count: { select: { payables: true } } },
            orderBy: { name: 'asc' },
        });
    }

    async create(organizationId: string, dto: CreateSupplierDto) {
        const document = normalizeDocument(dto.document);
        await this.assertDocumentFree(organizationId, document);
        return this.prisma.supplier.create({
            data: {
                organizationId,
                name: dto.name.trim(),
                document,
                email: blankToNull(dto.email),
                phone: blankToNull(dto.phone),
                paymentInfo: blankToNull(dto.paymentInfo),
                notes: blankToNull(dto.notes),
            },
            include: { _count: { select: { payables: true } } },
        });
    }

    async update(id: string, organizationId: string, dto: UpdateSupplierDto) {
        await this.require(id, organizationId);
        const data: Prisma.SupplierUpdateInput = {};
        if (dto.name !== undefined) data.name = dto.name.trim();
        if (dto.document !== undefined) {
            data.document = normalizeDocument(dto.document);
            await this.assertDocumentFree(organizationId, data.document as string | null, id);
        }
        if (dto.email !== undefined) data.email = blankToNull(dto.email);
        if (dto.phone !== undefined) data.phone = blankToNull(dto.phone);
        if (dto.paymentInfo !== undefined) data.paymentInfo = blankToNull(dto.paymentInfo);
        if (dto.notes !== undefined) data.notes = blankToNull(dto.notes);
        if (dto.active !== undefined) data.active = dto.active;

        return this.prisma.supplier.update({ where: { id }, data, include: { _count: { select: { payables: true } } } });
    }

    async remove(id: string, organizationId: string) {
        const supplier = await this.prisma.supplier.findFirst({ where: { id, organizationId }, include: { _count: { select: { payables: true } } } });
        if (!supplier) throw new NotFoundException('Fornecedor não encontrado.');
        if (supplier._count.payables > 0) {
            throw new ConflictException('Este fornecedor tem contas lançadas e não pode ser excluído. Desative-o para que não apareça mais nas listas.');
        }
        await this.prisma.supplier.delete({ where: { id } });
        return { id };
    }

    private async require(id: string, organizationId: string) {
        const supplier = await this.prisma.supplier.findFirst({ where: { id, organizationId } });
        if (!supplier) throw new NotFoundException('Fornecedor não encontrado.');
        return supplier;
    }

    /** Dois cadastros com o mesmo CPF/CNPJ na academia quase sempre são duplicata. */
    private async assertDocumentFree(organizationId: string, document: string | null, exceptId?: string) {
        if (!document) return;
        const existing = await this.prisma.supplier.findFirst({
            where: { organizationId, document, ...(exceptId ? { id: { not: exceptId } } : {}) },
            select: { name: true },
        });
        if (existing) throw new ConflictException(`Já existe um fornecedor com este CPF/CNPJ: ${existing.name}.`);
    }
}
