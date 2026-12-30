const { withAppBuildGradle } = require('expo/config-plugins');

// Expo SDK 57 enables R8 but its legacy default rules still include -dontoptimize.
// Leave custom keep rules and all other Gradle settings intact.
function optimizedRules(source) {
  const rule = /^(\s*proguardFiles\s+getDefaultProguardFile\(\s*['"])proguard-android(?:-optimize)?\.txt(['"]\s*\))/gm;
  if (source.match(rule)?.length !== 1) {
    throw new Error('Review the Android release ProGuard template before building.');
  }
  return source.replace(rule, '$1proguard-android-optimize.txt$2');
}

module.exports = (config) =>
  withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = optimizedRules(mod.modResults.contents);
    return mod;
  });
module.exports.optimizedRules = optimizedRules;
