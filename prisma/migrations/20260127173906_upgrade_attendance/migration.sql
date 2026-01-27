-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('CHECKED_IN', 'CHECKED_OUT');

-- AlterTable
ALTER TABLE "attendance_records" ADD COLUMN     "checked_out_at" TIMESTAMP(3),
ADD COLUMN     "working_hours" DOUBLE PRECISION,
ADD COLUMN     "status" "AttendanceStatus" NOT NULL DEFAULT 'CHECKED_IN',
ADD COLUMN     "is_break" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "parent_attendance_id" TEXT;

-- CreateTable
CREATE TABLE "attendance_policies" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "expected_check_in_time" VARCHAR(10),
    "expected_check_out_time" VARCHAR(10),
    "late_arrival_threshold" INTEGER,
    "early_departure_threshold" INTEGER,
    "working_hours_per_day" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_policies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_policies_workspace_id_key" ON "attendance_policies"("workspace_id");

-- CreateIndex
CREATE INDEX "attendance_records_user_id_status_idx" ON "attendance_records"("user_id", "status");

-- CreateIndex
CREATE INDEX "attendance_records_parent_attendance_id_idx" ON "attendance_records"("parent_attendance_id");

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_parent_attendance_id_fkey" FOREIGN KEY ("parent_attendance_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_policies" ADD CONSTRAINT "attendance_policies_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Update existing records to CHECKED_OUT status (since they don't have check-out times, they're historical)
-- Note: This assumes all existing records are completed check-ins from the past
UPDATE "attendance_records" SET "status" = 'CHECKED_OUT' WHERE "checked_out_at" IS NULL AND "checked_in_at" < CURRENT_DATE;
