const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

// The system draws the starting window before AppCompat forces light mode.
// Use light glyphs on the production launch background until the route takes over.
module.exports = (config) =>
  withAndroidStyles(config, (mod) => {
    for (const name of ['Theme.App.SplashScreen', 'AppTheme']) {
      const parent = { name };
      if (!AndroidConfig.Styles.getStyleParent(mod.modResults, parent)) {
        throw new Error(`Missing Android launch theme: ${name}`);
      }
      AndroidConfig.Styles.assignStylesValue(mod.modResults, {
        parent,
        name: 'android:windowLightStatusBar',
        value: config.extra?.variant === 'production' ? 'false' : 'true',
        add: true,
      });
    }
    return mod;
  });
