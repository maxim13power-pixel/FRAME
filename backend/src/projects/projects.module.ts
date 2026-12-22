import { Module } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { ProjectsController } from './projects.controller';
import { MeProjectsController } from './me-projects.controller';
import { ProjectAccessController } from './project-access.controller';
import { ProjectDeletionService } from './project-deletion.service';
import { PrismaModule } from '../prisma/prisma.module';
import { ObjectsModule } from '../objects/objects.module';
import { AccessModule } from '../access/access.module';
import { BillingModule } from '../billing/billing.module'; // ⭐ №470: лимит строк при копии проекта

@Module({
  imports: [PrismaModule, ObjectsModule, AccessModule, BillingModule],
  controllers: [ProjectsController, MeProjectsController, ProjectAccessController],
  providers: [ProjectsService, ProjectDeletionService],
})
export class ProjectsModule {}
