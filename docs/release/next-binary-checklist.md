# Next store binary — checklist

## Owner checkpoint · 2026-12-30

1. Identify [the delivered release](production-state.md), target backend, exact source and both live runtimes. Confirm unused version numbers in both stores and working signing access before building. Check the [renewal register](../ops/maintenance.md#recovery-assumptions-and-renewals).
2. Verify the upgrade preserves the session and collection on each affected platform. Record any unavailable device checks explicitly. Verify launcher and listing artwork separately. Confirm the production mark and the preview inverse.
3. After separate upload authorization, prepare drafts only. Reconcile the selected binary, version, What’s New, localized copy, links, availability, [images](../maintenance/store-screenshots.md), [privacy](store-privacy-inventory.md), [review access](store-review-access.md) and account notices. Do not touch unrelated pending edits.
4. **Stop before sending for review.** Let the owner inspect and submit. Keep manual release and managed publishing enabled unless explicitly changed. Review approval is a separate status from publication. Require specific approval for release scope, then verify availability before recording completion. Never replace or cancel a pending approved release without explicit permission.

Earlier binary-specific requirements below remain a reference for the affected features.

Things that must be true of the **next iOS and Android store binaries**, and that an OTA
cannot deliver. Each item gets a result and a date when the binary is built. After that,
this file starts again empty for the binary after.

Build only through `scripts/release.mjs`, never bare `eas`. See
[`safe-update-runbook.md`](./safe-update-runbook.md) §1 and
[`release-lanes.md`](./release-lanes.md).

---

## 1. Embed the fresh-install reload guard — REQUIRED, iOS and Android

**Build from `main` at or after `a5f9f1d`** (merge of #198). That also carries `cc4fd31`
(#195), the resend cooldown fix.

**Why an OTA is not enough.** On a fresh install, the only code that has run is the
binary's *embedded* bundle. The embedded copy of `src/lib/updates.ts` decides whether to
reload when the app returns to the foreground. Every binary built before #198 reloads onto
the newest OTA at that moment. For a new user that return is from Mail with a sign-in code.
The reload lands them on an empty sign-in form. An update carrying the guard cannot prevent
this, because the update is only launched *by* that reload. See `src/lib/updates.ts` and
`safe-update-runbook.md` §1 and §3.

Until this binary is what both stores serve, every OTA published to `production` re-arms one
unguarded reload for fresh installs of the older binary.

**Acceptance, on a device with the app deleted first.** The channel must carry an update
newer than the binary's embedded bundle, or there is nothing to reload onto.

- [ ] Install the store build (TestFlight or the Play internal track). About reads `embedded`.
- [ ] Enter an email and request a code. Switch to Mail, then come back to the app.
      **Still on the code screen, with the address shown.** No reload.
- [ ] Enter the code. Onboarding starts. Answer the notification prompt (a system sheet).
      **Still in onboarding, on the same step.**
- [ ] Finish onboarding. Background the app, then foreground it. **Now** it reloads, and
      About reads the update id instead of `embedded`.
- [x] **The binaries, built 2026-09-23 from `9de3c5e`** (the stopping-point integration:
      #195, #198, #196, unified Backlog + Refine). Neither is submitted.

      | | build id | number | runtime |
      | --- | --- | --- | --- |
      | iOS production | `313af3ca-a116-4ffc-b731-022bbd7e1708` | 1.0.1 (13) | `61efbf17` |
      | Android production | `be6d13a1-14bc-49b0-b020-ce32a0fe76c8` | 1.0.1 vc13 | `da3c7f47` |

      Both runtimes are **unchanged** from the binaries they replace (iOS build 12, Android
      vc12), which is what makes a later JS-only correction deliverable to them by update.
      The acceptance boxes above are still the founder's to tick, on a device, with the app
      deleted first.

- [ ] When either of these reaches a store, update `SHIPPED` in
      `supabase/tests/legacy-client-compat.test.mjs` to its commit. That table is what
      proves the binaries people have keep working across a migration, and an entry that is
      out of date is worse than none.

## 2. Preview binaries: restore the distinct maroon preview icon — production icon unchanged

Preview and development builds sit on the same home screen as the shipped app. They need an
icon that can be told apart before anything is opened. That icon was built in `bc225f9`
("a preview build you can tell apart, and that cannot reach production"). The commit calls
the colour the brand plum: the mark in Paper on plum, with a band at the foot and no text.
**It never reached `main`**; it lives only on the `integration/preview-*` and
`preview/letterboxd-main` branches. `app.config.ts` on `main` draws `assets/brand/icon.png`
for every variant, so a future preview binary built from `main` would look like production.

Before the next **preview** binary:

- [x] **2026-09-23 — restored from `bc225f9`:**
  - `assets/brand/icon-preview.png` and `assets/brand/icon-adaptive-preview.png`, byte
    for byte from that commit;
  - the variant-keyed `icon` / `adaptiveIcon` / `adaptiveBackground` in
    `app.config.ts`, for development and preview only;
  - the preview render in `assets/brand/render.mjs`;
  - `config/variants.test.mjs` (new here), its icon assertions unchanged.
- [x] **The production variant keeps `./assets/brand/icon.png` and
      `./assets/brand/icon-adaptive.png`.** Asserted for production *and* beta by
      `config/variants.test.mjs`, which resolves the real config per lane.
- [x] **Fingerprints, measured before and after in one working tree, 2026-09-23** (local
      resolution, so the numbers are lower than EAS's; what is being proven is the
      before/after pair, not the absolute value):

      | lane              | before     | after      |
      | ----------------- | ---------- | ---------- |
      | production / iOS  | `e0eb045d` | `e0eb045d` |
      | production / Android | `93e55ba2` | `93e55ba2` |
      | beta / Android    | `93e55ba2` | `93e55ba2` |
      | preview / Android | `772229b8` | `8f829d57` |

      Only the preview runtime moved, which is the whole permitted effect. **The preview
      APK installed for founder QA (EAS runtime `0832dd3e`) therefore cannot receive
      updates from a preview build made after this**; it does not need to — the new
      binary embeds everything that OTA carried.
- [x] `claimsWebLinks` and `web/deep-links.config.json` were **deliberately left out**,
      per the line below. Every lane still declares the `bingd.app` links exactly as
      `main` has always had it, and `config/variants.test.mjs` now asserts that for all
      four lanes so the state is pinned while the decision is open.
- [ ] On the next preview build: preview and the store app installed side by side show two
      different icons. **(Founder, on the device.)**

## 3. iOS photo-permission text: restore the lowercase brand — REQUIRED, iOS

#241 changed the `expo-image-picker` `photosPermission` string in `app.config.ts` from
`Bingd uses your photos so you can choose a profile picture.` to
`bingd uses your photos so you can choose a profile picture.` That string is native
(`NSPhotoLibraryUsageDescription`), so it moves the runtime fingerprint and cannot ride an
OTA. For the 2026-11-11 release candidate (#266) it was **temporarily reverted** to the
`Bingd` text so the RC's JavaScript could ship over the air to the 1.1.0 binaries.

- [ ] In the version-bump PR for the next store binary, set `photosPermission` back to
      `'bingd uses your photos so you can choose a profile picture.'` (the #241 text).
- [ ] On the installed build, change the profile picture and read the iOS photo prompt:
      it says **bingd**.

---

## 4. Not for the binary (recorded so nobody bundles it in)

- The Supabase Auth hourly email ceiling stays at **30/hour** until it is raised as its own
  decision: first the email provider's quota, then the dashboard, then
  `supabase/auth-templates/templates.json` `limits`, in one change. `check-auth-config.mjs`
  fails if they disagree.
