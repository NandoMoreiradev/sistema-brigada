import { ConflictException, NotFoundException } from '@nestjs/common';
import { EnrollmentsService } from './enrollments.service';

const ORG = 'org-1';
const COURSE = 'course-1';

function buildService() {
    const prisma: any = {
        enrollment: {
            findFirst: jest.fn(),
            delete: jest.fn(),
        },
    };
    const service = new EnrollmentsService(prisma, {} as any, {} as any, {} as any, {} as any);
    return { service, prisma };
}

describe('EnrollmentsService.remove', () => {
    it('remove fisicamente a matrícula (hardDelete) quando não há certificado emitido', async () => {
        const { service, prisma } = buildService();
        prisma.enrollment.findFirst.mockResolvedValue({ id: 'enr-1', courseId: COURSE, organizationId: ORG, certificate: null });
        prisma.enrollment.delete.mockResolvedValue({ id: 'enr-1' });

        const result = await service.remove(COURSE, ORG, 'enr-1');

        expect(prisma.enrollment.findFirst).toHaveBeenCalledWith({
            where: { id: 'enr-1', courseId: COURSE, organizationId: ORG },
            include: { certificate: { select: { id: true } } },
        });
        expect(prisma.enrollment.delete).toHaveBeenCalledWith({
            where: { id: 'enr-1', hardDelete: true },
        });
        expect(result).toEqual({ id: 'enr-1' });
    });

    it('lança 404 quando a matrícula não pertence à turma ou organização', async () => {
        const { service, prisma } = buildService();
        prisma.enrollment.findFirst.mockResolvedValue(null);

        await expect(service.remove(COURSE, ORG, 'enr-404')).rejects.toBeInstanceOf(NotFoundException);
        expect(prisma.enrollment.delete).not.toHaveBeenCalled();
    });

    it('bloqueia desmatrícula (409) quando já existe certificado emitido', async () => {
        const { service, prisma } = buildService();
        prisma.enrollment.findFirst.mockResolvedValue({
            id: 'enr-2',
            courseId: COURSE,
            organizationId: ORG,
            certificate: { id: 'cert-1' },
        });

        await expect(service.remove(COURSE, ORG, 'enr-2')).rejects.toBeInstanceOf(ConflictException);
        expect(prisma.enrollment.delete).not.toHaveBeenCalled();
    });
});
