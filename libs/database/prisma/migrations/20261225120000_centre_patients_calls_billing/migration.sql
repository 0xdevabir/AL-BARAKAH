-- AlterTable
ALTER TABLE "Consultation" ADD COLUMN     "callSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "partnerInvoiceId" TEXT,
ADD COLUMN     "patientId" TEXT,
ADD COLUMN     "photoKey" TEXT;

-- AlterTable
ALTER TABLE "ConsultationMessage" ADD COLUMN     "viaPhone" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CentrePatient" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "memberId" TEXT,
    "birthYear" INTEGER,
    "sex" TEXT NOT NULL DEFAULT '',
    "photoKey" TEXT,
    "allergies" TEXT NOT NULL DEFAULT '',
    "conditions" TEXT NOT NULL DEFAULT '',
    "medications" TEXT NOT NULL DEFAULT '',
    "lastVisitAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CentrePatient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerInvoice" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "amountPoisha" INTEGER NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "method" TEXT,
    "reference" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CentrePatient_organizationId_phone_idx" ON "CentrePatient"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "CentrePatient_organizationId_lastVisitAt_idx" ON "CentrePatient"("organizationId", "lastVisitAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "CentrePatient_organizationId_memberId_key" ON "CentrePatient"("organizationId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerInvoice_number_key" ON "PartnerInvoice"("number");

-- CreateIndex
CREATE INDEX "PartnerInvoice_status_month_idx" ON "PartnerInvoice"("status", "month");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerInvoice_organizationId_month_key" ON "PartnerInvoice"("organizationId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- CreateIndex
CREATE INDEX "Consultation_patientId_createdAt_idx" ON "Consultation"("patientId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Consultation_partnerInvoiceId_idx" ON "Consultation"("partnerInvoiceId");

-- AddForeignKey
ALTER TABLE "CentrePatient" ADD CONSTRAINT "CentrePatient_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerInvoice" ADD CONSTRAINT "PartnerInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "CentrePatient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consultation" ADD CONSTRAINT "Consultation_partnerInvoiceId_fkey" FOREIGN KEY ("partnerInvoiceId") REFERENCES "PartnerInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Give every past centre visit a patient record, so nobody's history starts from zero.
INSERT INTO "CentrePatient" ("id", "organizationId", "name", "phone", "memberId", "sex", "lastVisitAt", "createdAt", "updatedAt")
SELECT DISTINCT ON (c."organizationId", c."memberId")
  'cp' || md5(c."organizationId" || ':m:' || c."memberId"), c."organizationId", COALESCE(c."patientName", c."memberId"), c."patientPhone", c."memberId",
  COALESCE(c."triage"->>'sex', ''), c."createdAt", c."createdAt", now()
FROM "Consultation" c WHERE c."organizationId" IS NOT NULL AND c."memberId" IS NOT NULL
ORDER BY c."organizationId", c."memberId", c."createdAt" DESC;

INSERT INTO "CentrePatient" ("id", "organizationId", "name", "phone", "sex", "lastVisitAt", "createdAt", "updatedAt")
SELECT DISTINCT ON (c."organizationId", c."patientPhone", lower(c."patientName"))
  'cp' || md5(c."organizationId" || ':p:' || c."patientPhone" || ':' || lower(c."patientName")), c."organizationId", c."patientName", c."patientPhone",
  COALESCE(c."triage"->>'sex', ''), c."createdAt", c."createdAt", now()
FROM "Consultation" c WHERE c."organizationId" IS NOT NULL AND c."memberId" IS NULL AND c."patientName" IS NOT NULL
ORDER BY c."organizationId", c."patientPhone", lower(c."patientName"), c."createdAt" DESC;

UPDATE "Consultation" SET "patientId" = 'cp' || md5("organizationId" || ':m:' || "memberId")
WHERE "organizationId" IS NOT NULL AND "memberId" IS NOT NULL;
UPDATE "Consultation" SET "patientId" = 'cp' || md5("organizationId" || ':p:' || "patientPhone" || ':' || lower("patientName"))
WHERE "organizationId" IS NOT NULL AND "memberId" IS NULL AND "patientName" IS NOT NULL;
