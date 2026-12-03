const fs = require('fs');
const path = require('path');

/**
 * Dynamically configures `android.googleServicesFile` for Firebase / FCM during Expo prebuild
 * when `google-services.json` is present locally or provided via `GOOGLE_SERVICES_JSON` in CI/EAS,
 * without breaking `expo prebuild` or `expo config --type introspect` when secrets are absent.
 */
module.exports = function withGoogleServices(config) {
  const projectRoot = path.resolve(__dirname, '..');
  const localGoogleServicesPath = path.join(projectRoot, 'google-services.json');
  const envValue = process.env.GOOGLE_SERVICES_JSON ? process.env.GOOGLE_SERVICES_JSON.trim() : '';

  let resolvedFile = null;

  if (envValue) {
    if (fs.existsSync(envValue)) {
      resolvedFile = envValue;
    } else {
      let rawJson = envValue;
      if (!rawJson.startsWith('{')) {
        try {
          rawJson = Buffer.from(envValue, 'base64').toString('utf8').trim();
        } catch {
          rawJson = '';
        }
      }
      if (rawJson.startsWith('{')) {
        try {
          JSON.parse(rawJson);
          fs.writeFileSync(localGoogleServicesPath, rawJson, 'utf8');
          resolvedFile = './google-services.json';
        } catch {
          // Ignore malformed GOOGLE_SERVICES_JSON so prebuild falls back gracefully
        }
      }
    }
  }

  if (!resolvedFile && fs.existsSync(localGoogleServicesPath)) {
    resolvedFile = './google-services.json';
  }

  if (resolvedFile) {
    config.android = {
      ...(config.android || {}),
      googleServicesFile: resolvedFile,
    };
  }

  return config;
};
