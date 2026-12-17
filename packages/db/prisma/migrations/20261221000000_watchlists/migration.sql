
-- CreateTable
CREATE TABLE "watchlists" (
    "id" UUID NOT NULL,
    "owner_id" UUID,
    "room_id" UUID,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watchlist_items" (
    "id" UUID NOT NULL,
    "watchlist_id" UUID NOT NULL,
    "title_id" UUID,
    "url" TEXT,
    "media_id" TEXT,
    "label" TEXT,
    "added_by" UUID,
    "status" TEXT NOT NULL DEFAULT 'want',
    "progress" JSONB NOT NULL DEFAULT '{}',
    "rating" SMALLINT,
    "note" TEXT NOT NULL DEFAULT '',
    "position" DOUBLE PRECISION NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "watched_at" TIMESTAMPTZ(3),

    CONSTRAINT "watchlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watchlist_votes" (
    "item_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "value" SMALLINT NOT NULL,

    CONSTRAINT "watchlist_votes_pkey" PRIMARY KEY ("item_id","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "watchlists_room_id_key" ON "watchlists"("room_id");

-- CreateIndex
CREATE INDEX "watchlists_owner_id_created_at_idx" ON "watchlists"("owner_id", "created_at");

-- CreateIndex
CREATE INDEX "watchlist_items_watchlist_id_position_idx" ON "watchlist_items"("watchlist_id", "position");

-- CreateIndex
CREATE INDEX "watchlist_items_title_id_idx" ON "watchlist_items"("title_id");

-- CreateIndex
CREATE INDEX "watchlist_items_media_id_idx" ON "watchlist_items"("media_id");

-- CreateIndex
CREATE UNIQUE INDEX "watchlist_items_watchlist_id_title_id_key" ON "watchlist_items"("watchlist_id", "title_id");

-- CreateIndex
CREATE UNIQUE INDEX "watchlist_items_watchlist_id_media_id_key" ON "watchlist_items"("watchlist_id", "media_id");

-- AddForeignKey
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_watchlist_id_fkey" FOREIGN KEY ("watchlist_id") REFERENCES "watchlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "titles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_votes" ADD CONSTRAINT "watchlist_votes_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "watchlist_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_votes" ADD CONSTRAINT "watchlist_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrity Prisma cannot express.
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_one_parent_check" CHECK (("owner_id" IS NULL) <> ("room_id" IS NULL));
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_name_check" CHECK (char_length("name") BETWEEN 1 AND 60);
CREATE UNIQUE INDEX "watchlists_one_default_per_owner" ON "watchlists" ("owner_id") WHERE "is_default";
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_target_check" CHECK ("title_id" IS NOT NULL OR "url" IS NOT NULL OR "media_id" IS NOT NULL);
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_status_check" CHECK ("status" IN ('want', 'watching', 'watched', 'dropped'));
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_rating_check" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "watchlist_votes" ADD CONSTRAINT "watchlist_votes_value_check" CHECK ("value" IN (-1, 1));
