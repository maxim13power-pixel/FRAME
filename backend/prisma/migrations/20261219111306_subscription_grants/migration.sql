-- CreateEnum
CREATE TYPE "GrantReason" AS ENUM ('PAYMENT', 'PILOT', 'COMPENSATION', 'SUPPORT');

-- CreateEnum
CREATE TYPE "GrantBase" AS ENUM ('NOW', 'EXPIRE');

-- CreateEnum
CREATE TYPE "GrantDurationUnit" AS ENUM ('MONTH', 'DAY');

-- CreateTable
CREATE TABLE "subscription_grants" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "planCode" "PlanCode" NOT NULL,
    "duration" INTEGER,
    "durationUnit" "GrantDurationUnit",
    "reason" "GrantReason",
    "reasonNote" TEXT,
    "base" "GrantBase",
    "previousPlanCode" "PlanCode",
    "previousPeriodEnd" TIMESTAMP(3),
    "newPeriodEnd" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_grants_idempotencyKey_key" ON "subscription_grants"("idempotencyKey");

-- CreateIndex
CREATE INDEX "subscription_grants_userId_createdAt_idx" ON "subscription_grants"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "subscription_grants" ADD CONSTRAINT "subscription_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
