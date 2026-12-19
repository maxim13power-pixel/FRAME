// backend/src/payments/dto/create-payment.dto.ts
// ⭐ №464: создание платежа за тариф (только платные тарифы, срок в месяцах).
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const PAYABLE_PLAN_CODES = ['FOREMAN', 'TEAM'] as const;
export type PayablePlanCode = (typeof PAYABLE_PLAN_CODES)[number];

export class CreatePaymentDto {
  @IsIn(PAYABLE_PLAN_CODES)
  planCode!: PayablePlanCode;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  months!: number;

  /** Ключ идемпотентности (генерируется при открытии диалога оплаты) */
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  idempotencyKey!: string;
}
