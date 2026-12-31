# Safe update runbook

## Decision before running commands · 2026-12-30

Resolve the actual [channel and backend](../README.md#environments-and-terms). For production and cloud preview use [cloud OTA](cloud-ota.md) and compare **each platform** with its runtime record. Do not treat a local command below as authority to publish. Native configuration, signing or runtime changes go to the [binary checklist](next-binary-checklist.md). Migrations, sender deployment and feature switches have their own approval and recovery plans.

For rollback, preserve the affected channel, update group, runtime pair, last known good group, symptoms and previous receipt. Check compatibility with current data and APIs. Use §4 only after the owner approves the target. Record one recovery operation, confirm both manifest selections, then verify on a device. Check delivery before repeating a command that appeared to fail.

**The one rule.** JavaScript and assets can be shipped over the air. Anything native needs
a new build. Anything in the database is a separate, separately reviewed release.

Get that wrong in the dangerous direction — publish an update whose JavaScript calls into a
native module the installed binary does not contain — and the app crashes on launch, every
launch, with no way for the user to recover. `runtimeVersion` exists to make that
impossible, and the rest of this document is how to work with it rather than around it.

Every command here is meant to be copied and pasted.

---

## 1. Is this change native?

Answer three questions. **Any yes means a new build.**

### Yes — native. A new binary, distributed again.

- A dependency added, removed, or upgraded across a version that changes native code —
  in practice, **anything in `package.json` that ships an Android or iOS module**.
- Any change to `app.config.ts` outside `extra`: name, icon, splash, `version`, bundle
  or package identifier, `scheme`, `orientation`, `userInterfaceStyle`, `backgroundColor`.
- **Permissions and privacy strings** — the `expo-image-picker` photo prompt, anything in
  `infoPlist`, anything the plugins write into `AndroidManifest.xml`.
- **`associatedDomains`** (iOS Universal Links) and **`intentFilters`** (Android App
  Links). Both are manifest entries; both are why the path-prefix correction on
  2026-08-20 required a new build.
- Any entry in `plugins`, or any option passed to one.
- `expo-build-properties` — `manifestQueries`, SDK versions, anything it writes.
- An Expo SDK upgrade.
- New asset files that are referenced from native config (icon, adaptive icon, splash).

### No — JavaScript and assets. An OTA update is possible.

- Any file under `app/` or `src/`.
- Copy, layout, colours, spacing, typography — anything in `src/ui/`.
- New images, fonts or JSON *imported from JavaScript*.
- Query logic, React Query keys, client-side validation, analytics call sites.
- A new screen, if it uses only modules already in the binary.

**One exception: JavaScript that runs before any update can.** On a fresh install the
embedded bundle is the only code that has ever run. Anything that decides what happens
before the first update applies (today, `src/lib/updates.ts`'s reload decision) reaches a
fresh install only in a binary. Publish it over the air for existing installs, and ship it in
the next binary as well.

### Neither — a server release

- Anything in `supabase/migrations/`. A migration is applied to a database, not shipped to
  a phone, and it is released and reviewed on its own. **The ordering rule is that the
  server change must be compatible with the oldest client still installed** — clients do
  not upgrade in step and cannot be made to.
- Anything in `supabase/functions/` (the TMDB adapter).
- Anything in `web/`. That is a Cloudflare Pages deploy, triggered by a push to `main`.

### If you are unsure, ask the fingerprint

`runtimeVersion` is `{ policy: 'fingerprint' }` — a hash of everything native in the
project. So the question "is this native?" has a mechanical answer:

```
npx expo-updates fingerprint:generate
```

Run it before your change and after. **If the hash moved, the change is native.** This is
authoritative and the list above is a summary of it.

---

## 2. What `runtimeVersion` protects, exactly

An update is offered to a build **only if the build's runtime version equals the update's**.
Nothing else is consulted — not the app version, not the build number, not the date.

So when the fingerprint changes:

- Builds on the **old** runtime keep running the last JavaScript that works for them. They
  are not offered the new bundle. They do not crash. They simply stop receiving updates.
- Builds on the **new** runtime receive updates published against it.
- The old builds never catch up. **The only way forward for them is a new install.**

That is the whole safety property, and its cost is honest: every native change strands
every existing tester until they install again. `eas update` prints a warning saying so
rather than leaving it to be discovered.

**A practical consequence for the friend beta:** batch native changes. Three native changes
in a week is three redistributions, and a friend tester who has been asked to sideload
three times stops answering.

---

## 3. Publishing an update

Updates go to a **branch**; a branch is mapped to a **channel**; a build listens on the
channel named in its `eas.json` profile. Today: `development → development`,
`preview → preview`. `beta` and `production` are created by the first build that names them.

> **Do not call `eas update` directly. Use the npm scripts.**
>
> `eas update` compiles the bundle on *your machine* and takes `--branch` and
> `--environment`. An EAS **environment** holds only the four `EXPO_PUBLIC_*` variables.
> `APP_VARIANT` and `BINGD_LANE` live in `eas.json` under `build.<profile>.env`, and
> **`eas update` does not read a build profile at all.**
>
> So `eas update --branch beta --environment preview` resolves `app.config.ts` with no
> variant, which **defaults to `development`** — and publishes a manifest that tells every
> device taking it that it is a development build. `Constants.expoConfig` comes from the
> manifest, so the environment badge appears, `isProduction` goes false, and the lane
> disappears. The native side is untouched and correct, which is exactly why nobody would
> notice.
>
> `scripts/release.mjs` supplies both, read from `eas.json`. Independent review 28b found
> this; it is not hypothetical.

### Production — real users

Published from EAS, not from a laptop, because the production lane needs a file variable that
only EAS can read. See [`cloud-ota.md`](./cloud-ota.md).

### Preview — the founder's own build

```
npm run update:preview -- --message "what changed, in one line"
```

### Beta — friend testers. Intentional releases only.

```
npm run update:beta -- --message "what changed, in one line"
```

Not `eas update` directly, and the gate is only half the reason. `scripts/release.mjs`
refuses unless the tree is clean — untracked files included — HEAD is on `main` or
`release/*`, and **the release gate passed for this exact commit**; then it runs
`eas update --branch beta --environment preview` **with `BINGD_LANE` and `APP_VARIANT`
supplied**, which is the part `eas` cannot do for itself. See the box above §3.

An update to `beta` reaches every friend tester's phone the next time they bring the app to
the foreground — `src/lib/updates.ts` checks on foreground and applies immediately, which
turns "days" into "the next time they pick up their phone" and also means there is no window
in which to notice a mistake.

**Except before somebody is in the app.** Signed out, creating a profile, or anywhere in the
first-run steps, the foreground check downloads the update and does not reload
(`isSafeToReload`). The update then applies on the next safe foreground return or the next
cold start. Before this guard, a fresh store install reloaded on its first return from Mail
with its sign-in code and landed on an empty sign-in form (production dependency audit,
2026-09-21).

**A binary built before that guard still does it once.** On a fresh install the embedded
bundle's copy of `updates.ts` is what decides, and an update carrying the guard is only
launched *by* the reload it would have prevented. So every published update re-arms that one
unguarded reload for fresh installs of older binaries. It is closed only by a store binary
whose embedded bundle contains the guard. Until that binary is the one being installed,
publishing updates to `production` has this cost, and it is a reason to publish fewer of them.

### Check what you are about to hit, first

```
npx eas channel:view preview
npx eas branch:view preview
```

The runtime version on the most recent update should match the runtime of the build you
expect to receive it. If it does not, the update will be published and nobody will get it —
which is silent, and looks exactly like the update not working.

---

## 4. Rolling back

Three mechanisms. They are not interchangeable.

### 4a. Republish a known-good update — the ordinary rollback

```
npx eas update:list --branch preview
npx eas update:republish --group <GROUP_ID> --message "rollback to <what it was>"
```

`--group` is the group id from `update:list`, not the id of a single platform's update.
This publishes the old bundle as a **new, newer** update, so devices take it by the ordinary
foreground check. Typically a minute or two on the tester's next foreground.

### 4b. Roll back to the embedded bundle — when nothing published is good

```
npx eas update:roll-back-to-embedded --branch preview --message "back to the shipped bundle"
```

Every device on that branch returns to the JavaScript compiled into its own binary. Use it
when the last several updates are suspect, or when you do not yet know which one broke
things. It is the safest possible state: it is the build that was tested before it was
distributed.

### 4c. A new build — when a rollback cannot help

**An OTA rollback cannot fix a native problem**, because the native side is not what an
update contains. A new binary is required when:

- the fault is in native code, a permission, an entitlement, an intent filter, or an icon;
- the fault is in a dependency's native module;
- the fingerprint has moved since the last good state, so the good update is on a runtime
  the broken build cannot receive;
- the app **crashes before `expo-updates` can apply anything**. An update is fetched by the
  running app; an app that dies on launch has no opportunity to replace itself. This is the
  failure mode `runtimeVersion` exists to prevent, and it is unrecoverable over the air.

```
npm run build:preview -- --platform android
npm run build:preview -- --platform ios
```

### Which one, in one line

> Bad JavaScript, same runtime → **republish**. Unknown-bad JavaScript → **roll back to
> embedded**. Anything native, or a launch crash → **new build**.

---

## 5. A Preview-only update drill

Safe to run today: `beta` and `production` do not exist as channels, so nothing published
to `preview` can reach anyone but the founder's own Preview build.

```
# 1. What runtime is the Preview build on?
npx eas build:list --platform android --buildProfile preview --limit 1
#    Note the runtimeVersion. It must match what step 3 reports.

# 2. Publish a harmless update — no code change needed, this republishes current HEAD.
npm run update:preview -- --message "update drill"

# 3. Confirm it landed on the right runtime and nothing else.
npx eas channel:view preview

# 4. On the phone, signed in and in the app (not on sign-in or a first-run step — those
#    hold the update for later): background Bingd, wait a moment, foreground it. It reloads.
#    Settings now reads `runtime <8 chars> · update <8 chars>` instead of `embedded`.
#    That transition — embedded to an update id — is the whole proof.

# 5. Put it back.
npx eas update:roll-back-to-embedded --branch preview --message "end of drill"
#    Foreground the app again. Settings reads `embedded` once more.
```

Step 4 is the only step that proves anything, and it needs the phone. **Nothing about this
drill should ever be run against `beta` or `production` to prove a point.**

---

## 6. The release gate

Ordinary pull requests run the fast suite (`.github/workflows/ci.yml`): typecheck, lint,
Jest, the WebAssembly-Postgres database tests, the web router tests and their mutants, and
the Deno checks on the Edge Function.

A release candidate runs more, including the real multi-connection PostgreSQL concurrency
suite, which is too slow and too heavy to put in front of every UI commit. It is a separate
workflow (`.github/workflows/release-gate.yml`), started by hand:

```
gh workflow run release-gate.yml --ref <branch>
gh run watch
```

Or locally, in this order, stopping at the first failure:

```
npm run typecheck
npm run lint
npm test -- --ci
npm run test:db
npm run test:race
npm run test:race:mutants
npm run test:web
npm run test:web:mutants
npm run test:config
npm run functions:check
npm run functions:lint
npx expo export --platform android
```

**`npm run build:beta` and `npm run update:beta` will not run until this gate has passed on
the exact commit they are about to publish.** That is `scripts/release.mjs`, and it
checks the SHA rather than the branch: a gate that passed two commits ago did not run on
what is about to ship.

Being precise about what that buys, because an earlier version of this line said the gate
was "the only thing standing between unfinished work and a friend's phone" and independent
review 28 was right that this overstates it. Channels and runtimes protect against the wrong
*build* receiving an update; they say nothing about the wrong *code* being in one. The guard
covers the documented path. **`eas` is still a command anybody can type**, so what the guard
converts is an accident into a deliberate act — not a possibility into an impossibility.

---

## 7. Turning Sentry source maps on

Preview and Beta crashes are minified today. Two commands fix it and the first one needs a
Sentry login, so it is the founder's.

```
# 1. In Sentry: Settings > Developer Settings > Auth Tokens > Create New Token.
#    Organization token. Scopes: project:releases and org:read.
#    Copy it once — Sentry does not show it again.

# 2. Store it as an EAS secret. It never enters the repository and never enters a bundle.
npx eas env:create --environment preview   --name SENTRY_AUTH_TOKEN --type sensitive --value <token>
npx eas env:create --environment production --name SENTRY_AUTH_TOKEN --type sensitive --value <token>
```

Then delete `"SENTRY_DISABLE_AUTO_UPLOAD": "true"` from the `preview` and `beta` profiles in
`eas.json` — leave it on `development`, where a dev client serves its bundle from Metro and
there is nothing to symbolicate — and make the next build.

**Do not enable it before the token exists.** `sentry-xcode.sh` treats a missing token as
`error: sentry-cli ...` and stops the iOS build.

---

## 8. What must never be shipped over the air

- **A database migration.** It is not in the bundle. An update that assumes a column the
  live database does not have breaks every device that takes it, immediately. So the
  migration is applied to production first, and the update is published after. The gate
  below holds that order.
- **A change to `web/`.** The site is deployed by Cloudflare Pages from `main`. `eas update`
  does not touch it.
- **A native change.** Covered above; the fingerprint refuses.
- **An update to `beta` or `production` to test something.** Test on `preview`.

### The migration gate

`config/production-migrations.json` records every migration version production has applied,
read from `supabase_migrations.schema_migrations`. A production publish
(`ota-production.yml`) and `npm run build:beta` / `update:beta`, which also use the production
database, **refuse a commit whose `supabase/migrations/` has a version the record does not**.
The error names each file and says whether it is above production's head or a gap below it. The
production check only reports it. Preview is not compared: it runs on staging.

The EAS jobs hold no database credential, so the record is a reviewed file, like
`config/live-runtimes.json`. If it is stale, the gate refuses, which is the safe direction.

**After every production migration**, in the docs pull request that records the apply:

```
node scripts/production-migrations.mjs write docs/release/<the record of the apply>.md
node scripts/production-migrations.mjs check
```

`write` rewrites the record from a read-only Management API query (the session proxy supplies
the credential, or `SUPABASE_ACCESS_TOKEN`). `check` compares production, the record and the
files at HEAD, and exits 1 on any difference. Never edit the versions by hand.

**When the gate refuses:**

1. The named migrations are not applied. Apply them through the reviewed production script,
   record them as above, merge that, and publish the commit that carries the record.
2. They are applied, but the record was not updated. Run `write` and `check`, merge, and publish
   that commit. The older commit carries the old record, so it is refused again.
3. A file is misnamed or two files share a version. Fix it on `main` first.

CI does not compare the record with `supabase/migrations/`. A migration merges before it is
applied, so that comparison would fail `main` between every merge and its apply.
