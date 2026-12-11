// backend/src/events/dto/copy-day.dto.ts
// Copia a escala de um dia do evento para outro (mesmos turnos, mesmos postos e funções).

import { IsString, Matches } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CopyDayDto {
    /** yyyy-MM-dd (fuso do app) do dia de origem. */
    @IsString()
    @Matches(DAY, { message: 'fromDay deve estar no formato yyyy-MM-dd.' })
    fromDay: string;

    /** yyyy-MM-dd (fuso do app) do dia de destino. */
    @IsString()
    @Matches(DAY, { message: 'toDay deve estar no formato yyyy-MM-dd.' })
    toDay: string;
}
