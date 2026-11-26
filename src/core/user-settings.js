const fs = require('fs');
const path = require('path');
const os = require('os');

const configDir = path.join(os.homedir(), '.config', 'opencluely');
const settingsPath = path.join(configDir, 'settings.json');

function readSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeSettings(settings) {
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const temporaryPath = `${settingsPath}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  });
  fs.renameSync(temporaryPath, settingsPath);
  try {
    fs.chmodSync(settingsPath, 0o600);
  } catch (_) {
    // Best effort: the file is created with a private mode already.
  }
}

module.exports = {
  get(key, fallback) {
    const settings = readSettings();
    return Object.prototype.hasOwnProperty.call(settings, key) ? settings[key] : fallback;
  },
  set(key, value) {
    const settings = readSettings();
    settings[key] = value;
    writeSettings(settings);
    return value;
  }
};
