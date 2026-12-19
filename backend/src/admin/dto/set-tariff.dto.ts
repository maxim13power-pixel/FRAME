// backend/src/admin/dto/set-tariff.dto.ts
// ⭐ №457/№461: ручная выдача/продление/отмена тарифа из админки.
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { PlanCode } from '@prisma/client';

export const TARIFF_CODES: PlanCode[] = ['FREE', 'FOREMAN', 'TEAM'];

export const TARIFF_REASONS = [
  'PAYMENT',
  'PILOT',
  'COMPENSATION',
  'SUPPORT',
] as const;
export type TariffReasonDto = (typeof TARIFF_REASONS)[number];

export const TARIFF_BASES = ['NOW', 'EXPIRE'] as const;
export type TariffBaseDto = (typeof TARIFF_BASES)[number];

export const TARIFF_DURATION_UNITS = ['MONTH', 'DAY'] as const;
export type TariffDurationUnitDto = (typeof TARIFF_DURATION_UNITS)[number];

export class TariffPlanDto {
  /** Код тарифа: FREE (отмена) / FOREMAN / TEAM */
  @IsIn(TARIFF_CODES)
  code!: PlanCode;

  /** Единица срока: MONTH для Оплаты/Пилота/Компенсации, DAY для Поддержки */
  @IsOptional()
  @IsIn(TARIFF_DURATION_UNITS)
  durationUnit?: TariffDurationUnitDto;

  /** Срок: 1…60 месяцев или 1…14 дней (проверяется по основанию в сервисе) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  duration?: number;

  /** Основание выдачи (для FREE не используется) */
  @IsOptional()
  @IsIn(TARIFF_REASONS)
  reason?: TariffReasonDto;

  /** Для Оплаты/Компенсации — обязательно; для FREE — причина отмены; ≤120 символов */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reasonNote?: string | null;

  /** База расчёта срока; по умолчанию — по формуле (NOW/EXPIRE) */
  @IsOptional()
  @IsIn(TARIFF_BASES)
  base?: TariffBaseDto;
}

export class PreviewTariffDto extends TariffPlanDto {}

export class SetTariffDto extends TariffPlanDto {
  /** Ключ идемпотентности (генерируется при открытии диалога / правке полей) */
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;

  /** Явное подтверждение сокращения срока / снятия grandfather */
  @IsOptional()
  @IsBoolean()
  allowShorten?: boolean;

  /** Подтверждение вводом email пользователя (при сокращении / снятии grandfather / FREE поверх оплаты) */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  confirmEmail?: string | null;
}
