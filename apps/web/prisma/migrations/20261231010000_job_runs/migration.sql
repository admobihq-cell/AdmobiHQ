-- One row per run of a scheduled job (Settings → Health). New table, nothing else changes.
CREATE TABLE "job_runs" (
  "id" SERIAL NOT NULL,
  "job" TEXT NOT NULL,
  "trigger" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'running',
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),
  "error" TEXT,
  "summary" JSONB,
  CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "job_runs_job_started_at_idx" ON "job_runs"("job", "started_at");
