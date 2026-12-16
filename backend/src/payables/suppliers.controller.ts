import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';
import { RolesGuard } from '../auth/guard/roles.guard';
import { PermissionsGuard, RequirePermission } from '../auth/guard/permissions.guard';
import { ActiveOrganizationId } from '../auth/common/active-organization-id.decorator';
import { SuppliersService } from './suppliers.service';
import { CreateSupplierDto, UpdateSupplierDto } from './dto/supplier.dto';

@Controller('payable-suppliers')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RequirePermission('payables:manage')
export class SuppliersController {
    constructor(private readonly suppliersService: SuppliersService) {}

    private requireOrganizationId(organizationId: string | undefined): string {
        if (!organizationId) {
            throw new BadRequestException('Selecione uma organização ativa para gerenciar fornecedores.');
        }
        return organizationId;
    }

    @Get()
    findAll(
        @Query('search') search: string | undefined,
        @Query('includeInactive') includeInactive: string | undefined,
        @ActiveOrganizationId() organizationId: string | undefined,
    ) {
        return this.suppliersService.findAll(this.requireOrganizationId(organizationId), { search, includeInactive: includeInactive === 'true' });
    }

    @Post()
    create(@Body() dto: CreateSupplierDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.suppliersService.create(this.requireOrganizationId(organizationId), dto);
    }

    @Patch(':id')
    update(@Param('id') id: string, @Body() dto: UpdateSupplierDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.suppliersService.update(id, this.requireOrganizationId(organizationId), dto);
    }

    @Delete(':id')
    remove(@Param('id') id: string, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.suppliersService.remove(id, this.requireOrganizationId(organizationId));
    }
}
