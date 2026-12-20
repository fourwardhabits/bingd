import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  allDestinations,
  appLinkFor,
  avatarUrl,
  destinationFor,
  detectPlatform,
  handleFromPath,
  installLabel,
  listDisplay,
  listIdFromPath,
  listItemsRequest,
  listViewRequest,
  posterUrl,
  profileContextRequest,
  profileDisplay,
  runtimeText,
  synopsisText,
  titleContextRequest,
  titleDisplay,
  titleIdFromPath,
  titlePreview,
  tokenFromPath,
} from './src/router.mjs';
import {
  DEMO_CHOICES,
  DEMO_FAMILIES,
  DEMO_MOVIES,
  DEMO_RESULT_SIZE,
  canSwap,
  choose,
  currentPair,
  demoMovies,
  demoResult,
  startDemo,
  swap,
} from './src/demo.mjs';
import { DEMO_LIST } from './src/demo-movies.mjs';

/**
 * The bingd.app router.
 *
 * `src/router.mjs` is shipped verbatim — `build.mjs` copies it into `dist/` and the
 * pages import it from the same origin — so what these tests import is byte-for-byte
 * what a phone runs. There is no bundler between the two and nothing to keep in step.
 *
 * The second half of this file runs the build and reads its output, because half of
 * what could be wrong here is not a function: a route that emits no page, a rewrite
 * that swallows `.well-known`, or a distribution URL that is not ours.
 */

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');

// ---------------------------------------------------------------------------
// Platform
// ---------------------------------------------------------------------------

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  ipadDesktopMode:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

describe('detectPlatform', () => {
  it('reads an iPhone', () => {
    assert.equal(detectPlatform(UA.iphone), 'ios');
  });

  it('reads Android before iOS, because every Android browser also claims Safari', () => {
    // Chrome on Android ends "Mobile Safari/537.36". An ordering that tested iOS first
    // would send every Android phone to the App Store.
    assert.equal(detectPlatform(UA.androidChrome), 'android');
    assert.equal(detectPlatform(UA.androidFirefox), 'android');
  });

  it('reads an iPad in desktop mode, which is the default since iPadOS 13', () => {
    // Indistinguishable from a Mac by user agent alone. The touch count is the only
    // thing that separates them, and an iPad is a device that can install the app.
    assert.equal(detectPlatform(UA.ipadDesktopMode, { maxTouchPoints: 5 }), 'ios');
  });

  it('does not mistake a real Mac for an iPad', () => {
    assert.equal(detectPlatform(UA.ipadDesktopMode, { maxTouchPoints: 0 }), 'other');
    assert.equal(detectPlatform(UA.mac), 'other');
    assert.equal(detectPlatform(UA.windows), 'other');
  });

  it('answers other for nonsense rather than guessing', () => {
    for (const ua of ['', null, undefined, 'curl/8.4.0', '<script>']) {
      assert.equal(detectPlatform(ua), 'other');
    }
  });
});

// ---------------------------------------------------------------------------
// Destinations
// ---------------------------------------------------------------------------

const NOTHING = { ios: { betaUrl: null, storeUrl: null }, android: {} };

describe('destinationFor', () => {
  it('offers nothing when nothing is configured, which is today', () => {
    // The state this beta starts in. `null` is what makes the page say "not open for
    // this device yet" instead of rendering a button that 404s.
    assert.equal(destinationFor('ios', NOTHING), null);
    assert.equal(destinationFor('android', NOTHING), null);
    assert.deepEqual(allDestinations(NOTHING), []);
  });

  it('sends iPhone to TestFlight while that is the only iOS destination', () => {
    const d = destinationFor('ios', { ios: { betaUrl: 'https://testflight.apple.com/join/abc' } });
    assert.deepEqual(d, {
      platform: 'ios',
      kind: 'testflight',
      url: 'https://testflight.apple.com/join/abc',
    });
  });

  it('prefers the store over the beta once the app is public', () => {
    const d = destinationFor('ios', {
      ios: { betaUrl: 'https://testflight.apple.com/join/abc', storeUrl: 'https://apps.apple.com/x' },
    });
    assert.equal(d.kind, 'store');
  });

  /**
   * **The inversion this tranche makes, stated as the assertion that holds it.**
   *
   * This used to read *sends Android to the closed-test opt-in page before the store
   * listing*, and while Play was a closed test that was right: a closed test is not
   * reachable from the listing until the tester has opted in, and somebody sent to the
   * plain listing first is told "this app is not available for your device", which reads
   * as *Bingd is broken* rather than as *you have not joined yet*.
   *
   * That reason expired when vc12 went to the Play production track. A public listing
   * is reachable by everybody, so the opt-in URL must never win again — and it is still
   * in the config, so "must never win" is a thing a test has to say rather than a thing
   * the absence of a value guarantees.
   */
  it('sends Android to the public listing even with the opt-in page still configured', () => {
    const d = destinationFor('android', {
      android: {
        optInUrl: 'https://play.google.com/apps/testing/app.bingd',
        betaUrl: null,
        storeUrl: 'https://play.google.com/store/apps/details?id=app.bingd',
      },
    });
    assert.equal(d.kind, 'store');
    assert.equal(d.url, 'https://play.google.com/store/apps/details?id=app.bingd');
    assert.ok(!d.url.includes('/apps/testing/'), 'a public visitor was sent to a tester page');
  });

  it('falls back to the opt-in page only when no public listing is configured', () => {
    // The state this file was in until the production track existed, kept because it is
    // what the site says again if the listing is ever pulled.
    const d = destinationFor('android', {
      android: { optInUrl: 'https://play.google.com/apps/testing/app.bingd', storeUrl: null },
    });
    assert.equal(d.kind, 'play-opt-in');
    assert.equal(d.url, 'https://play.google.com/apps/testing/app.bingd');
  });

  it('falls back to the plain listing when that is the only Android destination', () => {
    const d = destinationFor('android', {
      android: { betaUrl: 'https://play.google.com/store/apps/details?id=app.bingd' },
    });
    assert.equal(d.kind, 'play');
  });

  it('never sends a desktop browser to a store', () => {
    // §3 of the beta contract. Both are offered and neither is chosen for the visitor.
    const full = {
      ios: { betaUrl: 'https://testflight.apple.com/join/abc' },
      android: { optInUrl: 'https://play.google.com/apps/testing/app.bingd' },
    };
    assert.equal(destinationFor('other', full), null);
    assert.deepEqual(
      allDestinations(full).map((d) => d.platform),
      ['ios', 'android'],
    );
  });

  it('survives a missing config rather than throwing on a page nobody can then read', () => {
    assert.equal(destinationFor('ios', undefined), null);
    assert.deepEqual(allDestinations(undefined), []);
  });
});

describe('installLabel', () => {
  /**
   * The name is lowercase and, on a button, written as text: `bingd`, no full stop.
   *
   * These read "Bingd" until 2026-09-03, then `bingd.` until Visual 2.0 (2026-11-02),
   * when the founder settled that the full stop belongs to the logo only. Every install
   * label follows the same rule, the beta fallbacks included, so the day a fallback is
   * chosen it does not reintroduce the old spelling. Pinned as exact strings for the same
   * reason they always were: a button label is the last thing anybody re-reads before
   * tapping.
   */
  it('names the beta destinations in the brand’s own casing', () => {
    assert.equal(
      installLabel({ platform: 'ios', kind: 'testflight', url: 'x' }),
      'Get the bingd beta for iPhone',
    );
    assert.equal(
      installLabel({ platform: 'android', kind: 'play-opt-in', url: 'x' }),
      'Join the bingd Android beta',
    );
    assert.equal(
      installLabel({ platform: 'android', kind: 'play', url: 'x' }),
      'Get bingd on Google Play',
    );
  });

  it('labels the iOS store button for an iPhone', () => {
    assert.equal(
      installLabel(destinationFor('ios', { ios: { storeUrl: 'https://apps.apple.com/x' } })),
      'Get bingd on the App Store',
    );
  });

  /**
   * The public-mode defect an independent review found before it could ship.
   *
   * Both platforms' public listings share `kind: 'store'`, and the label used to be a
   * map keyed on kind alone — so the day the Play listing went live, every Android
   * visitor's one dominant button would have read "Get Bingd for iPhone". It was
   * invisible in beta because Android's closed test took the `play-opt-in` branch, which
   * is exactly why it needed a test rather than an eye. **That day is this tranche**, so
   * this is now the label every Android visitor actually gets.
   */
  it('never labels the Android store button as an iPhone one', () => {
    const label = installLabel(
      destinationFor('android', {
        android: { storeUrl: 'https://play.google.com/store/apps/details?id=app.bingd' },
      }),
    );
    assert.equal(label, 'Get bingd on Google Play');
    assert.ok(!/iphone/i.test(label), 'the Android button must not name an iPhone');
  });

  it('answers null for nothing, matching destinationFor', () => {
    assert.equal(installLabel(null), null);
    assert.equal(installLabel({ platform: 'ios', kind: 'nonsense', url: 'x' }), null);
  });
});

// ---------------------------------------------------------------------------
// Identifiers out of paths
// ---------------------------------------------------------------------------

const TOKEN = 'a3f19c2b4d5e6f708192a3b4c5d6e7f8';

describe('tokenFromPath', () => {
  it('takes a token in the shape create_invite_link mints', () => {
    assert.equal(tokenFromPath(`/i/${TOKEN}`), TOKEN);
    assert.equal(tokenFromPath(`/i/${TOKEN}/`), TOKEN);
  });

  it('refuses anything that is not 32 lowercase hex characters', () => {
    for (const path of [
      '/i/',
      '/i/short',
      `/i/${TOKEN.toUpperCase()}`,
      `/i/${TOKEN}x`,
      `/i/${TOKEN.slice(0, 31)}`,
      '/i/../../etc/passwd',
      '/i/%2e%2e%2f%2e%2e%2fetc',
      '/u/somebody',
      '/',
      null,
    ]) {
      assert.equal(tokenFromPath(path), null, `${path} must not resolve to a token`);
    }
  });

  it('measures a percent-encoded traversal against the same alphabet as a plain one', () => {
    // Decoded before matching, so an encoded payload cannot slide through as opaque
    // bytes and be decoded by something downstream.
    assert.equal(tokenFromPath('/i/%2e%2e'), null);
    assert.equal(tokenFromPath(`/i/${encodeURIComponent('../' + TOKEN)}`), null);
  });

  it('refuses a token carrying anything that means something in a URL', () => {
    for (const nasty of [
      'javascript:alert(1)',
      'https://evil.example/',
      `${TOKEN}?next=https://evil.example`,
      `${TOKEN}#x`,
      '<img src=x onerror=alert(1)>',
      "' or 1=1--",
    ]) {
      assert.equal(tokenFromPath(`/i/${nasty}`), null, `${nasty} must not resolve to a token`);
    }
  });

  it('does not treat a malformed percent escape as a crash', () => {
    // decodeURIComponent throws on a lone %. A page that threw here would render
    // nothing at all, which is a worse outcome than a broken-link message.
    assert.equal(tokenFromPath('/i/%'), null);
  });
});

describe('handleFromPath', () => {
  it('takes a handle in the shape create_profile enforces', () => {
    assert.equal(handleFromPath('/u/saisuraj'), 'saisuraj');
    assert.equal(handleFromPath('/u/a_1'), 'a_1');
    assert.equal(handleFromPath('/u/' + 'a'.repeat(24)), 'a'.repeat(24));
  });

  it('refuses everything the username rule refuses', () => {
    for (const path of [
      '/u/',
      '/u/ab',
      '/u/' + 'a'.repeat(25),
      '/u/MixedCase',
      '/u/has-dash',
      '/u/has.dot',
      '/u/<b>x</b>',
      '/u/%22onmouseover%3d%22x',
      '/i/' + TOKEN,
    ]) {
      assert.equal(handleFromPath(path), null, `${path} must not resolve to a handle`);
    }
  });
});

describe('titleIdFromPath', () => {
  const id = '0f9c1e2a-3b4c-4d5e-8f60-112233445566';

  it('takes a uuid, which is what media_items.id is', () => {
    assert.equal(titleIdFromPath(`/title/${id}`), id);
  });

  it('refuses the old three-segment share shape rather than half-matching it', () => {
    // `RecommendSheet` used to build /title/<kind>/<id>, which no in-app route serves.
    // It resolves to nothing here for the same reason it resolved to +not-found there.
    assert.equal(titleIdFromPath(`/title/movie/${id}`), null);
  });

  it('refuses anything that is not a uuid', () => {
    for (const path of ['/title/', '/title/1', `/title/${id}x`, '/title/../../x']) {
      assert.equal(titleIdFromPath(path), null);
    }
  });
});

describe('listIdFromPath', () => {
  const id = '0f9c1e2a-3b4c-4d5e-8f60-112233445566';

  it('takes a uuid directly under /lists/', () => {
    assert.equal(listIdFromPath(`/lists/${id}`), id);
    assert.equal(listIdFromPath(`/lists/${id}/`), id);
  });

  it('leaves /lists itself as the generic install page', () => {
    // The app's My lists screen lives at this path and is management rather than an
    // object. Nobody shares it, and a web page for it would be a page about nothing.
    assert.equal(listIdFromPath('/lists'), null);
    assert.equal(listIdFromPath('/lists/'), null);
  });

  it('leaves the app-only See-all route to the generic page too', () => {
    // `/lists/by/<uuid>` is inside the claim so a universal link opens the app, and the
    // web answers with the install card rather than with a list that does not exist.
    assert.equal(listIdFromPath(`/lists/by/${id}`), null);
  });

  it('refuses anything that is not a uuid, including an encoded traversal', () => {
    for (const path of [
      '/lists/1',
      `/lists/${id}x`,
      '/lists/../../x',
      '/lists/%2e%2e%2f%2e%2e%2fadmin',
      `/lists/${id}?select=*`,
      `/lists/${id.toUpperCase()}`,
    ]) {
      assert.equal(listIdFromPath(path), null, path);
    }
  });
});

// ---------------------------------------------------------------------------
// The app link
// ---------------------------------------------------------------------------

describe('appLinkFor', () => {
  it('builds the custom-scheme link the continuation button needs', () => {
    // https to bingd.app would not work here, and that is an iOS rule rather than a
    // preference: a same-domain navigation is deliberately not handed to the app.
    assert.equal(appLinkFor('bingd', 'i', TOKEN), `bingd://i/${TOKEN}`);
    assert.equal(appLinkFor('bingd', 'u', 'saisuraj'), 'bingd://u/saisuraj');
  });

  it('opens a list, which is the button on the list page', () => {
    const id = '0f9c1e2a-3b4c-4d5e-8f60-112233445566';
    assert.equal(appLinkFor('bingd', 'lists', id), `bingd://lists/${id}`);
  });

  it('returns null rather than a bare scheme when there is nothing to open', () => {
    // `bingd://` alone opens the app wherever it happened to be, which reads as a bug.
    assert.equal(appLinkFor('bingd', 'i', null), null);
    assert.equal(appLinkFor(null, 'i', TOKEN), null);
  });

  it('refuses a route it does not serve and a scheme that is not one', () => {
    assert.equal(appLinkFor('bingd', 'settings', TOKEN), null);
    assert.equal(appLinkFor('javascript:alert(1)//', 'i', TOKEN), null);
    assert.equal(appLinkFor('https://evil.example/?x=', 'i', TOKEN), null);
  });
});

// ---------------------------------------------------------------------------
// The build, and its output
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Shared-content context
//
// The page names the film or the public profile behind a link, so a recipient can see
// that the link worked before deciding whether to install anything. Everything here is
// bounded by two policies that already existed: `media_items_read`, which is
// `using (true)`, and `profiles_read`, which is `using (can_i_view(id))` and answers a
// signed-out reader with public, active accounts only.
//
// These tests cover the half that is ours: the URLs built from an identifier, and the
// shape of what gets displayed. The privacy half is Postgres's and is tested there.
// ---------------------------------------------------------------------------

const SUPA = 'https://abheeqyjzekiowkztfxv.supabase.co';
const UUID = '95f212bb-9bbc-4889-a466-94d1a69875ce';

describe('posterUrl', () => {
  it('builds a TMDB URL from a stored path', () => {
    assert.equal(
      posterUrl('/iQVrouWJHrrY4CXDIJBj1skMix3.jpg'),
      'https://image.tmdb.org/t/p/w342/iQVrouWJHrrY4CXDIJBj1skMix3.jpg',
    );
  });

  it('refuses anything that is not TMDB’s own path shape', () => {
    /**
     * `poster_path` is the one value on this page that comes from outside the build, and
     * it ends up in `img.src`. Nothing here is expected to be hostile, and the pattern is
     * what makes that expectation unnecessary: the result cannot become a `javascript:`
     * URL, cannot leave the CDN, and cannot carry a quote into markup.
     */
    for (const bad of [
      null,
      undefined,
      42,
      '',
      'no-leading-slash.jpg',
      '/../../etc/passwd',
      '/evil.jpg"onerror=alert(1)',
      '/evil.svg',
      'javascript:alert(1)',
      '//evil.example/x.jpg',
      '/a.jpg?x=1',
    ]) {
      assert.equal(posterUrl(bad), null, String(bad));
    }
  });

  it('refuses a size that is not a TMDB width bucket', () => {
    assert.equal(posterUrl('/a.jpg', '../../secret'), null);
    assert.equal(posterUrl('/a.jpg', 'w500'), 'https://image.tmdb.org/t/p/w500/a.jpg');
  });
});

describe('avatarUrl', () => {
  it('builds a public storage URL for a stored avatar', () => {
    const path = '11111111-2222-3333-4444-555555555555/a.jpg';
    assert.equal(
      avatarUrl(SUPA, path),
      `${SUPA}/storage/v1/object/public/avatars/${path}`,
    );
  });

  it('refuses a path that could climb out of the bucket or change origin', () => {
    for (const bad of ['../../secret', 'a.jpg', '/leading/slash.jpg', null, 42, '../x/y.jpg']) {
      assert.equal(avatarUrl(SUPA, bad), null, String(bad));
    }
    assert.equal(avatarUrl('https://evil.example/?x=', '1111/a.jpg'), null);
    assert.equal(avatarUrl('not-a-url', '11111111-2222-3333-4444-555555555555/a.jpg'), null);
  });
});

describe('the context requests', () => {
  /**
   * The column list grew with the public title preview, and what it must never grow into
   * is the thing this asserts.
   *
   * It used to forbid `overview` outright, on the reasoning that a plot synopsis was
   * more than a page confirming a link needed. The page is a preview now and the
   * synopsis is the point of it — but the line it was standing in for is still there and
   * has only moved: every column named here is **TMDB's description of a film or a
   * season**, and nothing here is anybody's opinion of one.
   *
   * So the rule is written as the rule. `select=*` is refused, because it would ship
   * whatever column is added to `media_items` next; and no table but `media_items` may
   * be named, because a PostgREST embed is how a request for a film quietly becomes a
   * request for who watched it.
   */
  it('asks for one title by id, naming its columns and no private ones', () => {
    const url = titleContextRequest(SUPA, UUID);
    assert.ok(url.startsWith(`${SUPA}/rest/v1/media_items?id=eq.${UUID}`));
    assert.ok(url.includes('limit=1'));
    assert.ok(!url.includes('select=*'));

    const select = decodeURIComponent(/[?&]select=([^&]+)/.exec(url)[1]);
    assert.equal(
      select,
      'kind,title,release_date,season_number,poster_path,overview,runtime_minutes,genres,' +
        'episode_count,parent:parent_id(title,genres)',
    );

    // And the named absences, one per thing the preview is forbidden to carry. Each is a
    // real column or table in the schema, so this fails if somebody reaches for one.
    for (const forbidden of [
      'user_media',
      'rankings',
      'ranking_position',
      'score',
      'note',
      'note_visibility',
      'watched_on',
      'title_recommendations',
      'follows',
      'feed_events',
      'profiles',
    ]) {
      assert.ok(!select.includes(forbidden), `the title request reaches for ${forbidden}`);
    }
  });

  it('asks for one profile by exact handle, through the one thing anon may call', () => {
    // The table is closed to this key (20261024000400): an export of every public account
    // was one paged request away while this page read `profiles` directly.
    const url = profileContextRequest(SUPA, 'fourward');
    assert.equal(url, `${SUPA}/rest/v1/rpc/public_profile_card?p_handle=fourward`);
    assert.ok(!url.includes('/rest/v1/profiles'));
  });

  it('refuses an identifier that did not come from the path validators', () => {
    // Belt over the braces `titleIdFromPath` and `handleFromPath` already provide: these
    // strings are concatenated into a query, so the shapes are checked twice.
    assert.equal(titleContextRequest(SUPA, 'not-a-uuid'), null);
    assert.equal(titleContextRequest(SUPA, `${UUID}&select=*`), null);
    assert.equal(profileContextRequest(SUPA, 'Has.Capitals'), null);
    assert.equal(profileContextRequest(SUPA, 'ok&or=(1.eq.1)'), null);
    assert.equal(titleContextRequest('https://evil.example/x', UUID), null);
  });
});

describe('titleDisplay', () => {
  it('names a film and its year', () => {
    assert.deepEqual(
      titleDisplay({ kind: 'movie', title: 'Amadeus', release_date: '1984-09-19' }),
      { name: 'Amadeus', detail: '1984' },
    );
  });

  it('names a season by its show, because "Season 6" names nothing', () => {
    assert.deepEqual(
      titleDisplay({
        kind: 'season',
        title: 'Season 6',
        season_number: 6,
        release_date: '2005-09-22',
        parent: { title: 'CSI: Crime Scene Investigation' },
      }),
      { name: 'CSI: Crime Scene Investigation, S6', detail: '2005' },
    );
  });

  it('does not say the show twice when TMDB named the season after it', () => {
    // Limited series do this: one season, named for the show.
    assert.equal(
      titleDisplay({
        kind: 'season',
        title: 'Chernobyl',
        season_number: 1,
        parent: { title: 'Chernobyl' },
      }).name,
      'Chernobyl',
    );
  });

  it('names the specials bucket after its show, and never calls it S0', () => {
    assert.equal(
      titleDisplay({
        kind: 'season',
        title: 'Specials',
        season_number: 0,
        parent: { title: 'Barakamon' },
      }).name,
      'Barakamon, Specials',
    );
  });

  it('falls back to the season alone when the parent did not come back', () => {
    assert.equal(
      titleDisplay({ kind: 'season', title: 'Season 2', season_number: 2, parent: null }).name,
      'Season 2',
    );
  });

  it('answers null for a row that cannot carry a name', () => {
    for (const bad of [null, undefined, {}, { title: '   ' }, 'string']) {
      assert.equal(titleDisplay(bad), null, JSON.stringify(bad));
    }
    // A malformed date is no year rather than a wrong one.
    assert.equal(titleDisplay({ kind: 'movie', title: 'X', release_date: 'soon' }).detail, null);
  });
});

describe('runtimeText', () => {
  it('reads minutes the way a person says them', () => {
    assert.equal(runtimeText(109), '1h 49m');
    assert.equal(runtimeText(49), '49m');
    assert.equal(runtimeText(120), '2h');
  });

  it('says nothing rather than 0m for a runtime the catalogue does not hold', () => {
    // TMDB stores 0 for a film it has no duration for, and "0m" under a poster reads as
    // a bug in bingd. rather than as a gap in TMDB.
    for (const bad of [0, null, undefined, -30, 1.5, '109', NaN]) {
      assert.equal(runtimeText(bad), null, String(bad));
    }
  });
});

describe('synopsisText', () => {
  it('collapses the whitespace TMDB overviews arrive with', () => {
    assert.equal(synopsisText('  Two   lines\n\nof it.  '), 'Two lines of it.');
  });

  it('cuts at a word boundary, and only when there is enough over to be worth cutting', () => {
    const short = 'a'.repeat(340);
    assert.equal(synopsisText(short), short, 'a near-limit synopsis must not gain an ellipsis');

    const long = `${'word '.repeat(200)}end`;
    const cut = synopsisText(long);
    assert.ok(cut.length <= 321, `cut to ${cut.length}`);
    assert.ok(cut.endsWith('…'));
    assert.ok(!cut.includes(' …'), 'the cut left a dangling space before the ellipsis');
  });

  it('answers null for an overview the catalogue does not hold', () => {
    for (const bad of [null, undefined, '', '   ', 42]) {
      assert.equal(synopsisText(bad), null, String(bad));
    }
  });
});

/**
 * The public title preview, which is the one place on this site where the question
 * "should a signed-out stranger see this" is answered by code rather than by RLS.
 *
 * RLS answers it too, and answers it first: everything here comes from `media_items`,
 * whose read policy is `using (true)` because catalogue metadata is not user data, and
 * a private column would have to be fetched before it could be rendered. But the row
 * handed to `titlePreview` is an object, and an object grows fields — so the test that
 * matters is the one that says what the *output* may contain, whatever the input has.
 */
describe('titlePreview', () => {
  const AMADEUS = {
    kind: 'movie',
    title: 'Amadeus',
    release_date: '1984-09-19',
    runtime_minutes: 160,
    genres: ['Drama', 'History', 'Music'],
    overview: 'Antonio Salieri believes that Mozart’s music is divine.',
    poster_path: '/amadeus.jpg',
  };

  it('describes a film by kind, year and length', () => {
    const preview = titlePreview(AMADEUS);
    assert.equal(preview.name, 'Amadeus');
    assert.deepEqual(preview.meta, ['Film', '1984', '2h 40m']);
    assert.deepEqual(preview.genres, ['Drama', 'History', 'Music']);
    assert.equal(preview.synopsis, 'Antonio Salieri believes that Mozart’s music is divine.');
  });

  it('describes a season by its own number and its episode count', () => {
    // "Season" on its own is the one word that does not identify which, and a season
    // has no runtime — the episode count is the equivalent fact.
    const preview = titlePreview({
      kind: 'season',
      title: 'Season 1',
      season_number: 1,
      episode_count: 9,
      release_date: '2023-01-15',
      genres: [],
      parent: { title: 'The Last of Us', genres: ['Drama'] },
    });
    assert.equal(preview.name, 'The Last of Us, S1');
    assert.deepEqual(preview.meta, ['Season 1', '2023', '9 episodes']);
  });

  /**
   * Every season in the production catalogue carries an empty `genres`, because TMDB
   * publishes them on the series and `tmdb_upsert_seasons` writes what TMDB gives. So a
   * preview that read the season's own column alone would show a blank line on half the
   * links anybody shares, and it would read as the page being broken rather than as the
   * column being empty. Same own-then-parent rule as `resolveMetadata` in the app.
   */
  it('inherits the series genres for a season that carries none, and prefers its own', () => {
    const season = (genres, parentGenres) =>
      titlePreview({
        kind: 'season',
        title: 'Season 1',
        season_number: 1,
        genres,
        parent: { title: 'Shogun', genres: parentGenres },
      }).genres;

    assert.deepEqual(season([], ['Drama', 'War']), ['Drama', 'War']);
    assert.deepEqual(season(['Anime'], ['Drama']), ['Anime'], 'its own must win');
    assert.deepEqual(season([], []), [], 'absent stays absent rather than being guessed');
    assert.deepEqual(
      titlePreview({ kind: 'season', title: 'Season 1', season_number: 1, parent: null }).genres,
      [],
    );
  });

  it('names the specials bucket rather than calling it Season 0', () => {
    const preview = titlePreview({
      kind: 'season',
      title: 'Specials',
      season_number: 0,
      episode_count: 1,
      parent: { title: 'Barakamon' },
    });
    assert.equal(preview.meta[0], 'Specials');
    assert.ok(preview.meta.includes('1 episode'), 'one episode is not "1 episodes"');
  });

  it('drops what the row does not carry rather than guessing it', () => {
    const preview = titlePreview({ kind: 'movie', title: 'Untitled' });
    assert.deepEqual(preview.meta, ['Film']);
    assert.deepEqual(preview.genres, []);
    assert.equal(preview.synopsis, null);
  });

  it('caps the genres and drops anything in the array that is not a name', () => {
    // Written with `textContent`, so a stray object would render "[object Object]"
    // under a poster rather than throw anywhere somebody would notice.
    const preview = titlePreview({
      ...AMADEUS,
      genres: ['Drama', '', {}, 'History', null, 'Music', 'Biography'],
    });
    assert.deepEqual(preview.genres, ['Drama', 'History', 'Music']);
  });

  it('answers null exactly when titleDisplay does, so the caller has one check', () => {
    for (const bad of [null, undefined, {}, { kind: 'movie', title: '   ' }]) {
      assert.equal(titlePreview(bad), null, JSON.stringify(bad));
    }
  });

  /**
   * **The disclosure test, and the reason it is written against a poisoned row.**
   *
   * A reviewer asked for an anonymous community score on this page and it was deferred,
   * because it needs an RPC that does not exist. The risk is not that somebody adds the
   * RPC — that is a visible change with a migration attached. It is that somebody widens
   * the `select`, or embeds a table, and then reads the extra fields off the row here
   * because they are already sitting there.
   *
   * So the row below carries every forbidden thing at once, and the assertion is about
   * the whole output rather than about named fields: nothing a viewer could read may
   * contain any of them.
   */
  it('lets nothing private out, even when the row it is handed carries it', () => {
    const preview = titlePreview({
      ...AMADEUS,
      score: 9.4,
      predicted_score: 8.1,
      ranking_position: 3,
      following_score: 7.2,
      community_score: 8.8,
      note: 'my private review',
      note_visibility: 'private',
      watched_on: '2026-04-02',
      recommended_by: 'fourward',
      sender: { username: 'fourward' },
      user_media: [{ score: 9.4 }],
    });

    assert.deepEqual(Object.keys(preview).sort(), ['genres', 'meta', 'name', 'synopsis']);

    const rendered = JSON.stringify(preview);
    for (const leak of [
      '9.4',
      '8.1',
      '7.2',
      '8.8',
      'my private review',
      '2026-04-02',
      'fourward',
      'predicted',
      'ranking_position',
    ]) {
      assert.ok(!rendered.includes(leak), `the preview leaked ${leak}`);
    }
  });
});

describe('profileDisplay', () => {
  it('prefers the display name and always keeps the handle', () => {
    assert.deepEqual(
      profileDisplay({ display_name: 'bingd. founder', username: 'fourward' }),
      { name: 'bingd. founder', handle: '@fourward' },
    );
  });

  it('falls back to the handle, never the other way round', () => {
    assert.deepEqual(profileDisplay({ display_name: '  ', username: 'ada' }), {
      name: 'ada',
      handle: '@ada',
    });
  });

  it('answers null without a handle, which is the row not existing', () => {
    for (const bad of [null, undefined, {}, { display_name: 'Ada' }]) {
      assert.equal(profileDisplay(bad), null);
    }
  });
});

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

describe('the list requests', () => {
  it('address the two anon RPCs, and refuse an id that is not a uuid', () => {
    assert.equal(listViewRequest(SUPA, UUID), `${SUPA}/rest/v1/rpc/list_view`);
    assert.equal(listItemsRequest(SUPA, UUID), `${SUPA}/rest/v1/rpc/list_items_page`);

    // Belt over the braces `listIdFromPath` already provides. The id travels in the POST
    // body rather than in the URL, so this is about refusing to make the request at all
    // for something that cannot be a list.
    assert.equal(listViewRequest(SUPA, 'not-a-uuid'), null);
    assert.equal(listItemsRequest(SUPA, `${UUID}&select=*`), null);
    assert.equal(listViewRequest('https://evil.example/x', UUID), null);
    assert.equal(listItemsRequest(null, UUID), null);
  });
});

describe('listDisplay', () => {
  const base = {
    title: 'Best breakup movies',
    description: 'Ones that actually help.',
    order_style: 'ranked',
    item_count: 14,
  };

  it('reads the title, description and the facts line', () => {
    const shown = listDisplay({ ...base, owner: null });
    assert.equal(shown.title, 'Best breakup movies');
    assert.equal(shown.description, 'Ones that actually help.');
    assert.equal(shown.facts, '14 titles · numbered');
    assert.equal(shown.count, 14);
  });

  it('drops "numbered" for an unranked list and singularises one title', () => {
    const shown = listDisplay({ ...base, order_style: 'unranked', item_count: 1, owner: null });
    assert.equal(shown.facts, '1 title');
  });

  it('links the attribution for a public-profile owner', () => {
    const shown = listDisplay({
      ...base,
      owner: { username: 'maya', display_name: 'Maya Chen', profile_visible: true },
    });
    assert.deepEqual(shown.owner, { name: 'Maya Chen', handle: '@maya', href: '/u/maya' });
  });

  it('never links a private account, which is the whole of the link-only rule', () => {
    // §F.2: link-only grants one list. A `/u/` link from here would be the path into
    // private content that the object-level share deliberately does not buy.
    const shown = listDisplay({
      ...base,
      owner: { username: 'maya', display_name: 'Maya Chen', profile_visible: false },
    });
    assert.equal(shown.owner.href, null);
    assert.equal(shown.owner.name, 'Maya Chen');
    assert.equal(shown.owner.handle, '@maya');
  });

  it('refuses to build an href from a handle that is not one', () => {
    // The handle comes from the server rather than from the URL, so it is not attacker
    // controlled in the ordinary sense — and it is still the one value on this page that
    // becomes a link, which is exactly the class `posterUrl` is narrowed for.
    for (const username of ['../admin', 'MAYA', 'a', 'maya maya', 'maya"onerror=x']) {
      const shown = listDisplay({
        ...base,
        owner: { username, display_name: 'X', profile_visible: true },
      });
      assert.equal(shown.owner.href, null, username);
    }
  });

  it('falls back to the handle for a nameless owner, never the other way round', () => {
    const shown = listDisplay({
      ...base,
      owner: { username: 'maya', display_name: '   ', profile_visible: true },
    });
    assert.equal(shown.owner.name, 'maya');
  });

  it('answers null without a title, which is the row not existing', () => {
    for (const bad of [null, undefined, {}, { title: '   ' }, 'nope']) {
      assert.equal(listDisplay(bad), null);
    }
  });

  it('keeps an XSS title as text rather than refusing it', () => {
    // It is a legal list name. What makes it inert is that `page.mjs` writes it with
    // `textContent` and never with `innerHTML` — this function's job is to hand over
    // the string unchanged, not to sanitise it into something else.
    const nasty = '<img src=x onerror=alert(1)>';
    assert.equal(listDisplay({ ...base, title: nasty, owner: null }).title, nasty);
  });
});

describe('the built site', () => {
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');
  const distributionConfig = JSON.parse(
    readFileSync(join(here, 'distribution.config.json'), 'utf8'),
  );

  before(() => {
    execFileSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'pipe' });
  });

  after(() => {
    // Rebuilt without the environment a test may have set, so the working tree is left
    // as an ordinary `npm run build:web` would leave it.
    execFileSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'pipe' });
  });

  it('puts the one positioning line under the wordmark on every shared-link page', () => {
    for (const file of ['i.html', 'u.html', 'title.html', 'lists.html']) {
      const html = read(file);
      assert.match(
        html,
        /<p class="tagline">Rank what you watch and find your next binge\.<\/p>/,
        `${file} has another tagline`,
      );
      assert.ok(!html.includes('See what your friends really think.'), `${file} kept the old one`);
    }
  });

  it('serves a page for every claimed app path', () => {
    /**
     * The invariant that keeps the two halves of a deep link in step. A path claimed in
     * the Apple App Site Association file but not served here is a link that opens
     * Safari on a 404 for anybody without the app — and a path served here but not
     * claimed opens the browser for everybody, including people who have the app. Both
     * look like "invitations do not work" and neither looks like a missing file.
     */
    const aasa = JSON.parse(read('.well-known', 'apple-app-site-association'));
    const claimed = aasa.applinks.details[0].components.map((c) => c['/'].replace(/^\/|\/\*$/g, ''));
    const rewrites = read('_redirects');

    for (const path of claimed) {
      assert.ok(read(`${path}.html`).includes('<html'), `no page is served for /${path}/*`);
      // The exact rule shape is pinned, because Cloudflare Pages silently drops a proxy
      // whose destination matches its own source pattern as an "infinite loop" — which
      // is how /i/<token> served the root holding page in production on 2026-08-21.
      // The destination must stay extensionless and outside the pattern it serves.
      assert.match(
        rewrites,
        new RegExp(`^/${path}/\\*\\s+/${path}\\s+200$`, 'm'),
        `no valid rewrite for /${path}/*`,
      );
    }
  });

  it('claims /lists/* and not /list/*, because app/lists/[id].tsx is the route', () => {
    const aasa = read('.well-known', 'apple-app-site-association');
    assert.match(aasa, /"\/lists\/\*"/);
    assert.doesNotMatch(aasa, /"\/list\/\*"/);
  });

  it('never rewrites .well-known, whatever the routes are', () => {
    // A rewrite over it would serve HTML where iOS expects JSON — the same failure
    // `_headers` exists to prevent, arriving from the other direction.
    const rewrites = read('_redirects');
    assert.doesNotMatch(rewrites, /well-known/);
    assert.doesNotMatch(rewrites, /^\/\*\s/m);
  });

  /**
   * The preview card, which is the only thing about a bingd.app link most people ever
   * see before deciding whether to tap it.
   *
   * Every route unfurled as a bare URL until this pass, and a bare URL in a group chat
   * reads as a link the sender is not sure about. What the card says is deliberately
   * generic — the site holds no reader for a profile or a title and is not getting one
   * — so these tests pin the two halves of that: the card exists, and it claims nothing
   * it cannot know.
   */
  it('gives every share route a preview card with an absolute image', () => {
    for (const route of ['i', 'u', 'title', 'lists']) {
      const html = read(`${route}.html`);
      assert.ok(html.includes('<meta property="og:site_name" content="bingd." />'), route);
      // Absolute, because a relative og:image is dropped silently by every unfurler.
      // A card with no picture is indistinguishable from a card nobody wrote.
      assert.ok(
        html.includes('<meta property="og:image" content="https://bingd.app/social-card.png" />'),
        route,
      );
      assert.ok(html.includes('<meta property="og:url" content="https://bingd.app/'), route);
      assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image" />'), route);
    }
    // And the image is actually served, at exactly the path the tag names, in the shape
    // the tag promises. A 1200x630 declared and a square delivered is a cropped card.
    assert.ok(readFileSync(join(dist, 'social-card.png')).length > 0);
    const card = read('title.html');
    assert.ok(card.includes('<meta property="og:image:width" content="1200" />'));
    assert.ok(card.includes('<meta property="og:image:height" content="630" />'));
  });

  it('claims nothing in a card that the site cannot know', () => {
    /**
     * The title route is the one under pressure, and it is now under more of it: the
     * *page* resolves the film's name in the browser, so the obvious next edit is to put
     * that name in the card too. It cannot go there. These files are static, one per
     * route, so a `<meta>` tag is the same bytes for every visitor; naming the film would
     * need a Worker doing a lookup on every unfurl request, which is the rich-preview
     * work this tranche deferred.
     *
     * So the card stays generic and the page does not, and the test says so.
     */
    const title = read('title.html');
    assert.ok(title.includes('<meta property="og:title" content="Open on bingd." />'));
    assert.ok(
      title.includes(
        '<meta property="og:description" content="See where it ranks with friends, or rank it yourself." />',
      ),
    );
    assert.ok(title.includes('<meta property="og:image:alt" content="The bingd. wordmark" />'));
    // No poster host anywhere in the card, even though the page loads from one.
    const head = title.slice(0, title.indexOf('</head>'));
    assert.ok(!head.includes('image.tmdb.org'));
    assert.ok(!head.includes('themoviedb'));
  });

  it('names the invitation in its own card rather than borrowing the share one', () => {
    // An invitation is the one link whose preview should say what it is before it is
    // opened. The other three are content, and "Open on bingd." is the honest line for
    // a card that cannot name the content.
    assert.ok(
      read('i.html').includes('<meta property="og:title" content="You have been invited to bingd." />'),
    );
    assert.ok(read('u.html').includes('<meta property="og:title" content="Open on bingd." />'));
  });


  it('keeps the identifier out of the card, because a preview is fetched by strangers', () => {
    // og:url is the route prefix. A token, handle or media id copied into it would be
    // handed to whichever messaging service unfurls the link, logged and cached there —
    // on behalf of a sender who pasted the link into one conversation. The pages are
    // static files, identical for every visitor, so there is nowhere for one to arrive
    // from; this is the assertion that keeps it that way.
    for (const [route, prefix] of [
      ['i', '/i/'],
      ['u', '/u/'],
      ['title', '/title/'],
    ]) {
      const html = read(`${route}.html`);
      const url = /<meta property="og:url" content="([^"]+)"/.exec(html)[1];
      assert.equal(url, `https://bingd.app${prefix}`);
    }
  });

  it('ships the two screenshots the page draws, and no third', () => {
    // The page references them by name, so a build that stopped copying `src/` would
    // otherwise show two broken frames and still pass every other test here.
    for (const shot of ['shot-collection.jpg', 'shot-ranking.jpg']) {
      assert.ok(readFileSync(join(dist, shot)).length > 0, shot);
      assert.ok(read('title.html').includes(`/${shot}`), shot);
    }
    // Every route gets the same two, because there is one page and it is reusable.
    for (const route of ['i', 'u', 'title', 'lists']) {
      const html = read(`${route}.html`);
      assert.ok(html.includes('shot-collection.jpg'), route);
      assert.ok(html.includes('shot-ranking.jpg'), route);
    }
  });

  it('gives both screenshots dimensions and alt text', () => {
    /**
     * `width`/`height` so the layout does not jump when they decode, which on a phone is
     * the install button moving under a thumb. Alt text because a link somebody was sent
     * is exactly the page a screen reader lands on cold.
     */
    const html = read('title.html');
    assert.match(html, /shot-collection\.jpg" width="720" height="\d+"/);
    assert.match(html, /shot-ranking\.jpg" width="720" height="\d+"/);
    assert.match(html, /alt="A bingd collection of ranked series[^"]*"/);
    assert.ok(html.includes('loading="lazy"'));
  });

  it('holds the context block hidden, with a generic line for it to replace', () => {
    /**
     * Both states ship in the markup and one is hidden, so the page has its final shape
     * before any network call finishes. A card that grows a poster a second after it is
     * read is the layout jumping under somebody's thumb, which is the thing the width
     * and height attributes above exist to prevent everywhere else.
     */
    for (const route of ['u', 'title']) {
      const html = read(`${route}.html`);
      assert.match(html, /<div id="context" class="context" hidden>/, route);
      assert.match(html, /<img id="context-art"[^>]*hidden/, route);
      assert.match(html, /id="generic-subject"/, route);
    }
    // The invitation has no content to resolve: a token names a person, and turning one
    // into a person is the lookup an invitation link must not offer.
    assert.ok(!read('i.html').includes('id="context"'));
  });

  /**
   * The title preview ships as an empty shape with a credit in it, and nothing else.
   *
   * The genres and the synopsis arrive in the browser and are written with
   * `textContent`; what is in the file is three empty elements and the TMDB attribution,
   * which is the one line that is true of the block whatever resolves into it.
   *
   * **No CTA in here.** The two buttons are the page's existing `open-app` and
   * `primary-install`, so a visitor who cannot be offered a store still gets the honest
   * empty state rather than a preview with a dead button under it.
   */
  it('gives the title page a preview shape with TMDB credited and nothing prefilled', () => {
    const html = read('title.html');
    assert.match(html, /<div id="title-preview" class="preview" hidden>/);
    assert.match(html, /<p class="preview-genres" id="title-genres"><\/p>/);
    assert.match(html, /<p class="preview-synopsis" id="title-synopsis"><\/p>/);
    assert.match(html, /not endorsed or certified by TMDB/);
    assert.match(html, /themoviedb\.org/);

    // The two CTAs the preview sits between, and the slots they are painted into.
    assert.match(html, /id="open-app"/);
    assert.match(html, /id="primary-install"/);

    // And it is the title page only. A profile page showing a synopsis slot would be a
    // block waiting for data that route never fetches.
    for (const route of ['i', 'u', 'lists']) {
      assert.ok(!read(`${route}.html`).includes('id="title-preview"'), route);
    }
  });

  it('renders no content into the shipped HTML, only the places for it', () => {
    // The names arrive in the browser and are written with textContent. Nothing about a
    // film or an account is in the bytes Cloudflare serves, which is what keeps these
    // four files identical for every visitor and cacheable at the edge.
    for (const route of ['u', 'title']) {
      const html = read(`${route}.html`);
      // The slots are empty in the shipped bytes.
      assert.match(html, /<p class="subject" id="context-name"><\/p>/, route);
      assert.match(html, /<p class="context-detail" id="context-detail"><\/p>/, route);
    }
    for (const route of ['i', 'u', 'title', 'lists']) {
      const html = read(`${route}.html`);
      assert.ok(!html.includes('image.tmdb.org'), route);
      assert.ok(!html.includes('/rest/v1/'), route);
    }
  });

  it('says bingd. the way the brand is written', () => {
    // The wordmark is lowercase with the full stop everywhere a person reads it. The
    // legal documents keep "Bingd", deliberately: naming the entity in Terms is a
    // different job from addressing somebody on a landing page.
    for (const route of ['i', 'u', 'title', 'lists']) {
      const html = read(`${route}.html`);
      const body = html.slice(html.indexOf('<body>'));
      assert.ok(body.includes('<h1>bingd.</h1>'), route);
      assert.ok(!/\bBingd\b/.test(body), `${route} still capitalises the wordmark`);
    }
  });

  it('ships the router the tests just exercised, unmodified', () => {
    assert.equal(read('router.mjs'), readFileSync(join(here, 'src', 'router.mjs'), 'utf8'));
  });

  /**
   * The destinations a page actually ships, resolved the way a phone resolves them.
   *
   * It used to assert the two beta URLs were in the config block and stop there, which
   * checked the values were carried and not that either one wins. Both stores are public
   * now and `optInUrl` is still in the file, so carrying a value and choosing it are
   * different facts and only the second one is the visitor's experience.
   *
   * Pinned as exact strings: a typo here is a store button that 404s on a page a friend
   * was sent, and nothing else in the build would catch it.
   */
  it('resolves the public store for each platform from the config it ships', () => {
    const invite = read('i.html');
    const config = JSON.parse(
      /<script type="application\/json" id="bingd-config">(.*?)<\/script>/s.exec(invite)[1],
    );
    assert.equal(config.page, 'invite');
    assert.equal(config.distribution.app.scheme, 'bingd');

    const android = destinationFor('android', config.distribution);
    assert.deepEqual(android, {
      platform: 'android',
      kind: 'store',
      url: 'https://play.google.com/store/apps/details?id=app.bingd',
    });
    assert.equal(installLabel(android), 'Get bingd on Google Play');

    const ios = destinationFor('ios', config.distribution);
    assert.deepEqual(ios, {
      platform: 'ios',
      kind: 'store',
      url: 'https://apps.apple.com/app/id6803954532',
    });
    assert.equal(installLabel(ios), 'Get bingd on the App Store');

    // The fallbacks are still carried, and still lose. Keeping them is deliberate — see
    // distribution.config.json — so "they lose" has to be asserted rather than assumed
    // from a field being absent.
    assert.equal(config.distribution.ios.betaUrl, 'https://testflight.apple.com/join/kkgaYsqx');
    assert.equal(
      config.distribution.android.optInUrl,
      'https://play.google.com/apps/testing/app.bingd',
    );

    // The empty state must still exist for the 'other' platform and for any future
    // un-configured window — it is painted by page.mjs, not removed by configuration.
    assert.match(invite, /is not on this platform yet/);
  });

  /**
   * One canonical Play URL, and it is written in one file.
   *
   * The failure this prevents is the ordinary one: a second copy of the URL added to a
   * page, a document or a script, which then does not move when the first one does. So
   * every built page is read, every Play URL in it is collected, and there must be
   * exactly one distinct value — the one `distribution.config.json` holds.
   */
  it('sends every public Android CTA to the one canonical Play listing', () => {
    const PLAY = 'https://play.google.com/store/apps/details?id=app.bingd';
    assert.equal(distributionConfig.android.storeUrl, PLAY);

    const pages = readdirSync(dist, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.html'));

    const found = new Set();
    for (const page of pages) {
      for (const url of read(page).match(/https:\/\/play\.google\.com[^"'\s<)]*/g) ?? []) {
        found.add(url);
      }
    }

    // The opt-in page is in the shipped config block and must never be anywhere else,
    // because everywhere else is a place a visitor could be sent.
    const optIn = 'https://play.google.com/apps/testing/app.bingd';
    assert.deepEqual([...found].sort(), [optIn, PLAY].sort());

    for (const page of pages) {
      const html = read(page);
      const optInCount = html.split(optIn).length - 1;
      const inConfig = /id="bingd-config">(.*?)<\/script>/s.exec(html)?.[1] ?? '';
      assert.equal(
        optInCount,
        (inConfig.split(optIn).length - 1),
        `${page} names the tester opt-in outside the config block`,
      );
      assert.ok(!/href="[^"]*apps\/testing/.test(html), `${page} links to the tester opt-in`);
    }
  });

  it('drops the $comment prose rather than shipping it to every visitor', () => {
    const invite = read('i.html');
    assert.doesNotMatch(invite, /\$comment/);
    assert.doesNotMatch(invite, /TestFlight link, of the form/);
  });

  it('tells the invited visitor what the store round trip costs them', () => {
    // The deferred-install limitation, said to the person it affects rather than only
    // in a document. Without it somebody installs from the store, launches from the
    // home screen, and silently loses the invitation.
    //
    // Case-insensitive since 2026-09-10: the two mode-specific sentences became one, and
    // "come back to this page" now sits mid-sentence after "After installing bingd.,".
    // What this test is about is that the round trip is explained at all, not where the
    // capital letter falls.
    //
    // Read with whitespace collapsed, because the assertion is about the sentence a
    // person reads and the file is free to wrap it wherever the column runs out. It was
    // matching raw source, so re-flowing one paragraph broke a test about copy that had
    // not changed — HTML collapses this whitespace before anybody sees it.
    const invite = read('i.html').replace(/\s+/g, ' ');
    assert.match(invite, /come back to this page/i);
    assert.match(invite, /the invitation will not follow you there/);
  });

  it('refuses to build a destination that is not an absolute https URL', () => {
    /**
     * The open-redirect gate, and the reason it is a build failure rather than a
     * runtime check: these buttons sit on a page people reach from an invitation, which
     * is the most valuable place in this project to plant a link somewhere else.
     */
    const path = join(here, 'distribution.config.json');
    const original = readFileSync(path, 'utf8');
    for (const bad of [
      'javascript:alert(1)',
      'http://testflight.apple.com/join/x',
      '//evil.example/x',
      'x',
    ]) {
      try {
        const config = JSON.parse(original);
        config.ios.betaUrl = bad;
        writeFileSync(path, JSON.stringify(config, null, 2));
        assert.throws(
          () => execFileSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'pipe' }),
          `the build accepted ${bad} as an install destination`,
        );
      } finally {
        writeFileSync(path, original);
      }
    }
  });

  it('renders no page that reads a destination out of the URL', () => {
    /**
     * Stated as a property of the shipped bytes rather than of the source, because this
     * is the one thing on this domain that would be worth an attacker's time. Every
     * destination is baked in at build time; nothing here reads `location.search`,
     * `document.referrer` or a hash.
     */
    for (const file of ['index.html', 'i.html', 'u.html', 'title.html', 'page.mjs', 'router.mjs', 'demo.mjs', 'demo-movies.mjs']) {
      const source = read(...file.split('/'));
      assert.doesNotMatch(source, /location\.search|URLSearchParams|document\.referrer/);
      assert.doesNotMatch(source, /location\.href\s*=/);

      /**
       * Every way a string becomes markup, rather than the bare word.
       *
       * This matched `/innerHTML/` anywhere in the file until 2026-09-03, which had the
       * perverse effect that `page.mjs` could not *write down* the rule it obeys: the
       * comment explaining why nothing there assembles HTML was itself a failure. The
       * patterns below catch the assignment and the three insertion APIs, which is what
       * the test was ever trying to say.
       */
      assert.doesNotMatch(source, /\.(inner|outer)HTML\s*=/);
      assert.doesNotMatch(source, /insertAdjacentHTML|document\.write|createContextualFragment/);
    }
  });

  it('serves the four documents the stores and the Terms demand a URL for', () => {
    /**
     * Until 2026-08-20 all three of these returned Cloudflare Pages' fallback
     * `index.html` with a **200**. That is the worst possible shape for this failure:
     * a reviewer following the privacy URL out of App Store Connect got the generic
     * "Bingd is in closed testing" page and a success status, and no check anywhere —
     * curl, a link checker, this suite — could tell it apart from a policy.
     *
     * So the test is not "does the path answer". It is "does the path answer with the
     * document it claims to be".
     */
    const expected = [
      ['privacy', /Privacy/, /never leaves your device as\s+analytics|allowlist/],
      // The support page's h1 became the invitation it is rather than the word
      // "Support" (2026-09-04); its marker is the address every action on it writes
      // to, which is the one string the page cannot be useful without.
      ['support', /Need a hand\?/, new RegExp('support@bingd\\.app')],
      ['account-deletion', /Deleting your account/, /Settings &rsaquo; Account &amp; Data/],
      // The Terms, whose own marker is the moderation list: it is the section that has
      // to stay checkable against `moderation_actions`' six allowed actions, and a
      // Terms rendered from the wrong constant would still have the right heading.
      ['terms', /Terms of Use/, /suspend the account, which hides it and stops it posting/],
    ];

    for (const [dir, heading, marker] of expected) {
      const html = read(dir, 'index.html');
      assert.match(html, /<html/, `/${dir} is not a page`);
      assert.match(html, new RegExp(`<h1>${heading.source}</h1>`), `/${dir} has the wrong heading`);
      assert.match(html, marker, `/${dir} does not carry its own content`);

      // A document, not the router. `page.mjs` decides where somebody who tapped an
      // invitation is sent; a store's crawler runs no JavaScript, and a policy that
      // needs a script to render is a policy that cannot be read.
      assert.doesNotMatch(html, /page\.mjs/, `/${dir} loads the router`);
      assert.doesNotMatch(html, /<script/, `/${dir} contains script`);
    }
  });

  it('does not tell the reader Bingd sends no push notifications', () => {
    /**
     * **It said exactly that, and it stopped being true.**
     *
     *     "Bingd sends no push notifications. Notifications appear in the app's own
     *      inbox and nowhere else. That is deliberate for this beta."
     *
     * It was accurate when it was written and it was filed under *Things that are not
     * faults*, so it was doing real work: somebody who had allowed notifications and
     * received none was being told not to report it. Push has since been turned on --
     * `config/push.cjs` entitles the beta lane to the production APNs environment, the
     * client asks for permission and writes tokens, and the sender is deployed -- so the
     * page now tells a reader their phone is behaving correctly when it is not, on the
     * one page they would consult before writing in.
     *
     * Pinned as an absence and not only as a presence. The replacement wording is one
     * sentence somebody could rewrite; the false claim is what must never come back, and
     * a substring assertion is what says so whatever the surrounding copy becomes.
     */
    const html = read('support', 'index.html');

    assert.doesNotMatch(html, /sends no push notifications/i);
    assert.doesNotMatch(html, /nowhere else/i);

    // Conservative rather than promotional: what *may* happen, that the inbox is the
    // fallback, and where the reader turns it off. Both routes are named, because the
    // in-app preference cannot override an OS-level denial and vice versa.
    // Plain substrings over the HTML with its whitespace collapsed, so the assertion is
    // about the sentence rather than about where the source happens to wrap it.
    //
    // The wording moved on 2026-09-04 when this stopped being a bullet under *Things
    // that are not faults* and became the answer to "how do I change which
    // notifications I get". The three facts it has to carry did not move.
    const prose = html.replace(/\s+/g, ' ');
    assert.ok(
      prose.includes('only reaches your phone if you allowed'),
      'no honest notification sentence',
    );
    assert.ok(prose.includes('Settings &rsaquo; Notification Settings'), 'no in-app route named');
    assert.ok(prose.includes('phone&rsquo;s own settings'), 'no OS-level route named');
    assert.ok(prose.includes('in-app inbox'), 'the inbox fallback is not stated');
  });

  it('lets no store document be claimed by the app', () => {
    /**
     * The other half. These pages have no screen behind them, so a claim on any of them
     * means Android or iOS opens Bingd onto `+not-found` when a reviewer taps the very
     * link the store listing published. The Android manifest claimed the entire host
     * until the same day these pages were written, which is exactly how that would have
     * happened.
     */
    const documents = ['privacy', 'terms', 'support', 'account-deletion'];
    const aasa = JSON.parse(read('.well-known', 'apple-app-site-association'));
    const claimed = aasa.applinks.details[0].components.map((c) => c['/']);
    const appConfig = readFileSync(join(here, '..', 'app.config.ts'), 'utf8');
    const filters = /intentFilters: \[([\s\S]*?)\n {4}\],/.exec(appConfig)?.[1] ?? '';
    const prefixes = [...filters.matchAll(/pathPrefix: '([^']+)'/g)].map(([, value]) => value);

    for (const dir of documents) {
      for (const path of claimed) {
        assert.ok(
          !`/${dir}`.startsWith(path.replace(/\*$/, '')),
          `Apple claims ${path}, which covers /${dir}`,
        );
      }
      for (const prefix of prefixes) {
        assert.ok(!`/${dir}/`.startsWith(prefix), `Android claims ${prefix}, which covers /${dir}`);
      }
      // And the rewrite table must not swallow them either.
      assert.doesNotMatch(read('_redirects'), new RegExp(`^/${dir}\\b`, 'm'));
    }
  });

  it('puts no token anywhere but the path it came from', () => {
    // The page reports an open and nothing else. No token in a query string, no token
    // in an analytics call, no third-party origin on the page at all beyond the font
    // host the app already uses.
    const source = read('page.mjs');
    assert.match(source, /record_invite_open/);
    assert.doesNotMatch(source, /posthog|sentry|google-analytics|gtag/i);
  });
});

// ---------------------------------------------------------------------------
// The identities on the other side of the link
// ---------------------------------------------------------------------------

/**
 * Everything above proves the site is internally consistent. Nothing above proves it
 * describes *this app*.
 *
 * That gap is not hypothetical. `/list/*` was claimed for weeks against a route called
 * `app/lists/[id].tsx`, and every test passed the whole time, because the two halves
 * were only ever checked against themselves. The deployed Apple App Site Association
 * file still carries that typo today.
 *
 * A deep link is a claim made in four places with no compiler between them —
 * `app.config.ts` (the entitlement and the manifest), `deep-links.config.json` (the
 * identifiers), the generated `.well-known` files, and the Expo Router tree that has to
 * render whatever arrives. Every mismatch among them fails the same way: the link opens
 * the browser, or opens the app onto `+not-found`, and there is no error anywhere. This
 * block is the compiler.
 */
describe('the app the site claims to open', () => {
  const appConfig = readFileSync(join(here, '..', 'app.config.ts'), 'utf8');
  const links = JSON.parse(readFileSync(join(here, 'deep-links.config.json'), 'utf8'));
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');
  const literal = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /**
   * `app.config.ts` is TypeScript and cannot be imported by `node --test`, so the
   * variant table is read out of the source. Brittle on purpose: if the shape of that
   * table changes this fails and somebody looks, which is the correct outcome. A softer
   * read would return an empty list and quietly assert nothing.
   *
   * It has now done that job, on 2026-09-23, when the table gained a per-variant icon and
   * went multi-line — the shape `bc225f9` gave it. The entries are still read one indent
   * level in and still anchored to `name` then `bundleId`, in that order, so the read is
   * no looser than it was: it allows the line break the table now has between them and
   * nothing else.
   */
  const declaredVariants = [
    ...appConfig.matchAll(/^ {2}(\w+): \{\r?\n?\s*name: '[^']*',\r?\n?\s*bundleId: '([^']+)'/gm),
  ].map(([, name, bundleId]) => ({ name, bundleId }));

  it('reads every variant out of app.config.ts, or the rest of this block asserts nothing', () => {
    assert.equal(declaredVariants.length, 3, `parsed ${JSON.stringify(declaredVariants)}`);
    assert.deepEqual(
      declaredVariants.map((v) => v.bundleId).sort(),
      links.variants.map((v) => v.bundleId).sort(),
      'app.config.ts and deep-links.config.json do not build the same set of applications',
    );
  });

  it('claims the bundle identifiers the app is actually built with', () => {
    /**
     * The Apple App Site Association appID is `<team>.<bundle>`, and iOS compares it
     * against the binary's own identifier with no tolerance. Rename a variant in
     * app.config.ts and every Universal Link for that variant stops opening the app —
     * silently, because a non-matching appID is indistinguishable on the device from a
     * domain that never claimed the app at all.
     */
    const aasa = JSON.parse(read('.well-known', 'apple-app-site-association'));
    const claimed = new Set(aasa.applinks.details[0].appIDs);

    for (const variant of declaredVariants) {
      const appId = `${links.appleTeamId}.${variant.bundleId}`;
      assert.ok(
        claimed.has(appId),
        `${variant.name} builds ${variant.bundleId}, which is unclaimed as ${appId}`,
      );
    }
    assert.equal(claimed.size, declaredVariants.length, 'the file claims an appID no variant builds');

    // webcredentials carries the same list, and is what lets the keychain offer a saved
    // password and Sign in with Apple's associated domain behave.
    assert.deepEqual([...aasa.webcredentials.apps].sort(), [...claimed].sort());
  });

  it('is entitled for the domain it publishes the file on', () => {
    /**
     * The requirement stated as a test rather than as a sentence in a report: the binary
     * has to carry `applinks:bingd.app` or the file on bingd.app is read by nobody. This
     * is what keeps that true for the Preview and TestFlight builds nobody has made yet.
     */
    const domains = /associatedDomains: \[([^\]]*)\]/.exec(appConfig)?.[1] ?? '';
    assert.match(domains, new RegExp(`'applinks:${literal(links.domain)}'`));
  });

  it('registers the Android intent filter for that same domain, and verifies it', () => {
    // autoVerify is what makes Android fetch assetlinks.json at install time. Without it
    // the intent filter still matches, but the app appears in a chooser instead of
    // opening — which reads as the link not working rather than as a missing flag.
    const filters = /intentFilters: \[([\s\S]*?)\n {4}\],/.exec(appConfig)?.[1] ?? '';
    assert.match(filters, /autoVerify: true/);
    assert.match(filters, /scheme: 'https'/);
    assert.match(filters, new RegExp(`host: '${literal(links.domain)}'`));
  });

  it('claims the same four paths on Android as it does on iOS', () => {
    /**
     * The two halves of one claim, which nothing else compares.
     *
     * Apple's file lists paths; Android's manifest lists path prefixes; and until this
     * test existed the manifest listed *no* path at all, which claims the entire domain.
     * Both directions of drift are silent and both are damaging:
     *
     *   - **Android claiming more than iOS** hands the app URLs it has no screen for. The
     *     moment bingd.app serves /privacy — which the stores require — an over-broad
     *     filter turns a store's own compliance link into `+not-found` on Android and a
     *     working page on iOS.
     *   - **Android claiming less** is the `/list/*` failure again, on one platform only:
     *     the link opens Chrome, the same link opens the app on an iPhone, and nothing
     *     anywhere reports a mismatch.
     *
     * `pathPrefix` is the exact Android spelling of Apple's `/x/*`: both match every URL
     * beginning with `/x/`. So the comparison is a rewrite of one into the other, and any
     * claim in `deep-links.config.json` that is not of the `/<segment>/*` shape fails
     * rather than being silently skipped.
     */
    const filters = /intentFilters: \[([\s\S]*?)\n {4}\],/.exec(appConfig)?.[1] ?? '';
    const prefixes = [...filters.matchAll(/pathPrefix: '([^']+)'/g)].map(([, value]) => value);

    const expected = links.appPaths.map((claimed) => {
      const segment = /^\/([^/]+)\/\*$/.exec(claimed)?.[1];
      assert.ok(segment, `${claimed} is not a /<segment>/* claim`);
      return `/${segment}/`;
    });

    assert.deepEqual(
      [...prefixes].sort(),
      [...expected].sort(),
      'app.config.ts intent filters and deep-links.config.json appPaths claim different paths',
    );

    // Every path entry carries its own scheme and host, because Android unions <data>
    // attributes across the filter rather than pairing them up. A bare pathPrefix would
    // widen the claim instead of narrowing it.
    const entries = [...filters.matchAll(/\{[^{}]*pathPrefix: '[^']+'[^{}]*\}/g)].map(
      ([entry]) => entry,
    );
    assert.equal(entries.length, prefixes.length);
    for (const entry of entries) {
      assert.match(entry, /scheme: 'https'/, entry);
      assert.match(entry, new RegExp(`host: '${literal(links.domain)}'`), entry);
    }
  });

  it('claims no path the app has no screen for', () => {
    /**
     * The `/list/*` defect, made impossible to reintroduce.
     *
     * A claimed path with no Expo Router route opens the app onto `+not-found`, which is
     * strictly worse than opening the browser: the visitor now believes Bingd is broken
     * rather than that they need it. So the claim is checked against the router tree on
     * disk, which is the only thing that decides what actually renders.
     */
    for (const claimed of links.appPaths) {
      const segment = /^\/([^/]+)\/\*$/.exec(claimed)?.[1];
      assert.ok(segment, `${claimed} is not a /<segment>/* claim`);

      const routeDir = join(here, '..', 'app', segment);
      assert.ok(existsSync(routeDir), `${claimed} is claimed and app/${segment}/ does not exist`);

      const dynamic = readdirSync(routeDir).filter((file) => /^\[.+\]\.tsx$/.test(file));
      assert.ok(
        dynamic.length > 0,
        `${claimed} matches any identifier and app/${segment}/ has no [param].tsx to receive one`,
      );
    }
  });

  it('writes an Android statement for every variant that has a certificate', () => {
    /**
     * Three variants, two statements, and the missing one is correct.
     *
     * `app.bingd.dev` has no fingerprint because no development build has been made, and
     * a statement cannot be invented for a certificate that does not exist. The
     * consequence is worth stating here rather than discovering on a device: **an
     * Android development build cannot verify App Links.** Physical Android testing has
     * to use the Preview build, whose fingerprint is present.
     *
     * The production entry carries two fingerprints: the EAS upload key, and the Play
     * app-signing key that Play substitutes when it re-signs. Both stay — a device that
     * installed from Play checks the Play key, and one that installed a production
     * build straight from EAS checks the upload key.
     */
    const statements = JSON.parse(read('.well-known', 'assetlinks.json'));
    const declared = new Set(declaredVariants.map((v) => v.bundleId));
    const withFingerprints = links.variants.filter((v) => v.androidSha256.length > 0);

    assert.equal(statements.length, withFingerprints.length);

    for (const statement of statements) {
      assert.deepEqual(statement.relation, ['delegate_permission/common.handle_all_urls']);
      assert.equal(statement.target.namespace, 'android_app');
      assert.ok(
        declared.has(statement.target.package_name),
        `${statement.target.package_name} is not an applicationId app.config.ts builds`,
      );
      assert.ok(statement.target.sha256_cert_fingerprints.length > 0);
      for (const fingerprint of statement.target.sha256_cert_fingerprints) {
        assert.match(fingerprint, /^([A-F0-9]{2}:){31}[A-F0-9]{2}$/);
      }
    }
  });

  /**
   * The production fingerprints, pinned, because nothing else in this repository would
   * notice them changing.
   *
   * Two of them and both are load-bearing. The first is the EAS upload keystore, which
   * signs anything installed straight from EAS. The second is the **Google Play app
   * signing key**: Play strips the upload signature and re-signs, so it is the
   * certificate every device that installed from Play actually checks. Drop either and
   * App Links stop verifying for that install path, silently, for everybody who already
   * has the app — a tapped `https://bingd.app/i/<token>` opens Chrome instead.
   *
   * **The public-launch tranche changed neither.** Promoting a track does not re-sign an
   * app: the package is `app.bingd` on every track by design, and Play has signed it with
   * the same key since the closed test. So this is a test that the rewiring needed no
   * Android rebuild, which is the claim the release notes make.
   */
  it('pins the two production certificates App Links actually verify against', () => {
    const statements = JSON.parse(read('.well-known', 'assetlinks.json'));
    const production = statements.find((s) => s.target.package_name === 'app.bingd');
    assert.ok(production, 'no statement for the production package');
    assert.deepEqual(production.target.sha256_cert_fingerprints, [
      'A1:5B:92:A7:0F:AD:0D:78:77:FE:4C:6D:DE:EB:AE:DD:95:79:F1:31:70:2D:D7:79:CF:76:09:B1:BF:C9:B9:00',
      'D3:A1:05:A0:AD:F8:EE:42:6E:44:EE:90:27:BC:9E:4B:4C:2B:02:D4:D9:B0:D9:37:10:70:F0:2E:A8:D0:29:A7',
    ]);
  });

  /**
   * The installed-Android path for an invitation, end to end across the three files that
   * have to agree about it.
   *
   * A token is the one thing on this site that must survive a tap, and it survives by
   * three separate claims lining up: the Android intent filter claims `/i/`, the site
   * publishes a fingerprint that verifies the claim, and the page hands the same token
   * to the app through the custom scheme when the link cannot be handed over directly.
   *
   * Nothing in the public-distribution tranche touches any of them, which is the point
   * of asserting it in one place: a store URL moving must not be able to reach this.
   */
  it('carries an invitation token through the installed-Android route unchanged', () => {
    const token = 'a3f19c2b4d5e6f708192a3b4c5d6e7f8';

    // 1. Android claims the path, and the claim is verified by a published fingerprint.
    assert.ok(links.appPaths.includes('/i/*'));
    const filters = /intentFilters: \[([\s\S]*?)\n {4}\],/.exec(appConfig)?.[1] ?? '';
    assert.match(filters, /autoVerify: true/);
    assert.match(filters, /pathPrefix: '\/i\/'/);
    const statements = JSON.parse(read('.well-known', 'assetlinks.json'));
    assert.ok(
      statements.some((s) => s.target.package_name === 'app.bingd'),
      'the production package publishes no statement, so /i/ would not verify',
    );

    // 2. Where the app cannot be handed the link — the same-domain case — the token
    //    reaches it through the scheme instead, character for character.
    assert.equal(appLinkFor('bingd', 'i', token), `bingd://i/${token}`);

    // 3. And the web fallback is still there for a device without the app: the page is
    //    served, and it is the page that holds the token in its own URL.
    assert.match(read('_redirects'), /^\/i\/\* {2}\/i {2}200$/m);
  });

  it('keeps the two .well-known files typed as JSON, which is the whole of whether they work', () => {
    /**
     * Apple requires apple-app-site-association be served as `application/json`, and it
     * has no extension for a host to infer that from. Served as text/plain, iOS fetches
     * it, declines to parse it, and every Universal Link keeps opening Safari with
     * nothing anywhere to say why — the most expensive silent failure available on this
     * domain, and it is one edit of `_headers` away at all times.
     */
    const headers = read('_headers');
    for (const file of ['/.well-known/apple-app-site-association', '/.well-known/assetlinks.json']) {
      assert.match(
        headers,
        new RegExp(`^${literal(file)}\\r?\\n(?: +.*\\r?\\n)*? +Content-Type: application/json`, 'm'),
        `${file} is not typed application/json by _headers`,
      );
    }
  });
});

// ---------------------------------------------------------------------------
// What the host is told to send
// ---------------------------------------------------------------------------

/**
 * The Terms of Use, and the two things about it that are worth a test.
 *
 * Not the prose — a test that asserts paragraphs is a test that fails on every edit and
 * teaches people to update it without reading. These are the two claims that would be
 * *wrong* rather than merely different if they changed by accident.
 */
describe('the Terms of Use', () => {
  // Defined here and called inside the tests: the site is built by the first suite's
  // `before`, so a read at this level would run during collection and fail on a clean
  // tree.
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');

  /**
   * The operator, and the thing it must never be read as.
   *
   * This test used to assert the **placeholder** was still there, on the reasoning that
   * a reminder living in a failing test cannot be lost, and that its own comment said
   * it would be deleted in the commit that supplied the real answer. That commit is
   * 2026-09-04, and the answer is the one the placeholder could not hold: there is no
   * company. The legal operator is a person, Suraj Kandukuri, and FourwardStudios is a
   * developer name used in Google Play and similar contexts.
   *
   * So the test inverts rather than disappearing. **The old risk was naming a company
   * that does not exist; the new one is implying that FourwardStudios is one**, which
   * is what any of "FourwardStudios LLC", "FourwardStudios, Inc", "a company called
   * FourwardStudios" or the assumed-name form "d/b/a" would assert. Each is a
   * registration nobody has filed, on the document a person points at when they say
   * Bingd agreed to something. The page has to name the person, disclaim the company,
   * and use none of those.
   */
  it('names the operator, and never dresses the developer name up as a company', () => {
    const html = read('terms', 'index.html');
    const prose = html.replace(/\s+/g, ' ');

    assert.ok(!html.includes('FOUNDER TO CONFIRM'), 'the entity placeholder is back');
    assert.ok(prose.includes('Suraj Kandukuri'), 'the Terms names no operator');
    assert.ok(
      prose.includes('FourwardStudios is a developer name rather than a company'),
      'the Terms does not say what FourwardStudios is',
    );
    assert.ok(
      prose.includes('agreement with Suraj Kandukuri personally'),
      'the Terms does not say who the contracting party is',
    );

    /**
     * **And the privacy policy has to say the same thing**, which it did not until
     * 2026-09-04. It said "Bingd is made by one independent developer" and named
     * nobody, so the two documents a reader can compare disagreed about who is on the
     * other side of them: one named a person, the other named no one. A privacy policy
     * is also where the responsible party is asked for by name — GDPR calls it the data
     * controller — and "one independent developer" is not an answer to that.
     *
     * Asserted here rather than in a test of its own because it is the same fact, and
     * one fact split across two tests is how the two documents drifted apart in the
     * first place.
     */
    const privacy = read('privacy', 'index.html');
    const privacyProse = privacy.replace(/\s+/g, ' ');
    assert.ok(
      privacyProse.includes('Bingd is operated by <strong>Suraj Kandukuri</strong>'),
      'the privacy policy names no operator',
    );
    assert.ok(
      privacyProse.includes('FourwardStudios is a developer name rather than a company'),
      'the privacy policy does not say what FourwardStudios is',
    );
    assert.ok(
      privacyProse.includes('data controller'),
      'the privacy policy names nobody responsible for the personal data',
    );

    // The entity types nobody has registered, and the assumed-name construction that
    // asserts a filing of its own. Anchored to FourwardStudios so either document can
    // still use the ordinary words about somebody else's company. Checked against both,
    // because the claim is equally false on either page.
    for (const wrong of [
      /FourwardStudios[^.<]{0,20}\b(?:LLC|L\.L\.C|Inc|Incorporated|Ltd|Limited|Corp|Corporation|GmbH|Pty|PLC)\b/i,
      /\bd\/b\/a\b/i,
      /\bdoing business as\b/i,
      /\btrading as\b/i,
      /FourwardStudios[^.<]{0,30}\bis a (?:company|corporation|partnership|legal entity)\b/i,
    ]) {
      assert.doesNotMatch(html, wrong, 'the Terms claims a registration nobody has filed');
      assert.doesNotMatch(
        privacy,
        wrong,
        'the privacy policy claims a registration nobody has filed',
      );
    }

    // `\s+` rather than a space: the source wraps at 90 columns, so a literal match
    // here would break on a reflow that changed nothing about the meaning. The draft
    // status stands — the operator was L-1 item 1, and items 2 to 5 are open.
    assert.match(html, /not yet been reviewed by a\s+lawyer/, 'the draft status must be stated');
  });

  /**
   * The date is a source literal, and it is the Terms' own.
   *
   * `TERMS_DATE` rather than the shared `DOCUMENT_DATE`, because the Terms was drafted
   * five days after the other three documents and a "last updated" predating a page's
   * own existence is the small wrongness that makes its large claims doubtable. A
   * build stamp would be worse — a redeploy with no text change would claim a
   * revision — so both dates are literals, and the finalisation commit is what moves
   * this one.
   */
  it('dates itself from its own deterministic revision date', () => {
    assert.match(read('terms', 'index.html'), /Last updated 4 September 2026\./);
    // The Privacy policy has its own date since its trailer-images revision (2026-11-07);
    // the support and deletion pages keep the shared one. Neither dragged the other.
    assert.match(read('privacy', 'index.html'), /Last updated 7 November 2026\./);
    assert.match(read('account-deletion', 'index.html'), /Last updated 20 August 2026\./);
  });

  /**
   * **The policy names YouTube's image servers** (release pass, 2026-11-07): the title
   * page's trailer stills load from `i.ytimg.com` directly from the device, so "Who else
   * sees it" has to say so, beside TMDB's images, and say that nothing about the account
   * goes with the request.
   */
  it('discloses that trailer stills load directly from YouTube', () => {
    const privacy = read('privacy', 'index.html');
    assert.match(privacy, /<strong>YouTube<\/strong> \(Google\) supplies trailer still images/);
    assert.match(privacy, /directly from YouTube&rsquo;s image servers/);
    assert.match(privacy, /your IP address and which video&rsquo;s image was asked for/);
    assert.match(privacy, /Bingd sends YouTube\s+nothing about your account/);
  });

  /**
   * Every power the moderation section claims has to exist in `moderation_actions`.
   *
   * A Terms is the one document where an unbacked promise is worse than silence: it is
   * what somebody points at when they say Bingd said it would act. The six actions
   * below are the check constraint in 20260813001700, and the document may describe
   * those and nothing more.
   */
  it('claims only powers the moderation schema actually has', () => {
    const html = read('terms', 'index.html');
    for (const claim of [
      /remove the review, comment, or other content/,
      /require a handle to be changed/,
      /issue a warning/,
      /suspend the account/,
    ]) {
      assert.match(html, claim, 'a stated moderation power is missing from the Terms');
    }

    /**
     * **And the enumerated list stops there**, because `moderation_actions` does.
     *
     * Its check constraint allows six values — suspend_account, restore_account,
     * remove_content, force_username_change, dismiss_report, warn — and none of them is
     * "delete this account". A Terms that listed account removal beside the four above
     * would claim a routine enforcement power the operator system cannot record, which
     * is the class of over-claim this whole document is written to avoid. Permanent
     * closure is covered separately under "Ending it", where it is tied to a legal or
     * safety obligation rather than offered as a response to a report.
     */
    assert.doesNotMatch(
      html.split('<h2>Our content')[0],
      /<li>remove the account/,
      'the Terms lists an enforcement action moderation_actions has no value for',
    );

    // And the ones it must not claim, because nothing implements them. An appeals
    // process and automated detection are both things a templated Terms supplies by
    // default and this product does not have.
    assert.doesNotMatch(html, /automated (?:detection|moderation|systems? (?:detect|scan))/i);
    assert.match(
      html,
      /no formal appeals process/,
      'the absence of an appeals process must be stated rather than implied',
    );
  });

  it('is reachable from every other document and from the router pages', () => {
    for (const dir of ['privacy', 'support', 'account-deletion']) {
      assert.match(read(dir, 'index.html'), /href="\/terms"/, `/${dir} does not link the Terms`);
    }
    assert.match(read('i.html'), /href="\/terms"/, 'the invitation page does not link the Terms');
    assert.match(read('index.html'), /href="\/terms"/, 'the root page does not link the Terms');
  });
});

/**
 * The support page, which is the only page on this site somebody is meant to *act* on.
 *
 * Everything above proves the site describes the app. This suite proves the one page
 * that asks for a reply can actually take one, because every way it silently stops
 * working looks identical to it working:
 *
 *   - A `mailto:` whose subject was interpolated rather than encoded is a link that
 *     opens an empty draft, or no draft, depending on the client.
 *   - An address that drifts from the one the app drafts to splits one conversation
 *     across two mailboxes, and the founder reads only the one they set up.
 *   - Cloudflare's Scrape Shield rewrites every `mailto:` on this zone into a decoder
 *     link (docs/architecture/web-deployment.md). On a policy page that is cosmetic; on
 *     the page whose whole purpose is the mail links, a round-trip that loses a query
 *     string is the page failing with nothing to show for it.
 *
 * None of the three produces an error anywhere. They produce silence, which on a
 * support page is indistinguishable from nobody having anything to say.
 */
describe('the support page', () => {
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');
  const support = () => read('support', 'index.html');
  const bodyOf = (html) => html.slice(html.indexOf('<body>'));
  const hrefs = (html) => [...bodyOf(html).matchAll(/href="(mailto:[^"]+)"/g)].map(([, u]) => u);

  /** The app's own copy of the address and the subjects it drafts to. */
  const appSupport = () => readFileSync(join(here, '..', 'src', 'lib', 'support.ts'), 'utf8');

  it('offers the four ways in, each as a draft addressed and titled for it', () => {
    /**
     * The four subjects are the only routing this channel has. There is no queue, no
     * form and no ticket id — a filter on the subject is how "something is broken"
     * gets separated from "here is an idea", so a subject that fails to survive the
     * link is the whole triage mechanism gone.
     */
    const required = [
      'bingd. support - problem report',
      'bingd. feedback - idea',
      'bingd. account and privacy help',
      'bingd. safety report',
    ];
    const links = hrefs(support());

    for (const subject of required) {
      const wanted = `subject=${encodeURIComponent(subject)}`;
      assert.ok(
        links.some((u) => u.includes(wanted)),
        `no action on the support page drafts "${subject}"`,
      );
    }

    // And a fifth, unqualified one: the hero. Somebody who does not recognise their
    // problem in any of the four still has one press that works.
    assert.match(support(), /class="button"[^>]*href="mailto:/, 'the hero has no mail action');
  });

  it('encodes every draft rather than interpolating it', () => {
    /**
     * A subject with a space in it is not a valid URL. Some clients tolerate it, some
     * truncate the subject at the space, and some drop the query string entirely — and
     * which one the reader has is not knowable from here. `src/lib/support.ts` learned
     * this for the app; the site builds its own and has to be held to the same rule.
     */
    for (const url of hrefs(support())) {
      assert.doesNotMatch(url, /[\s"'<>]/, `unencoded character in ${url}`);
      const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
      if (query) {
        assert.doesNotMatch(query, /&(?!amp;|$)[a-z]+=(?!)/i);
        assert.match(query, /^subject=[A-Za-z0-9._~%-]+$/, `not a subject-only query: ${url}`);
      }
    }
  });

  it('writes to the address the app drafts to, and to no other', () => {
    /**
     * The identity check, in the spirit of the deep-link ones above: the site and the
     * app are two uncompiled halves of one support channel and were only ever checked
     * against themselves. They disagreed for two weeks — the site said
     * `hello@bingd.app`, the app and the founder's Play listing said
     * `support@bingd.app` — which is SUPPORT-1 in
     * docs/release/store-privacy-inventory.md and is what this test now prevents
     * recurring.
     */
    const inApp = /SUPPORT_EMAIL = '([^']+)'/.exec(appSupport())?.[1];
    assert.ok(inApp, 'src/lib/support.ts no longer declares SUPPORT_EMAIL');

    const addresses = new Set(hrefs(support()).map((u) => u.slice('mailto:'.length).split('?')[0]));
    addresses.delete('hello@bingd.app'); // the general address, deliberately kept
    assert.deepStrictEqual(
      [...addresses],
      [inApp],
      'the support page writes to an address the app does not',
    );
  });

  it('extends the two subjects the app already sends rather than replacing them', () => {
    /**
     * The app drafts `bingd. support` and `bingd. feedback`. The page's four are
     * prefixed with those two on purpose, so one mail rule keeps catching both routes
     * and a person who wrote in from the app and then from the web lands in one thread.
     */
    const source = appSupport();
    for (const [topic, prefix] of [
      ['feedback', 'bingd. feedback'],
      ['problem', 'bingd. support'],
    ]) {
      assert.match(
        source,
        new RegExp(`${topic}: '${prefix}'`),
        `the app's ${topic} subject is no longer "${prefix}"`,
      );
    }
    const subjects = hrefs(support())
      .filter((u) => u.includes('subject='))
      .map((u) => decodeURIComponent(u.split('subject=')[1]));
    for (const subject of subjects) {
      assert.ok(
        subject.startsWith('bingd. support') ||
          subject.startsWith('bingd. feedback') ||
          subject.startsWith('bingd. account') ||
          subject.startsWith('bingd. safety'),
        `"${subject}" falls outside the four the founder settled`,
      );
    }
  });

  it('exempts its mail links from the zone-wide email obfuscator', () => {
    /**
     * Cloudflare Scrape Shield is on for this zone and rewrites `mailto:` links into
     * `/cdn-cgi/l/email-protection` with an injected decoder. `email_off` is its own
     * opt-out and is a comment, so it costs nothing anywhere else and cannot be linted
     * away as dead markup. Asserted per link rather than once, because the failure is
     * one link losing its subject while the rest keep theirs.
     */
    const body = bodyOf(support());
    const wrapped = [...body.matchAll(/<!--email_off-->([\s\S]*?)<!--\/email_off-->/g)]
      .map(([, inner]) => inner)
      .join('\n');
    for (const url of hrefs(support())) {
      assert.ok(wrapped.includes(url), `${url} is not wrapped in email_off`);
    }
  });

  it('is the page the app sends people to for help', () => {
    /**
     * Settings › Help & Support › Help Center opens a URL from `src/lib/legal.ts`. If
     * that path and this page's directory ever disagree, the app's only in-product
     * route to help is a 404 that nothing on either side reports.
     */
    const legal = readFileSync(join(here, '..', 'src', 'lib', 'legal.ts'), 'utf8');
    const url = /support: '([^']+)'/.exec(legal)?.[1];
    assert.ok(url, 'src/lib/legal.ts no longer publishes a support URL');
    assert.strictEqual(new URL(url).pathname, '/support');
  });

  it('reaches every surface a consumer app has to publish', () => {
    /**
     * The store forms take a privacy URL, a support URL and an account-deletion URL,
     * and Apple's reviewers follow them. Somebody who lands on the support page has to
     * be able to get to the other three and to a general address without going back to
     * a search engine.
     */
    const html = support();
    for (const path of ['/privacy', '/terms', '/account-deletion']) {
      assert.match(html, new RegExp(`href="${path}"`), `the support page does not link ${path}`);
    }
    assert.match(html, /hello@bingd\.app/, 'the general contact address is missing');
  });

  it('promises no support operation that does not exist', () => {
    /**
     * One person reads this mailbox. Every phrase below implies otherwise, and each is
     * what a template supplies by default: a queue somebody can check, a chat widget, a
     * reply time, a team. The first person to test one finds out, and what they find
     * out is that the rest of the page might be written the same way.
     */
    const body = bodyOf(support());
    for (const phrase of [
      /submit a ticket/i,
      /ticket number/i,
      /support team/i,
      /live chat/i,
      /knowledge ?base/i,
      /help ?desk/i,
      /within \d+ (?:hours|business days|days)/i,
      /we (?:will|aim to) (?:reply|respond) within/i,
      /24[/ ]?7/,
    ]) {
      assert.doesNotMatch(body, phrase, `the support page promises "${phrase}"`);
    }
  });

  it('carries no em dash, and no date it would have to be trusted to keep', () => {
    /**
     * Two founder rules, both about how the page reads rather than what it says.
     *
     * The em dash is a house style decision for this page's copy (the policy documents
     * keep theirs). The stamp is the more consequential one: the other three documents
     * date themselves because a reader needs to know which version they are looking at,
     * and a support page that says "last updated" six weeks ago answers a question
     * nobody asked with the fact most likely to stop somebody writing in.
     */
    const body = bodyOf(support());
    assert.doesNotMatch(body, /&mdash;|—/, 'an em dash reached the support copy');
    assert.doesNotMatch(body, /class="stamp"/, 'the support page grew a date stamp');
  });

  it('descends through its headings without skipping one', () => {
    /**
     * The page is read on a phone and by a screen reader, and the reader's shortcut for
     * both is the heading list. One h1, sections at h2, questions at h3, nothing jumped.
     */
    const levels = [...bodyOf(support()).matchAll(/<h([1-6])[ >]/g)].map(([, n]) => Number(n));
    assert.strictEqual(levels.filter((n) => n === 1).length, 1, 'not exactly one h1');
    assert.strictEqual(levels[0], 1, 'the page does not open on its h1');
    for (let i = 1; i < levels.length; i += 1) {
      assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i - 1]} is followed by h${levels[i]}`);
    }
  });

  it('answers only what the build can be held to', () => {
    /**
     * Nine answers, each checkable against the code or a migration. Two candidates were
     * dropped rather than guessed and are pinned as absences, because the failure mode
     * of a help page is a confident sentence about behaviour that changed:
     *
     *   - the **match score**, whose calculation is not settled across the surfaces
     *     that show it;
     *   - **Group Picks**, merged but with its RPC undeployed, so the page would
     *     describe something nobody can reach.
     */
    const body = bodyOf(support());
    assert.doesNotMatch(body, /match score is (?:calculated|worked out)/i);
    assert.doesNotMatch(body, /Group Picks/);

    // And the answers that are there stay tied to what they were checked against.
    for (const claim of [
      /I liked it/, // BUCKET_LABEL, src/features/collection/score.ts
      /Settings &rsaquo; Account &amp; Data/, // app/settings/account.tsx
      /Settings &rsaquo; Notification Settings/, // app/settings/notification-preferences.tsx
      /not endorsed or certified by TMDB/, // the attribution TMDB's terms require
    ]) {
      assert.match(body, claim, 'an answer lost the wording it was checked against');
    }
  });
});

/**
 * The four documents are one column at every width.
 *
 * They share their stylesheet with the router, whose pages become a two-column grid at
 * 56rem so the screenshots can sit beside the pitch. A document has no second column to
 * put anything in, and until 2026-09-04 it got one anyway: `display: grid` is declared
 * only inside that media query, so the long-form override of `main` had nothing to win
 * against and reset only the width. Above 896px every heading, paragraph and list item
 * became a grid cell and the privacy policy read in two interleaved columns.
 *
 * The failure is invisible below the breakpoint and invisible to every other test here,
 * which all read the HTML. So this one reads the CSS, and asserts the reset exists at
 * the same breakpoint the grid is declared at — because the grid rule moving is the way
 * this comes back.
 */
describe('the documents\' layout', () => {
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');

  it('cancels the router\'s two-column grid at the width it is declared', () => {
    const source = readFileSync(join(here, 'build.mjs'), 'utf8');
    const grid = /@media \(min-width: (\d+rem)\) \{[^}]*?body \{ display: block; padding-top/.exec(
      source,
    );
    assert.ok(grid, "the router's wide-screen block is no longer recognisable");
    const breakpoint = grid[1];

    for (const dir of ['privacy', 'terms', 'support', 'account-deletion']) {
      const css = read(dir, 'index.html');
      const reset = new RegExp(
        `@media \\(min-width: ${breakpoint}\\) \\{\\s*main \\{ display: block;`,
      );
      assert.match(css, reset, `/${dir} inherits the router's grid above ${breakpoint}`);

      // And the reset has to come after the rule it cancels, or it does nothing.
      assert.ok(
        css.lastIndexOf('grid-template-columns: 26rem 1fr') <
          css.search(new RegExp(`@media \\(min-width: ${breakpoint}\\) \\{\\s*main \\{ display: block;`)),
        `/${dir} declares its reset before the grid it undoes`,
      );
    }
  });
});

/**
 * The account-deletion page, which is the one document a person follows like a recipe.
 *
 * Apple requires an in-app deletion path and a URL describing it, and a reviewer walks
 * the steps. Until 2026-09-04 this page listed three steps and the middle control was
 * missing: it said to type the handle and then tap **Delete for good**, which is the
 * confirmation dialog's button, not the one on the screen. Somebody typing their handle
 * and looking for that label finds **Delete my account** instead and reasonably
 * concludes the page describes a different version of the app.
 *
 * Both labels come from `app/settings/account.tsx`, so the test reads them from there
 * rather than repeating them, which is the difference between checking the page against
 * itself and checking it against the screen.
 */
describe('the account-deletion page', () => {
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');

  it('names the controls the screen actually shows, in the order it shows them', () => {
    const screen = readFileSync(join(here, '..', 'app', 'settings', 'account.tsx'), 'utf8');
    const button = /label=\{busy \? '[^']*' : '([^']+)'\}/.exec(screen)?.[1];
    const confirm = /text: '([^']+)',\s*\n\s*style: 'destructive'/.exec(screen)?.[1];
    assert.ok(button, 'the deletion screen no longer declares its button label');
    assert.ok(confirm, 'the deletion screen no longer declares its destructive action');

    const html = read('account-deletion', 'index.html');
    const steps = html.slice(html.indexOf('<h2>How</h2>'), html.indexOf('<h2>What is deleted'));

    assert.ok(steps.includes(button), `the page never names the "${button}" button`);
    assert.ok(steps.includes(confirm), `the page never names the "${confirm}" confirmation`);
    assert.ok(
      steps.indexOf(button) < steps.indexOf(confirm),
      'the page lists the confirmation before the button that raises it',
    );
    assert.match(steps, /Settings &rsaquo; Account &amp; Data/, 'the route to the screen is gone');
  });

  it('sends a locked-out person to the support address rather than the general one', () => {
    /**
     * The one deletion route that is not in the app. It is a support request and it now
     * arrives under a support subject, which is what tells it apart from the general
     * mail the front page and the policies collect.
     */
    const html = read('account-deletion', 'index.html');
    const paragraph = /If you cannot get into the app[\s\S]*?<\/p>/.exec(html)?.[0];
    assert.ok(paragraph, 'the page no longer says what to do when the app cannot be opened');
    assert.match(paragraph, /mailto:support@bingd\.app\?subject=/);
  });
});

/**
 * The release mode, which is the switch the whole public launch turns on.
 *
 * These run against the *built* site, so they assert the state that would actually be
 * deployed if this commit were pushed — which is the only version of this question
 * worth answering. `web/mutation-check.mjs` covers the other direction.
 */
describe('the release mode', () => {
  const distribution = JSON.parse(
    readFileSync(join(here, 'distribution.config.json'), 'utf8'),
  );
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');

  /**
   * **The lock, stated as a test — and the reason for it has moved.**
   *
   * It used to read *is still beta, because the apps are not on the stores*. Both apps
   * are on public stores now: iOS since 2026-09-08 and Android with this tranche. The
   * flag stays `beta` anyway, and that is not an oversight left to be tidied later.
   *
   * `mode` changes no byte of the built site. It is a pre-flight gate, and the gate it
   * still fails is `TERMS_STATUS`, which is `draft` — a build that flipped this would
   * refuse outright rather than publish anything. `final` is the record that a lawyer
   * read the Terms (L-1 in the public-launch risk register) and is not a word written to
   * make a build pass.
   *
   * So this asserts the gate is closed while the destinations are open, which is exactly
   * the state that let the public Play rewiring ship without waiting on a legal review.
   */
  it('is still beta, because the Terms has not been read, not because the stores are missing', () => {
    assert.equal(
      distribution.mode ?? 'beta',
      'beta',
      'mode is no longer beta — flipping it requires TERMS_STATUS to be final; update this test with the commit that settles L-1',
    );
    // Both store URLs are set, so `mode` is the only thing beta about the site, and the
    // public destinations do not wait on it.
    assert.ok(distribution.ios?.storeUrl, 'the iOS listing is configured');
    assert.ok(distribution.android?.storeUrl, 'the Play listing is configured');
  });

  /**
   * The inversion of what this used to assert, and the reason is that the old assertion
   * was pinning a false claim.
   *
   * It read: *the front page must say so* — matching `/closed testing/` on `index.html`
   * and `i.html`. That was true when it was written and stopped being true on
   * 2026-09-08, when bingd. 1.0 went live on the public App Store; the TestFlight link
   * had been deliberately public before that. So the site told every visitor the product
   * was invite-only while anybody could install it, and the test held the sentence in
   * place.
   *
   * `mode` is still `beta` and should be — Android really is a closed test — which is
   * exactly why availability is no longer expressed as one global sentence. It is
   * expressed per platform by the install buttons.
   */
  it('claims no invite gate anywhere, because there is not one', () => {
    /**
     * `closed beta` is in this list because the first version of it was not, and an
     * independent review found what that missed: the privacy policy's *stamp* had the
     * claim removed while its opening sentence still read "Bingd is a closed beta. This
     * describes what it actually stores…", and a `/closed testing/i` grep walked past it.
     * A regex that only catches the wording you happened to think of is a regex that
     * certifies the ones you did not.
     */
    /**
     * **The Android half was added with the public Play tranche**, and for the reason the
     * `closed beta` entry above already records: a regex that only catches the wording
     * you happened to think of certifies the ones you did not. The site described
     * Android as a closed test in three separate registers — "Join the bingd. Android
     * beta" on a button, "the tester opt-in you join first" under it, and "not on Google
     * Play yet" beside that — and none of those three matches `closed testing`.
     */
    const gate =
      /closed testing|closed beta|invite[- ]only|Invitations are going out|tester opt-in|Android beta|not on Google Play/i;
    const pages = [
      ['index.html'],
      ['i.html'],
      ['u.html'],
      ['title.html'],
      ['lists.html'],
      ['privacy', 'index.html'],
      ['terms', 'index.html'],
      ['support', 'index.html'],
      ['account-deletion', 'index.html'],
    ];
    for (const parts of pages) {
      assert.doesNotMatch(
        read(...parts),
        gate,
        `${parts.join('/')} still describes bingd. as invite-only`,
      );
    }
  });

  /**
   * A page's title is the words in the browser tab and on every link preview, and the
   * brand rules apply there as much as in the body: no em dash, and the name is bingd.
   * The founder saw "bingd. — rank the movies and TV you watch" in a tab on 2026-09-14;
   * Privacy and Terms carried "— Bingd" as well. Every built page is checked, so a new
   * page cannot bring either back.
   */
  it('keeps em dashes and a capitalised Bingd out of every tab and link-preview title', () => {
    const pages = readdirSync(dist, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.html'));
    assert.ok(pages.length >= 9, `only ${pages.length} pages were built`);

    for (const page of pages) {
      const html = readFileSync(join(dist, page), 'utf8');
      const titles = [
        ...html.matchAll(/<title>([^<]*)<\/title>/g),
        ...html.matchAll(/<meta (?:property|name)="(?:og|twitter):title" content="([^"]*)"/g),
      ].map((m) => m[1]);
      assert.ok(titles.length > 0, `${page} has no title`);
      for (const title of titles) {
        assert.doesNotMatch(title, /—|&mdash;|&#8212;/, `${page}: an em dash in "${title}"`);
        assert.doesNotMatch(title, /\bBingd\b/, `${page}: "${title}" spells the name Bingd`);
      }
    }
  });

  /**
   * The front page has to be able to answer "how do I get it", which is what it could
   * not do at all until 2026-09-10: it was a headline, one paragraph claiming a closed
   * test, and a footer. The founder followed TestFlight's developer-website link onto it
   * and correctly reported a dead end.
   *
   * **The shot list moved on 2026-09-11** with the landing page. It used to name
   * `shot-collection.jpg` and `shot-ranking.jpg`, which are the router's two and stay
   * the router's two; the front page ships its own set, generated by `web/shots.mjs`.
   * The assertion is the rule rather than the filenames it was written against: the
   * page carries the mechanic, the payoff and the social layer, and every picture on it
   * is described to somebody who cannot see it.
   */
  it('gives the front page an install row and the product shots', () => {
    const front = read('index.html');
    assert.match(front, /id="primary-install"/, 'no single-platform install button');
    assert.match(front, /id="install-ios"/, 'no desktop iOS choice');
    assert.match(front, /id="install-android"/, 'no desktop Android choice');
    assert.match(front, /src="\/page\.mjs"/, 'nothing wires the buttons up');
    assert.match(front, /id="bingd-config"/, 'the buttons have no distribution to read');

    // 2026-09-13: the hero carries the Movies and TV collections, the ranking section a
    // ranked list and the score it lands on, and the friends section the Feed beside a
    // comment thread. The compare sheet left the page. 2026-09-14: the last section shows
    // the Recommended Movies wall beside the Group Picks sheet, in place of For you and
    // Watchlist. Later the same day the compare sheet came back in place of the ranked
    // list, so the ranking section shows the head-to-head and then the score.
    for (const name of [
      'shot-movies',
      'shot-tv',
      'shot-compare',
      'shot-score',
      'shot-feed',
      'shot-comments',
      'shot-recommended',
      'shot-grouppicks',
    ]) {
      assert.match(front, new RegExp(`/${name}\\.webp`), `the front page lost ${name}`);
      assert.ok(
        existsSync(join(dist, `${name}.webp`)),
        `${name}.webp is referenced and not shipped`,
      );
    }

    // Every picture, including the masthead mark, is either described or explicitly
    // decorative. A thin-but-present alt is the failure worth catching: it passes a
    // linter and tells a screen reader nothing.
    for (const alt of front.matchAll(/<img[^>]*alt="([^"]*)"/g)) {
      assert.ok(
        alt[1].length === 0 || alt[1].length > 20,
        `a product shot has thin alt text: "${alt[1]}"`,
      );
    }

    // Width and height on every one, so the page does not reflow under a thumb as the
    // bytes arrive and move the install button out from under it.
    for (const img of front.matchAll(/<img\b[^>]*>/g)) {
      assert.match(img[0], /\bwidth="\d+"/, `an image has no width: ${img[0].slice(0, 60)}`);
      assert.match(img[0], /\bheight="\d+"/, `an image has no height: ${img[0].slice(0, 60)}`);
    }
  });

  /**
   * The install row is painted three times from one decision.
   *
   * The hero holds the ids and the closing band and the sticky bar mirror them through
   * `data-install`, which `page.mjs` resolves alongside `getElementById`. The failure
   * this pins is the one that would ship silently: a mirror whose name is misspelt is a
   * button that never appears, and an empty closing band looks like a design choice.
   */
  it('mirrors the install row rather than repeating the decision', () => {
    const front = read('index.html');
    const mirrored = [...front.matchAll(/data-install="([a-z-]+)"/g)].map((m) => m[1]);

    assert.ok(mirrored.length > 0, 'the front page has no mirrored install row at all');

    for (const name of new Set(mirrored)) {
      assert.match(
        front,
        new RegExp(`id="${name}"`),
        `data-install="${name}" mirrors a name no element on the page owns`,
      );
    }

    // And the mirror is resolved by the module that paints, not by hope.
    assert.match(read('page.mjs'), /data-install=/, 'page.mjs does not read the mirrors');

    // The three places: hero, closing band, sticky bar. The ranking demo's result held a
    // fourth for one review round (2026-10-28) and gave it back: the hero's buttons sit
    // right beside the demo, so a second pair inside it only made the panel grow.
    assert.equal(
      (front.match(/data-install="primary-install"/g) ?? []).length,
      2,
      'the primary install button is not mirrored into both the closer and the sticky bar',
    );
  });

  /**
   * SEO hygiene, which is four tags and two files and stops there.
   *
   * Not a growth initiative: a title, a description, a canonical, the social card, and a
   * robots/sitemap pair. The last of those fixes a real defect rather than adding a
   * nicety — Cloudflare Pages answers an unmatched path with index.html and a 200, so
   * /robots.txt has been serving HTML to crawlers for as long as the site has existed.
   */
  it('gives the front page the hygiene tags, and the site a robots and a sitemap', () => {
    const front = read('index.html');

    assert.match(front, /<link rel="canonical" href="https:\/\/bingd\.app\/" \/>/);
    assert.match(front, /<title>[^<]{20,}<\/title>/, 'the title is too thin to be a title');
    assert.match(front, /<meta name="description" content="[^"]{80,}"/);
    assert.match(front, /<meta property="og:image" content="[^"]+social-card\.png"/);
    assert.match(front, /<h1>/, 'the front page has no h1');
    assert.equal((front.match(/<h1[ >]/g) ?? []).length, 1, 'more than one h1');

    const robots = read('robots.txt');
    assert.match(robots, /Sitemap: https:\/\/bingd\.app\/sitemap\.xml/);

    /**
     * **Nothing may be disallowed here**, and this is the half of it worth a test.
     *
     * The four routes that name an account are kept out of the index by X-Robots-Tag and
     * a robots meta tag. A Disallow would defeat exactly that: a crawler told not to
     * fetch a URL never reads the noindex on it, so a /u/<handle> already known to
     * Google would stay indexed with nothing able to withdraw it.
     */
    assert.doesNotMatch(robots, /^\s*Disallow:\s*\S/m, 'a Disallow would block the noindex');

    const sitemap = read('sitemap.xml');
    for (const path of ['/', '/privacy', '/terms', '/support', '/account-deletion']) {
      assert.match(sitemap, new RegExp(`<loc>https://bingd\\.app${path}</loc>`));
    }
    // And never a route that names an account.
    for (const path of ['/u/', '/i/', '/title/', '/lists/']) {
      assert.doesNotMatch(sitemap, new RegExp(path.replace(/\//g, '\\/')), `the sitemap offers ${path} to Google`);
    }
  });

  /**
   * The product's words, not a paraphrase of them.
   *
   * ---------------------------------------------------------------------------
   * THE ONE THIS WAS WRITTEN FOR
   * ---------------------------------------------------------------------------
   *
   * The page said *"Too close to call is an answer"* about the control under a
   * comparison. The control is called **Too tough**, and it is called that on purpose:
   * the label moved twice, and the reason it is not "too tough to call" is written out
   * at `RankingSheet.tsx`'s own comment. Skipping a comparison covers two cases, and
   * only one of them is the two films being close. The other is a familiar poster and
   * an unreliable memory, and "too close to call" is the wrong sentence for *I do not
   * remember this one well enough to say*.
   *
   * So a landing page that paraphrased it did not merely use different words. It
   * narrowed a control back to the half the founder had already decided was too narrow,
   * on the one surface a stranger reads first.
   *
   * ---------------------------------------------------------------------------
   * WHAT THIS CHECKS, AND WHAT IT DELIBERATELY DOES NOT
   * ---------------------------------------------------------------------------
   *
   * It checks that the front page's **quoted control labels** still exist in the client,
   * by reading the client. It does not check the prose around them, because prose is
   * what a landing page is for and pinning it would make every copy edit a test edit.
   *
   * The line it draws: if the page puts words in the product's mouth, those words have
   * to be in the product. Everything else is the writer's.
   */
  it('quotes the product rather than paraphrasing it', () => {
    const front = read('index.html');

    /** `src/` is up two from `web/dist`. */
    const client = (file) => readFileSync(join(here, '..', 'src', file), 'utf8');

    const quoted = [
      // The three buckets, which are the first thing the page describes.
      ['I liked it', 'features/collection/score.ts'],
      ['It was fine', 'features/collection/score.ts'],
      // The comparison question, which is the product in one sentence.
      ['Which did you like more', 'features/ranking/RankingSheet.tsx'],
      // And the control that cost this test its existence.
      ['Too tough', 'features/ranking/RankingSheet.tsx'],
    ];

    for (const [phrase, file] of quoted) {
      if (!new RegExp(phrase, 'i').test(front)) continue;
      assert.match(
        client(file),
        new RegExp(phrase, 'i'),
        `the front page quotes "${phrase}", which src/${file} does not say`,
      );
    }

    // The unconditional half of this was deleted on 2026-09-12, in the commit that
    // took the three-step list off the page — which is exactly what its own message
    // said to do. The page no longer names the control at all, so there is nothing to
    // paraphrase; the loop above still catches it if a later edit names it again.
    //
    // The refusal stays, and is the half that was always load-bearing: "too close to
    // call" is the wrong sentence for *I do not remember this one well enough to say*,
    // and it is the phrase a rewrite reaches for.
    assert.doesNotMatch(front, /too\s+close\s+to\s+call/i);
  });

  /**
   * The front page refuses the sentences the product has already disproved.
   *
   * The quote check above verifies a phrase the page *does* use. These are the other
   * direction: claims a rewrite reaches for, which read as ordinary marketing and which
   * the client contradicts. Each was on the page at some point, and the first was
   * shipped twice before a review read the feed hook.
   *
   *   - **"strictly chronological" / "nobody in it you did not follow".** The feed is
   *     `[userId, ...followees]` (`use-feed.ts`), so the reader's own rankings are in
   *     it; a Trending shelf sits above the activity; and `_rank_finalize` moves an
   *     award's `causal_at` so it sits above its cause. Newest first is true. The rest
   *     is not.
   *   - **"all bingd. asks".** Every ranking opens with *How was it?*, which sets the
   *     score's band (`score.ts` `BAND_RANGE`), and a band of one scores its top with
   *     no comparison at all. The comparison is the second question, not the only one.
   *   - **"Taste Match".** The app's label is *Match*, and `PublicProfileScreen.test.tsx`
   *     asserts the longer phrase never renders. A page naming a label the product
   *     refuses is the paraphrase problem again.
   *
   * And the em dash, which is a founder house-style rule for this site's copy and is
   * already enforced on the support page. Scoped to the body, because the `<title>`
   * and the share cards carry one deliberately. The founder note is covered too: its
   * final wording (2026-10-28) signs off "Suraj, founder" with no dash, so the exemption
   * it needed for "— Suraj, founder" is gone.
   */
  it('refuses the claims the product contradicts, and the em dash', () => {
    const front = read('index.html');

    // Found by pattern and asserted, not by indexOf('<body>'). A body tag that gained an
    // attribute would make indexOf return -1, slice(-1) would hand every assertion below
    // the last character of the file, and the test would pass while checking nothing.
    const open = front.match(/<body[^>]*>/);
    assert.ok(open, 'the front page has no <body> for these checks to be scoped to');
    const body = front.slice(open.index);

    // Matched across whitespace rather than a single space: the page source wraps at 90
    // columns, and the first version of this test let the live page's own "strictly
    // chronological" through because a line break sat between the two words.
    for (const [claim, why] of [
      [/strictly\s+chronological/i, 'the feed carries your own rankings and a Trending shelf'],
      [/nobody\s+(?:is\s+)?in\s+it\s+you\s+did\s+not\s+follow/i, 'the feed carries your own rankings'],
      [/all\s+bingd\.?\s+asks/i, 'every ranking asks How was it? first'],
      [/Taste\s+Match/, 'the app calls it Match and refuses the longer label'],
    ]) {
      assert.doesNotMatch(body, claim, `the front page claims something false: ${why}`);
    }

    assert.doesNotMatch(body, /&mdash;|\u2014/, 'an em dash reached the front page copy');
  });

  /**
   * The page makes no claim there is no evidence for.
   *
   * A landing page is where fabricated proof gets added, because it is the one surface
   * where somebody is being persuaded. bingd. has no testimonials, no press, no install
   * count and no star average to state, and a sentence inventing one would read as
   * completely ordinary next to everything else here. So the shapes are refused
   * outright rather than left to a reviewer noticing.
   */
  it('puts no social proof on the front page, because there is none to put', () => {
    const front = read('index.html');
    for (const claim of [
      /\b\d[\d,.]*\s*(?:k|m|thousand|million)?\+?\s*(?:users|members|people|installs|downloads|ratings|reviews)\b/i,
      /join (?:thousands|millions|\d)/i,
      /\b(?:loved|trusted|used) by\b/i,
      /\b\d(?:\.\d)?\s*(?:out of|\/)\s*5\b/i,
      /as (?:seen|featured) (?:in|on)\b/i,
      /\bapp of the (?:day|week|year)\b/i,
    ]) {
      assert.doesNotMatch(front, claim, 'the front page grew social proof nobody can evidence');
    }
  });

  /**
   * The front page reads no account data and no table, so it is handed no key.
   *
   * `page: 'home'` runs `paintInstall` and the ranking demo, whose movies are committed
   * in `demo-movies.mjs`. For one review round (2026-10-28) the demo read today's
   * trending list and the page carried the public pair for it; the demo no longer
   * fetches, so the page is back to carrying no Supabase config at all. A page that needs
   * no credential should not carry one, and the router pages that genuinely resolve
   * context are where those belong.
   *
   *   - The config block holds the page name and the distribution, and nothing else.
   *   - Nothing on the site names the service role or a TMDB API credential.
   *   - The build reads no environment variable but the two public ones and the two
   *     Cloudflare build facts, so a secret added to the deploy environment cannot reach
   *     a page by accident.
   */
  it('gives the front page no Supabase credentials, and the site no privileged one', () => {
    const front = read('index.html');
    assert.doesNotMatch(front, /supabaseAnonKey/);
    assert.doesNotMatch(front, /supabase\.co/);

    const block = /<script type="application\/json" id="bingd-config">(.*?)<\/script>/s.exec(front);
    assert.ok(block, 'the front page has no config block');
    assert.deepEqual(Object.keys(JSON.parse(block[1])).sort(), ['distribution', 'page']);
    assert.equal(JSON.parse(block[1]).page, 'home');

    for (const file of ['index.html', 'page.mjs', 'router.mjs', 'demo.mjs', 'demo-movies.mjs']) {
      const source = read(file);
      assert.doesNotMatch(source, /service[_-]?role/i, `${file} names the service role`);
      assert.doesNotMatch(source, /api\.themoviedb\.org|TMDB_(?:API|TOKEN|KEY)/i, `${file} talks to TMDB's API`);
    }

    // The two public Supabase values, and the two Cloudflare build facts that say which
    // environment the build is for. None of the four is a secret.
    const build = readFileSync(join(here, 'build.mjs'), 'utf8');
    const envs = new Set([...build.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]));
    assert.deepEqual([...envs].sort(), [
      'CF_PAGES',
      'CF_PAGES_BRANCH',
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      'EXPO_PUBLIC_SUPABASE_URL',
    ]);
  });

  /**
   * The two halves of noindex, which must agree.
   *
   * The header covers the JSON files and anything not HTML; the meta tag survives a
   * host that drops custom headers. Both come from one `isPublic`, and this asserts
   * they landed together rather than one of them being edited alone.
   */
  /**
   * Indexing is per route now, not per release mode (2026-09-10).
   *
   * `index.html` used to be in the noindex list, which meant the front page could only
   * become findable on the day Android went public — and it is the install page, the
   * address on the App Store listing, in the privacy policy, in the Terms and in
   * TestFlight's developer-website field.
   *
   * The routes that carry an account go the other way and are noindex *unconditionally*:
   * a `/u/<handle>` in Google publishes a list of members and no privacy setting in the
   * app withdraws it, which is a fact about those routes rather than about whether the
   * apps have shipped.
   */
  it('keeps the account routes out of the index and lets the front page in', () => {
    for (const file of ['i.html', 'u.html', 'title.html', 'lists.html']) {
      assert.match(
        read(file),
        /<meta name="robots" content="noindex, nofollow" \/>/,
        `${file} is missing the robots meta`,
      );
    }
    assert.match(read('terms', 'index.html'), /<meta name="robots"/);

    // The front page carries neither half of the noindex.
    assert.doesNotMatch(read('index.html'), /<meta name="robots"/);
    assert.doesNotMatch(read('_headers'), /^\/\*\n(?:.*\n)*?\s*X-Robots-Tag/m);
  });

  /**
   * Store URLs are null, and the copy must not have got ahead of them.
   *
   * The failure this prevents is subtle and would ship silently: a page that says
   * "download it from the App Store" over a button whose destination is null renders a
   * dead control and reads as a broken product rather than an unlaunched one.
   */
  /**
   * The intent is unchanged and the fact under it moved.
   *
   * This asserted both store URLs were null and that no page named a store. iOS's
   * listing went live on 2026-09-08 and `ios.storeUrl` was set on 2026-09-10, so the
   * flat assertion would now forbid the site from naming a store it really has — which
   * is the same defect in the opposite direction.
   *
   * So it is written as the rule rather than as the state: **a store may be named
   * exactly when its URL is configured.** Android's is still null, so Play must not be
   * named; iOS's is set, so the App Store may be.
   */
  it('names a store only where a store URL exists', () => {
    const pages = ['index.html', 'i.html', 'u.html', 'title.html', 'lists.html'];
    const iosLive = Boolean(distribution.ios?.storeUrl);
    const androidLive = Boolean(distribution.android?.storeUrl);

    for (const file of pages) {
      const html = read(file);
      if (!iosLive) {
        assert.doesNotMatch(html, /apps\.apple\.com/, `${file} names an App Store with no URL`);
      }
      if (!androidLive) {
        assert.doesNotMatch(
          html,
          /play\.google\.com\/store/,
          `${file} names a Play listing with no URL`,
        );
      }
    }

    // And the destination the pages actually carry is the one that was configured.
    for (const [platform, url] of [
      ['App Store', iosLive ? distribution.ios.storeUrl : null],
      ['Play listing', androidLive ? distribution.android.storeUrl : null],
    ]) {
      if (!url) continue;
      assert.match(
        read('index.html'),
        new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        `the front page does not carry the configured ${platform} URL`,
      );
    }

    // Both are live, so the availability line says the same thing about each rather than
    // explaining an Android exception. It is derived from these URLs; this is the
    // sentence a visitor reads under the buttons.
    if (iosLive && androidLive) {
      assert.match(read('index.html'), /Free on the App Store\. Free on Google Play\./);
    }
  });
});

/**
 * The public build, exercised for real — in a sandbox, one launch input at a time.
 *
 * Everything above asserts the beta; nothing there can answer the adversarial
 * question, which is what a `mode: "public"` build would actually publish. An
 * independent review answered it by hand and found a hole: fill in the entity, set
 * both store URLs, flip the mode, and the site would have shipped a Terms whose first
 * paragraph still called itself an unreviewed draft.
 *
 * So this copies the site's sources into a scratch directory, applies the launch
 * commit's edits step by step, and runs the real `build.mjs` there. The working tree
 * is never touched, which is what lets these run beside the beta assertions.
 */
describe('the public build, in a sandbox', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'bingd-public-build-'));
  const sandboxDist = join(sandbox, 'dist');

  const patch = (file, edits) => {
    let source = readFileSync(join(sandbox, file), 'utf8');
    for (const [from, to] of edits) source = source.replace(from, to);
    writeFileSync(join(sandbox, file), source);
  };

  /** Runs the sandbox build; returns what it refused with, or null on success. */
  const build = () => {
    try {
      execFileSync(process.execPath, [join(sandbox, 'build.mjs')], { stdio: 'pipe' });
      return null;
    } catch (error) {
      return String(error.stderr);
    }
  };

  before(() => {
    for (const file of ['build.mjs', 'deep-links.config.json', 'distribution.config.json']) {
      cpSync(join(here, file), join(sandbox, file));
    }
    cpSync(join(here, 'src'), join(sandbox, 'src'), { recursive: true });

    /**
     * The launch commit's first edit: the mode.
     *
     * It used to patch two `"storeUrl": null` lines to invented URLs as well, because
     * the gate refuses `public` while either is null and the sandbox had to get past it.
     * **Both are real in the source now**, so those two replacements would find nothing
     * and write the file back unchanged — a setup step that quietly stopped happening,
     * which is worse than one that was deleted. They are deleted, and the sandbox
     * rehearses the launch against the actual configured listings.
     */
    patch('distribution.config.json', [['"mode": "beta"', '"mode": "public"']]);

    const patched = JSON.parse(readFileSync(join(sandbox, 'distribution.config.json'), 'utf8'));
    assert.equal(patched.mode, 'public', 'the sandbox patch no longer applies');
    assert.ok(patched.ios?.storeUrl && patched.android?.storeUrl);
  });

  after(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  it('refuses while the draft status stands, whatever else is settled', () => {
    const refusal = build();
    assert.ok(refusal, 'the build must refuse public with the legal inputs unresolved');
    assert.match(refusal, /TERMS_STATUS is still "draft"/);
    // And refused before writing anything: a partial dist/ holding public-mode
    // _headers — no noindex — from a failed build is the half-deploy the gate's
    // ordering exists to prevent.
    assert.ok(!existsSync(sandboxDist), 'a refused build must write no output');
  });

  it('still refuses with the entity settled, because settling it is not a legal read', () => {
    /**
     * This step used to patch the placeholder to "Example Operator" first. Since
     * 2026-09-04 the entity is settled in the source, so there is nothing to patch and
     * the patch was removed rather than left as a silent no-op: `patch` does a plain
     * `String.replace`, which finds nothing and writes the file back unchanged, and a
     * test whose setup quietly stopped happening is worse than one that was deleted.
     *
     * The assertion is the one that mattered and is now checked against the real
     * source: **a named operator does not open the gate.** TERMS_STATUS is what does,
     * and it is a record that a lawyer read the document.
     */
    const refusal = build();
    assert.ok(refusal, 'a settled entity alone must not open the gate');
    assert.match(refusal, /TERMS_STATUS is still "draft"/);
    assert.ok(!existsSync(sandboxDist), 'a refused build must write no output');
  });

  it('builds once the Terms is final, and ships no draft language anywhere', () => {
    patch('build.mjs', [["const TERMS_STATUS = 'draft';", "const TERMS_STATUS = 'final';"]]);

    assert.equal(build(), null, 'the full launch commit must build');

    const terms = readFileSync(join(sandboxDist, 'terms', 'index.html'), 'utf8');
    assert.doesNotMatch(terms, /Draft for review/);
    assert.doesNotMatch(terms, /not yet (?:been )?reviewed by a\s+lawyer/);
    assert.doesNotMatch(terms, /FOUNDER TO CONFIRM/);
    assert.match(terms, /Suraj Kandukuri/, 'the settled operator must be the one named');
    // And a launch build must not quietly acquire a company either.
    assert.doesNotMatch(terms, /FourwardStudios[^.<]{0,20}\b(?:LLC|Inc|Ltd|Corp)\b/i);

    // And the launch state around it is the one the flag promises.
    //
    // **The account routes stay noindex through launch, and that is the change of
    // 2026-09-10.** This used to assert a public build sent no `X-Robots-Tag: noindex`
    // at all — so flipping the mode would have made `/u/<handle>` indexable, publishing
    // a list of members that no privacy setting in the app could withdraw. Indexing is
    // per route now: the front page is in, those four are out, and neither depends on
    // the release mode any more.
    const headers = readFileSync(join(sandboxDist, '_headers'), 'utf8');
    for (const path of ['/u/*', '/i/*', '/title/*', '/lists/*']) {
      assert.match(
        headers,
        new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n\\s+X-Robots-Tag: noindex`),
        `a launch build would index ${path}`,
      );
    }
    const front = readFileSync(join(sandboxDist, 'index.html'), 'utf8');
    assert.doesNotMatch(front, /closed testing/);
    assert.doesNotMatch(front, /<meta name="robots"/);
  });
});

/**
 * `_headers` is the only part of this site that is not code and cannot be run, and it
 * is also the part with the most expensive silent failure in it — see the JSON typing
 * test above. These are the rest of its guarantees, pinned so that editing the file
 * has to be deliberate.
 */
describe('_headers', () => {
  /**
   * Read in `before`, after a build of its own, and never at collection time.
   *
   * It used to be `readFileSync` in this describe's body, which node:test runs while it is
   * still *collecting* the file, before any `before` hook has built `dist/`. On a clean
   * checkout (CI, a fresh clone) the read threw ENOENT, the whole suite failed and its five
   * tests were never registered: the run ended `pass 223, fail 0` and exit 1. It passed
   * locally only because an earlier run had left `dist/` behind. IQA round 1, 2026-12-19.
   */
  let headers = '';
  before(() => {
    execFileSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'pipe' });
    headers = readFileSync(join(dist, '_headers'), 'utf8');
  });

  /** The directives under one `_headers` rule, as a map. */
  const rule = (pattern) => {
    const block = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n((?: +.*\\r?\\n?)*)`, 'm');
    const body = block.exec(headers)?.[1] ?? '';
    return Object.fromEntries(
      body
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => {
          const at = line.indexOf(':');
          return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
        }),
    );
  };

  it('refuses to be framed, by both the header browsers read and the one proxies do', () => {
    // A store button rendered under somebody else's chrome sends a person to an
    // install they did not choose, on the one domain an invitation taught them to
    // trust. Nothing on this site is worth a session-riding attack; this is about the
    // page being presented as something it is not.
    const site = rule('/*');
    assert.match(site['Content-Security-Policy'] ?? '', /frame-ancestors 'none'/);
    assert.equal(site['X-Frame-Options'], 'DENY');
  });

  it('pins the base URI and form action, which are the two the pages never set', () => {
    const site = rule('/*');
    assert.match(site['Content-Security-Policy'], /base-uri 'none'/);
    assert.match(site['Content-Security-Policy'], /form-action 'none'/);
  });

  it('states HSTS rather than depending on .app being preloaded', () => {
    const site = rule('/*');
    assert.match(site['Strict-Transport-Security'] ?? '', /max-age=\d{7,}/);
  });

  it('adds no directive that can stop the page painting its buttons', () => {
    /**
     * The guard on this file, and the reason the policy is three directives rather
     * than nine.
     *
     * `script-src`, `style-src` and `default-src` are the ones that fail *quietly*: the
     * page still renders, `page.mjs` is simply never executed, and what a visitor sees
     * is a card with no install button — which is exactly what the site shows when no
     * destination is configured, its honest state today. Nothing in this repository can
     * tell those two apart, because there is no browser here to run the policy.
     *
     * So a loading directive may not be added from a test run. It may be added with a
     * real browser pointed at a real deploy, and this assertion changed in the same
     * commit that proves it.
     */
    const policy = rule('/*')['Content-Security-Policy'] ?? '';
    for (const directive of ['default-src', 'script-src', 'style-src', 'font-src', 'connect-src', 'img-src']) {
      assert.doesNotMatch(
        policy,
        new RegExp(`(^|;)\\s*${directive}\\b`),
        `${directive} governs whether something loads and cannot be verified without a browser`,
      );
    }
  });

  it('keeps noindex on the routes that name an account, and off the front page', () => {
    // A /u/<handle> route that Google indexed would publish a list of Bingd's members,
    // which no privacy setting in the app could then take back — so these four are
    // noindex unconditionally, at every release mode.
    for (const path of ['/u/*', '/i/*', '/title/*', '/lists/*']) {
      assert.equal(rule(path)['X-Robots-Tag'], 'noindex, nofollow', `${path} is indexable`);
    }

    // The blanket /* rule went on 2026-09-10 because it also caught `/`, which is the
    // install page and the address published on the store listing. Nothing may put it
    // back: a header here would silently re-hide the front page.
    assert.equal(rule('/*')['X-Robots-Tag'], undefined);
    assert.equal(rule('/*')['X-Content-Type-Options'], 'nosniff');
  });
});

// ---------------------------------------------------------------------------
// The page, painted
//
// `page.mjs` was for a long time "the part no test observes": everything with a
// decision in it lives in `router.mjs`, and what was left was DOM writing. That was a
// fair trade while the router pages were a name and a button.
//
// It stopped being fair with the public title preview. The question this tranche has to
// answer is not "does `titlePreview` return the right object" — that is settled above —
// it is **what ends up on the page a stranger reads**, and the one honest way to ask it
// is to run the real module against the real built HTML and read the result back.
//
// jsdom rather than a browser: it is already a dependency, and the assertions here are
// about text content and href values, none of which needs layout.
// ---------------------------------------------------------------------------

/**
 * Runs the shipped `page.mjs` against a shipped page, with one row of catalogue data.
 *
 * The config block is rewritten to carry a Supabase URL, because a local
 * `npm run build:web` has none and the fetch would be skipped — which would make every
 * assertion below pass against a page that painted nothing.
 */
let paintRun = 0;

async function paint({ file, url, userAgent, row = null }) {
  const source = readFileSync(join(dist, file), 'utf8');
  const block = /<script type="application\/json" id="bingd-config">(.*?)<\/script>/s;
  const config = {
    ...JSON.parse(block.exec(source)[1]),
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'anon-key-is-public-by-construction',
  };
  const rewritten =
    '<script type="application/json" id="bingd-config">' +
    JSON.stringify(config) +
    '</script>';
  const html = source.replace(block, () => rewritten);

  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(html, { url });
  const requested = [];

  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    fetch: globalThis.fetch,
  };
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent, maxTouchPoints: 0 },
    configurable: true,
    writable: true,
  });
  globalThis.fetch = async (target) => {
    requested.push(String(target));
    return { ok: true, json: async () => (row ? [row] : []) };
  };

  try {
    // Cache-busted, because the module paints on import and each case needs its own run.
    // A counter rather than anything derived from the case, because two cases that
    // happened to describe themselves the same way would share a module instance and the
    // second one would assert against a page nothing had painted.
    await import('./src/page.mjs?case=' + ++paintRun);
    // One turn for the fetch promise chain that paints the context.
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    globalThis.document = saved.document;
    globalThis.location = saved.location;
    globalThis.fetch = saved.fetch;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  }

  const text = (id) => dom.window.document.getElementById(id)?.textContent?.trim() ?? null;
  const el = (id) => dom.window.document.getElementById(id);
  return { window: dom.window, document: dom.window.document, text, el, requested };
}

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const PLAY = 'https://play.google.com/store/apps/details?id=app.bingd';
const APP_STORE = 'https://apps.apple.com/app/id6803954532';

describe('the title page, painted', () => {
  const ID = '11111111-2222-3333-4444-555555555555';
  const AT = `https://bingd.app/title/${ID}`;

  /**
   * One row, carrying everything the preview may show and everything it may not.
   *
   * The private fields are here deliberately. `titlePreview` is tested against a
   * poisoned row above; this asserts the same thing one layer out, where it is a
   * property of the bytes a person's browser actually renders rather than of an object.
   */
  const AMADEUS = {
    kind: 'movie',
    title: 'Amadeus',
    release_date: '1984-09-19',
    runtime_minutes: 160,
    genres: ['Drama', 'History', 'Music'],
    overview: 'Antonio Salieri believes that Mozart is the voice of God.',
    poster_path: '/amadeus.jpg',
    score: 9.4,
    predicted_score: 8.1,
    note: 'my private review',
    watched_on: '2026-04-02',
    recommended_by: 'fourward',
  };

  it('shows the film, and both calls to action', async () => {
    const page = await paint({ file: 'title.html', url: AT, userAgent: ANDROID_UA, row: AMADEUS });

    assert.equal(page.text('context-name'), 'Amadeus');
    assert.equal(page.text('context-detail'), 'Film · 1984 · 2h 40m');
    assert.equal(page.text('title-genres'), 'Drama, History, Music');
    assert.equal(page.text('title-synopsis'), AMADEUS.overview);
    assert.equal(page.el('title-preview').hidden, false);
    assert.match(page.text('title-preview'), /not endorsed or certified by TMDB/);

    // The poster is asked for from TMDB's CDN and stays hidden until it decodes, which
    // in jsdom it never does — so the assertion is the src, not the visibility.
    assert.equal(page.el('context-art').src, 'https://image.tmdb.org/t/p/w342/amadeus.jpg');

    // Open in bingd., carrying the id through the custom scheme.
    assert.equal(page.el('open-app').href, `bingd://title/${ID}`);
    assert.equal(page.el('open-app').textContent, 'Open in bingd.');
    assert.equal(page.el('open-app').hidden, false);

    // Get bingd, which on Android is the public Play listing and nothing else.
    const install = page.el('primary-install');
    assert.equal(install.href, PLAY);
    assert.equal(install.textContent, 'Get bingd on Google Play');
    assert.equal(install.hidden, false);

    // The generic line is replaced rather than left above the real one.
    assert.equal(page.el('generic-subject').hidden, true);
  });

  it('sends an iPhone to the App Store from the same page', async () => {
    const page = await paint({ file: 'title.html', url: AT, userAgent: IPHONE_UA, row: AMADEUS });
    assert.equal(page.el('primary-install').href, APP_STORE);
    assert.equal(page.el('primary-install').textContent, 'Get bingd on the App Store');
  });

  it('offers both stores to a desktop browser and chooses neither', async () => {
    const page = await paint({ file: 'title.html', url: AT, userAgent: DESKTOP_UA, row: AMADEUS });
    assert.equal(page.el('primary-install').hidden, true);
    assert.equal(page.el('install-ios').href, APP_STORE);
    assert.equal(page.el('install-android').href, PLAY);
    // And the preview is the same one, because a desktop reader is a reader.
    assert.equal(page.el('title-preview').hidden, false);
  });

  /**
   * The two store buttons were one grid item: their wrapper took the row, so the gap
   * between rows never reached them and they rendered flush, as one two-line control.
   * jsdom does no layout, so this reads the cascade: the wrapper must draw no box of its
   * own (each button becomes a grid item) and the grid must keep a real gap.
   */
  it('separates the two desktop store buttons with the shared gap', async () => {
    const page = await paint({ file: 'title.html', url: AT, userAgent: DESKTOP_UA, row: AMADEUS });
    const style = (el) => page.window.getComputedStyle(el);
    const choices = page.el('desktop-choices');
    const actions = choices.parentElement;

    assert.equal(choices.hidden, false);
    assert.equal(style(choices).display, 'contents');
    assert.equal(style(actions).display, 'grid');
    assert.equal(style(actions).rowGap || style(actions).gap, '0.625rem');

    // Three separate controls, in order, the outlined one last.
    const shown = [...actions.querySelectorAll('a.button')].filter(
      (a) => !a.hidden && !a.closest('[hidden]'),
    );
    assert.deepEqual(
      shown.map((a) => a.id),
      ['install-ios', 'install-android', 'open-app'],
    );
    assert.deepEqual(
      shown.map((a) => a.classList.contains('secondary')),
      [false, false, true],
    );
  });

  it('shows a phone its own store and never the desktop pair', async () => {
    for (const [userAgent, href] of [
      [IPHONE_UA, APP_STORE],
      [ANDROID_UA, PLAY],
    ]) {
      const page = await paint({ file: 'title.html', url: AT, userAgent, row: AMADEUS });
      assert.equal(page.el('desktop-choices').hidden, true);
      assert.equal(page.window.getComputedStyle(page.el('desktop-choices')).display, 'none');
      assert.equal(page.el('primary-install').hidden, false);
      assert.equal(page.el('primary-install').href, href);
      assert.equal(page.el('open-app').hidden, false);
    }
  });

  it('names a season by its show, its number and its episode count', async () => {
    const page = await paint({
      file: 'title.html',
      url: AT,
      userAgent: ANDROID_UA,
      row: {
        kind: 'season',
        title: 'Season 1',
        season_number: 1,
        episode_count: 9,
        release_date: '2023-01-15',
        genres: [],
        overview: 'Twenty years after a fungal outbreak.',
        parent: { title: 'The Last of Us', genres: ['Drama', 'Sci-Fi & Fantasy'] },
      },
    });
    assert.equal(page.text('context-name'), 'The Last of Us, S1');
    assert.equal(page.text('context-detail'), 'Season 1 · 2023 · 9 episodes');
    assert.equal(page.text('title-genres'), 'Drama, Sci-Fi & Fantasy');
  });

  /**
   * **The disclosure test, at the layer a person reads.**
   *
   * Not a check of named elements — a leak that mattered would be a field somebody
   * added to a slot nobody thought to assert on. So the whole rendered document is read,
   * markup and text, and every private value from the row must be absent from all of it.
   */
  it('renders nothing from the row that a signed-out stranger may not see', async () => {
    const page = await paint({ file: 'title.html', url: AT, userAgent: ANDROID_UA, row: AMADEUS });
    const rendered = page.document.documentElement.outerHTML;

    for (const secret of ['9.4', '8.1', 'my private review', '2026-04-02', 'fourward']) {
      assert.ok(!rendered.includes(secret), `the rendered page leaked ${secret}`);
    }

    // And it asked for one thing, from one table, with the id it was given.
    assert.deepEqual(page.requested, [
      'https://example.supabase.co/rest/v1/media_items?id=eq.' +
        ID +
        '&select=kind,title,release_date,season_number,poster_path,overview,runtime_minutes,' +
        'genres,episode_count,parent:parent_id(title,genres)&limit=1',
    ]);
  });

  it('keeps the page useful when the title does not resolve', async () => {
    // Offline, a deleted row, or a catalogue id nobody has. The preview is an
    // improvement on this page, never a precondition for it.
    const page = await paint({ file: 'title.html', url: AT, userAgent: ANDROID_UA, row: null });

    assert.equal(page.el('title-preview').hidden, true);
    assert.equal(page.el('generic-subject').hidden, false);
    assert.equal(page.text('generic-subject'), 'A film or series on bingd.');
    assert.equal(page.el('primary-install').href, PLAY);
    assert.equal(page.el('open-app').href, `bingd://title/${ID}`);
  });
});

describe('the invitation page, painted', () => {
  const TOKEN_ = 'a3f19c2b4d5e6f708192a3b4c5d6e7f8';

  it('keeps the token and sends an uninstalled Android visitor to the public listing', async () => {
    const page = await paint({
      file: 'i.html',
      url: `https://bingd.app/i/${TOKEN_}`,
      userAgent: ANDROID_UA,
    });

    // The token survives into the one link that can hand it to an installed app.
    assert.equal(page.el('open-app').href, `bingd://i/${TOKEN_}`);
    assert.equal(page.el('open-app').textContent, 'I already have bingd.');

    // And the install CTA is the public listing, not a tester opt-in.
    const install = page.el('primary-install');
    assert.equal(install.href, PLAY);
    assert.ok(!install.href.includes('/apps/testing/'));
    assert.equal(install.textContent, 'Get bingd on Google Play');

    // The honest return instruction stays, because deferred attribution is still not
    // implemented and a store install still does not carry the invitation across.
    const prose = page.document.body.textContent.replace(/\s+/g, ' ');
    assert.ok(prose.includes('come back to this page'), 'the store round trip is not explained');

    // One call, and it is the open metric — the only analytics this site has.
    assert.equal(page.requested.length, 1);
    assert.match(page.requested[0], /\/rest\/v1\/rpc\/record_invite_open$/);
  });

  it('still offers the install when the token was truncated in a message', async () => {
    const page = await paint({
      file: 'i.html',
      url: 'https://bingd.app/i/a3f19c2b4d5e6f70',
      userAgent: ANDROID_UA,
    });
    assert.equal(page.el('invite-broken').hidden, false);
    assert.equal(page.el('invite-intro').hidden, true);
    assert.equal(page.el('primary-install').href, PLAY);
    assert.deepEqual(page.requested, [], 'a token that cannot be real must not be reported');
  });
});

describe('the front page, painted', () => {
  it('paints one decision into the hero, the closing band and the sticky bar', async () => {
    const page = await paint({
      file: 'index.html',
      url: 'https://bingd.app/',
      userAgent: ANDROID_UA,
    });

    const buttons = [
      page.el('primary-install'),
      ...page.document.querySelectorAll('[data-install="primary-install"]'),
    ];
    assert.ok(buttons.length >= 3, `only ${buttons.length} install buttons were painted`);
    for (const button of buttons) {
      assert.equal(button.href, PLAY);
      assert.equal(button.textContent, 'Get bingd on Google Play');
      assert.equal(button.hidden, false);
    }

    // The front page reads no account and no table: the demo's movies are committed, so
    // loading it makes no request at all.
    assert.deepEqual(page.requested, []);
  });
});

// ---------------------------------------------------------------------------
// The ranking demo
//
// `demo.mjs` holds every decision and is tested here the way `router.mjs` is above. The
// painted half runs the shipped `page.mjs` against the built front page and clicks
// through it, because what matters is the page a stranger uses.
// ---------------------------------------------------------------------------

const movie = (n) => ({ id: `m${n}`, title: `Movie ${n}`, year: 2000 + n, poster: null });
const POOL = Array.from({ length: 8 }, (_, i) => movie(i + 1));
const entry = (n, extra = {}) => ({
  tmdbId: n,
  title: `Film ${n}`,
  year: 2000 + n,
  posterPath: `/poster${n}.jpg`,
  ...extra,
});

describe('the demo movie list', () => {
  /**
   * The committed list is the contract the monthly "most ranked" list will be written
   * to, so its shape is pinned here: five named fields per movie and nothing else.
   */
  it('is in the shape a generated list will be written to', () => {
    assert.deepEqual(Object.keys(DEMO_LIST).sort(), ['asOf', 'movies', 'source']);
    assert.match(DEMO_LIST.asOf, /^\d{4}-\d{2}-\d{2}$/);
    for (const m of DEMO_LIST.movies) {
      assert.deepEqual(Object.keys(m).sort(), ['family', 'posterPath', 'tmdbId', 'title', 'year'].sort(), m.title);
      assert.ok(DEMO_FAMILIES.includes(m.family), `${m.title} has no known genre family`);
    }
  });

  it('is distinct, recognisable movies, every one with a poster on TMDB\'s CDN', () => {
    assert.equal(DEMO_MOVIES.length, DEMO_LIST.movies.length, 'the committed list lost an entry to validation');
    assert.equal(new Set(DEMO_MOVIES.map((m) => m.id)).size, DEMO_MOVIES.length);
    assert.equal(new Set(DEMO_MOVIES.map((m) => m.title)).size, DEMO_MOVIES.length);
    for (const m of DEMO_MOVIES) {
      assert.match(m.poster ?? '', /^https:\/\/image\.tmdb\.org\/t\/p\/w342\/[A-Za-z0-9]+\.jpg$/, m.title);
      assert.ok(Number.isInteger(m.year), m.title);
    }
    assert.ok(Object.isFrozen(DEMO_MOVIES) && Object.isFrozen(DEMO_MOVIES[0]));
  });

  /**
   * The founder's familiarity rules (2026-10-28): the question is whether an everyday
   * movie fan has seen both films, so the list leans recent and wide.
   */
  it('keeps to the familiarity rules: size, recency, classics and genre spread', () => {
    const years = DEMO_MOVIES.map((m) => m.year);
    assert.ok(DEMO_MOVIES.length >= 12 && DEMO_MOVIES.length <= 16, `${DEMO_MOVIES.length} movies`);

    const modern = years.filter((y) => y >= 2000).length;
    assert.ok(modern / years.length >= 0.8, `only ${modern} of ${years.length} are from 2000 or later`);
    assert.ok(years.filter((y) => y < 2000).length <= 2, 'more than two pre-2000 classics');
    assert.ok(years.filter((y) => y >= 2018).length >= 4, 'too few from the last five to eight years');

    const families = new Set(DEMO_MOVIES.map((m) => m.family));
    for (const family of ['action', 'comedy', 'drama', 'thriller', 'scifi', 'animation', 'romance']) {
      assert.ok(families.has(family), `no ${family} movie`);
    }
    // No genre family crowds out the rest.
    for (const family of families) {
      assert.ok(DEMO_MOVIES.filter((m) => m.family === family).length <= 3, `too many ${family} movies`);
    }

    assert.ok(!DEMO_MOVIES.some((m) => /jurassic/i.test(m.title)), 'Jurassic Park is back in the pool');
  });

  it('never puts two films of one genre family next to each other in the list', () => {
    const list = DEMO_MOVIES;
    for (let i = 0; i < list.length; i++) {
      const next = list[(i + 1) % list.length];
      assert.notEqual(list[i].family, next.family, `${list[i].title} and ${next.title}`);
    }
  });

  it('names its fields, so nothing extra rides along', () => {
    const list = {
      movies: [
        entry(2, { title: '  Two\n Words ', score: 9.4, family: 'comedy' }),
        entry(1, { year: null, posterPath: null, family: 'documentary' }),
      ],
    };
    assert.deepEqual(demoMovies(list), [
      { id: 'tmdb-2', title: 'Two Words', year: 2002, poster: 'https://image.tmdb.org/t/p/w342/poster2.jpg', family: 'comedy' },
      { id: 'tmdb-1', title: 'Film 1', year: null, poster: null, family: null },
    ]);
  });

  it('drops a bad id, a repeated id and a blank or overlong title', () => {
    const list = {
      movies: [
        entry(1),
        entry(1, { title: 'Again' }),
        entry(0),
        entry(-3),
        entry(2.5),
        { ...entry(3), tmdbId: '3' },
        entry(4, { title: '   ' }),
        entry(5, { title: 'x'.repeat(201) }),
        entry(6, { title: 42 }),
      ],
    };
    assert.deepEqual(demoMovies(list).map((m) => m.id), ['tmdb-1']);
  });

  it('never lets a poster leave TMDB\'s CDN', () => {
    for (const posterPath of [
      'javascript:alert(1)',
      'https://evil.example/x.jpg',
      '//evil.example/x.jpg',
      '/../../x.jpg',
      '/x.jpg" onerror="alert(1)',
      '/x.svg',
      42,
    ]) {
      const [only] = demoMovies({ movies: [entry(1, { posterPath })] });
      assert.equal(only.poster, null, String(posterPath));
    }
  });

  it('reads garbage as nothing', () => {
    for (const list of [null, undefined, 'x', [], {}, { movies: 'x' }, { movies: [null, 'x', 7, {}] }]) {
      assert.deepEqual(demoMovies(list), [], JSON.stringify(list));
    }
  });
});

describe('the demo ranking', () => {
  /** Plays a script of picks: 'new' prefers the candidate, 'old' the pivot, 'swap' swaps. */
  const play = (script, movies = POOL, attempt = 0) => {
    let state = startDemo(movies, attempt);
    for (const step of script) {
      if (step === 'swap') {
        state = swap(state);
        continue;
      }
      const pair = currentPair(state);
      const pivot = pair.left.id === state.candidate.id ? pair.right : pair.left;
      state = choose(state, step === 'new' ? state.candidate.id : pivot.id);
    }
    return state;
  };

  it('is three picks and a result of four', () => {
    assert.equal(DEMO_CHOICES, 3);
    assert.equal(DEMO_RESULT_SIZE, 4);
  });

  it('opens on the first two movies of the attempt', () => {
    const state = startDemo(POOL);
    assert.deepEqual(currentPair(state), { left: POOL[0], right: POOL[1] });
    assert.equal(state.selections, 0);
  });

  it('reaches the result on the third pick, and not before', () => {
    let state = startDemo(POOL);
    for (let i = 1; i <= DEMO_CHOICES; i++) {
      assert.equal(state.done, false, `done after ${i - 1}`);
      state = choose(state, currentPair(state).left.id);
      assert.equal(state.selections, i);
    }
    assert.equal(state.done, true);
    assert.equal(currentPair(state), null);
    // A finished demo ignores anything further.
    assert.equal(choose(state, POOL[0].id), state);
  });

  /**
   * One script, worked by hand, so the order is a fact rather than whatever the code
   * happened to produce. Each newcomer is shown against the middle of the order so far
   * and lands directly beside it:
   *
   *   1. M2 over M1                → M2, M1
   *   2. M1 (the middle) over M3   → M2, M1, M3
   *   3. M4 over M1 (the middle)   → M2, M4, M1, M3
   */
  it('produces the same order for the same picks, every time', () => {
    for (let run = 0; run < 3; run++) {
      const result = demoResult(play(['new', 'old', 'new']));
      assert.deepEqual(result.map((r) => r.id), ['m2', 'm4', 'm1', 'm3']);
      assert.deepEqual(result.map((r) => r.position), [1, 2, 3, 4]);
    }
  });

  it('ranks four distinct movies whatever the three picks were', () => {
    for (const a of ['new', 'old']) {
      for (const b of ['new', 'old']) {
        for (const c of ['new', 'old']) {
          const ids = demoResult(play([a, b, c])).map((r) => r.id);
          assert.equal(ids.length, DEMO_RESULT_SIZE, `${a} ${b} ${c}`);
          assert.equal(new Set(ids).size, DEMO_RESULT_SIZE, `${a} ${b} ${c}`);
        }
      }
    }
  });

  it('gives positions and never a score', () => {
    for (const row of demoResult(play(['new', 'new', 'new']))) {
      assert.deepEqual(Object.keys(row).sort(), ['id', 'position', 'poster', 'title', 'year']);
    }
  });

  /**
   * The property the result exists to keep: nothing in it contradicts a pick the visitor
   * made. Two hundred scripted visits, with swaps, over the committed list.
   */
  it('never contradicts a pick, and always ranks four, across many visits', () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

    for (let visit = 0; visit < 200; visit++) {
      let state = startDemo(DEMO_MOVIES, visit);
      const picks = [];
      while (!state.done) {
        if (next() < 0.3 && canSwap(state)) {
          state = swap(state);
          continue;
        }
        const pair = currentPair(state);
        const [winner, loser] = next() < 0.5 ? [pair.left, pair.right] : [pair.right, pair.left];
        picks.push([winner.id, loser.id]);
        state = choose(state, winner.id);
      }
      assert.equal(state.selections, DEMO_CHOICES);
      const order = demoResult(state).map((r) => r.id);
      assert.equal(order.length, DEMO_RESULT_SIZE, `visit ${visit}`);
      for (const [winner, loser] of picks) {
        assert.ok(order.indexOf(winner) < order.indexOf(loser), `visit ${visit}: ${winner} over ${loser}`);
      }
    }
  });

  it('swaps without counting a pick', () => {
    let state = startDemo(POOL);
    state = swap(state);
    assert.equal(state.selections, 0);
    // Neither opening movie had been chosen, so both were replaced.
    assert.deepEqual(currentPair(state), { left: POOL[2], right: POOL[3] });

    state = choose(state, POOL[3].id);
    state = swap(state);
    assert.equal(state.selections, 1);
    // A movie the visitor already placed stays placed; only the newcomer is replaced.
    assert.deepEqual(state.ranked.map((m) => m.id), ['m4', 'm3']);
    assert.equal(state.candidate.id, 'm6');
  });

  /**
   * The reserve. A swap may only spend a movie the remaining picks will not need, so
   * swapping at every chance still ends in four. Over eight movies that is two swaps at
   * the start and none after.
   */
  it('never lets swaps starve the result', () => {
    let state = startDemo(POOL);
    let swaps = 0;
    while (!state.done) {
      if (canSwap(state)) {
        state = swap(state);
        swaps += 1;
        continue;
      }
      state = choose(state, currentPair(state).left.id);
    }
    assert.equal(swaps, 2);
    assert.equal(demoResult(state).length, DEMO_RESULT_SIZE);

    // Exactly enough movies for one result leaves nothing to swap in.
    const tight = startDemo(POOL.slice(0, DEMO_RESULT_SIZE));
    assert.equal(canSwap(tight), false);
    assert.equal(swap(tight), tight);
  });

  it('still takes three real picks after any number of swaps', () => {
    const state = play(['swap', 'new', 'swap', 'old', 'swap', 'new'], DEMO_MOVIES);
    assert.equal(state.done, true);
    assert.equal(state.selections, DEMO_CHOICES);
    assert.equal(demoResult(state).length, DEMO_RESULT_SIZE);
  });

  it('ends early rather than stall when the movies run out', () => {
    // M2 over M1; M3 over M1, the middle, lands just above it. Nothing left to draw.
    const state = play(['new', 'new'], POOL.slice(0, 3));
    assert.equal(state.done, true);
    assert.equal(state.selections, 2);
    assert.deepEqual(demoResult(state).map((r) => r.id), ['m2', 'm3', 'm1']);
  });

  it('ignores a pick for a movie that is not on screen', () => {
    const state = startDemo(POOL);
    assert.equal(choose(state, 'm7'), state);
    assert.equal(choose(state, undefined), state);
  });

  it('opens Try again on movies the last round did not use, deterministically', () => {
    const first = startDemo(DEMO_MOVIES, 0);
    const second = startDemo(DEMO_MOVIES, 1);
    assert.deepEqual(currentPair(second), { left: DEMO_MOVIES[4], right: DEMO_MOVIES[5] });
    assert.notDeepEqual(currentPair(first), currentPair(second));
    assert.deepEqual(currentPair(startDemo(DEMO_MOVIES, 1)), currentPair(second));
  });
});

describe('the demo\'s pair selection', () => {
  const film = (id, family) => ({ id, title: id, year: 2020, poster: null, family });
  const pairFamilies = (state) => {
    const pair = currentPair(state);
    return [pair.left.family, pair.right.family];
  };

  it('opens on films from different genre families when the list allows', () => {
    // The first two are both superhero films; the opener skips to the comedy.
    const pool = [film('a1', 'action'), film('a2', 'action'), film('c1', 'comedy'), film('d1', 'drama'), film('r1', 'romance')];
    const state = startDemo(pool);
    assert.deepEqual(currentPair(state), { left: pool[0], right: pool[2] });
    // The skipped film is not lost: it is still waiting, first in line.
    assert.deepEqual(state.remaining.map((m) => m.id), ['a2', 'd1', 'r1']);
  });

  it('draws each next newcomer from a different family than the film it faces', () => {
    const pool = [
      film('c1', 'comedy'),
      film('a1', 'action'),
      film('a2', 'action'),
      film('c2', 'comedy'),
      film('a3', 'action'),
      film('d1', 'drama'),
    ];
    let state = startDemo(pool);
    while (!state.done) {
      const [left, right] = pairFamilies(state);
      assert.notEqual(left, right, `${currentPair(state).left.id} v ${currentPair(state).right.id}`);
      state = choose(state, currentPair(state).left.id);
    }
    assert.equal(demoResult(state).length, DEMO_RESULT_SIZE);
  });

  it('falls back to the next film in line when every one left shares the family', () => {
    const pool = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => film(id, 'action'));
    const state = startDemo(pool);
    assert.deepEqual(currentPair(state), { left: pool[0], right: pool[1] });
  });

  it('swaps in a film from a different family too', () => {
    const pool = [film('c1', 'comedy'), film('a1', 'action'), film('c2', 'comedy'), film('d1', 'drama'), film('a2', 'action'), film('r1', 'romance')];
    let state = choose(startDemo(pool), 'c1'); // c1 over a1 → c1, a1; the pivot is a1
    state = swap(state);
    assert.notEqual(state.candidate.family, state.ranked[1].family);
    assert.equal(state.selections, 1);
  });

  it('pairs different families on every attempt over the committed list', () => {
    for (let attempt = 0; attempt < DEMO_MOVIES.length; attempt++) {
      let state = startDemo(DEMO_MOVIES, attempt);
      while (!state.done) {
        const [left, right] = pairFamilies(state);
        assert.notEqual(left, right, `attempt ${attempt}, pick ${state.selections + 1}`);
        state = choose(state, currentPair(state).right.id);
      }
    }
  });

  it('chooses the same pairs for the same picks', () => {
    const run = () => {
      const seen = [];
      let state = startDemo(DEMO_MOVIES, 2);
      for (const side of ['left', 'right', 'left']) {
        const pair = currentPair(state);
        seen.push(`${pair.left.id}|${pair.right.id}`);
        state = choose(state, pair[side].id);
      }
      return seen;
    };
    assert.deepEqual(run(), run());
  });
});

/**
 * The front page, kept live for the whole case.
 *
 * `paint` restores the globals the moment the module has run, which is right for pages
 * that paint once. The demo paints on every click, so this hands the case a `restore`
 * and the case calls it when it is done.
 *
 * `list` swaps in a different `demo-movies.mjs`: the shipped modules are copied to a
 * sandbox with that one file replaced, so a case can play a hostile list through the
 * real page without the real list ever being edited.
 */
async function paintHome({ userAgent = ANDROID_UA, reduceMotion = false, list = null } = {}) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');

  let pageModule = './src/page.mjs';
  if (list) {
    const sandbox = mkdtempSync(join(tmpdir(), 'bingd-demo-list-'));
    demoSandboxes.push(sandbox);
    for (const file of ['page.mjs', 'router.mjs', 'demo.mjs']) {
      cpSync(join(here, 'src', file), join(sandbox, file));
    }
    writeFileSync(join(sandbox, 'demo-movies.mjs'), `export const DEMO_LIST = ${JSON.stringify(list)};\n`);
    pageModule = pathToFileURL(join(sandbox, 'page.mjs')).href;
  }

  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(html, { url: 'https://bingd.app/' });
  const requested = [];
  const scrolled = [];
  dom.window.HTMLElement.prototype.scrollIntoView = function (options) {
    scrolled.push(options);
  };

  const saved = {
    document: globalThis.document,
    location: globalThis.location,
    fetch: globalThis.fetch,
    matchMedia: globalThis.matchMedia,
    addEventListener: globalThis.addEventListener,
  };
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent, maxTouchPoints: 0 },
    configurable: true,
    writable: true,
  });
  globalThis.matchMedia = (query) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && reduceMotion,
  });
  // The demo must not fetch anything; a request is recorded and refused.
  globalThis.fetch = async (target, init = {}) => {
    requested.push({ url: String(target), method: init.method ?? 'GET' });
    throw new Error('the front page made a request');
  };

  await import(`${pageModule}?case=${++paintRun}`);

  const restore = () => {
    globalThis.document = saved.document;
    globalThis.location = saved.location;
    globalThis.fetch = saved.fetch;
    if (saved.matchMedia) globalThis.matchMedia = saved.matchMedia;
    else delete globalThis.matchMedia;
    if (saved.addEventListener) globalThis.addEventListener = saved.addEventListener;
    else delete globalThis.addEventListener;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  };

  const doc = dom.window.document;
  const el = (id) => doc.getElementById(id);
  const name = (side) => el(`demo-${side}`).querySelector('.demo-name').textContent;
  return { window: dom.window, document: doc, el, name, requested, scrolled, restore };
}

const demoSandboxes = [];
after(() => {
  for (const dir of demoSandboxes) rmSync(dir, { recursive: true, force: true });
});

/**
 * Which Supabase project each build may ship.
 *
 * Run as real builds in a sandbox, with the environment Cloudflare Pages would set,
 * because the invariant is about the bytes a deploy produces: production bingd.app must
 * never be handed staging, a preview or local build must never be handed production, and
 * a non-public key must never reach a page at all. Every mismatch fails *safe*: the build
 * succeeds and ships no Supabase config, so every page falls back.
 *
 * The keys below are unsigned stand-ins with the claims a Supabase key carries. The
 * build reads the claims and never verifies a signature, so nothing real is needed.
 */
describe('the Supabase environment a build may ship', () => {
  const PROD = 'abheeqyjzekiowkztfxv';
  const STAGING = 'fjxhcbowoxuzulwirzyr';
  const url = (ref) => `https://${ref}.supabase.co`;
  const jwt = (claims) =>
    ['{"alg":"HS256"}', JSON.stringify({ iss: 'supabase', ...claims })]
      .map((part) => Buffer.from(part).toString('base64url'))
      .join('.') + '.unsigned';
  const anon = (ref) => jwt({ ref, role: 'anon' });

  const PRODUCTION = { CF_PAGES: '1', CF_PAGES_BRANCH: 'main' };
  const PREVIEW = { CF_PAGES: '1', CF_PAGES_BRANCH: 'feature/web-ranking-demo' };
  const LOCAL = {};

  const sandboxes = [];
  after(() => {
    for (const dir of sandboxes) rmSync(dir, { recursive: true, force: true });
  });

  /** Builds in a fresh sandbox and returns every page's config and the build's output. */
  const buildWith = (target, supabase) => {
    const sandbox = mkdtempSync(join(tmpdir(), 'bingd-env-build-'));
    sandboxes.push(sandbox);
    for (const file of ['build.mjs', 'deep-links.config.json', 'distribution.config.json']) {
      cpSync(join(here, file), join(sandbox, file));
    }
    cpSync(join(here, 'src'), join(sandbox, 'src'), { recursive: true });

    const env = { ...process.env, ...target };
    for (const name of ['CF_PAGES', 'CF_PAGES_BRANCH', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY']) {
      if (!(name in target)) delete env[name];
    }
    if (supabase?.url) env.EXPO_PUBLIC_SUPABASE_URL = supabase.url;
    if (supabase?.key) env.EXPO_PUBLIC_SUPABASE_ANON_KEY = supabase.key;

    // stdout and stderr together: the withheld warning is a console.warn, and the build
    // must still succeed (status 0) when it withholds.
    const run = spawnSync(process.execPath, [join(sandbox, 'build.mjs')], { env, encoding: 'utf8' });
    assert.equal(run.status, 0, `the build failed instead of falling back:\n${run.stderr}`);
    const output = `${run.stdout}\n${run.stderr}`;
    const dist_ = join(sandbox, 'dist');
    const config = (file) => {
      const html = readFileSync(join(dist_, file), 'utf8');
      return JSON.parse(/<script type="application\/json" id="bingd-config">(.*?)<\/script>/s.exec(html)[1]);
    };
    const everything = ['index.html', 'i.html', 'u.html', 'title.html', 'lists.html']
      .map((file) => readFileSync(join(dist_, file), 'utf8'))
      .join('\n');
    return { output, home: config('index.html'), invite: config('i.html'), title: config('title.html'), everything };
  };

  // The front page carries no Supabase config in any environment: its demo is a
  // committed list. The router pages are what each case is about.
  const noneOnTheFrontPage = (result) => {
    assert.deepEqual(Object.keys(result.home).sort(), ['distribution', 'page']);
  };
  const shipped = (result, ref) => {
    for (const cfg of [result.invite, result.title]) {
      assert.equal(cfg.supabaseUrl, url(ref));
      assert.ok(cfg.supabaseAnonKey);
    }
    noneOnTheFrontPage(result);
  };
  const withheld = (result, why) => {
    for (const cfg of [result.invite, result.title]) {
      assert.equal(cfg.supabaseUrl, null);
      assert.equal(cfg.supabaseAnonKey, null);
    }
    noneOnTheFrontPage(result);
    assert.match(result.output, /SUPABASE CONFIG WITHHELD/);
    if (why) assert.match(result.output, why);
  };

  it('ships nothing, and says nothing alarming, when nothing is configured', () => {
    const result = buildWith(LOCAL, null);
    assert.equal(result.invite.supabaseUrl, null);
    noneOnTheFrontPage(result);
    assert.doesNotMatch(result.output, /WITHHELD/);
  });

  it('lets production ship production, and only production', () => {
    shipped(buildWith(PRODUCTION, { url: url(PROD), key: anon(PROD) }), PROD);
    withheld(buildWith(PRODUCTION, { url: url(STAGING), key: anon(STAGING) }), /production build may only ship the production project/);
  });

  it('lets a branch preview or a local build ship staging, and never production', () => {
    for (const target of [PREVIEW, LOCAL]) {
      shipped(buildWith(target, { url: url(STAGING), key: anon(STAGING) }), STAGING);
      withheld(buildWith(target, { url: url(PROD), key: anon(PROD) }), /may only ship the staging project/);
    }
  });

  it('treats only the production branch on Pages as production', () => {
    // A Pages build of any other branch is a preview, and a build off Pages is local,
    // whatever branch it names.
    withheld(buildWith({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main-ish' }, { url: url(PROD), key: anon(PROD) }));
    withheld(buildWith({ CF_PAGES_BRANCH: 'main' }, { url: url(PROD), key: anon(PROD) }));
  });

  it('never ships a key that is not the public anon key of the same project', () => {
    const service = jwt({ ref: PROD, role: 'service_role' });
    for (const [key, why] of [
      [service, /not an anon key/],
      ['sb_secret_abcdefghijklmnop', /secret key/],
      ['not-a-key', /not an anon key/],
      [anon(STAGING), /different project/],
    ]) {
      const result = buildWith(PRODUCTION, { url: url(PROD), key });
      withheld(result, why);
      assert.ok(!result.everything.includes(key), 'a rejected key reached a page');
    }
    // A missing key is withheld, not shipped half-configured.
    withheld(buildWith(PRODUCTION, { url: url(PROD), key: null }), /anon key is missing/);
  });

  it('accepts a publishable key by name', () => {
    shipped(buildWith(PRODUCTION, { url: url(PROD), key: 'sb_publishable_abcdefghijklmnop' }), PROD);
  });

  it('refuses anything that is not a bare Supabase project URL', () => {
    for (const bad of [
      `http://${PROD}.supabase.co`,
      `https://${PROD}.supabase.co/rest/v1`,
      `https://${PROD}.supabase.co.evil.example`,
      'https://evil.example',
    ]) {
      withheld(buildWith(PRODUCTION, { url: bad, key: anon(PROD) }), /not a Supabase project URL/);
    }
  });
});

describe('the ranking demo, built', () => {
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');
  const demoMarkup = () => {
    const front = read('index.html');
    return front.slice(front.indexOf('<div class="demo" id="demo">'), front.indexOf('id="demo-status"'));
  };

  it('ships the modules the page imports, byte for byte', () => {
    for (const file of ['demo.mjs', 'demo-movies.mjs']) {
      assert.equal(read(file), readFileSync(join(here, 'src', file), 'utf8'), file);
    }
  });

  it('puts the pair in the hero, after the install row, with no gate in front of it', () => {
    const front = read('index.html');
    const hero = front.slice(front.indexOf('<section class="hero'), front.indexOf('</section>'));
    assert.ok(hero.indexOf('id="primary-install"') < hero.indexOf('id="demo"'), 'the store button is not first');

    const demo = demoMarkup();
    assert.match(demo, /<p class="kicker">Try it here<\/p>/);
    assert.match(demo, /<p class="demo-prompt" id="demo-prompt">Click the one you liked more<\/p>/);
    // The founder's QA (2026-10-28): no intro heading, no paragraph, no start button.
    assert.doesNotMatch(demo, /demo-start|demo-intro|Try ranking|Rank a few movies/);
    // The pair is the view on arrival; the result waits, inert.
    assert.doesNotMatch(demo, /id="demo-play"[^>]*inert/);
    assert.match(demo, /id="demo-result" inert>/);
  });

  it('gives the two choices native button semantics, inside a labelled group', () => {
    const demo = demoMarkup();
    assert.match(demo, /class="demo-choices" role="group" aria-labelledby="demo-prompt"/);
    for (const side of ['left', 'right']) {
      assert.match(demo, new RegExp(`<button type="button" class="demo-choice" id="demo-${side}">`));
    }
    // The art repeats the title, so it is hidden from assistive technology.
    assert.equal((demo.match(/class="demo-art" aria-hidden="true"/g) ?? []).length, 2);
    assert.match(read('index.html'), /id="demo-status" role="status" aria-live="polite"/);
    assert.match(demo, /<h2 id="demo-result-title" tabindex="-1">Your demo ranking<\/h2>/);
  });

  /**
   * One panel, one size. The two views share a grid cell, the inactive one keeps its
   * space, and the result is born with as many rows as it will ever have — so the panel
   * is the result's height on arrival and does not grow on the third pick.
   */
  it('holds the panel at one size between the pair and the result', () => {
    const front = read('index.html');
    assert.match(front, /\.demo-stage \{ display: grid; \}/);
    assert.match(front, /\.demo-pane \{ grid-area: 1 \/ 1;/);
    assert.match(front, /\.demo-pane\[inert\] \{ visibility: hidden; \}/);

    const slots = demoMarkup().match(/<li class="demo-rank" aria-hidden="true">/g) ?? [];
    assert.equal(slots.length, DEMO_RESULT_SIZE, 'the result does not reserve a row per ranked movie');

    // Every row is one line of title, so no title can make a row taller than its slot.
    assert.match(front, /\.demo-rank-name \{[^}]*white-space: nowrap;/);
  });

  /**
   * On a phone the hero goes headline, description, demo: no in-flow store row between
   * them, because the sticky bar is the store button there (founder QA, 2026-10-28).
   * Hidden on the bar's own condition — phone width *and* a bar that was painted — so
   * a desktop keeps its pair beside the demo, and a phone with no bar keeps the row.
   */
  it('drops the hero\'s in-flow store row on a phone, where the sticky bar takes over', () => {
    const front = read('index.html');
    const phone = /@media \(max-width: 55\.99rem\) \{([\s\S]*?)\n      \}/.exec(
      front.slice(front.indexOf('/* ------------------------------------------------------------- sticky CTA */')),
    );
    assert.ok(phone, 'no phone media block after the sticky CTA rules');
    const when = 'body:has(.sticky a.button:not([hidden]))';
    for (const target of ['.hero .split-copy .actions', '.hero .split-copy .fineprint', '.demo-cta']) {
      assert.ok(phone[1].includes(`${when} ${target}`), `${target} is not hidden behind the sticky bar`);
    }
    assert.match(phone[1], /\.demo-cta \{\s*display: none;\s*\}/);

    // Nothing outside that block hides the hero's row: the desktop keeps both buttons.
    const outside = front.replace(phone[0], '');
    assert.doesNotMatch(outside, /\.hero \.split-copy \.actions[^{]*\{[^}]*display: none/);

    // The markup still carries the hero row, ahead of the demo, for every other case.
    const hero = front.slice(front.indexOf('<section class="hero'), front.indexOf('</section>'));
    assert.ok(hero.indexOf('id="primary-install"') < hero.indexOf('id="demo"'));
  });

  it('keeps the store buttons out of the result, and a small call to action in it', () => {
    const demo = demoMarkup();
    assert.doesNotMatch(demo, /data-install=|class="button/, 'the result repeats the store buttons');
    assert.match(demo, /<a class="demo-cta" id="demo-cta">Keep ranking in bingd\.<\/a>/);
    assert.match(demo, /A rough order from 3 picks</);
    assert.match(demo, /<button type="button" class="demo-again" id="demo-again">Try again<\/button>/);
  });

  it('keeps the swap quiet: a text button, not a third choice', () => {
    const demo = demoMarkup();
    assert.match(demo, /<button type="button" class="demo-swap" id="demo-swap">Haven&rsquo;t seen both\? Swap pair<\/button>/);
    assert.doesNotMatch(demo, /I liked it|I didn&rsquo;t like it|stars?<\/button>|type="range"/);
  });

  it('honours reduced motion in the stylesheet', () => {
    const front = read('index.html');
    const media = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n      \}/g;
    const rules = [...front.matchAll(media)].map((m) => m[1]).join('\n');
    assert.match(rules, /\.demo-rank \{ animation: none; \}/);
    assert.match(rules, /\.demo-choice \{ transition: none; \}/);
  });

  it('hides the demo from a browser that cannot run it', () => {
    assert.match(read('index.html'), /<noscript><style>\.demo \{ display: none !important; \}<\/style><\/noscript>/);
  });

  /**
   * The founder note, in the founder's final wording (2026-10-28), set as a compact pull
   * quote: three short paragraphs, an oversized opening mark from the stylesheet, and a
   * quiet "Suraj, founder". No portrait, no bio, no heading.
   */
  it('carries the founder note in the founder\'s words, as a pull quote, text only', () => {
    const front = read('index.html');
    const start = front.indexOf('<section class="band founder-section">');
    const section = front.slice(start, front.indexOf('</section>', start));
    const note = section.slice(section.indexOf('<figure class="founder-note">'), section.indexOf('</figure>'));
    const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    const paragraphs = [...note.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => text(m[1]));
    assert.deepEqual(paragraphs, [
      'Beli changed the way I experienced restaurants. I went from eating out occasionally to ranking every place, comparing lists with friends, and hunting for the next spot.',
      'I built bingd because I wanted that same post-watch ritual for movies and TV: rank what you watch, compare taste with friends, and keep the fun going after the credits roll.',
      'Hope you enjoy it as much as I do. Happy binging,',
    ]);
    assert.equal(text(/<figcaption>([\s\S]*?)<\/figcaption>/.exec(note)[1]), 'Suraj, founder');
    assert.match(front, /\.founder-note::before \{\s*content: '\\201C';/, 'no opening quotation mark');
    assert.doesNotMatch(section, /<img|<h[1-6]|class="kicker"/, 'a portrait or heading came back');
  });

  /**
   * And small (founder QA, 2026-10-28): the previous treatment set the note in the display
   * serif at near-headline size and took more than a desktop screen. The words are body
   * copy now, in the body sans, with the serif kept for the quotation mark.
   */
  it('sets the founder note as body copy, not a headline', () => {
    const front = read('index.html');
    const rule = (selector) => {
      const start = front.indexOf(`${selector} {`);
      assert.ok(start >= 0, `${selector} has no rule`);
      return front.slice(start, front.indexOf('}', start));
    };
    const rem = (block, property) => Number(new RegExp(`${property}: ([\\d.]+)rem;`).exec(block)?.[1]);

    const words = rule('.founder-note blockquote p');
    assert.doesNotMatch(words, /font-family|clamp\(/, 'the note is set in a display face or a fluid headline size');
    assert.ok(rem(words, 'font-size') <= 1.125, 'the note is larger than body copy');
    assert.ok(rem(rule('.founder-section'), 'padding-block') <= 3, 'the note has headline-sized room around it');
    assert.ok(rem(rule('.founder-note blockquote p + p'), 'margin-top') <= 1, 'the paragraphs are loosely spaced');
    assert.match(rule('.founder-note::before'), /'DM Serif Display'/, 'the quotation mark lost its serif');
  });

  /**
   * The founder's approved copy (website copy refresh, 2026-11-10), word for word, in the
   * approved order: rank, compare, collect, friends, discover, the note, start. Friends
   * comes before discovery, and each section keeps its own two screenshots.
   *
   * The section shells do not move with their copy, so the backgrounds still alternate
   * (plain, band, plain, band...) and the copy still alternates sides beside the phones.
   *
   * The approved blurbs end with a full stop, which supersedes the 2026-10-28 visual QA
   * that dropped them. The demo's own two lines are unchanged and keep that rule.
   */
  it('tells the approved story, in the approved order', () => {
    const front = read('index.html');
    const main = front.slice(front.indexOf('<main>'), front.indexOf('</main>'));
    const words = (html) =>
      html.replace(/<[^>]+>/g, ' ').replace(/&rsquo;/g, '’').replace(/\s+/g, ' ').trim();

    const sections = main.split(/(?=<section\b)/).slice(1).map((html) => {
      const copy = html.includes('<div class="demo"') ? html.slice(0, html.indexOf('<div class="demo"')) : html;
      return {
        shell: /<section(?: class="([^"]*)")?[^>]*>/.exec(html)[1] ?? '',
        flip: /class="wrap split flip"/.test(html),
        kicker: words(/<p class="kicker">([\s\S]*?)<\/p>/.exec(copy)?.[1] ?? ''),
        heading: words(/<h[12]>([\s\S]*?)<\/h[12]>/.exec(copy)?.[1] ?? ''),
        ledes: [...copy.matchAll(/<p class="(?:lede|section-lede)">([\s\S]*?)<\/p>/g)].map((m) => words(m[1])),
        shots: [...html.matchAll(/src="\/shot-([a-z]+)\.webp"/g)].map((m) => m[1]),
      };
    });

    assert.deepEqual(sections, [
      {
        shell: 'hero wrap',
        flip: false,
        kicker: '',
        heading: 'Rank what you watch. Keep the fun going.',
        ledes: [
          'Put movies and TV head-to-head, build rankings that reflect your taste, and compare favorites with friends. Then find your next binge.',
        ],
        shots: [],
      },
      {
        shell: 'band',
        flip: true,
        kicker: 'How it works',
        heading: 'Stop guessing between 3.5 and 4 stars.',
        ledes: [
          'Which did you like more? Make quick head-to-head picks, and bingd turns your choices into a ranked list and personalized scores. No more guessing at a number.',
        ],
        shots: ['compare', 'score'],
      },
      {
        shell: '',
        flip: false,
        kicker: 'Your collection',
        heading: 'Your favorites, in your order.',
        ledes: [
          'Build separate movie and TV season rankings with scores shaped by your picks, so your collection reflects what you actually like.',
        ],
        shots: ['movies', 'tv'],
      },
      {
        shell: 'band',
        flip: true,
        kicker: 'Better with friends',
        heading: 'Compare taste. Trade takes.',
        ledes: [
          'Follow friends, see what they’re watching, react to their rankings, and swap recommendations. Because watching something great is only half the fun.',
        ],
        shots: ['feed', 'comments'],
      },
      {
        shell: '',
        flip: false,
        kicker: 'Find your next binge',
        heading: 'Less scrolling. More watching.',
        ledes: [
          'Get movie and TV recommendations shaped by your rankings, and save what catches your eye.',
          'Watching together? Group Picks suggests titles based on everyone’s taste.',
        ],
        shots: ['recommended', 'grouppicks'],
      },
      {
        shell: 'band founder-section',
        flip: false,
        kicker: '',
        heading: '',
        ledes: [],
        shots: [],
      },
      {
        shell: 'closer',
        flip: false,
        kicker: '',
        heading: 'Start with five favorites.',
        ledes: ['Pick five movies or TV seasons you love. A few quick comparisons get your ranking started.'],
        shots: [],
      },
    ]);

    for (const blurb of front.matchAll(/<p class="(?:demo-prompt|demo-honest)"[^>]*>([\s\S]*?)<\/p>/g)) {
      assert.doesNotMatch(words(blurb[1]), /\.$/, blurb[1]);
    }
  });

  it('carries the approved title, description and link-preview text', () => {
    const front = read('index.html');
    const meta = (attr, name) =>
      new RegExp(`<meta ${attr}="${name}" content="([^"]*)" />`).exec(front)?.[1];

    assert.match(front, /<title>bingd \| Rank Movies &amp; TV Your Way<\/title>/);
    const description =
      'Rank movies and TV with head-to-head picks, build your own rankings, compare taste with friends, and find your next binge on bingd.';
    assert.equal(meta('name', 'description'), description);
    for (const [attr, prefix] of [['property', 'og'], ['name', 'twitter']]) {
      assert.equal(meta(attr, `${prefix}:title`), 'bingd | Rank What You Watch');
      assert.equal(
        meta(attr, `${prefix}:description`),
        'Pick favorites head-to-head, compare taste with friends, and find your next binge.',
      );
    }

    const structured = JSON.parse(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(front)[1],
    );
    assert.equal(structured.description, description);
  });
});

/**
 * The four screenshot pairs, which are a swipe rail on a phone (2026-11-10).
 *
 * Stacked, each pair was two full phone screens of scrolling. Below 30rem they are now
 * one native horizontal scroller each, with scroll-snap and a peek of the second
 * picture, and above it they are the side-by-side pair they always were. These pin the
 * parts a later edit could quietly lose: the label and the focusability a keyboard and
 * a screen reader need, the image attributes, and a rail that never crops a picture.
 */
describe('the screenshot rails', () => {
  const read = (...parts) => readFileSync(join(dist, ...parts), 'utf8');
  const rails = () =>
    [
      ...read('index.html').matchAll(
        /<div class="shots">\s*<div class="phone-pair stack-narrow" role="group" aria-label="([^"]+)">([\s\S]*?)<\/div>\s*<p class="shot-hint" aria-hidden="true">([^<]*)<\/p>\s*<\/div>/g,
      ),
    ].map((m) => ({ label: m[1], shots: [...m[2].matchAll(/<img\b[^>]*>/g)].map((i) => i[0]), hint: m[3] }));
  const narrow = () => {
    const front = read('index.html');
    const from = front.indexOf('.shot-hint { display: none; }');
    assert.ok(from >= 0, 'the hint is not hidden outside the phone layout');
    const block = /@media \(max-width: 30rem\) \{([\s\S]*?)\n {6}\}/.exec(front.slice(from));
    assert.ok(block, 'no phone block after the hint rule');
    return block[1];
  };
  const rule = (css, selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `${selector} has no rule`);
    return css.slice(start, css.indexOf('}', start));
  };

  it('makes each of the four pairs a labelled rail with its two shots and a hint', () => {
    const found = rails();
    assert.deepEqual(
      found.map((r) => [r.label, r.shots.map((s) => /src="\/shot-([a-z]+)\.webp"/.exec(s)[1])]),
      [
        ['Ranking screenshots', ['compare', 'score']],
        ['Collection screenshots', ['movies', 'tv']],
        ['Friends screenshots', ['feed', 'comments']],
        ['Discovery screenshots', ['recommended', 'grouppicks']],
      ],
    );
    for (const rail of found) {
      assert.equal(rail.hint, 'Swipe for more &rarr;', rail.label);
      for (const img of rail.shots) {
        assert.match(img, /\bloading="lazy" decoding="async"/, `${rail.label} lost lazy loading`);
        assert.match(img, /\bwidth="\d+" height="\d+"/, `${rail.label} lost its dimensions`);
        assert.match(img, /\balt="[^"]{20,}"/, `${rail.label} lost its alt text`);
      }
    }
    // The tab stop is page.mjs's to give, and only while a rail scrolls.
    assert.doesNotMatch(read('index.html'), /class="phone-pair[^"]*"[^>]*tabindex/);
  });

  it('scrolls and snaps natively on a phone, without cropping or stretching a shot', () => {
    const css = narrow();
    const rail = rule(css, '.phone-pair.stack-narrow');
    assert.match(rail, /overflow-x: auto;/);
    assert.match(rail, /scroll-snap-type: x mandatory;/);
    assert.match(rail, /overscroll-behavior-x: contain;/);
    assert.doesNotMatch(rail, /flex-direction: column/, 'the pairs stack again');

    const phone = rule(css, '.phone-pair.stack-narrow .phone');
    assert.match(phone, /scroll-snap-align: start;/);
    assert.match(phone, /flex: none;/, 'a shrinking phone is a squashed screenshot');
    // Width only. A height or object-fit here is what would crop or distort a picture.
    assert.doesNotMatch(phone, /(?:^|[\s;{])height:|object-fit/);

    assert.match(rule(css, '.shot-hint'), /display: block;/);
    assert.match(rule(css, '.shot-hint'), /pointer-events: none;/);
  });

  it('adds no script, library or animation to do it', () => {
    const front = read('index.html');
    assert.deepEqual(
      [...front.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]),
      ['/page.mjs'],
    );
    assert.doesNotMatch(narrow(), /animation|transition|@keyframes/);
  });

  it('gives a rail a tab stop while it scrolls, and takes it back when it does not', async () => {
    const page = await paintHome();
    try {
      const found = [...page.document.querySelectorAll('.phone-pair.stack-narrow')];
      assert.equal(found.length, 4);
      // jsdom does no layout, so every rail measures 0 wide: the desktop answer.
      for (const rail of found) assert.equal(rail.getAttribute('tabindex'), null);

      const size = (rail, scrollWidth, clientWidth) => {
        Object.defineProperty(rail, 'scrollWidth', { value: scrollWidth, configurable: true });
        Object.defineProperty(rail, 'clientWidth', { value: clientWidth, configurable: true });
      };
      for (const rail of found) size(rail, 639, 390);
      page.window.dispatchEvent(new page.window.Event('resize'));
      for (const rail of found) assert.equal(rail.getAttribute('tabindex'), '0');

      for (const rail of found) size(rail, 600, 600);
      page.window.dispatchEvent(new page.window.Event('resize'));
      for (const rail of found) assert.equal(rail.getAttribute('tabindex'), null);
    } finally {
      page.restore();
    }
  });
});

describe('the ranking demo, painted', () => {
  it('shows the first pair on arrival, with posters, and moves nothing', async () => {
    const page = await paintHome();
    try {
      assert.equal(page.name('left'), DEMO_MOVIES[0].title);
      assert.equal(page.name('right'), DEMO_MOVIES[1].title);
      for (const [side, m] of [['left', DEMO_MOVIES[0]], ['right', DEMO_MOVIES[1]]]) {
        assert.equal(page.el(`demo-${side}`).querySelector('img').getAttribute('src'), m.poster);
      }
      assert.equal(page.el('demo-progress').textContent, `1 of ${DEMO_CHOICES}`);
      assert.equal(page.el('demo-play').hasAttribute('inert'), false);
      assert.equal(page.el('demo-result').hasAttribute('inert'), true);

      // Arriving must not move the reader: no focus taken, nothing scrolled.
      assert.equal(page.document.activeElement, page.document.body);
      assert.deepEqual(page.scrolled, []);

      // Nothing fetched, and the install row is exactly what it would have been.
      assert.deepEqual(page.requested, []);
      assert.equal(page.el('primary-install').href, PLAY);
    } finally {
      page.restore();
    }
  });

  it('writes a hostile title as text and drops a hostile poster', async () => {
    const hostile = '<img src=x onerror="globalThis.pwned=1"><b>Bold</b>';
    const list = {
      source: 'curated',
      asOf: '2026-10-28',
      movies: [
        { tmdbId: 1, title: hostile, year: 2001, posterPath: 'javascript:alert(1)' },
        ...Array.from({ length: 7 }, (_, i) => entry(i + 2)),
      ],
    };
    const page = await paintHome({ list });
    try {
      const left = page.el('demo-left');
      assert.equal(page.name('left'), hostile);
      assert.equal(left.querySelector('.demo-tile').textContent, hostile);
      assert.equal(page.document.querySelectorAll('#demo b, #demo img[onerror]').length, 0);
      assert.equal(left.querySelector('img').hasAttribute('src'), false);
      assert.equal(globalThis.pwned, undefined);

      // And again in the result, which builds its rows from scratch.
      for (let i = 0; i < DEMO_CHOICES; i++) page.el('demo-left').click();
      assert.ok(page.el('demo-list').textContent.includes(hostile));
      assert.equal(page.document.querySelectorAll('#demo-list b, #demo-list img[onerror]').length, 0);
    } finally {
      page.restore();
    }
  });

  it('reaches the result after three picks, focuses it, and links the store on a phone', async () => {
    const page = await paintHome();
    try {
      for (let i = 1; i <= DEMO_CHOICES; i++) {
        assert.equal(page.el('demo-result').hasAttribute('inert'), true, `result shown after ${i - 1}`);
        page.el('demo-left').click();
        if (i < DEMO_CHOICES) assert.equal(page.el('demo-progress').textContent, `${i + 1} of ${DEMO_CHOICES}`);
      }

      assert.equal(page.el('demo-play').hasAttribute('inert'), true);
      assert.equal(page.el('demo-result').hasAttribute('inert'), false);
      assert.equal(page.document.activeElement, page.el('demo-result-title'));

      // Four real rows in place of the four reserved ones.
      const rows = [...page.el('demo-list').children];
      assert.equal(rows.length, DEMO_RESULT_SIZE);
      assert.ok(rows.every((li) => li.tagName === 'LI' && !li.hasAttribute('aria-hidden')));
      assert.deepEqual(rows.map((li) => li.querySelector('.demo-rank-n').textContent), ['1', '2', '3', '4']);
      assert.ok(rows.every((li) => li.querySelector('img').getAttribute('src')?.startsWith('https://image.tmdb.org/t/p/w342/')));
      assert.doesNotMatch(page.el('demo-list').textContent, /\d\.\d/, 'the result shows a score');

      // On a phone the small call to action is this platform's store link.
      assert.equal(page.el('demo-cta').href, PLAY);
      assert.equal(page.el('demo-result').querySelectorAll('[data-install], .button').length, 0);
    } finally {
      page.restore();
    }
  });

  /**
   * Codex review, 2026-10-28: each pick repaints the same two buttons with the next pair,
   * so a double-click's second click (`detail` 2) used to answer a comparison the visitor
   * had not seen. Keyboard activation (`detail` 0) and separate clicks (`detail` 1) count.
   */
  it('records a double-click on a poster as exactly one pick', async () => {
    const page = await paintHome();
    try {
      const click = (side, detail) =>
        page.el(`demo-${side}`).dispatchEvent(new page.window.MouseEvent('click', { bubbles: true, cancelable: true, detail }));
      const doubleClick = (side) => {
        click(side, 1);
        click(side, 2);
        page.el(`demo-${side}`).dispatchEvent(new page.window.MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      };
      // What one pick on that side leads to, from the demo's own logic.
      let expected = startDemo(DEMO_MOVIES, 0);
      const expect = (side) => {
        expected = choose(expected, currentPair(expected)[side].id);
      };
      const onScreen = () => [page.name('left'), page.name('right')];
      const shouldShow = () => [currentPair(expected).left.title, currentPair(expected).right.title];

      doubleClick('left');
      expect('left');
      assert.equal(page.el('demo-progress').textContent, `2 of ${DEMO_CHOICES}`);
      assert.deepEqual(onScreen(), shouldShow(), 'the second click answered the next pair');

      // A separate click and a keyboard activation still count, through to the result.
      click('right', 1);
      expect('right');
      assert.equal(page.el('demo-progress').textContent, `3 of ${DEMO_CHOICES}`);
      page.el('demo-left').click();
      expect('left');
      assert.equal(page.el('demo-result').hasAttribute('inert'), false);
      assert.deepEqual(
        [...page.el('demo-list').querySelectorAll('.demo-rank-name')].map((title) => title.textContent),
        demoResult(expected).map((movie) => movie.title),
      );

      // The same after Try again, where the review reproduced it.
      page.el('demo-again').click();
      expected = startDemo(DEMO_MOVIES, 1);
      doubleClick('right');
      expect('right');
      assert.equal(page.el('demo-progress').textContent, `2 of ${DEMO_CHOICES}`);
      assert.deepEqual(onScreen(), shouldShow(), 'the second click answered the next pair after Try again');
    } finally {
      page.restore();
    }
  });

  /**
   * The phone's sticky store bar (founder QA, 2026-10-28): the platform's own wording
   * until the demo is finished, then "Keep ranking in bingd." — the words only. The link
   * is still the one `paintInstall` chose, and Try again puts the store's name back.
   */
  it('relabels the phone\'s sticky store bar when the demo is finished, and only its words', async () => {
    const page = await paintHome();
    try {
      const sticky = page.document.querySelector('.sticky [data-install="primary-install"]');
      assert.equal(sticky.hidden, false);
      assert.equal(sticky.href, PLAY);
      assert.equal(sticky.textContent, 'Get bingd on Google Play');

      page.el('demo-left').click();
      page.el('demo-left').click();
      assert.equal(sticky.textContent, 'Get bingd on Google Play', 'relabelled before the demo was finished');
      page.el('demo-left').click();

      assert.equal(sticky.textContent, 'Keep ranking in bingd.');
      assert.equal(sticky.href, PLAY, 'the sticky bar lost its destination');
      // The hero and closing-band buttons keep the store's name.
      assert.equal(page.el('primary-install').textContent, 'Get bingd on Google Play');
      for (const mirror of page.document.querySelectorAll('.closer [data-install="primary-install"]')) {
        assert.equal(mirror.textContent, 'Get bingd on Google Play');
      }

      page.el('demo-again').click();
      assert.equal(sticky.textContent, 'Get bingd on Google Play');
      assert.equal(sticky.href, PLAY);
    } finally {
      page.restore();
    }
  });

  it('sends an iPhone\'s relabelled sticky bar to the App Store', async () => {
    const page = await paintHome({ userAgent: IPHONE_UA });
    try {
      const sticky = page.document.querySelector('.sticky [data-install="primary-install"]');
      const store = sticky.href;
      assert.match(store, /^https:\/\/apps\.apple\.com\//);
      for (let i = 0; i < DEMO_CHOICES; i++) page.el('demo-left').click();
      assert.equal(sticky.textContent, 'Keep ranking in bingd.');
      assert.equal(sticky.href, store);
    } finally {
      page.restore();
    }
  });

  it('keeps both store buttons on a desktop, and leaves the call to action as words', async () => {
    const page = await paintHome({ userAgent: DESKTOP_UA });
    try {
      assert.equal(page.el('desktop-choices').hidden, false);
      assert.equal(page.el('install-ios').hidden, false);
      assert.equal(page.el('install-android').hidden, false);

      for (let i = 0; i < DEMO_CHOICES; i++) page.el('demo-left').click();
      assert.equal(page.el('demo-cta').hasAttribute('href'), false);
      assert.equal(page.el('demo-cta').textContent, 'Keep ranking in bingd.');
      // No sticky bar was painted, so there is nothing to relabel.
      const sticky = page.document.querySelector('.sticky [data-install="primary-install"]');
      assert.equal(sticky.hidden, true);
      assert.equal(sticky.textContent, '');
      assert.equal(page.el('install-ios').hidden, false);
    } finally {
      page.restore();
    }
  });

  it('paints the same result for the same picks', async () => {
    const orders = [];
    for (let run = 0; run < 2; run++) {
      const page = await paintHome();
      try {
        for (const side of ['left', 'right', 'right']) page.el(`demo-${side}`).click();
        orders.push(page.el('demo-list').textContent);
      } finally {
        page.restore();
      }
    }
    assert.equal(orders[0], orders[1]);
  });

  it('swaps without advancing the count', async () => {
    const page = await paintHome();
    try {
      page.el('demo-swap').click();
      assert.equal(page.el('demo-progress').textContent, `1 of ${DEMO_CHOICES}`);
      assert.equal(page.name('left'), DEMO_MOVIES[2].title);

      page.el('demo-left').click();
      page.el('demo-swap').click();
      page.el('demo-swap').click();
      assert.equal(page.el('demo-progress').textContent, `2 of ${DEMO_CHOICES}`);
      assert.equal(page.el('demo-result').hasAttribute('inert'), true);
    } finally {
      page.restore();
    }
  });

  it('starts again without a reload', async () => {
    const page = await paintHome();
    try {
      const firstPair = page.el('demo-status').textContent;
      for (let i = 0; i < DEMO_CHOICES; i++) page.el('demo-left').click();

      page.el('demo-again').click();
      assert.equal(page.el('demo-result').hasAttribute('inert'), true);
      assert.equal(page.el('demo-play').hasAttribute('inert'), false);
      assert.equal(page.el('demo-progress').textContent, `1 of ${DEMO_CHOICES}`);
      assert.notEqual(page.el('demo-status').textContent, firstPair, 'Try again replayed the same pair');
      assert.equal(page.document.activeElement, page.el('demo-left'));
      assert.deepEqual(page.requested, []);
    } finally {
      page.restore();
    }
  });

  it('announces each pair to a screen reader', async () => {
    const page = await paintHome();
    try {
      assert.equal(
        page.el('demo-status').textContent,
        `Pick 1 of ${DEMO_CHOICES}: ${DEMO_MOVIES[0].title} or ${DEMO_MOVIES[1].title}.`,
      );
      // Each choice's accessible name is its title and year, from its own text.
      assert.match(
        page.el('demo-left').textContent.replace(/\s+/g, ' '),
        new RegExp(`${DEMO_MOVIES[0].title} ${DEMO_MOVIES[0].year}`),
      );
    } finally {
      page.restore();
    }
  });

  it('scrolls the panel into view at the end, without animation when motion is reduced', async () => {
    for (const [reduceMotion, behavior] of [
      [true, 'auto'],
      [false, 'smooth'],
    ]) {
      const page = await paintHome({ reduceMotion });
      try {
        for (let i = 0; i < DEMO_CHOICES; i++) page.el('demo-left').click();
        // Nothing on arrival or on a pick; once for the result.
        assert.deepEqual(page.scrolled, [{ block: 'nearest', behavior }]);
      } finally {
        page.restore();
      }
    }
  });
});
/**
 * Pixel size from an image's own header: PNG, JPEG and the three WebP variants. Read by
 * hand so the check needs nothing the site build does not.
 */
const imageSize = (buf) => {
  if (buf.readUInt32BE(0) === 0x89504e47) {
    return { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let at = 2; at < buf.length;) {
      const marker = buf[at + 1];
      const sof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (sof) {
        return {
          format: 'jpeg',
          width: buf.readUInt16BE(at + 7),
          height: buf.readUInt16BE(at + 5),
        };
      }
      at += 2 + buf.readUInt16BE(at + 2);
    }
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') {
      return {
        format: 'webp',
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
      };
    }
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return {
        format: 'webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (chunk === 'VP8X') {
      return {
        format: 'webp',
        width: buf.readUIntLE(24, 3) + 1,
        height: buf.readUIntLE(27, 3) + 1,
      };
    }
  }
  return null;
};

/**
 * Every picture a built page draws, checked against the file it points at.
 *
 * The heights in `SHOT` and `SHOWCASE` are typed in by hand from `web/shots.mjs`'s
 * output. A replaced screenshot whose height was not updated still passes every check
 * above, because they only ask that a number is present — and the browser then reserves
 * the old box and stretches the new pixels into it.
 */
describe('the images the built pages draw', () => {
  const pages = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.html')) pages.push(path);
    }
  };

  before(() => {
    execFileSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'pipe' });
    walk(dist);
  });

  it('resolves every image to a shipped file whose pixels match its declared size', () => {
    let checked = 0;
    for (const page of pages) {
      const html = readFileSync(page, 'utf8');
      for (const [img] of html.matchAll(/<img\b[^>]*>/g)) {
        // The ranking demo's poster slots ship empty and hidden; page.mjs fills them.
        const src = img.match(/\bsrc="([^"]+)"/)?.[1];
        if (!src || /^https?:/.test(src)) continue;
        assert.ok(src.startsWith('/'), `${src} is not root-relative in ${page}`);

        const file = join(dist, src.slice(1));
        assert.ok(existsSync(file), `${src} is drawn by ${page} and not shipped`);
        const size = imageSize(readFileSync(file));
        assert.ok(size, `${src} is not a PNG, JPEG or WebP`);

        const width = Number(img.match(/\bwidth="(\d+)"/)?.[1]);
        const height = Number(img.match(/\bheight="(\d+)"/)?.[1]);
        const declared = `${src} is declared ${width}x${height} in ${page} but is ${size.width}x${size.height}`;
        // A screenshot is declared at its pixel size. The masthead mark is drawn smaller
        // than its file on purpose, so for it only the proportions have to hold.
        if (src.startsWith('/shot-')) {
          assert.deepEqual([width, height], [size.width, size.height], declared);
        } else {
          assert.ok(Math.abs(height - (width * size.height) / size.width) <= 1, declared);
        }
        checked++;
      }
    }
    assert.ok(checked >= 10, `only ${checked} images were checked`);
  });
});

/**
 * `web/shots.mjs --layers`, run for real against stand-in layers.
 *
 * The founder's prepared layers are untracked, so this cannot reproduce the committed
 * bytes. What it can pin is the contract the committed files were made under: a layer
 * is scaled whole, with no TOP/BOTTOM trim and no masks, the router's two come out as
 * JPEG, `shot-ranking` is cropped to the comparison sheet, and nothing is written into
 * `web/src/` when `--out` points elsewhere.
 */
describe('web/shots.mjs --layers', () => {
  const layers = mkdtempSync(join(tmpdir(), 'bingd-layers-'));
  const out = mkdtempSync(join(tmpdir(), 'bingd-layers-out-'));
  const empty = mkdtempSync(join(tmpdir(), 'bingd-layers-empty-'));
  const W = 709;
  const H = 1408;
  const SHEET_TOP = 388;
  const sources = [
    '01-movies-tv__main-screen.png',
    '01-movies-tv__secondary-screen.png',
    '02-head-to-head__main-screen.png',
    '02-head-to-head__secondary-screen.png',
    '03-friends__main-screen.png',
    '06-for-you__main-screen.png',
  ];
  const committed = () =>
    Object.fromEntries(
      readdirSync(join(here, 'src'))
        .filter((f) => f.startsWith('shot-'))
        .map((f) => [f, readFileSync(join(here, 'src', f)).toString('base64')]),
    );

  let sharp;
  let run;
  let before_;

  before(async () => {
    sharp = (await import('sharp')).default;
    // Red above the comparison sheet's top edge, blue below, so the crop is visible in
    // the output's first row.
    const above = await sharp({
      create: {
        width: W,
        height: SHEET_TOP,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    for (const name of sources) {
      await sharp({
        create: {
          width: W,
          height: H,
          channels: 4,
          background: { r: 0, g: 0, b: 255, alpha: 1 },
        },
      })
        .composite([{ input: above, left: 0, top: 0 }])
        .png()
        .toFile(join(layers, name));
    }
    before_ = committed();
    run = spawnSync(
      process.execPath,
      [join(here, 'shots.mjs'), '--layers', layers, '--out', out],
      { encoding: 'utf8' },
    );
  });

  after(() => {
    for (const dir of [layers, out, empty]) rmSync(dir, { recursive: true, force: true });
  });

  it('writes the eight refreshed shots, scaled whole', () => {
    assert.equal(run.status, 0, run.stderr);
    const scaled = (width) => Math.round((H * width) / W);
    const expected = {
      'shot-movies.webp': [640, scaled(640)],
      'shot-tv.webp': [640, scaled(640)],
      'shot-compare.webp': [640, scaled(640)],
      'shot-score.webp': [640, scaled(640)],
      'shot-feed.webp': [640, scaled(640)],
      'shot-recommended.webp': [640, scaled(640)],
      'shot-collection.jpg': [720, scaled(720)],
      'shot-ranking.jpg': [720, Math.round((974 * 720) / W)],
    };
    assert.deepEqual(readdirSync(out).sort(), Object.keys(expected).sort());
    for (const [file, [width, height]] of Object.entries(expected)) {
      const size = imageSize(readFileSync(join(out, file)));
      assert.equal(size.format, file.endsWith('.jpg') ? 'jpeg' : 'webp', file);
      assert.deepEqual([size.width, size.height], [width, height], file);
    }
  });

  it('crops shot-ranking to the sheet and keeps the top of every other layer', async () => {
    const firstRow = async (file) => {
      const { data } = await sharp(join(out, file))
        .extract({ left: 0, top: 0, width: 1, height: 1 })
        .raw()
        .toBuffer({ resolveWithObject: true });
      return data[0] > data[2] ? 'red' : 'blue';
    };
    assert.equal(await firstRow('shot-ranking.jpg'), 'blue');
    assert.equal(await firstRow('shot-collection.jpg'), 'red');
    assert.equal(await firstRow('shot-movies.webp'), 'red');
  });

  it('prints the alt text build.mjs ships for each one', () => {
    const manifest = JSON.parse(run.stdout.split('--- paste into build.mjs ---')[1]);
    assert.equal(manifest.length, 8);
    const built = ['index.html', 'title.html']
      .map((f) => readFileSync(join(dist, f), 'utf8'))
      .join('\n')
      .replaceAll('&rsquo;', '’');
    for (const { name, alt } of manifest) {
      assert.ok(
        built.includes(`alt="${alt}"`),
        `${name}'s alt in shots.mjs is not the one built`,
      );
    }
  });

  it('leaves web/src alone when --out points elsewhere', () => {
    assert.deepEqual(committed(), before_);
  });

  it('fails loudly when a layer is missing', () => {
    const missing = spawnSync(
      process.execPath,
      [join(here, 'shots.mjs'), '--layers', empty, '--out', out],
      { encoding: 'utf8' },
    );
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /missing source: .*01-movies-tv__main-screen\.png/);
  });
});
