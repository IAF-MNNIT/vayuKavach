// Expo config plugin: sign release builds with the permanent key in ../keys/keystore.properties.
// Survives `expo prebuild --clean`. If the properties file is missing, release falls back to the debug key.
const { withAppBuildGradle } = require('@expo/config-plugins');

const MARK = '// iaf-release-signing';

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, cfg => {
    let g = cfg.modResults.contents;
    if (g.includes(MARK)) return cfg;
    // 1. load the properties file at the top of android/app/build.gradle
    g = g.replace(/(apply plugin: "com\.facebook\.react")/, `$1
${MARK}
def iafKeyProps = new Properties()
def iafKeyFile = new File(rootProject.projectDir, "../../keys/keystore.properties")
if (iafKeyFile.exists()) { iafKeyFile.withInputStream { iafKeyProps.load(it) } }`);
    // 2. add a "release" signing config next to the generated "debug" one
    g = g.replace(/signingConfigs\s*\{/, `signingConfigs {
        release {
            if (iafKeyFile.exists()) {
                storeFile file(iafKeyProps['storeFile'])
                storePassword iafKeyProps['storePassword']
                keyAlias iafKeyProps['keyAlias']
                keyPassword iafKeyProps['keyPassword']
            }
        }`);
    // 3. point the release build type at it (template uses signingConfigs.debug)
    g = g.replace(/(buildTypes\s*\{[\s\S]*?\brelease\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/, '$1signingConfig iafKeyFile.exists() ? signingConfigs.release : signingConfigs.debug');
    cfg.modResults.contents = g;
    return cfg;
  });
};
