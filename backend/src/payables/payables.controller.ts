import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';
import { RolesGuard } from '../auth/guard/roles.guard';
import { PermissionsGuard, RequirePermission } from '../auth/guard/permissions.guard';
import { ActiveOrganizationId } from '../auth/common/active-organization-id.decorator';
import { CurrentUser } from '../auth/common/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PayablesService } from './payables.service';
import { PayableAlertsService } from './payable-alerts.service';
import { PayableAlertSettingsDto } from './dto/payable-alert-settings.dto';
import { CreatePayableDto } from './dto/create-payable.dto';
import { UpdatePayableDto } from './dto/update-payable.dto';
import { CancelPayableDto } from './dto/cancel-payable.dto';
import { ListPayablesDto } from './dto/list-payables.dto';
import { CreatePayablePaymentDto, ReversePayablePaymentDto } from './dto/payable-payment.dto';
import { CreatePayableFileDto } from './dto/create-payable-file.dto';

/** Contas a pagar — tudo atrás de `payables:manage` (admins passam sempre). */
@Controller('payables')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RequirePermission('payables:manage')
export class PayablesController {
    constructor(
        private readonly payablesService: PayablesService,
        private readonly payableAlertsService: PayableAlertsService,
    ) {}

    private requireOrganizationId(organizationId: string | undefined): string {
        if (!organizationId) {
            throw new BadRequestException('Selecione uma organização ativa para gerenciar as contas a pagar.');
        }
        return organizationId;
    }

    /* Rotas fixas antes de `:id`. */

    @Get('summary')
    summary(@ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.summary(this.requireOrganizationId(organizationId));
    }

    @Get('cost-centers')
    costCenters(@Query('search') search: string | undefined, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.listCostCenters(this.requireOrganizationId(organizationId), search);
    }

    @Get('alert-settings')
    alertSettings(@ActiveOrganizationId() organizationId: string | undefined) {
        return this.payableAlertsService.getSettings(this.requireOrganizationId(organizationId));
    }

    @Put('alert-settings')
    saveAlertSettings(@Body() dto: PayableAlertSettingsDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payableAlertsService.saveSettings(this.requireOrganizationId(organizationId), dto);
    }

    @Get()
    findAll(@Query() query: ListPayablesDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.findAll(this.requireOrganizationId(organizationId), query);
    }

    @Post()
    create(@Body() dto: CreatePayableDto, @ActiveOrganizationId() organizationId: string | undefined, @CurrentUser() user: AuthenticatedUser) {
        return this.payablesService.create(this.requireOrganizationId(organizationId), user.id, dto);
    }

    @Get(':id')
    findOne(@Param('id') id: string, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.findOne(id, this.requireOrganizationId(organizationId));
    }

    @Patch(':id')
    update(@Param('id') id: string, @Body() dto: UpdatePayableDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.update(id, this.requireOrganizationId(organizationId), dto);
    }

    @Post(':id/cancel')
    cancel(@Param('id') id: string, @Body() dto: CancelPayableDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.cancel(id, this.requireOrganizationId(organizationId), dto);
    }

    @Post(':id/reopen')
    reopen(@Param('id') id: string, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.reopen(id, this.requireOrganizationId(organizationId));
    }

    @Post(':id/payments')
    addPayment(
        @Param('id') id: string,
        @Body() dto: CreatePayablePaymentDto,
        @ActiveOrganizationId() organizationId: string | undefined,
        @CurrentUser() user: AuthenticatedUser,
    ) {
        return this.payablesService.addPayment(id, this.requireOrganizationId(organizationId), user.id, dto);
    }

    @Post(':id/payments/:paymentId/reverse')
    reversePayment(
        @Param('id') id: string,
        @Param('paymentId') paymentId: string,
        @Body() dto: ReversePayablePaymentDto,
        @ActiveOrganizationId() organizationId: string | undefined,
        @CurrentUser() user: AuthenticatedUser,
    ) {
        return this.payablesService.reversePayment(id, paymentId, this.requireOrganizationId(organizationId), user.id, dto.reason);
    }

    @Post(':id/files')
    addFile(
        @Param('id') id: string,
        @Body() dto: CreatePayableFileDto,
        @ActiveOrganizationId() organizationId: string | undefined,
        @CurrentUser() user: AuthenticatedUser,
    ) {
        return this.payablesService.addFile(id, this.requireOrganizationId(organizationId), user.id, dto);
    }

    @Delete(':id/files/:fileId')
    removeFile(@Param('id') id: string, @Param('fileId') fileId: string, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.payablesService.removeFile(id, fileId, this.requireOrganizationId(organizationId));
    }
}
