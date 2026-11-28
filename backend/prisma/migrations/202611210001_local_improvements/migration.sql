ALTER TABLE "User" ADD COLUMN "avatarKey" TEXT, ADD COLUMN "lastLoginAt" TIMESTAMP(3);
ALTER TABLE "IncidentStatusHistory" ADD COLUMN "actorRole" TEXT, ADD COLUMN "reason" TEXT;
ALTER TABLE "IncidentAssignment" ADD COLUMN "previousStaffId" TEXT, ADD COLUMN "actorRole" TEXT;
ALTER TABLE "IntegrityVerificationRun" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'UNKNOWN', ADD COLUMN "process" TEXT;
