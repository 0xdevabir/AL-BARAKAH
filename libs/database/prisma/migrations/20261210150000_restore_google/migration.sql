-- Doctors connect their Google account again, so each call can get its own Calendar event and Meet link.
CREATE TYPE "MeetingProvider" AS ENUM ('GOOGLE_MEET', 'LINK');

ALTER TABLE "Doctor" ADD COLUMN "googleEmail" TEXT,
ADD COLUMN "googleToken" TEXT,
ADD COLUMN "googleConnectedAt" TIMESTAMP(3);

-- Calls booked while Google was off used the doctor's own room.
ALTER TABLE "Meeting" ADD COLUMN "provider" "MeetingProvider" NOT NULL DEFAULT 'LINK',
ADD COLUMN "calendarEventId" TEXT;
