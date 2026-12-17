-- CreateTable
CREATE TABLE "titles" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'tmdb',
    "external_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "original_name" TEXT,
    "year" INTEGER,
    "overview" TEXT NOT NULL DEFAULT '',
    "poster_path" TEXT,
    "backdrop_path" TEXT,
    "runtime" INTEGER,
    "genres" TEXT[],
    "languages" TEXT[],
    "imdb_id" TEXT,
    "popularity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "availability" JSONB NOT NULL DEFAULT '{}',
    "refreshed_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "titles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "title_ratings" (
    "title_id" UUID NOT NULL,
    "imdb_rating" DECIMAL(3,1),
    "imdb_votes" INTEGER,
    "rt_score" SMALLINT,
    "metacritic" SMALLINT,
    "tmdb_rating" DECIMAL(3,1),
    "tmdb_votes" INTEGER,
    "imdb_updated_at" TIMESTAMPTZ(3),
    "omdb_fetched_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "title_ratings_pkey" PRIMARY KEY ("title_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "titles_imdb_id_key" ON "titles"("imdb_id");

-- CreateIndex
CREATE INDEX "titles_popularity_idx" ON "titles"("popularity" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "titles_source_external_id_key" ON "titles"("source", "external_id");

-- AddForeignKey
ALTER TABLE "title_ratings" ADD CONSTRAINT "title_ratings_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "titles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrity Prisma cannot express.
ALTER TABLE "titles" ADD CONSTRAINT "titles_type_check" CHECK ("type" IN ('movie', 'series'));
ALTER TABLE "titles" ADD CONSTRAINT "titles_source_check" CHECK ("source" IN ('tmdb'));
ALTER TABLE "title_ratings" ADD CONSTRAINT "title_ratings_imdb_check" CHECK ("imdb_rating" IS NULL OR "imdb_rating" BETWEEN 0 AND 10);
ALTER TABLE "title_ratings" ADD CONSTRAINT "title_ratings_rt_check" CHECK ("rt_score" IS NULL OR "rt_score" BETWEEN 0 AND 100);
ALTER TABLE "title_ratings" ADD CONSTRAINT "title_ratings_mc_check" CHECK ("metacritic" IS NULL OR "metacritic" BETWEEN 0 AND 100);
