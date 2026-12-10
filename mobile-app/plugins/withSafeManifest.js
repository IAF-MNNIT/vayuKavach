// Expo config plugin: Android hardening that survives `expo prebuild --clean`.
// 1. The image cropper bundled with expo-image-picker (com.canhub.cropper.CropImageActivity) is declared exported
//    without a permission, so any other app on the phone could start it. This app never crops, and its own launches
//    do not need the activity exported, so it is overridden to exported="false".
// 2. Data-extraction rules (Android 12+): cloud backup AND device-to-device transfer exclude all app data, so survey
//    responses waiting for upload never leave the phone that collected them (allowBackup=false alone does not cover
//    device-to-device transfer on Android 12+).
// 3. AsyncStorage database size 64 MB instead of the 6 MB default (offline photo reports must not fill it).
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, withGradleProperties } = require('@expo/config-plugins');

const NOT_EXPORTED = ['com.canhub.cropper.CropImageActivity'];
const RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="root" />
    <exclude domain="file" />
    <exclude domain="database" />
    <exclude domain="sharedpref" />
    <exclude domain="external" />
  </cloud-backup>
  <device-transfer>
    <exclude domain="root" />
    <exclude domain="file" />
    <exclude domain="database" />
    <exclude domain="sharedpref" />
    <exclude domain="external" />
  </device-transfer>
</data-extraction-rules>
`;

module.exports = function withSafeManifest(config) {
  config = withAndroidManifest(config, cfg => {
    const manifest = cfg.modResults.manifest;
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const app = manifest.application[0];
    app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    app.activity = app.activity || [];
    for (const name of NOT_EXPORTED) {
      let a = app.activity.find(x => x.$ && x.$['android:name'] === name);
      if (!a) { a = { $: { 'android:name': name } }; app.activity.push(a); }
      a.$['android:exported'] = 'false';
      a.$['tools:replace'] = 'android:exported';
    }
    return cfg;
  });
  config = withDangerousMod(config, ['android', async cfg => {
    const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'data_extraction_rules.xml'), RULES);
    return cfg;
  }]);
  config = withGradleProperties(config, cfg => {
    cfg.modResults = cfg.modResults.filter(p => !(p.type === 'property' && p.key === 'AsyncStorage_db_size_in_MB'));
    cfg.modResults.push({ type: 'property', key: 'AsyncStorage_db_size_in_MB', value: '64' });
    return cfg;
  });
  return config;
};
