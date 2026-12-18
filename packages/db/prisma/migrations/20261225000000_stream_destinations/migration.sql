-- CreateTable
CREATE TABLE "stream_destinations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "key_sealed" TEXT NOT NULL,
    "key_hint" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stream_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stream_destinations_user_id_idx" ON "stream_destinations"("user_id");

-- AddForeignKey
ALTER TABLE "stream_destinations" ADD CONSTRAINT "stream_destinations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Known platforms only, RTMP(S) ingest URLs only.
ALTER TABLE "stream_destinations" ADD CONSTRAINT "stream_destinations_platform_check"
  CHECK ("platform" IN ('twitch', 'youtube', 'kick', 'custom'));
ALTER TABLE "stream_destinations" ADD CONSTRAINT "stream_destinations_url_check"
  CHECK (("url" LIKE 'rtmp://%' OR "url" LIKE 'rtmps://%') AND char_length("url") <= 512);
ALTER TABLE "stream_destinations" ADD CONSTRAINT "stream_destinations_name_check"
  CHECK (char_length("name") BETWEEN 1 AND 60);
