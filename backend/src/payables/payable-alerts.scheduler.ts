// backend/src/payables/payable-alerts.scheduler.ts
//
// Cron do aviso diário de contas a pagar. Mesmo desenho do CertificateExpirationScheduler:
// `@nestjs/schedule` in-process, de hora em hora, e cada academia escolhe a hora do envio
// (PayableAlertSettings.sendHour). `timeZone` explícito: sem ele o cron segue o relógio do
// servidor (UTC no Railway) e o "8h" viraria 5h da manhã em Brasília.

import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { APP_TIME_ZONE } from '../common/datetime';
import { PayableAlertsService } from './payable-alerts.service';

@Injectable()
export class PayableAlertsScheduler {
    private readonly logger = new Logger(PayableAlertsScheduler.name);

    constructor(private readonly payableAlertsService: PayableAlertsService) {}

    @Cron(CronExpression.EVERY_HOUR, { timeZone: APP_TIME_ZONE })
    async handleAlerts() {
        try {
            const { organizations, recipients } = await this.payableAlertsService.runScheduled();
            if (organizations > 0) {
                this.logger.log(`Aviso de contas a pagar: ${organizations} academia(s), ${recipients} pessoa(s) avisada(s).`);
            }
        } catch (error) {
            this.logger.error(`Falha no aviso de contas a pagar: ${(error as Error).message}`, (error as Error).stack);
        }
    }
}
