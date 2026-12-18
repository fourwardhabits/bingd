# B403R: live Similar replay on staging (temporary instrumented adapter)

This replays the **exact candidate's** title-page Similar blend (`fillTitleBlend`, through the same
`tmdb.ts` requests) against live TMDB data, inside the staging adapter. It needs no new function,
endpoint or credential. It is a supervised, temporary QA step: an operator deploys the copy, runs
it, and restores the uninstrumented adapter in the same session.

Staging only: `fjxhcbowoxuzulwirzyr`. Never production.

The tooling in this directory deploys, invokes and reads nothing:

- `similar-staging-eval.mjs`: generate, verify-restored, score.
- `similar-staging-eval/eval-action.ts`: the eval module, copied into the copy.
- `similar-staging-eval/search-action.ts`: the optional search challenge module.
- `similar-staging-eval.test.mjs` and `similar-staging-search.test.mjs`: offline tests.

## What the copy is

- Every shipped adapter module is copied **byte for byte**, except for two marked additions
  (`B403R-STAGING-EVAL`). Removing the marked lines gives the candidate's file back exactly;
  `generate` checks this and fails otherwise.
  - `index.ts` gains one import line and one case.
  - `tmdb.ts` gains one appended reader, only when the candidate has a topic vocabulary
    (`TOPIC_KEYWORDS`). It reads `/keyword/{id}` through the adapter's own private `request`,
    for the frozen ids alone; any other id is refused before a request.
- The case hands the eval the candidate's **own Similar provider**: the object literal its
  `handleSimilarTitle` gives `fillTitleBlend`, copied verbatim, with `charge` bound to undefined.
  Whatever discovery or catalogue legs the candidate adds, the eval runs them as the adapter does.
  `generate` reads the literal and refuses one that reaches anything but:
  - `kind`, `tmdbId`, the `tmdb` client and the entry's own parameters (`tmdb` entries);
  - for a **catalogue** entry, `db`, named readers of the public catalogue, pure mappers and
    numeric constants of the adapter. A reader is accepted only if every `db` use is
    `db.from('<table>')` on a literal table in `PUBLIC_CATALOG` (`media_items`: no user column,
    RLS `using (true)`), with no write, rpc, other client, `fetch` or `tmdb` call.
    For Q `2130f038` this is `readCatalogueKin` (store.ts) and `catalogueEntry` (index.ts).
- A catalogue entry sees `db` only through **`readOnlyCatalog`**, a run-time guard around the
  adapter's existing client. It exposes `from()` on the frozen tables, and after it only select and
  filter methods (`select`, `eq`, `not`, `or`, `limit`, …). Any other table, a write method, `rpc`
  or any other client member throws `B403R_READ_ONLY`. No permission changes: it is the client
  `handleSimilarTitle` already uses, narrowed.
- The copy adds two files:
  - `b403r-staging-eval.ts`, the eval module;
  - `b403r-eval-frozen.ts`, holding:
    - the candidate's own `EVAL_SET` from `similar-eval.mjs`, and its sha256;
    - the adapter's git tree and the commit;
    - the provider's entry roles and catalogue tables;
    - the topic ids;
    - the identity search depth (one page with the year filter where `searchKind` takes it,
      else two).
- The action is `similar-eval-b403r`. It refuses:
  - **any caller but the service role**, using the adapter's existing check, which the module repeats;
  - **any `SUPABASE_URL` but exactly `https://fjxhcbowoxuzulwirzyr.supabase.co`**;
  - **a stale challenge**: the request must name the copy's `adapter_tree` and `eval_set_sha256`;
  - **any input but 1 to 3 distinct seed indexes**. Titles, URLs or other fields are a 400.
- A batch that includes **seed 0** first checks the topic vocabulary once: one `/keyword/{id}` per
  frozen id, the eval script's `checkTopics` rule (the keyword's name is one of its words). It is
  returned as `topics` and feeds the candidate's `topicVocabulary` gate. Without it that gate
  fails: not checked is not passed.
- Each seed does:
  - an identity search through the adapter's `searchKind`, with the year;
  - the candidate's `fillTitleBlend` through its own provider, every call observed;
  - a label search for each expected title, as the eval script does;
  - one recall read (`titleSignals` of the label) only when a label is outside a pool.

  Every provider request is a single attempt with no user charge and no retry.
- It writes nothing (no catalogue rows, facets, claims or quota), reads no secret and logs nothing.
  The response holds public catalogue data only: id, title, year, language, and the source's own
  synopsis words the catalogue was asked for. Provider and database error messages are never
  returned; HTTP status codes are.
- `verify_jwt` stays on. `generate` refuses a candidate whose `config.toml` turns it off, and the
  copy carries `verify_jwt = true`.
- `generate` also refuses a dirty or already-instrumented candidate, or an output inside the
  product's `supabase/` tree. It refuses an incompatible candidate too, naming what is missing:
  - the `default:` anchor;
  - the service check and `const db = adminClient();`;
  - `normalizeList` in scope (its own function or a named import) or `SIMILAR_SIZE`;
  - the provider literal, as above;
  - the `tmdb.ts` exports the literal and the eval call;
  - the `similar-title.ts` exports;
  - the MAD/Happy Days pair in `EVAL_SET`.

## 0. Freeze

From a **clean checkout of the exact candidate** (the scripts can come from this branch):

```bash
node scripts/rec-eval/similar-staging-eval.mjs generate --candidate <candidate checkout> --out <outside dir>
node --test scripts/rec-eval/similar-staging-eval.test.mjs
```

To test against the candidate's own modules, set `B403R_CANDIDATE=<candidate checkout>`; tests
for a feature the candidate lacks (catalogue, topics) are skipped, not passed.

Record `candidate_commit`, `adapter_tree`, `eval_set_sha256`, `provider` and `topics` from
`<out>/MANIFEST.json`. Inspect `diff -r <candidate>/supabase/functions/tmdb-adapter <out>/supabase/functions/tmdb-adapter`.
It should show:
- in `index.ts`, one import line and one marked case containing the provider literal;
- in `tmdb.ts`, the marked topic reader, if there are topics;
- the two added files. Before deploying, note the live adapter
version, that JWT verification is on, and the `similar.title_blend` value. The eval does not read
or change the switch.

## 1. Deploy the copy (operator)

Deploy `<out>/supabase/functions/tmdb-adapter` as `tmdb-adapter` on staging, keeping JWT
verification on, by either route:

- **Dashboard:** in Edge Functions, open tmdb-adapter, then Code.
  1. Replace every module with the copy's: the deployed source must be the candidate's
     (`MANIFEST.json` lists each file's sha256). `index.ts` and `tmdb.ts` are the instrumented ones.
  2. Add `b403r-staging-eval.ts` and `b403r-eval-frozen.ts`.
  3. Deploy.
- **CLI:** run this from `<out>`; its `config.toml` keeps `verify_jwt = true`.

  ```bash
  supabase functions deploy tmdb-adapter --project-ref fjxhcbowoxuzulwirzyr
  ```

Record the new version. Every other action behaves as before.

## 2. Run, in fixed batches, in the dashboard SQL editor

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

- **Batches:** post `[0, 1, 2]` first (it carries the topic check), then `[3, 4, 5]` … `[24]`, one
  call each: nine calls for the 25. Smaller batches are fine; each seed answers once.
- **Seed indexes**, in the frozen `EVAL_SET` order (Q `2130f038`; check `MANIFEST.json` for another
  candidate):

  | Index | Film | Index | Film |
  |---|---|---|---|
  | 0 | MAD | 13 | Train to Busan |
  | 1 | Happy Days | 14 | Spirited Away |
  | 2 | Kotha Bangaru Lokam | 15 | Amélie |
  | 3 | Jathi Ratnalu | 16 | Roma |
  | 4 | RRR | 17 | City of God |
  | 5 | Bāhubali: The Beginning | 18 | Dead Poets Society |
  | 6 | 3 Idiots | 19 | The Breakfast Club |
  | 7 | Chhichhore | 20 | Superbad |
  | 8 | Dil Chahta Hai | 21 | Inception |
  | 9 | Premam | 22 | The Dark Knight |
  | 10 | Kumbalangi Nights | 23 | Mad Max: Fury Road |
  | 11 | Vikram | 24 | Heat |
  | 12 | Parasite | | |

- **Cost:**
  - per seed, 1 identity search, at most 3 blend requests, 1 search per label, and at most 1
    recall read per label;
  - 3 `/keyword/{id}` reads once;
  - about 125 to 150 TMDB requests for all 25, with no retries;
  - catalogue reads are one database select each, counted separately, not TMDB requests.
- **429 or failed seed:** it is reported as such. Re-running that seed later is the operator's choice.
- **Responses:** pg_net keeps them for about six hours, so collect them in the same session.

## 3. Collect and score

```sql
select jsonb_agg(content::jsonb order by id) from net._http_response where id = any (array[<request ids>]);
```

Save the result as `responses.json`, then score against the **same candidate checkout**:

```bash
node scripts/rec-eval/similar-staging-eval.mjs score --candidate <candidate checkout> responses.json
```

`score` refuses a response from another adapter tree or eval set, a seed answered twice, or a
topic check run twice. It assembles the 25 rows in `EVAL_SET` order (a missing seed is an error
row) and reports:

- **The candidate's own `gates()`** over the adapter as deployed (catalogue leg included), with
  the run's `topics`. For Q `2130f038` that is `complete`, `within` (the pair in each other's first
  six), `noNamedRegression`, `expectedHits`, `englishStability`, `crossLanguage`, `coldRequests`
  and `topicVocabulary`.
- **The same gates without the catalogue leg**: the provider-only reading `similar-eval.mjs`
  makes, from the same answers and with no extra request. This is a comparison, not the bar;
  the pair's rank and diagnosis are shown both ways.
- **B403R gates** beside them:
  - `complete`: 25 seeds, all ok, every label resolved;
  - `reciprocal_top6`: MAD → Happy Days and Happy Days → MAD in the first six, with the diagnosis;
  - `no_named_regression`, including `avoid` titles;
  - `english_retention`: English seeds keep at least 6 of 9 on average;
  - `no_language_collapse`: no non-English seed with cross-language kin before jumps to 9/9
    same-language;
  - `budget`: at most 3 adapter requests per title.
- HTTP errors, by status.

The run passes only if every B403R gate and every candidate gate passes.

Per seed, the response holds:

- the resolved identity;
- `row`, the eval script's row shape (scored by its gates), and `rowProviderOnly`;
- the raw provider lists in provider order as `[id, title, year, lang]`;
- the thematic keywords sent, the synopsis topics, and the keyword count the plan scored with;
- every provider call in order, with its role, leg, filters and results;
- `plan_matches`: the calls equal the candidate's own `discoveryPlan`;
- the catalogue's question (language and synopsis words), its raw rows and the rows kept;
- the blend order, with the candidate's own scores and `why`, and each entry's leg positions;
- `consistent`, meaning the recomputed order equals `fillTitleBlend`'s;
- the after and before lists as the facets store them;
- for each expected title:
  - id, rank in the nine and the diagnosis (`hit`, `ranking`: in the pool below the cut, or
    `recall`: not in the pool);
  - its pool legs, whether it came by keyword or by catalogue, and whether it was in the raw
    catalogue rows;
  - its scores and shared synopsis words;
  - on a recall miss, the shared keywords and genres, same language and votes;
- request counts by role and HTTP errors.

## 4. Restore, in the same session

1. Redeploy the **uninstrumented** candidate adapter, with JWT verification on:
   - **CLI:** `supabase functions deploy tmdb-adapter --project-ref fjxhcbowoxuzulwirzyr`, run
     from the clean candidate checkout.
   - **Dashboard:** restore the candidate's `index.ts` and `tmdb.ts`, and delete both `b403r-*` files.
2. Check that no test action remains:
   - The dashboard source has no `B403R` text in any file (`index.ts`, `tmdb.ts`) and no `b403r-*` file.
   - The step-2 post with body `{"action": "similar-eval-b403r"}` answers **400**
     `BG400 Unknown action: similar-eval-b403r`.
   - If the deployed source can be exported to a directory, run
     `node scripts/rec-eval/similar-staging-eval.mjs verify-restored --deployed <dir> --candidate <checkout>`.
3. Record the restored version and that `similar.title_blend` is unchanged.

## Optional: the fixed search challenge (`--search`)

A separate, optional action in the same copy, generated only with `--search`:
`search-eval-b403r`. It runs the candidate's own pure page-1 search (`searchTitlePage`) and cast
step (`pageOneCastSearch`) against live TMDB for these eight queries only, in this order
(`SEARCH_QUERIES`):

| Index | Query | Index | Query |
|---|---|---|---|
| 0 | MAD | 4 | Happy Days Tamannaah |
| 1 | mad telugu | 5 | Don Shah Rukh Khan |
| 2 | MAD 2023 | 6 | Nani Telugu |
| 3 | Happy Days Telugu | 7 | Dune Zendaya |

```bash
node scripts/rec-eval/similar-staging-eval.mjs generate --candidate <candidate checkout> --out <outside dir> --search
B403R_CANDIDATE=<candidate checkout> node --test scripts/rec-eval/similar-staging-search.test.mjs
```

- **Guards:** the same as the Similar action:
  - service role only, exact staging URL;
  - the challenge is `adapter_tree` plus `queries_sha256` from `MANIFEST.json` (`search`);
  - each call takes **1 or 2 distinct query indexes**, nothing else: four calls cover the eight.
- **Requests:** every one is a single attempt with no user charge:
  - `/search/multi` goes through a marked reader appended to the copy's `tmdb.ts`. It uses the
    candidate's own `searchMulti` path and params, copied, with a patience. It refuses any query
    but the frozen eight, and any page but 1.
  - The exact-title or qualified `/search/movie` goes through `searchKind`.
  - `/search/person` goes through `searchPeople`, with the adapter's `CAST_PATIENCE` and no
    retries.
  - The performer's `/person/{id}` (`combined_credits`) goes through `personDetail`.
  - The cast step keeps the adapter's own `CAST_DEADLINE_MS`; hitting it is reported as
    `deadline_hit`.
- **No database, user, token or cache:**
  - the popular-performer index (a database read) is not consulted;
  - credits come from the provider's person page through the same `personCredits` the person
    page stores, filtered as `readCreditedTitles` filters them (movies, cast, not self), and
    nothing is stored;
  - genre names come from the shipped table.

  A performer the real search would find only in the index can therefore need the person search
  here.
- **Output, per query:**
  - the qualifier read;
  - the results in the order `handleSearch` returns them (confirmed cast titles first), each as
    `[tmdb_id, title, year, language, kind]`, plus the cue its row carries (`language`,
    `person`);
  - the matched performer (id, name) and their confirmed titles;
  - request counts by call, and HTTP errors by status.

  Nothing else leaves the module: no popularity, character, overview or people list.
- **Run:** with the same SQL as step 2, changing the body to
  `jsonb_build_object('action', 'search-eval-b403r', 'queries', jsonb_build_array(0, 1), 'adapter_tree', '<…>', 'queries_sha256', '<MANIFEST search.queries_sha256>')`.
  The responses are read as they are; this challenge has no pass bar of its own.
- **Restore:** the same as step 4. The copy's `index.ts` also carries the search case and import,
  and its `tmdb.ts` the `/search/multi` reader; both are inside the marked lines, and
  `b403r-search-eval.ts` is a third file to delete.

## Limitations and assumptions

- Identity and labels use the adapter's `searchKind`. Where it takes the year (Q), that is TMDB's
  `primary_release_year`; `similar-eval.mjs` sends `year`. Both keep the film whose primary
  release year matches, which is what the resolver requires. Without the year filter (edecfd69),
  search reads up to 2 pages. A film not found is reported as `not_found`, and the resolver is
  never loosened.
- "Before" is the appended `/recommendations` page 1, as the eval script reads it.
- The catalogue leg as recomputed follows `fillTitleBlend`'s unexported `byShared` and
  `CATALOGUE_KEEP` (10). If a candidate changes either, `consistent` turns false; the ranked order
  is always the candidate's own.
- The catalogue reads staging's `media_items` as it is. Its contents differ from production's, so
  the catalogue leg's evidence is staging's.
- Not run, because they would need new URLs or many requests:
  - `similar-eval.mjs`'s page-2 recall check (`page2` is null);
  - its per-candidate keyword-overlap shares.
- While the copy is live, it **replaces** the staging adapter. Restore promptly.
- If staging serves functions under a custom domain, `SUPABASE_URL` differs and the eval refuses.
