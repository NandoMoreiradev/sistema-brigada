import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guard/jwt-auth.guard';
import { RolesGuard } from '../auth/guard/roles.guard';
import { PermissionsGuard, RequirePermission } from '../auth/guard/permissions.guard';
import { ActiveOrganizationId } from '../auth/common/active-organization-id.decorator';
import { ExpenseCategoriesService } from './expense-categories.service';
import { ExpenseCategoryDto } from './dto/expense-category.dto';

@Controller('payable-categories')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RequirePermission('payables:manage')
export class ExpenseCategoriesController {
    constructor(private readonly categoriesService: ExpenseCategoriesService) {}

    private requireOrganizationId(organizationId: string | undefined): string {
        if (!organizationId) {
            throw new BadRequestException('Selecione uma organização ativa para gerenciar as categorias.');
        }
        return organizationId;
    }

    @Get()
    list(@ActiveOrganizationId() organizationId: string | undefined) {
        return this.categoriesService.list(this.requireOrganizationId(organizationId));
    }

    @Post('suggested')
    addSuggested(@ActiveOrganizationId() organizationId: string | undefined) {
        return this.categoriesService.addSuggested(this.requireOrganizationId(organizationId));
    }

    @Post()
    create(@Body() dto: ExpenseCategoryDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.categoriesService.create(this.requireOrganizationId(organizationId), dto.name);
    }

    @Patch(':id')
    rename(@Param('id') id: string, @Body() dto: ExpenseCategoryDto, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.categoriesService.rename(id, this.requireOrganizationId(organizationId), dto.name);
    }

    @Delete(':id')
    remove(@Param('id') id: string, @ActiveOrganizationId() organizationId: string | undefined) {
        return this.categoriesService.remove(id, this.requireOrganizationId(organizationId));
    }
}
