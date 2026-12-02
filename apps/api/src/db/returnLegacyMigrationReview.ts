export const returnLegacyMigrationReview=`
 CREATE TABLE return_legacy_migration_runs(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),revision_id UUID NOT NULL REFERENCES return_legacy_revisions(id),
  financial_snapshots JSONB NOT NULL,rule_version TEXT NOT NULL,plan_hash TEXT NOT NULL,summary JSONB NOT NULL,
  author_id UUID REFERENCES profiles(id),author_name TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 );
 CREATE INDEX return_legacy_migration_runs_created_idx ON return_legacy_migration_runs(created_at DESC);
 CREATE TABLE return_legacy_migration_reviews(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),run_id UUID NOT NULL REFERENCES return_legacy_migration_runs(id),
  source_row_id UUID NOT NULL REFERENCES return_legacy_rows(id),fingerprint TEXT NOT NULL,occurrence INTEGER NOT NULL,
  group_key TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('template','historical','financial_linked','protocol_linked','needs_review','waiting_finance')),
  reason_code TEXT NOT NULL,reason TEXT NOT NULL,case_id UUID REFERENCES return_cases(id),evidence JSONB NOT NULL,
  decision_hash TEXT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),superseded_at TIMESTAMPTZ
 );
 CREATE UNIQUE INDEX return_legacy_migration_active_idx ON return_legacy_migration_reviews(fingerprint,occurrence) WHERE active;
 CREATE INDEX return_legacy_migration_queue_idx ON return_legacy_migration_reviews(group_key,status) WHERE active;
 CREATE INDEX return_legacy_migration_source_idx ON return_legacy_migration_reviews(source_row_id);
 ALTER TABLE return_legacy_links ALTER COLUMN author_id DROP NOT NULL;
`;
