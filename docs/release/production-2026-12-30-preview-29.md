# Preview 29 database upgrade

Verified against production on 2026-12-30 at 02:31:47 UTC. The 217 original versions matched the previous record. Nine December migrations through `20261229030000` ran together with rollback guards. All nine stored statements matched the reviewed checksums. Only the redundant tooling receipt for the batch was removed. The subsequent watchlist conversation migration ran separately. Its stored SQL matches the repository file (SHA-256 `2b80de25c29c0a77918e134b804843ba5e818c7bda1212abae83c293fa4e066f`).

The final ledger has 227 versions. The catalogue has 100 tracks and 300 tiers. Existing awards and prior gold at 17 were retained. The new gold threshold is 18. No historical feed or inbox entries were generated. Related-title blending stays off.

Watchlist friend alerts use a recent save or recent release and keep the existing notification caps. The post resolver is available to authenticated recipients only. The release does not change the public app version or distribute binaries.
