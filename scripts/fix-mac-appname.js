// ponytail: patch Info.plist Electron dev (menu bar/dock macOS baca nama dari bundle,
// bukan package.json) — saat rilis electron-builder membuat bundle sendiri, script ini
// tak dipanggil. Upgrade path: hapus kalau dev via build packaged.
// #64: daftarkan juga skema deep link nekochannel:// (login AI Pack) di CFBundleURLTypes —
// di macOS setAsDefaultProtocolClient hanya sah untuk skema yang dideklarasikan bundle.
// Rilis: package.json build.protocols. Jalankan saat Nekochannel dev TIDAK sedang berjalan
// (bundle di-sign ulang).
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'Electron.app');
const plist = path.join(app, 'Contents', 'Info.plist');
if (process.platform !== 'darwin' || !fs.existsSync(plist)) return void 0;

const pb = (cmd) => `/usr/libexec/PlistBuddy -c '${cmd}' '${plist}'`;
const set = (k, v) => execSync(`${pb(`Set :${k} ${v}`)} 2>/dev/null || ${pb(`Add :${k} string ${v}`)}`);
set('CFBundleName', 'Nekochannel');
set('CFBundleDisplayName', 'Nekochannel');
const SCHEME = 'nekochannel';
let hasScheme = false;
try { hasScheme = execSync(`${pb('Print :CFBundleURLTypes:0:CFBundleURLSchemes:0')} 2>/dev/null`).toString().trim() === SCHEME; } catch { /* belum ada */ }
if (!hasScheme) {
  try { execSync(`${pb('Delete :CFBundleURLTypes')} 2>/dev/null`); } catch { /* belum ada */ }
  for (const cmd of ['Add :CFBundleURLTypes array', 'Add :CFBundleURLTypes:0 dict', 'Add :CFBundleURLTypes:0:CFBundleURLName string Nekochannel',
    'Add :CFBundleURLTypes:0:CFBundleURLSchemes array', `Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string ${SCHEME}`]) execSync(pb(cmd));
}
// plist berubah = seal signature rusak → re-sign ad-hoc (wajib di Apple Silicon)
execSync(`codesign --force --deep --sign - '${app}' 2>/dev/null`);
// LaunchServices membaca ulang Info.plist (skema baru langsung dikenal)
try { execSync(`/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f '${app}'`); } catch { /* opsional */ }
console.log(`[fix-mac-appname] Info.plist → Nekochannel + skema ${SCHEME}://`);
