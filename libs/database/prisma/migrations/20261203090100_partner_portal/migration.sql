-- CreateEnum
CREATE TYPE "PartnerRole" AS ENUM ('OWNER', 'DESK');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "partnerRole" "PartnerRole";

-- AlterTable: branding for the partner portal
ALTER TABLE "Organization" ADD COLUMN "slug" TEXT,
ADD COLUMN "displayName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "tagline" TEXT NOT NULL DEFAULT '',
ADD COLUMN "logoUrl" TEXT,
ADD COLUMN "primaryColor" TEXT NOT NULL DEFAULT '#0b7ac4',
ADD COLUMN "accentColor" TEXT NOT NULL DEFAULT '#14a866',
ADD COLUMN "welcomeText" TEXT NOT NULL DEFAULT '',
ADD COLUMN "supportPhone" TEXT NOT NULL DEFAULT '',
ADD COLUMN "patientNoun" TEXT NOT NULL DEFAULT 'Student',
ADD COLUMN "memberIdLabel" TEXT NOT NULL DEFAULT 'Student ID',
ADD COLUMN "memberIdRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "careAreas" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Existing partners get their code as the portal address, e.g. DIU -> diu.
UPDATE "Organization" SET "slug" = lower("code") WHERE "slug" IS NULL;
ALTER TABLE "Organization" ALTER COLUMN "slug" SET NOT NULL;
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- Existing kiosk accounts become partner owners and sign in at the partner portal from now on.
UPDATE "User" SET "role" = 'PARTNER', "partnerRole" = 'OWNER' WHERE "kioskOrgId" IS NOT NULL AND "role" = 'CUSTOMER';
