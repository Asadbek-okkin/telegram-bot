/* 🖥 Serverlar: Oracle serverlarimiz holati va tahlili (2026-12-13).
Har server ichki tarmoqda server-holat xizmatini ishlatadi (http://10.0.0.x:8397, oracle-ovchi/server_holat.py):
disk, xotira, yuklama va serverdagi loyihalar (systemd xizmatlari avtomatik topiladi).
Bot har soat holatni data/serverlar-tarix.json ga yozadi (30 kun) - disk o'sishi va xotira tahlili shundan. */
const fs = require('fs');
const path = require('path');
const http = require('http');
const tg = require('./telegram-api');

const TUGMA = '🖥 Serverlar';
const SERVERLAR = [
  { nom: 'server-1', sarlavha: 'Server-1', ip: '79.76.105.138', url: 'http://10.0.0.194:8397/' },
  { nom: 'server-2', sarlavha: 'Server-2', ip: '92.6.245.60', url: 'http://10.0.0.9:8397/' },
];
const YORDAMCHI = /^(uygoq|server-holat|caddy|koprik-|avtobot-koprik|duckdns|qorovul|kunlik-zaxira|chegara)/;
const TARIX_FAYL = path.join(__dirname, 'data', 'serverlar-tarix.json');
const TARIX_KUN = 30;

function olish(url, ms = 8000) {
  return new Promise((resolve, reject) => {
    const r = http.get(url, { timeout: ms }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', reject);
  });
}

async function _yuklash() {
  return Promise.all(SERVERLAR.map(async (server) => {
    try { return { server, holat: await olish(server.url) }; } catch (e) { return { server, xato: e.message }; }
  }));
}

function chiziq(ulush, n = 10) {
  const t = Math.max(0, Math.min(n, Math.round(ulush * n)));
  return '▓'.repeat(t) + '░'.repeat(n - t);
}

function davomiylik(s) {
  if (s == null) return '';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} daq`;
  if (s < 86400) return `${Math.round(s / 3600)} soat`;
  return `${Math.round(s / 86400)} kun`;
}

function tarixOqi() {
  try { return JSON.parse(fs.readFileSync(TARIX_FAYL, 'utf8')); } catch { return []; }
}

function tarixYoz(natijalar, hozir = Math.floor(Date.now() / 1000)) {
  const tarix = tarixOqi().filter((x) => x.t > hozir - TARIX_KUN * 86400);
  for (const n of natijalar) {
    if (!n.holat) continue;
    tarix.push({ t: hozir, nom: n.server.nom, disk: n.holat.disk_gb.band, disk_jami: n.holat.disk_gb.jami, bosh_mb: n.holat.xotira_mb.bosh });
  }
  try { fs.writeFileSync(TARIX_FAYL, JSON.stringify(tarix)); } catch (e) { console.error('serverlar tarix:', e.message); }
}

// Disk kuniga qancha o'syapti, qachon to'ladi, xotira eng kam qancha bo'sh qolgan (oxirgi 7 kun)
function tahlil(tarix, nom) {
  const q = tarix.filter((x) => x.nom === nom).sort((a, b) => a.t - b.t);
  if (q.length < 2) return null;
  const songgi = q[q.length - 1];
  const bosh = q.find((x) => x.t >= songgi.t - 7 * 86400) || q[0];
  const kunlar = (songgi.t - bosh.t) / 86400;
  if (kunlar < 0.5) return null;
  const kunlik = Math.round(((songgi.disk - bosh.disk) / kunlar) * 100) / 100;
  const bosh_xotira = q.filter((x) => x.t >= songgi.t - 86400 && x.bosh_mb != null).map((x) => x.bosh_mb);
  return {
    disk_kunlik_gb: kunlik,
    tolish_kun: kunlik > 0 ? Math.round((songgi.disk_jami - songgi.disk) / kunlik) : null,
    min_bosh_mb: bosh_xotira.length ? Math.min(...bosh_xotira) : null,
  };
}

function serverMatni({ server, holat, xato }, tarix) {
  if (!holat) return `🔴 ${server.sarlavha} — ${server.ip}\n⚠️ javob bermadi (${xato || 'xato'})`;
  const d = holat.disk_gb, x = holat.xotira_mb;
  const loyihalar = holat.xizmatlar.filter((s) => !YORDAMCHI.test(s.unit));
  const yordamchi = holat.xizmatlar.filter((s) => YORDAMCHI.test(s.unit));
  const toxtagan = holat.xizmatlar.filter((s) => s.holat !== 'active');
  const qator = [
    `${toxtagan.length ? '🟡' : '🟢'} ${server.sarlavha} — ${server.ip}`,
    `⏱ ${davomiylik(holat.uptime_s)} uzluksiz · yuklama ${holat.yuklama[0].toFixed(2)} (${holat.cpu} yadro)`,
    `💽 Disk: ${chiziq(d.band / d.jami)} ${d.band} / ${d.jami} GB — ${(d.jami - d.band).toFixed(1)} GB bo'sh`,
    `🧠 Xotira: ${chiziq((x.jami - x.bosh) / x.jami)} ${x.bosh} MB bo'sh (${x.jami} dan)`,
    '📦 Loyihalar:',
    ...loyihalar.map((s) => `  ${s.holat === 'active' ? '✅' : '❌'} ${s.nom.replace(/ - .*$/, '').slice(0, 60)}`
      + (s.holat === 'active' ? ` — ${s.xotira_mb ?? '?'} MB, ${davomiylik(s.ishlayapti_s)}` : ` — ${s.holat}`)),
    `🔧 Yordamchi xizmatlar: ${yordamchi.length} ta` + (yordamchi.some((s) => s.holat !== 'active') ? ' (bittasi ishlamayapti!)' : ', hammasi ishlayapti'),
  ];
  for (const [k, v] of Object.entries(holat.loglar || {})) if (v) qator.push(`🔎 ${k}: ${v.replace(/^\S+ \S+ /, '')}`);
  const t = tahlil(tarix, server.nom);
  if (t) {
    const disk = t.disk_kunlik_gb > 0.01
      ? `disk kuniga +${t.disk_kunlik_gb} GB, taxminan ${t.tolish_kun} kunda to'ladi`
      : "disk deyarli o'smayapti";
    qator.push(`📈 Tahlil (7 kun): ${disk}` + (t.min_bosh_mb != null ? `; 24 soatda xotira eng kam ${t.min_bosh_mb} MB bo'sh qoldi` : ''));
  }
  return qator.join('\n');
}

function matnYasa(natijalar, tarix = tarixOqi()) {
  const vaqt = new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
  return `🖥 Serverlarimiz holati (${vaqt})\n\n` + natijalar.map((n) => serverMatni(n, tarix)).join('\n\n');
}

const TUGMALAR = { inline_keyboard: [[{ text: '🔄 Yangilash', callback_data: 'srv:yangila' }]] };

async function handleText(chatId, text) {
  const t = String(text || '').trim();
  if (t !== TUGMA && !/^\/serverlar(@\w+)?$/i.test(t)) return false;
  const n = await module.exports._yuklash();
  await tg.sendMessage(chatId, matnYasa(n), { reply_markup: TUGMALAR });
  return true;
}

async function handleCallback(cq) {
  if (cq.data !== 'srv:yangila') return false;
  await tg.answerCallbackQuery(cq.id, { text: 'Yangilanmoqda…' });
  const n = await module.exports._yuklash();
  await tg.editMessageText(cq.message.chat.id, cq.message.message_id, matnYasa(n), { reply_markup: TUGMALAR }).catch(() => {});
  return true;
}

// Har soat tarixga yozib boradi (tahlil uchun)
function start() {
  const yoz = async () => { try { tarixYoz(await module.exports._yuklash()); } catch (e) { console.error('serverlar:', e.message); } };
  setTimeout(yoz, 60 * 1000);
  setInterval(yoz, 60 * 60 * 1000);
}

module.exports = { TUGMA, SERVERLAR, matnYasa, tahlil, handleText, handleCallback, start, _yuklash };
