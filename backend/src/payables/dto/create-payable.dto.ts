// Conta a pagar. `repeat` gera várias contas de uma vez: parcelamento (o `amount` é o TOTAL,
// dividido em N) ou recorrência mensal (o `amount` é o de CADA mês).

import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { MAX_GROUP_COUNT } from '../payable.utils';

export class PayableRepeatDto {
    @IsIn(['INSTALLMENT', 'RECURRING'], { message: 'Tipo de repetição inválido.' })
    kind: 'INSTALLMENT' | 'RECURRING';

    @IsInt()
    @Min(2, { message: 'Informe ao menos 2 repetições.' })
    @Max(MAX_GROUP_COUNT, { message: `No máximo ${MAX_GROUP_COUNT} repetições.` })
    count: number;
}

export class CreatePayableDto {
    @IsString()
    @IsNotEmpty({ message: 'Informe a descrição da conta.' })
    @MaxLength(200, { message: 'A descrição deve ter no máximo 200 caracteres.' })
    description: string;

    @IsNumber({ maxDecimalPlaces: 2 }, { message: 'O valor deve ter no máximo 2 casas decimais.' })
    @Min(0.01, { message: 'O valor deve ser maior que zero.' })
    @Max(999_999_999.99, { message: 'Valor acima do limite permitido.' })
    amount: number;

    /** AAAA-MM-DD. */
    @IsDateString({ strict: true }, { message: 'Informe a data de vencimento.' })
    dueDate: string;

    @IsOptional()
    @IsDateString({ strict: true }, { message: 'Data de emissão inválida.' })
    issueDate?: string;

    /** AAAA-MM. */
    @IsOptional()
    @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Competência inválida (use AAAA-MM).' })
    competence?: string;

    @IsOptional()
    @IsString()
    supplierId?: string;

    @IsOptional()
    @IsString()
    categoryId?: string;

    /** Centro de custo: turma ou evento. */
    @IsOptional()
    @IsString()
    eventId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(60)
    documentNumber?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    barcode?: string;

    @IsOptional()
    @IsString()
    @MaxLength(2000)
    notes?: string;

    @IsOptional()
    @ValidateNested()
    @Type(() => PayableRepeatDto)
    repeat?: PayableRepeatDto;
}
