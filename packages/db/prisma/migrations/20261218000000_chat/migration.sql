-- CreateEnum
CREATE TYPE "message_kind" AS ENUM ('text', 'system');

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "author_id" UUID,
    "client_id" TEXT NOT NULL,
    "kind" "message_kind" NOT NULL DEFAULT 'text',
    "body" TEXT NOT NULL,
    "reply_to" UUID,
    "spoiler" BOOLEAN NOT NULL DEFAULT false,
    "media_ts" DOUBLE PRECISION,
    "media_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "edited_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_reactions" (
    "message_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "emoji" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_reactions_pkey" PRIMARY KEY ("message_id","user_id","emoji")
);

-- CreateTable
CREATE TABLE "room_read_states" (
    "room_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_read_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_read_states_pkey" PRIMARY KEY ("room_id","user_id")
);

-- CreateIndex
CREATE INDEX "messages_room_id_id_idx" ON "messages"("room_id", "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "messages_room_id_client_id_key" ON "messages"("room_id", "client_id");

-- CreateIndex
CREATE INDEX "room_read_states_user_id_idx" ON "room_read_states"("user_id");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_fkey" FOREIGN KEY ("reply_to") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_read_states" ADD CONSTRAINT "room_read_states_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_read_states" ADD CONSTRAINT "room_read_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks Prisma cannot express (docs/08, docs/09).
ALTER TABLE "messages"
    ADD CONSTRAINT "messages_body_length" CHECK (char_length("body") <= 4000),
    ADD CONSTRAINT "messages_client_id_length" CHECK (char_length("client_id") BETWEEN 1 AND 64),
    ADD CONSTRAINT "messages_media_ts_nonnegative" CHECK ("media_ts" IS NULL OR "media_ts" >= 0),
    ADD CONSTRAINT "messages_deleted_body_empty" CHECK ("deleted_at" IS NULL OR "body" = '');
ALTER TABLE "message_reactions"
    ADD CONSTRAINT "message_reactions_emoji_length" CHECK (char_length("emoji") BETWEEN 1 AND 16);
