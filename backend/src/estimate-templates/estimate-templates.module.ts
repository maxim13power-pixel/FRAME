import { Module } from '@nestjs/common';
import { EstimateTemplatesController } from './estimate-templates.controller';
import { EstimateTemplatesService } from './estimate-templates.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BillingModule } from '../billing/billing.module'; // ⭐ №470: лимит строк

@Module({
  imports: [PrismaModule, BillingModule],
  controllers: [EstimateTemplatesController],
  providers: [EstimateTemplatesService],
})
export class EstimateTemplatesModule {}
