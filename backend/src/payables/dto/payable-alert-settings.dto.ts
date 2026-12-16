import { IsBoolean, IsInt, Max, Min } from 'class-validator';

export class PayableAlertSettingsDto {
    @IsBoolean()
    enabled: boolean;

    /** Hora do envio, 0–23, no fuso da aplicação. */
    @IsInt()
    @Min(0)
    @Max(23)
    sendHour: number;

    /** Avisa as contas que vencem nos próximos N dias (0 = só as de hoje). Vencidas sempre entram. */
    @IsInt()
    @Min(0)
    @Max(30)
    daysAhead: number;

    @IsBoolean()
    emailEnabled: boolean;
}
