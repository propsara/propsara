-- lps-sync-runs
-- Created 2026-12-22 07:39 UTC.
--
-- Rules (CLAUDE.md, spec 2026-12-17-schema-migrations):
-- * Never change this file once production has applied it. Add a new file instead.
-- * In the same release as the code that uses it, only add: tables, columns that allow nulls or have a
--   default, indexes, backfills the old code tolerates.
-- * To remove or rename something, first ship code that no longer uses it, then drop it in a later release.
-- * Everything runs inside one transaction: no CREATE INDEX CONCURRENTLY, no VACUUM. Use SET LOCAL, never SET.
-- * SQL only: work on data inside the database, never by reading rows out.


-- How each APCRDA sync run was started, and why one failed (spec 2026-12-22-admin-system-page, R2.6, D4).
-- started_from: 'command' (npm run lps:sync) or 'admin' (the System page); later 'schedule'. Every run so far came
-- from the command line, so that is the default. No CHECK: the code writes the values.
-- error_kind: unreachable | layers | incomplete | smaller | stopped | other.
ALTER TABLE lps_sync ADD COLUMN started_from TEXT NOT NULL DEFAULT 'command';
ALTER TABLE lps_sync ADD COLUMN started_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE lps_sync ADD COLUMN error_kind TEXT;
