-- AlterTable: phone + password sign-in. SMS codes are now only for first-time verification and password reset.
ALTER TABLE "User" ADD COLUMN "passwordHash" TEXT,
ADD COLUMN "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lockedUntil" TIMESTAMP(3);
