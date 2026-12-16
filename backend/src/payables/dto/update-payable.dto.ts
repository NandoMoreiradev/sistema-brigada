// Edição de conta. Os campos que aceitam `null` limpam o valor; `undefined` mantém.
//
// `scope = 'FOLLOWING'` (só em conta de um grupo de parcelas/recorrência) aplica a edição a esta
// e às próximas ainda em aberto, mas só nos campos que fazem sentido em conjunto: descrição,
// fornecedor, categoria, centro de custo e observações — mais o valor, nas recorrências.
// Vencimento, emissão, competência, documento e código de barras são sempre só desta conta.

import { IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class UpdatePayableDto {
    @IsOptional()
    @IsString()
    @IsNotEmpty({ message: 'Informe a descrição da conta.' })
    @MaxLength(200)
    description?: string;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01, { message: 'O valor deve ser maior que zero.' })
    @Max(999_999_999.99)
    amount?: number;

    @IsOptional()
    @IsDateString({ strict: true })
    dueDate?: string;

    @IsOptional()
    @IsDateString({ strict: true })
    issueDate?: string | null;

    @IsOptional()
    @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Competência inválida (use AAAA-MM).' })
    competence?: string | null;

    @IsOptional()
    @IsString()
    supplierId?: string | null;

    @IsOptional()
    @IsString()
    categoryId?: string | null;

    @IsOptional()
    @IsString()
    eventId?: string | null;

    @IsOptional()
    @IsString()
    @MaxLength(60)
    documentNumber?: string | null;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    barcode?: string | null;

    @IsOptional()
    @IsString()
    @MaxLength(2000)
    notes?: string | null;

    @IsOptional()
    @IsIn(['ONE', 'FOLLOWING'])
    scope?: 'ONE' | 'FOLLOWING';
}
