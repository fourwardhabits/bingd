/**
 * The §65 native boundary (L4b): what `EXPO_PUBLIC_BINGD_HONEY=1` changes in the resolved
 * config, and that nothing moves without it.
 *
 * Without the flag every lane must resolve exactly as it did before L4b. That is the same
 * statement as the shipped runtimes not moving, because the resolved config is the
 * fingerprint's `expoConfig` source (recomputed separately for the handoff; a field test is
 * not a proof about a hash). With it, each lane gets light appearance, the E1 launcher
 * (cream and maroon, Android adaptive layers and a monochrome layer) and a matching splash,
 * and every asset it names exists.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const { PRODUCTION_REF, STAGING_REF } = require('./backends.cjs');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
it('uses the filmstrip as the Android notification mask without the launcher tile', async () => {
  const { data, info } = await sharp(join(root, 'assets/brand/e1/notification.png'))
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [96, 96, 4]);
  const alpha = (x, y) => data[(y * info.width + x) * 4 + 3];
  assert.equal(alpha(16, 14), 0, 'above the symbol');
  assert.equal(alpha(48, 30), 255, 'top strip');
  assert.equal(alpha(48, 48), 0, 'central opening');
  assert.equal(alpha(48, 66), 255, 'bottom strip');
  assert.equal(alpha(80, 82), 0, 'below the symbol');
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]) assert.equal(Math.min(data[i], data[i + 1], data[i + 2]), 255);
  }
});

const RESOLVE = [
  "const { getConfig } = require('@expo/config');",
  "const { exp } = getConfig(process.argv[1], { skipSDKVersionRequirement: true, isPublicConfig: true });",
  'process.stdout.write(JSON.stringify(exp));',
].join('\n');

function resolveConfig(lane, honey) {
  const variant = lane === 'beta' ? 'production' : lane;
  const env = {
    ...process.env,
    EXPO_NO_TELEMETRY: '1',
    APP_VARIANT: variant,
    BINGD_LANE: lane,
    EXPO_PUBLIC_SUPABASE_URL:
      'https://' + (variant === 'production' ? PRODUCTION_REF : STAGING_REF) + '.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'ci',
    GOOGLE_SERVICES_JSON: lane === 'beta' || lane === 'production' ? './google-services.json' : '',
  };
  if (honey) env.EXPO_PUBLIC_BINGD_HONEY = '1';
  else delete env.EXPO_PUBLIC_BINGD_HONEY;
  const run = spawnSync(process.execPath, ['-e', RESOLVE, root], {
    encoding: 'utf8',
    cwd: root,
    maxBuffer: 1e8,
    env,
  });
  assert.equal(run.status, 0, 'resolving ' + lane + ' failed:\n' + run.stderr + run.stdout);
  return JSON.parse(run.stdout);
}

const LANES = ['development', 'preview', 'beta', 'production'];
const splashOf = (exp) => exp.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];

describe('without the flag: the shipped native config', () => {
  for (const lane of LANES) {
    it(lane + ' keeps light appearance, its own icon and the classic splash', () => {
      const exp = resolveConfig(lane, false);
      assert.equal(exp.userInterfaceStyle, 'light');
      assert.ok(!JSON.stringify(exp).includes('assets/brand/e1/'), 'names an E1 kit asset');
      assert.equal(exp.android.adaptiveIcon.monochromeImage, undefined);
      assert.deepEqual(splashOf(exp), {
        image: './assets/brand/splash.png',
        backgroundColor: '#FBF8F4',
        imageWidth: 180,
        resizeMode: 'contain',
      });
    });
  }
});

describe('with the flag: light appearance, the E1 launcher, matching splash', () => {
  for (const lane of LANES) {
    it(lane, () => {
      const exp = resolveConfig(lane, true);
      const production = lane === 'production';
      assert.equal(exp.plugins.includes('./config/with-optimized-r8.cjs'), production);
      const props = exp.plugins.find((p) => p[0] === 'expo-build-properties')[1];
      assert.equal(props.android.enableMinifyInReleaseBuilds === true, production);
      assert.equal(exp.userInterfaceStyle, 'light');
      const prod = lane === 'beta' || lane === 'production';
      const path = './assets/brand/e1/launch/' + (prod ? 'production' : 'preview');
      const ground = prod ? '#773744' : '#FDEFE6';
      assert.equal(exp.icon, path + '-icon.png');
      assert.equal(exp.backgroundColor, ground);
      assert.deepEqual(exp.android.adaptiveIcon, {
        foregroundImage: path + '-mark.png',
        backgroundColor: ground,
        monochromeImage: './assets/brand/e1/launcher/android-monochrome.png',
      });
      const splash = splashOf(exp);
      assert.equal(splash.backgroundColor, ground);
      assert.equal(splash.image, exp.android.adaptiveIcon.foregroundImage);
      assert.equal(splash.dark, undefined);
      for (const asset of [
        exp.icon,
        exp.android.adaptiveIcon.foregroundImage,
        exp.android.adaptiveIcon.monochromeImage,
        splash.image,
      ]) {
        assert.ok(existsSync(join(root, asset)), lane + ' names ' + asset + ', which is not there');
      }
      // Identity, links and everything else are the lane's own, flag or not.
      const without = resolveConfig(lane, false);
      for (const key of ['name', 'scheme', 'version', 'runtimeVersion', 'updates']) {
        assert.deepEqual(exp[key], without[key], key);
      }
      assert.deepEqual(exp.ios.bundleIdentifier, without.ios.bundleIdentifier);
      assert.deepEqual(exp.android.intentFilters, without.android.intentFilters);
    });
  }
});

for (const lane of ['preview', 'production']) {
  it('sets launch glyphs for ' + lane, async () => {
    const { withPlugins } = require('expo/config-plugins');
    const exp = resolveConfig(lane, true);
    const plugins = exp.plugins.filter((plugin) => {
      const name = Array.isArray(plugin) ? plugin[0] : plugin;
      return ['expo-status-bar', 'expo-splash-screen', './config/with-launch-bars.cjs'].includes(name);
    });
    const config = withPlugins({ ...exp, _internal: { projectRoot: root } }, plugins);
    const { modResults } = await config.mods.android.styles({
      ...config,
      modRequest: { projectRoot: root, platform: 'android' },
      modResults: { resources: { style: [{ $: { name: 'AppTheme' } }] } },
    });
    for (const name of ['Theme.App.SplashScreen', 'AppTheme']) {
      const theme = modResults.resources.style.find((style) => style.$.name === name);
      const flags = theme.item?.filter((item) => item.$.name === 'android:windowLightStatusBar') ?? [];
      assert.deepEqual(flags.map((flag) => flag._), [lane === 'preview' ? 'true' : 'false'], name);
    }
  });
}

describe('production Android R8 rules', () => {
  const { optimizedRules } = require('./with-optimized-r8.cjs');
  const line = '    proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"';
  it('changes only the default release rules and is idempotent', () => {
    const before = ['// proguard-android.txt', '  release {', line, '  }'].join('\n');
    const expected = before.replace(line, line.replace('android.txt', 'android-optimize.txt'));
    assert.equal(optimizedRules(before), expected);
    assert.equal(optimizedRules(expected), expected);
  });
  it('refuses to guess if the release template changes or has multiple rule sets', () => {
    assert.throws(() => optimizedRules('// ' + line), /ProGuard template/);
    assert.throws(() => optimizedRules(line + '\n' + line), /ProGuard template/);
  });
});
