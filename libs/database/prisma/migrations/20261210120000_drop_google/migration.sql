-- Doctors no longer connect a Google account: calls use the doctor's own Meet room or a private room.
ALTER TABLE "Doctor" DROP COLUMN "googleEmail",
DROP COLUMN "googleToken",
DROP COLUMN "googleConnectedAt";

ALTER TABLE "Meeting" DROP COLUMN "provider",
DROP COLUMN "calendarEventId";

DROP TYPE "MeetingProvider";
