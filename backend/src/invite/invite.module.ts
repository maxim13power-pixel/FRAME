import { Module } from '@nestjs/common';
import { InviteController } from './invite.controller';
import { InviteService } from './invite.service';
import { PrismaModule } from '../prisma/prisma.module';
import { BillingModule } from '../billing/billing.module'; // ⭐ №470: лимит участников по ссылке

@Module({
  imports: [PrismaModule, BillingModule],
  controllers: [InviteController],
  providers: [InviteService],
})
export class InviteModule {}
