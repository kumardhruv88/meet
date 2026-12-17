-- CreateTable
CREATE TABLE "watch_parties" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "host_id" UUID NOT NULL,
    "title_id" UUID,
    "name" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_min" SMALLINT NOT NULL DEFAULT 120,
    "cancelled_at" TIMESTAMPTZ(3),
    "reminded_day_at" TIMESTAMPTZ(3),
    "reminded_soon_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watch_parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party_rsvps" (
    "party_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "party_rsvps_pkey" PRIMARY KEY ("party_id","user_id")
);

-- CreateIndex
CREATE INDEX "watch_parties_starts_at_idx" ON "watch_parties"("starts_at");

-- CreateIndex
CREATE INDEX "watch_parties_room_id_starts_at_idx" ON "watch_parties"("room_id", "starts_at");

-- CreateIndex
CREATE INDEX "party_rsvps_user_id_idx" ON "party_rsvps"("user_id");

-- AddForeignKey
ALTER TABLE "watch_parties" ADD CONSTRAINT "watch_parties_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_parties" ADD CONSTRAINT "watch_parties_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watch_parties" ADD CONSTRAINT "watch_parties_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "titles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "party_rsvps" ADD CONSTRAINT "party_rsvps_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "watch_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "party_rsvps" ADD CONSTRAINT "party_rsvps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "watch_parties" ADD CONSTRAINT "watch_parties_name_check"
  CHECK (char_length("name") BETWEEN 1 AND 80);
ALTER TABLE "watch_parties" ADD CONSTRAINT "watch_parties_duration_check"
  CHECK ("duration_min" BETWEEN 15 AND 720);
ALTER TABLE "party_rsvps" ADD CONSTRAINT "party_rsvps_status_check"
  CHECK ("status" IN ('going', 'maybe', 'no'));
