import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Anexo (boleto, nota fiscal). `storageKey`/`url` vêm de um upload prévio (contexto `payable-files`). */
export class CreatePayableFileDto {
    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    name: string;

    @IsString()
    @IsNotEmpty()
    storageKey: string;

    @IsString()
    @IsNotEmpty()
    url: string;

    @IsOptional()
    @IsString()
    mimeType?: string;
}
