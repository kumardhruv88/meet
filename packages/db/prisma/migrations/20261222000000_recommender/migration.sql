-- CreateTable
CREATE TABLE "title_feedback" (
    "user_id" UUID NOT NULL,
    "title_id" UUID NOT NULL,
    "signal" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "title_feedback_pkey" PRIMARY KEY ("user_id","title_id","signal")
);

-- CreateTable
CREATE TABLE "title_embeddings" (
    "external_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vector" REAL[],
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "title_embeddings_pkey" PRIMARY KEY ("external_id")
);

-- CreateIndex
CREATE INDEX "title_feedback_user_id_created_at_idx" ON "title_feedback"("user_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "title_feedback" ADD CONSTRAINT "title_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "title_feedback" ADD CONSTRAINT "title_feedback_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "titles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Known signals only.
ALTER TABLE "title_feedback" ADD CONSTRAINT "title_feedback_signal_check"
  CHECK ("signal" IN ('up', 'down', 'not_interested', 'trailer_view', 'click'));

-- One vector length per row (384 for MiniLM).
ALTER TABLE "title_embeddings" ADD CONSTRAINT "title_embeddings_vector_check"
  CHECK (array_length("vector", 1) BETWEEN 16 AND 1024);
