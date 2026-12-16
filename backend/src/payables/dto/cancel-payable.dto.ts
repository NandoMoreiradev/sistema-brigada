import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelPayableDto {
    @IsOptional()
    @IsString()
    @MaxLength(300)
    reason?: string;

    /** `FOLLOWING` cancela também as próximas em aberto do mesmo grupo (parcelas/recorrência). */
    @IsOptional()
    @IsIn(['ONE', 'FOLLOWING'])
    scope?: 'ONE' | 'FOLLOWING';
}
