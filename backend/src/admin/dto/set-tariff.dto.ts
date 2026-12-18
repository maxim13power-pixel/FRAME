// backend/src/admin/dto/set-tariff.dto.ts
// ⭐ №457: ручная выдача тарифа из админки (код + срок в месяцах).
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import type { PlanCode } from '@prisma/client';

export const TARIFF_CODES: PlanCode[] = ['FREE', 'FOREMAN', 'TEAM'];

export class SetTariffDto {
  /** Код тарифа: FREE / FOREMAN / TEAM */
  @IsIn(TARIFF_CODES)
  code!: PlanCode;

  /** Срок для платных тарифов: 1…60 месяцев (для FREE не нужен) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  months?: number;
}
