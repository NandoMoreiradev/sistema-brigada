// backend/src/app.module.ts
//
// Importa os módulos de plataforma (Prisma, Auth, Media, UserIntegrations,
// Notifications) e os módulos de domínio construídos até agora: Organizations
// (tenant), Users (pessoas/perfis), Courses (turmas/matrícula/presença),
// Certificates (emissão automática de certificado, crachá digital, PDF),
// Staff (brigadista/bombeiro), Events (assembleia/congresso/reunião — o
// tronco polimórfico `Event`, ver docs/decisoes.md) e
// Permissions (catálogo de permissões + CRUD de cargo/RoleAssignment por
// organização, que ativa o `@RequirePermission` já usado nos controllers
// acima) e Me (Fase 2 de posse de dado — endpoints /me/* com o recorte do
// próprio usuário autenticado, ver docs/decisoes.md).
//
// `ScheduleModule.forRoot()` habilita `@Cron(...)` em qualquer provider da
// aplicação — usado hoje só pelo job diário de certificados vencendo em
// certificates/certificate-expiration.scheduler.ts. Preferido a montar uma
// fila BullMQ (também já é dependência do projeto, herdada do maskotCrmEdu,
// mas nunca foi ligada) porque não exige Redis configurado para esse único
// job simples de "rodar 1x por dia".

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { MediaModule } from './media/media.module';
import { UserIntegrationsModule } from './user-integrations/user-integrations.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { UsersModule } from './users/users.module';
import { CoursesModule } from './courses/courses.module';
import { CertificatesModule } from './certificates/certificates.module';
import { StaffModule } from './staff/staff.module';
import { EventsModule } from './events/events.module';
import { PermissionsModule } from './permissions/permissions.module';
import { MeModule } from './me/me.module';
import { CommunicationsModule } from './communications/communications.module';
import { EmailTemplatesModule } from './email-templates/email-templates.module';
import { TransactionalEmailModule } from './transactional-email/transactional-email.module';
import { RegistrationsModule } from './registrations/registrations.module';
import { TrashModule } from './trash/trash.module';
import { PayablesModule } from './payables/payables.module';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        ScheduleModule.forRoot(),
        PrismaModule,
        AuthModule,
        MediaModule,
        UserIntegrationsModule,
        NotificationsModule,
        OrganizationsModule,
        UsersModule,
        CoursesModule,
        CertificatesModule,
        StaffModule,
        EventsModule,
        PermissionsModule,
        MeModule,
        CommunicationsModule,
        EmailTemplatesModule,
        TransactionalEmailModule,
        RegistrationsModule,
        TrashModule,
        PayablesModule,
    ],
    controllers: [AppController],
})
export class AppModule {}
