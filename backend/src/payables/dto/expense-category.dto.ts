import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ExpenseCategoryDto {
    @IsString()
    @IsNotEmpty({ message: 'Informe o nome da categoria.' })
    @MaxLength(60, { message: 'O nome da categoria deve ter no máximo 60 caracteres.' })
    name: string;
}
