-- AlterTable
ALTER TABLE "Consultation" ADD COLUMN     "followUpAt" TIMESTAMP(3),
ADD COLUMN     "followUpRemindedAt" TIMESTAMP(3);

-- Prescriptions already written: the follow-up day is the writing day plus the number of days the doctor gave.
UPDATE "Consultation"
SET "followUpAt" = "prescribedAt" + (("prescription"->>'followUpDays')::int * INTERVAL '1 day')
WHERE "status" = 'COMPLETED' AND "prescribedAt" IS NOT NULL
  AND "prescription"->>'followUpDays' ~ '^[1-9][0-9]{0,2}$';

-- CreateTable
CREATE TABLE "MedicinePlan" (
    "consultationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "remind" BOOLEAN NOT NULL DEFAULT false,
    "morning" INTEGER NOT NULL DEFAULT 480,
    "noon" INTEGER NOT NULL DEFAULT 840,
    "evening" INTEGER NOT NULL DEFAULT 1080,
    "night" INTEGER NOT NULL DEFAULT 1260,
    "taken" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "endsAt" TIMESTAMP(3) NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicinePlan_pkey" PRIMARY KEY ("consultationId")
);

-- CreateIndex
CREATE INDEX "MedicinePlan_remind_endsAt_idx" ON "MedicinePlan"("remind", "endsAt");

-- CreateIndex
CREATE INDEX "Consultation_followUpAt_idx" ON "Consultation"("followUpAt");

-- AddForeignKey
ALTER TABLE "MedicinePlan" ADD CONSTRAINT "MedicinePlan_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
