// Expo config plugin: Android hardening that survives `expo prebuild --clean`.
// 1. The image cropper bundled with expo-image-picker (com.canhub.cropper.CropImageActivity) is declared exported
//    without a permission, so any other app on the phone could start it. This app never crops, and its own launches
//    do not need the activity exported, so it is overridden to exported="false".
// 2. Data-extraction rules (Android 12+): cloud backup AND device-to-device transfer exclude all app data, so survey
//    responses waiting for upload never leave the phone that collected them (allowBackup=false alone does not cover
//    device-to-device transfer on Android 12+).
// 3. AsyncStorage database size 64 MB instead of the 6 MB default (offline photo reports must not fill it).
// 4. HTTPS with a certificate of an internal authority: apps trust only the authorities Android ships with, not those a
//    user installs. The certificates in mobile-app/certs (*.crt, *.cer, *.pem) are therefore built into the app, which
//    then trusts them as well. Without that folder nothing changes.
const fs = require('fs');
const path = require('path');
const { X509Certificate } = require('crypto');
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

// every certificate in mobile-app/certs on its own: { file, cert }
const certificate = (f, data) => { try { return new X509Certificate(data); } catch (e) { throw new Error(`mobile-app/certs/${f} is not a certificate (${e.message})`); } };
function authorities(projectRoot) {
  const dir = path.join(projectRoot, 'certs'), list = [];
  if (!fs.existsSync(dir)) return list;
  for (const f of fs.readdirSync(dir).filter(n => /\.(crt|cer|pem)$/i.test(n)).sort()) {
    const raw = fs.readFileSync(path.join(dir, f)), text = raw.toString('latin1');
    if (/PRIVATE KEY/.test(text)) throw new Error(`mobile-app/certs/${f} contains a private key. Only the certificate of the authority belongs there.`);
    for (const one of text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [raw]) list.push({ file: f, cert: certificate(f, one) });
  }
  return list;
}
const CA_FILE = /^server_ca_\d+\.pem$/;
// http:// stays possible, as without this file: the server address decides
const trust = n => `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors>
      <certificates src="system" />
${Array.from({ length: n }, (_, i) => `      <certificates src="@raw/server_ca_${i + 1}" />`).join('\n')}
    </trust-anchors>
  </base-config>
</network-security-config>
`;

module.exports = function withSafeManifest(config) {
  config = withAndroidManifest(config, cfg => {
    const manifest = cfg.modResults.manifest;
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const app = manifest.application[0];
    app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    if (authorities(cfg.modRequest.projectRoot).length) app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    else delete app.$['android:networkSecurityConfig'];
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
    const res = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
    const dir = path.join(res, 'xml'), raw = path.join(res, 'raw'), policy = path.join(dir, 'network_security_config.xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'data_extraction_rules.xml'), RULES);
    // what an earlier build left behind goes first
    if (fs.existsSync(raw)) fs.readdirSync(raw).filter(f => CA_FILE.test(f)).forEach(f => fs.unlinkSync(path.join(raw, f)));
    fs.rmSync(policy, { force: true });
    const list = authorities(cfg.modRequest.projectRoot);
    if (list.length) {
      fs.mkdirSync(raw, { recursive: true });
      list.forEach(({ file, cert }, i) => {
        fs.writeFileSync(path.join(raw, `server_ca_${i + 1}.pem`), cert.toString()); // only the certificate, no remarks around it
        console.log(`  The app will trust ${cert.subject.replace(/\n/g, ', ')} until ${cert.validTo} (mobile-app/certs/${file})`);
      });
      fs.writeFileSync(policy, trust(list.length));
    }
    return cfg;
  }]);
  config = withGradleProperties(config, cfg => {
    cfg.modResults = cfg.modResults.filter(p => !(p.type === 'property' && p.key === 'AsyncStorage_db_size_in_MB'));
    cfg.modResults.push({ type: 'property', key: 'AsyncStorage_db_size_in_MB', value: '64' });
    return cfg;
  });
  return config;
};
