-- CreateEnum
CREATE TYPE "ConsultationFileKind" AS ENUM ('PATIENT', 'RX');

-- CreateEnum
CREATE TYPE "DoctorLedgerType" AS ENUM ('EARNING', 'PAYOUT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('PENDING', 'PAID');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "kioskOrgId" TEXT;

-- AlterTable
ALTER TABLE "Consultation" ADD COLUMN     "memberId" TEXT,
ADD COLUMN     "organizationId" TEXT,
ADD COLUMN     "patientName" TEXT,
ADD COLUMN     "specialty" TEXT,
ADD COLUMN     "triage" JSONB,
ADD COLUMN     "widenedAt" TIMESTAMP(3),
ALTER COLUMN "doctorId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ConsultationFile" ADD COLUMN     "kind" "ConsultationFileKind" NOT NULL DEFAULT 'PATIENT';

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "contactName" TEXT NOT NULL DEFAULT '',
    "contactEmail" TEXT NOT NULL DEFAULT '',
    "contactPhone" TEXT NOT NULL DEFAULT '',
    "ratePoisha" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoctorLedgerEntry" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "type" "DoctorLedgerType" NOT NULL,
    "amountPoisha" INTEGER NOT NULL,
    "consultationId" TEXT,
    "payoutId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoctorLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoctorPayout" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "amountPoisha" INTEGER NOT NULL,
    "sessions" INTEGER NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "method" TEXT,
    "reference" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoctorPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_code_key" ON "Organization"("code");

-- CreateIndex
CREATE INDEX "DoctorLedgerEntry_doctorId_createdAt_idx" ON "DoctorLedgerEntry"("doctorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "DoctorLedgerEntry_payoutId_idx" ON "DoctorLedgerEntry"("payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "DoctorLedgerEntry_consultationId_type_key" ON "DoctorLedgerEntry"("consultationId", "type");

-- CreateIndex
CREATE INDEX "DoctorPayout_status_month_idx" ON "DoctorPayout"("status", "month");

-- CreateIndex
CREATE UNIQUE INDEX "DoctorPayout_doctorId_month_key" ON "DoctorPayout"("doctorId", "month");

-- CreateIndex
CREATE INDEX "User_kioskOrgId_idx" ON "User"("kioskOrgId");

-- CreateIndex
CREATE INDEX "Consultation_organizationId_startsAt_idx" ON "Consultation"("organizationId", "startsAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_kioskOrgId_fkey" FOREIGN KEY ("kioskOrgId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorLedgerEntry" ADD CONSTRAINT "DoctorLedgerEntry_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorLedgerEntry" ADD CONSTRAINT "DoctorLedgerEntry_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "DoctorPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorPayout" ADD CONSTRAINT "DoctorPayout_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- An instant request still waiting on the live board is found by status and age.
CREATE INDEX "Consultation_open_requests_idx" ON "Consultation" ("createdAt") WHERE "doctorId" IS NULL AND "status" = 'CONFIRMED';

-- A payout is never negative.
ALTER TABLE "DoctorPayout" ADD CONSTRAINT "DoctorPayout_amount_nonneg" CHECK ("amountPoisha" >= 0);
