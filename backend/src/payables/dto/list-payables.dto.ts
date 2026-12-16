import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export const PAYABLE_LIST_STATUSES = ['OPEN', 'OVERDUE', 'PAID', 'CANCELLED'] as const;
export type PayableListStatus = (typeof PAYABLE_LIST_STATUSES)[number];

export class ListPayablesDto {
    /** OPEN = todas em aberto (inclui vencidas e parciais). */
    @IsOptional()
    @IsIn(PAYABLE_LIST_STATUSES)
    status?: PayableListStatus;

    @IsOptional()
    @IsDateString({ strict: true })
    dueFrom?: string;

    @IsOptional()
    @IsDateString({ strict: true })
    dueTo?: string;

    @IsOptional()
    @IsString()
    supplierId?: string;

    @IsOptional()
    @IsString()
    categoryId?: string;

    @IsOptional()
    @IsString()
    eventId?: string;

    /** Descrição, nº do documento ou nome do fornecedor. */
    @IsOptional()
    @IsString()
    search?: string;

    /** Ordem por vencimento. Padrão: mais antigo primeiro. */
    @IsOptional()
    @IsIn(['asc', 'desc'])
    order?: 'asc' | 'desc';

    @IsOptional()
    @IsInt()
    @Min(1)
    @Transform(({ value }) => (value === undefined ? undefined : parseInt(value, 10)))
    page?: number = 1;

    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(100)
    @Transform(({ value }) => (value === undefined ? undefined : parseInt(value, 10)))
    limit?: number = 20;
}
