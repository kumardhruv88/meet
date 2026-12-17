-- CreateTable
CREATE TABLE "message_reports" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "author_id" UUID,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "message_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "message_reports_room_id_resolved_at_idx" ON "message_reports"("room_id", "resolved_at");

-- CreateIndex
CREATE INDEX "message_reports_room_id_author_id_created_at_idx" ON "message_reports"("room_id", "author_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "message_reports_message_id_reporter_id_key" ON "message_reports"("message_id", "reporter_id");

-- AddForeignKey
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Reasons are a closed set (mirrors REPORT_REASONS in @watchalong/protocol).
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_reason_check"
  CHECK ("reason" IN ('spam', 'harassment', 'hate', 'sexual', 'spoiler', 'other'));
