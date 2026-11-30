'use strict';
// Screenshot dokumentasi (docs/img) dari profil TERISOLASI berisi data contoh saja —
// bukan dari app harian owner, jadi tidak ada chat/nama asli yang ikut ter-commit.
// Repo publik: setiap view WhatsApp yang ikut terekam DISENSOR (mozaik) di memori sebelum
// digabung — gambar WA mentah tidak pernah ditulis ke disk.
// Jalankan: node scripts/docs-shots.js
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, timeout, label) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { if (await check()) return; } catch { /* belum siap */ } await pause(150); }
  throw new Error(`docs-shots timeout: ${label}`);
}
const evaluate = (wc, code) => wc.executeJavaScript(code, true);
// capturePage bisa mengambil frame lama → tunggu frame baru tergambar (2 rAF) + jeda.
const settle = async wc => { await evaluate(wc, 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))'); await pause(400); };

const SAMPLE_SUMMARY = [
  '**Grup Contoh Tim Gudang**',
  '- Topik: jadwal bongkar muat Senin dipindah ke pukul 09.00.',
  '- Keputusan: stok kardus dipesan 200 lembar lewat vendor biasa.',
  '- Belum terjawab: siapa yang piket Sabtu depan?',
  '- Menyebut kamu: Andi minta konfirmasi invoice Oktober.',
  '',
  '**Grup Contoh Keluarga**',
  '- tidak ada aktivitas',
].join('\n');
const MOSAIC_DIP = 24; // ukuran blok sensor (px layar) — teks/foto/QR tidak terbaca

// Gabungkan shell + semua view yang tampil (urut z-order) jadi satu gambar jendela.
// View WhatsApp: diperkecil ke 1/MOSAIC_DIP DI MAIN PROCESS lalu digambar ulang tanpa
// smoothing → mozaik + label "disensor". Yang keluar dari main hanya versi mozaik.
async function windowShot({ win, isWhatsApp, file }) {
  const content = win.getContentBounds();
  const base = await win.webContents.capturePage();
  const scale = base.getSize().width / content.width;
  const layers = [{ url: base.toDataURL(), x: 0, y: 0, w: content.width, h: content.height, censor: false }];
  for (const view of win.contentView.children) {
    if (!view.getVisible?.() || !view.webContents || view.webContents.isDestroyed()) continue;
    const b = view.getBounds();
    if (b.width < 2 || b.height < 2) continue;
    let image = await view.webContents.capturePage();
    const censor = isWhatsApp(view);
    if (censor) image = image.resize({ width: Math.max(4, Math.round(b.width / MOSAIC_DIP)), height: Math.max(4, Math.round(b.height / MOSAIC_DIP)), quality: 'good' });
    layers.push({ url: image.toDataURL(), x: b.x, y: b.y, w: b.width, h: b.height, censor });
  }
  const composer = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { contextIsolation: true, sandbox: true, javascript: true } });
  try {
    await composer.loadURL('about:blank');
    const png = await composer.webContents.executeJavaScript(`(async ({ layers, scale, width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      const load = url => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = url; });
      for (const layer of layers) {
        const img = await load(layer.url);
        const [x, y, w, h] = [layer.x, layer.y, layer.w, layer.h].map(v => Math.round(v * scale));
        ctx.imageSmoothingEnabled = !layer.censor; // sensor: blok tajam, bukan blur yang bisa ditebak
        ctx.drawImage(img, x, y, w, h);
        if (!layer.censor) continue;
        ctx.fillStyle = 'rgba(17, 27, 33, 0.55)';
        ctx.fillRect(x, y, w, h);
        const text = 'WhatsApp — disensor';
        ctx.font = \`600 \${Math.round(15 * scale)}px -apple-system, "Segoe UI", system-ui, sans-serif\`;
        const tw = ctx.measureText(text).width, pad = 14 * scale, bh = 34 * scale;
        const bx = x + (w - tw) / 2 - pad, by = y + (h - bh) / 2;
        ctx.fillStyle = 'rgba(11, 20, 26, 0.92)';
        ctx.beginPath(); ctx.roundRect(bx, by, tw + pad * 2, bh, 10 * scale); ctx.fill();
        ctx.fillStyle = '#e9edef'; ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + pad, by + bh / 2);
      }
      return canvas.toDataURL('image/png');
    })(${JSON.stringify({ layers, scale, width: content.width, height: content.height })})`);
    fs.writeFileSync(file, Buffer.from(png.split(',')[1], 'base64'));
  } finally { composer.destroy(); }
}

module.exports = async function docsShots({ win, accounts, agent, settingsView, openSettings, setActive, backend, invalidateLookup, lock, dir }) {
  fs.mkdirSync(dir, { recursive: true });
  const shot = async (wc, name) => fs.writeFileSync(path.join(dir, `${name}.png`), (await wc.capturePage()).toPNG());
  const isWhatsApp = view => accounts.some(account => account.view === view);
  const shotWindow = name => windowShot({ win, isWhatsApp, file: path.join(dir, `${name}.png`) });
  await until(() => evaluate(settingsView.wc, '!!window.neko && !!document.getElementById("schedule-list")'), 20000, 'settings renderer');
  await until(() => evaluate(agent.wc, '!!globalThis.__nekoScheduled'), 20000, 'agent panel');
  if (!accounts.length) throw new Error('docs-shots: profil contoh tanpa akun');

  // Arsip contoh: beberapa grup supaya daftar centang Jadwal Agent terisi (data fiktif).
  const sample = [['Grup Contoh Tim Gudang', 14], ['Grup Contoh Keluarga', 6], ['Grup Contoh Vendor', 9], ['Grup Contoh Arisan RT', 3]];
  const messages = sample.flatMap(([chat, n], gi) => Array.from({ length: n }, (_, i) => ({ id: `docs-${gi}-${i}`, chat, sender: 'Contoh', text: 'pesan contoh', timestamp: new Date(Date.now() - (gi * 3 + i) * 3600e3).toISOString(), isGroup: true, fromMe: false })));
  await fetch(`${backend.ingestUrl}/ingest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: '6281200000001@c.us', messages }) });

  // 1) Jendela utama: sidebar + akun WA (kiri, DISENSOR) + WA Engine di-dock kanan.
  setActive(accounts[0].id);
  await until(() => evaluate(agent.wc, 'new URLSearchParams(location.hash.slice(1)).has("s")'), 15000, 'sesi agent akun');
  await pause(2500); // WA Web memuat halaman (isinya tetap disensor)
  await evaluate(agent.wc, `(() => {
    const key = new URLSearchParams(location.hash.slice(1)).get('s');
    const s = __nekoSessions.get(key);
    const row = (cls, text) => { const el = document.createElement('div'); el.className = 'row ' + cls; el.innerHTML = chatUI.renderRich(text); s.pane.appendChild(el); };
    row('user', 'Ada yang perlu aku tindak lanjuti dari grup kerja hari ini?');
    row('agent', 'Dari arsip hari ini ada 2 hal:\\n- **Grup Contoh Tim Gudang**: Andi minta konfirmasi invoice Oktober.\\n- **Grup Contoh Vendor**: penawaran harga kardus menunggu jawabanmu.');
    __nekoScheduled({ key, name: 'Rangkum grup pagi', status: 'ok', text: ${JSON.stringify(SAMPLE_SUMMARY)} });
    return true;
  })()`);
  const sampleStatus = `document.getElementById('modelinfo').textContent = 'model-contoh · 12.480 pesan'; document.getElementById('dot').className = 'ok'; true`; // profil contoh tanpa LLM
  await evaluate(agent.wc, sampleStatus);
  await settle(agent.wc);
  await shotWindow('jendela-utama');

  // 2) Tab Agent penuh — sesi akun terakhir tetap terbawa (percakapan contoh yang sama).
  setActive('agent');
  await pause(800);
  await evaluate(agent.wc, sampleStatus);
  await settle(agent.wc);
  await shot(agent.wc, 'wa-engine');

  // 3) Settings per section (bahasa Indonesia), dengan contoh jadwal di profil temp.
  await until(async () => { invalidateLookup(); return (await evaluate(settingsView.wc, 'window.neko.getSettings()')).scheduleGroups?.length >= sample.length; }, 15000, 'sample groups archived');
  await evaluate(settingsView.wc, `window.neko.saveSettings({ schedules: { items: [{ id: 'j-contoh', name: 'Rangkum grup pagi', enabled: true, time: '07:00', account: '6281200000001@c.us', chats: ['Grup Contoh Tim Gudang', 'Grup Contoh Keluarga'], prompt: 'Fokus ke hal yang perlu aku tindak lanjuti.', sendSelf: true }] } }).then(p => { P = p; renderSchedules(); return true; })`);
  openSettings();
  await until(() => settingsView.view.getVisible(), 5000, 'settings open');
  await evaluate(settingsView.wc, `window.neko.saveSettings({ lang: 'id' })`);
  await pause(600);
  for (const [key, name] of [['general', 'settings-umum'], ['reader', 'settings-reader'], ['privacy', 'settings-privasi'], ['integrations', 'settings-integrasi'], ['llm', 'settings-llm-agent'], ['schedule', 'settings-jadwal'], ['about', 'settings-tentang']]) {
    await evaluate(settingsView.wc, `document.getElementById('nav-${key}').click()`);
    await until(() => evaluate(settingsView.wc, `!document.getElementById('panel-${key}').hidden`), 5000, `show ${key}`);
    await evaluate(settingsView.wc, `document.querySelector('main').scrollTop = 0; true`);
    // Jangan bocorkan jaringan mesin pembuat docs: IP Tailscale asli & port ephemeral → nilai contoh.
    // AI Pack = modul privat (build publik tidak punya) → kotaknya tidak ikut di docs publik.
    await evaluate(settingsView.wc, `(() => {
      const ip = document.getElementById('mcp-tailscale'); if (ip) ip.textContent = ip.textContent.replace(/100\\.\\d+\\.\\d+\\.\\d+/g, '100.64.0.1');
      const st = document.getElementById('integrations-status'); st.textContent = st.textContent.replace(/127\\.0\\.0\\.1:\\d+/g, '127.0.0.1:4319'); st.title = '';
      const pack = document.getElementById('aipack-box'); if (pack) pack.hidden = true;
      return true; })()`);
    await settle(settingsView.wc);
    await pause(200);
    await shot(settingsView.wc, name);
  }

  // 4) Kunci aplikasi (#58): overlay di dalam jendela, view lain tersembunyi. Password uji
  // dibuat acak oleh scripts/docs-shots.js dan ikut terhapus bersama profil temp.
  if (!lock.lock()) throw new Error('docs-shots: password uji belum terpasang');
  await until(() => !!lock.view && !lock.view.webContents.isLoading(), 10000, 'lock view');
  await until(() => evaluate(lock.view.webContents, "document.getElementById('submit').textContent.trim().length > 0"), 10000, 'lock strings');
  lock.cover();
  await settle(lock.view.webContents);
  await shotWindow('kunci-app');
  lock.dispose(); // lepas kunci supaya app.quit() tidak ditolak

  console.log(`[docs-shots] PASS ${fs.readdirSync(dir).filter(file => file.endsWith('.png')).length} screenshots → ${dir}`);
};
