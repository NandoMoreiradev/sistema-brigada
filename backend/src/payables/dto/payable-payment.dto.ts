// Baixa de uma conta. `amount` é quanto do título é abatido (até o saldo em aberto); juros/multa
// e desconto entram à parte — o que sai do caixa é amount + interest - discount.

import { IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export const PAYMENT_METHODS = ['PIX', 'BOLETO', 'TRANSFER', 'CASH', 'CARD', 'OTHER'] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];

export class CreatePayablePaymentDto {
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01, { message: 'O valor pago deve ser maior que zero.' })
    @Max(999_999_999.99)
    amount: number;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(999_999_999.99)
    interest?: number;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(999_999_999.99)
    discount?: number;

    @IsDateString({ strict: true }, { message: 'Informe a data do pagamento.' })
    paidAt: string;

    @IsIn(PAYMENT_METHODS, { message: 'Forma de pagamento inválida.' })
    method: PaymentMethodValue;

    @IsOptional()
    @IsString()
    @MaxLength(1000)
    notes?: string;

    /** Comprovante: `proofKey` vem de um upload prévio em `POST /media/presigned-url` (contexto `payable-files`). */
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    proofKey?: string;

    @IsOptional()
    @IsString()
    @IsNotEmpty()
    proofUrl?: string;

    @IsOptional()
    @IsString()
    @MaxLength(200)
    proofName?: string;
}

export class ReversePayablePaymentDto {
    @IsOptional()
    @IsString()
    @MaxLength(300)
    reason?: string;
}
