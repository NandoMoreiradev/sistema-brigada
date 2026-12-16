import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateSupplierDto {
    @IsString()
    @IsNotEmpty({ message: 'Informe o nome do fornecedor.' })
    @MaxLength(120, { message: 'O nome deve ter no máximo 120 caracteres.' })
    name: string;

    /** CPF ou CNPJ, com ou sem máscara. */
    @IsOptional()
    @IsString()
    @MaxLength(20)
    document?: string;

    @IsOptional()
    @IsEmail({}, { message: 'E-mail inválido.' })
    email?: string;

    @IsOptional()
    @IsString()
    @MaxLength(30)
    phone?: string;

    /** Chave PIX e/ou dados bancários, texto livre. */
    @IsOptional()
    @IsString()
    @MaxLength(1000)
    paymentInfo?: string;

    @IsOptional()
    @IsString()
    @MaxLength(2000)
    notes?: string;
}

/** Campos opcionais e `null` limpa (o front manda "" como null). */
export class UpdateSupplierDto {
    @IsOptional()
    @IsString()
    @IsNotEmpty({ message: 'Informe o nome do fornecedor.' })
    @MaxLength(120)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(20)
    document?: string | null;

    @IsOptional()
    @IsEmail({}, { message: 'E-mail inválido.' })
    email?: string | null;

    @IsOptional()
    @IsString()
    @MaxLength(30)
    phone?: string | null;

    @IsOptional()
    @IsString()
    @MaxLength(1000)
    paymentInfo?: string | null;

    @IsOptional()
    @IsString()
    @MaxLength(2000)
    notes?: string | null;

    @IsOptional()
    @IsBoolean()
    active?: boolean;
}
