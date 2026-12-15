/* 🖥 Serverlar: serverimiz holati va tahlili (2026-12-13; 15.12 dan Hetzner).
Har server server-holat xizmatini ishlatadi (http://127.0.0.1:8397, oracle-ovchi/server_holat.py):
disk, xotira, yuklama va serverdagi loyihalar (systemd xizmatlari avtomatik topiladi).
Bot har soat holatni data/serverlar-tarix.json ga yozadi (30 kun) - disk o'sishi va xotira tahlili shundan. */
const fs = require('fs');
const path = require('path');
const http = require('http');
const tg = require('./telegram-api');

const TUGMA = '🖥 Serverlar';
// 15.12: botlar Hetzner'ga qaytdi (Oracle - zaxira). Hetzner Sirojiddin bilan umumiy: server-holat
// u yerda faqat bizning xizmatlarni ko'rsatadi (/etc/server-holat/faqat).
const SERVERLAR = [
  { nom: 'hetzner', sarlavha: 'Hetzner (Sirojiddin bilan umumiy)', ip: '65.21.3.105', url: 'http://127.0.0.1:8397/' },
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
  const qz = holat.qarshi_zaxira;
  if (qz) {
    const boshqa = SERVERLAR.find((x) => x.nom !== server.nom);
    const nom = boshqa ? boshqa.sarlavha : 'Boshqa server';
    if (!qz.oxirgi) qator.push(`🗄 ${nom} zaxirasi: hali kelmagan (har kuni 21:00 da keladi)`);
    else {
      const yosh = Math.floor(Date.now() / 1000) - qz.oxirgi;
      qator.push(yosh > 36 * 3600
        ? `⚠️ ${nom} zaxirasi eskirgan: oxirgisi ${Math.round(yosh / 86400)} kun oldin`
        : `🗄 ${nom} zaxirasi shu yerda: ${qz.soni} ta, oxirgisi ${davomiylik(yosh)} oldin`);
    }
  }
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

const TUGMALAR = { inline_keyboard: [[{ text: '🔄 Yangilash', callback_data: 'srv:y' }, { text: '🛠 Boshqarish', callback_data: 'srv:b' }]] };
const ORQAGA = (data = 'srv:b') => [{ text: '⬅️ Orqaga', callback_data: data }];

// Boshqarish so'rovi: /log (GET) yoki /qayta (POST), X-Kalit bilan (serverda ruxsat ro'yxati va sudoers ham tekshiradi)
function _amal(server, yol, unit, usul = 'GET') {
  return new Promise((resolve, reject) => {
    const r = http.request(`${server.url.replace(/\/$/, '')}${yol}?unit=${encodeURIComponent(unit)}`, {
      method: usul, timeout: 20000, headers: { 'X-Kalit': process.env.SERVER_HOLAT_KALIT || '' },
    }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', reject);
    r.end();
  });
}

async function boshqaruvMenyu() {
  const natijalar = await module.exports._yuklash();
  const qatorlar = [];
  natijalar.forEach((n, i) => {
    if (!n.holat) return;
    const ruxsat = new Set(n.holat.boshqariladi || []);
    for (const x of n.holat.xizmatlar) {
      if (!ruxsat.has(x.unit)) continue;
      qatorlar.push([{ text: `${x.holat === 'active' ? '✅' : '❌'} ${n.server.sarlavha}: ${x.nom.replace(/ - .*$/, '').slice(0, 40)}`, callback_data: `srv:p:${i}:${x.unit}` }]);
    }
  });
  qatorlar.push(ORQAGA('srv:y'));
  return { matn: "🛠 Qaysi loyihani boshqaramiz?\n\nTanlang: oxirgi xatolarini ko'rish yoki qayta yoqish.", tugma: { inline_keyboard: qatorlar } };
}

async function boshqaruv(cq) {
  const [, amal, i, unit] = cq.data.split(':');
  const server = SERVERLAR[Number(i)];
  const tahrir = (matn, qatorlar) => tg.editMessageText(cq.message.chat.id, cq.message.message_id, matn, { reply_markup: { inline_keyboard: qatorlar } }).catch(() => {});
  if (!server || !/^[a-z0-9-]+$/.test(unit || '')) return true;
  const nomi = `${unit} (${server.sarlavha})`;
  if (amal === 'p') {
    return tahrir(`⚙️ ${nomi}`, [
      [{ text: '📜 Oxirgi xatolar', callback_data: `srv:l:${i}:${unit}` }, { text: '🔄 Qayta yoqish', callback_data: `srv:r:${i}:${unit}` }],
      ORQAGA(),
    ]);
  }
  if (amal === 'l') {
    let matn;
    try {
      const r = await module.exports._amal(server, '/log', unit);
      if (r.xato) matn = `⚠️ ${nomi}: ${r.xato}`;
      else {
        const sarlavha = r.xato_bor ? `📜 ${nomi} — oxirgi 3 kundagi xatolar:` : `✅ ${nomi} — 3 kunda xato topilmadi. Oxirgi yozuvlar:`;
        matn = `${sarlavha}\n\n${(r.qatorlar || []).join('\n')}`.slice(0, 3900);
      }
    } catch (e) { matn = `⚠️ ${server.sarlavha} javob bermadi: ${e.message}`; }
    return tahrir(matn, [[{ text: '🔄 Qayta yoqish', callback_data: `srv:r:${i}:${unit}` }], ORQAGA(`srv:p:${i}:${unit}`)]);
  }
  if (amal === 'r') {
    return tahrir(`❓ ${nomi} ni qayta yoqaymi?\n\nBir necha soniya ishlamay turadi.`, [
      [{ text: '✅ Ha, qayta yoq', callback_data: `srv:R:${i}:${unit}` }, { text: "❌ Yo'q", callback_data: `srv:p:${i}:${unit}` }],
    ]);
  }
  if (amal === 'R') {
    // O'zimizni (claude-asadbek-bot) qayta yoqsak javobni ko'rmay qolamiz - shuning uchun matn avval yoziladi
    await tahrir(`🔄 ${nomi} qayta yoqilmoqda… 15 soniyadan keyin «🔄 Yangilash» bosing.`, [[{ text: '🔄 Yangilash', callback_data: 'srv:y' }]]);
    try {
      const r = await module.exports._amal(server, '/qayta', unit, 'POST');
      if (!r.ok) await tahrir(`⚠️ ${nomi} qayta yoqilmadi: ${r.xato || 'xato'}`, [ORQAGA()]);
    } catch (e) {
      if (unit !== 'claude-asadbek-bot') await tahrir(`⚠️ ${server.sarlavha} javob bermadi: ${e.message}`, [ORQAGA()]);
    }
  }
  return true;
}

async function handleText(chatId, text) {
  const t = String(text || '').trim();
  if (t !== TUGMA && !/^\/serverlar(@\w+)?$/i.test(t)) return false;
  const n = await module.exports._yuklash();
  await tg.sendMessage(chatId, matnYasa(n), { reply_markup: TUGMALAR });
  return true;
}

async function handleCallback(cq) {
  const data = cq.data || '';
  if (!data.startsWith('srv:')) return false;
  await tg.answerCallbackQuery(cq.id, { text: '⏳' }).catch(() => {});
  if (data === 'srv:y' || data === 'srv:yangila') {
    const n = await module.exports._yuklash();
    await tg.editMessageText(cq.message.chat.id, cq.message.message_id, matnYasa(n), { reply_markup: TUGMALAR }).catch(() => {});
  } else if (data === 'srv:b') {
    const m = await boshqaruvMenyu();
    await tg.editMessageText(cq.message.chat.id, cq.message.message_id, m.matn, { reply_markup: m.tugma }).catch(() => {});
  } else {
    await boshqaruv(cq);
  }
  return true;
}

// Har soat tarixga yozib boradi (tahlil uchun)
function start() {
  const yoz = async () => { try { tarixYoz(await module.exports._yuklash()); } catch (e) { console.error('serverlar:', e.message); } };
  setTimeout(yoz, 60 * 1000);
  setInterval(yoz, 60 * 60 * 1000);
}

module.exports = { TUGMA, SERVERLAR, matnYasa, tahlil, handleText, handleCallback, start, _yuklash, _amal };
