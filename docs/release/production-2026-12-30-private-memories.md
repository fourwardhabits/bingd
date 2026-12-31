# Release record for reviews and private notes

Verified production at 2026-12-31T00:39:18Z (December 30 in New York). Staging applied `20261231003645` first and production assigned `20261231003913`. The stored migration in both environments matches the [reviewed SQL](../../supabase/migrations/20261231003913_independent_private_memories.sql) byte for byte. Each environment retained all earlier versions. Production now has 229 and staging has 237. Use the production version in the repository and do not replay this change on staging.

Both tables retain owner-only reads. The two new functions allow authenticated calls and deny anonymous calls. No view exposes the added field. Existing reviews and notes stay in place.

Staging verification used temporary accounts in transactions that rolled back. A review and a private note coexisted on a first watch and a rewatch. A second account could read the public review only on a public profile and could not read the memory on either profile. Clearing one text preserved the other. Production verification read the migration, policies, grants, definitions and constraints without creating accounts or writing viewing data.

This record covers the database only. If reverting the mobile client, keep the added fields and functions to preserve any writing saved by newer clients.
