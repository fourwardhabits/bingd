# B403R: live Similar replay on staging (temporary instrumented adapter)

This replays the **exact candidate's** title-page Similar blend (`fillTitleBlend`, through the same
`tmdb.ts` requests) against live TMDB data, inside the staging adapter. It needs no new function,
endpoint or credential. It is a supervised, temporary QA step: an operator deploys the copy, runs
it, and restores the uninstrumented adapter in the same session.

Staging only: `fjxhcbowoxuzulwirzyr`. Never production.

The tooling in this directory deploys, invokes and reads nothing:

- `similar-staging-eval.mjs`: generate, verify-restored, score.
- `similar-staging-eval/eval-action.ts`: the eval module, copied into the copy.
- `similar-staging-eval.test.mjs`: offline tests.

## What the copy is

- Every shipped adapter module is copied **byte for byte**. `index.ts` gains exactly one import
  line and one case, both marked `B403R-STAGING-EVAL`. Removing the marked lines gives the
  candidate's `index.ts` back exactly; `generate` checks this and fails otherwise.
- The copy adds two files:
  - `b403r-staging-eval.ts`, the eval module;
  - `b403r-eval-frozen.ts`, the candidate's own `EVAL_SET` from `similar-eval.mjs`, its sha256,
    the adapter's git tree and the commit.
- The action is `similar-eval-b403r`. It refuses:
  - **any caller but the service role**, using the adapter's existing check, which the module repeats;
  - **any `SUPABASE_URL` but exactly `https://fjxhcbowoxuzulwirzyr.supabase.co`**;
  - **a stale challenge**: the request must name the copy's `adapter_tree` and `eval_set_sha256`;
  - **any input but 1 to 3 distinct seed indexes**. Titles, URLs or other fields are a 400.
- Each seed does:
  - an identity search through the adapter's `searchKind`;
  - the candidate's `fillTitleBlend`;
  - a label search only when an expected title is not in the pool.

  Every request is a single attempt with no user charge and no retry.
- It writes nothing (no catalogue rows, facets, claims or quota), reads no secret and logs nothing.
  The response holds public TMDB catalogue data only. Provider error messages are never returned;
  HTTP status codes are.
- `verify_jwt` stays on. `generate` refuses a candidate whose `config.toml` turns it off, and the
  copy carries `verify_jwt = true`.
- `generate` also refuses a dirty or already-instrumented candidate, or an output inside the
  product's `supabase/` tree. It refuses an incompatible candidate too, naming what is missing:
  - the `default:` anchor;
  - the service check;
  - `normalizeList` or `SIMILAR_SIZE`;
  - the `tmdb.ts` exports;
  - the `similar-title.ts` exports;
  - the MAD/Happy Days pair in `EVAL_SET`.

## 0. Freeze

From a **clean checkout of the exact candidate** (the scripts can come from this branch):

```bash
node scripts/rec-eval/similar-staging-eval.mjs generate --candidate <candidate checkout> --out <outside dir>
node --test scripts/rec-eval/similar-staging-eval.test.mjs
```

Record `candidate_commit`, `adapter_tree` and `eval_set_sha256` from `<out>/MANIFEST.json`. Inspect
`diff <candidate>/supabase/functions/tmdb-adapter/index.ts <out>/supabase/functions/tmdb-adapter/index.ts`:
it should show one import line and one marked case. Before deploying, note the live adapter
version, that JWT verification is on, and the `similar.title_blend` value. The eval does not read
or change the switch.

## 1. Deploy the copy (operator)

Deploy `<out>/supabase/functions/tmdb-adapter` as `tmdb-adapter` on staging, keeping JWT
verification on, by either route:

- **Dashboard:** in Edge Functions, open tmdb-adapter, then Code.
  1. Replace `index.ts` with the copy's.
  2. Add `b403r-staging-eval.ts` and `b403r-eval-frozen.ts`.
  3. Deploy.
- **CLI:** run this from `<out>`; its `config.toml` keeps `verify_jwt = true`.

  ```bash
  supabase functions deploy tmdb-adapter --project-ref fjxhcbowoxuzulwirzyr
  ```

Record the new version. Every other action behaves as before.

## 2. Run, one seed per call, in the dashboard SQL editor

This uses the existing maintenance transport, the same as `_release_refresh_tick`:

- `app_config` `functions.base_url`;
- vault `service_role_key`;
- `net.http_post`.

The key stays in the database. Do not select it, and do not select from `net.http_request_queue`.

```sql
select net.http_post(
  url     := (select value #>> '{}' from app_config where key = 'functions.base_url') || '/tmdb-adapter',
  headers := (select jsonb_build_object('Content-Type', 'application/json',
                                        'Authorization', 'Bearer ' || decrypted_secret,
                                        'apikey', decrypted_secret)
                from vault.decrypted_secrets where name = 'service_role_key'),
  body    := jsonb_build_object('action', 'similar-eval-b403r', 'seeds', jsonb_build_array(0),
                                'adapter_tree', '<MANIFEST adapter_tree>',
                                'eval_set_sha256', '<MANIFEST eval_set_sha256>'),
  timeout_milliseconds := 150000
) as request_id;

select id, status_code, content::jsonb -> 'seeds' -> 0 -> 'status' as seed_status
  from net._http_response where id = <request_id>;
```

- **Seed indexes**, in the frozen `EVAL_SET` order:

  | Index | Film | Index | Film |
  |---|---|---|---|
  | 0 | MAD | 13 | Train to Busan |
  | 1 | Happy Days | 14 | Spirited Away |
  | 2 | Kotha Bangaru Lokam | 15 | Amélie |
  | 3 | Jathi Ratnalu | 16 | Roma |
  | 4 | RRR | 17 | City of God |
  | 5 | Baahubali | 18 | Dead Poets Society |
  | 6 | 3 Idiots | 19 | The Breakfast Club |
  | 7 | Chhichhore | 20 | Superbad |
  | 8 | Dil Chahta Hai | 21 | Inception |
  | 9 | Premam | 22 | The Dark Knight |
  | 10 | Kumbalangi Nights | 23 | Mad Max: Fury Road |
  | 11 | Vikram | 24 | Heat |
  | 12 | Parasite | | |

- **Cost:** about 2 to 5 TMDB requests per seed, so about 100 to 125 for all 25. There are no retries.
- **429 or failed seed:** it is reported as such. Re-running that seed later is the operator's choice.
- **Responses:** pg_net keeps them for about six hours, so collect them in the same session.

## 3. Collect and score

```sql
select jsonb_agg(content::jsonb order by id) from net._http_response where id = any (array[<request ids>]);
```

Save the result as `responses.json`, then:

```bash
node scripts/rec-eval/similar-staging-eval.mjs score responses.json
```

The gates are the documented pass bar (`docs/release/similar-title/README.md`), with the pair also
read at the first six as B403R asks:

- `complete`: 25 seeds, all ok, every label resolved.
- `reciprocal_top6` and `reciprocal_top9`: MAD → Happy Days and Happy Days → MAD. A miss carries
  `recall` (not in the pool) or `ranking` (in the pool, below the cut).
- `no_named_regression`: an expected title in the before nine stays in the after nine.
- `english_retention`: English seeds keep at least 6 of 9 on average.
- `no_language_collapse`: no non-English seed with cross-language kin before jumps to 9/9 same-language.
- `budget`: at most 3 blend requests per title.
- HTTP errors, by status.

Per seed, the response holds:

- the resolved identity;
- the raw provider lists in provider order as `[id, title, year, lang]`;
- the thematic keywords sent;
- each `/discover` leg with its filters and results;
- the blend order, with the candidate's own scores and `why`, and each entry's leg positions;
- `consistent`, meaning the recomputed order equals `fillTitleBlend`'s;
- the after and before lists as the facets store them;
- metrics;
- for each expected title: id, rank, top-6/top-9, pool legs, keyword evidence and the diagnosis;
- request counts and HTTP errors.

## 4. Restore, in the same session

1. Redeploy the **uninstrumented** candidate adapter, with JWT verification on:
   - **CLI:** `supabase functions deploy tmdb-adapter --project-ref fjxhcbowoxuzulwirzyr`, run
     from the clean candidate checkout.
   - **Dashboard:** restore the candidate's `index.ts` and delete both `b403r-*` files.
2. Check that no test action remains:
   - The dashboard source has no `B403R` text and no `b403r-*` file.
   - The step-2 post with body `{"action": "similar-eval-b403r"}` answers **400**
     `BG400 Unknown action: similar-eval-b403r`.
   - If the deployed source can be exported to a directory, run
     `node scripts/rec-eval/similar-staging-eval.mjs verify-restored --deployed <dir> --candidate <checkout>`.
3. Record the restored version and that `similar.title_blend` is unchanged.

## Limitations and assumptions

- `tmdb.ts` search has no year filter, so an identity search reads up to 2 pages. A film not found
  there is reported as `not_found`, and the resolver is never loosened.
- "Before" is the appended `/recommendations` page 1 normalized as the `similar` facet stores it.
  This assumes `append_to_response` returns the same page 1 as the standalone call.
- Not run, because they would need new URLs or many requests:
  - `similar-eval.mjs`'s page-2 recall check;
  - its per-candidate keyword-overlap shares.
- While the copy is live, it **replaces** the staging adapter. Restore promptly.
- If staging serves functions under a custom domain, `SUPABASE_URL` differs and the eval refuses.
