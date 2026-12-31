# Quick Add database release

Production verification at 2026-12-31T05:37:15Z found all 229 previous migrations plus `20261231053703`. Staging assigned `20261231040612` to the same [Quick Add migration](../../supabase/migrations/20261231053703_quick_add.sql). Both stored SQL texts match the repository file byte for byte. Staging already has this migration and must not replay it.

The new tables have row-level security enabled. Anonymous and signed-in clients have no direct read grants. Both functions allow authenticated calls and deny anonymous calls. The announcement audience matched active profiles at verification. The ranking queue was enabled. Production verification used read-only queries and created no viewing activity.

Staging checks covered duplicate saves, separate movie and show ranking, retries, and preserving previous ranks. Phone QA confirmed Quick Add titles were available to rank from Watched. The final change aligns the close icon with the first line of the reminder while retaining its 44-point touch target.

For a mobile rollback, leave the database change in place. Existing mobile clients do not need the new functions, and the receipts protect retries by newer clients.
