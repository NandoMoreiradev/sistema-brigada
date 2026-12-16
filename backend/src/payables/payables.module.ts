import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { TransactionalEmailModule } from '../transactional-email/transactional-email.module';
import { PayablesController } from './payables.controller';
import { PayablesService } from './payables.service';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { ExpenseCategoriesController } from './expense-categories.controller';
import { ExpenseCategoriesService } from './expense-categories.service';
import { PayableAlertsService } from './payable-alerts.service';
import { PayableAlertsScheduler } from './payable-alerts.scheduler';

@Module({
    imports: [PrismaModule, NotificationsModule, TransactionalEmailModule],
    controllers: [PayablesController, SuppliersController, ExpenseCategoriesController],
    providers: [PayablesService, SuppliersService, ExpenseCategoriesService, PayableAlertsService, PayableAlertsScheduler],
})
export class PayablesModule {}
