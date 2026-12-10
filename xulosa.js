/* 🌅 Ertalabki xulosa: har kuni 08:00 (Toshkent) da egasiga bitta xabar.
Kompyuterdan (kuzatuvchi, amal: "xulosa"): kameralar (D:\kamera-nazorat\holat.json), ofis kompyuterlari va CNC
(IP Connect nomlar.txt ro'yxati - ping). Serverdan: kechagi faoliyat, tasdiq kutayotgan bilimlar, botlar holati.
Kompyuter o'chiq bo'lsa - shu aytiladi, server qismi baribir keladi. Istalgan vaqtda: /xulosa */
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, 'data');
const SOAT = '08:00';
const HOLAT = 'xulosa-holat.json';
const CHAT_ID = '313364362';

const toshkent = (now) => {
  const s = new Date(now.getTime() + 5 * 3600 * 1000).toISOString();
  return { kun: s.slice(0, 10), soat: s.slice(11, 16) };
};
const royxat = (a, n = 8) => (a.length > n ? `${a.slice(0, n).join(', ')} va yana ${a.length - n} ta` : a.join(', '));

function matnYasash({ pc, kecha = {}, bilimKutilmoqda = 0, botlar }) {
  let m = '🌅 Xayrli tong! Ertalabki xulosa\n';
  if (pc && pc.ok) {
    const k = pc.kameralar;
    if (k && k.jami) {
      m += `\n📹 Kameralar: ${k.jami - k.ochiq.length}/${k.jami} ishlayapti`;
      if (k.ochiq.length) m += `\n      ⚠️ O'chiq: ${royxat(k.ochiq)}`;
    } else m += "\n📹 Kameralar: ma'lumot yo'q";
    const p = pc.kompyuterlar;
    if (p && p.jami) {
      m += `\n🖥 Ofis kompyuterlari: ${p.yoniq.length}/${p.jami} yoniq`;
      const rover = [...p.yoniq, ...p.ochiq].find((x) => /rover/i.test(x));
      if (rover) m += `\n🪚 CNC (Rover): ${p.yoniq.includes(rover) ? 'yoniq, ishlayapti' : "o'chiq"}`;
      const doim = p.ochiq.filter((x) => /doim yoniq/i.test(x));
      if (doim.length) m += `\n      ⚠️ Doim yoniq turishi kerak, lekin o'chiq: ${doim.join(', ')}`;
    }
  } else {
    m += `\n💻 Kompyuter o'chiq yoki javob bermadi — kameralar, ofis kompyuterlari va CNC holatini ko'rib bo'lmadi.`;
  }
  if (botlar && botlar.jami) {
    m += `\n\n🛡 Botlar: ${botlar.yoniq}/${botlar.jami} ishlayapti`;
    if (botlar.toxtagan.length) m += `\n      ⚠️ To'xtagan: ${botlar.toxtagan.join(', ')}`;
  }
  const jami = Object.values(kecha).reduce((s, x) => s + (Number(x) || 0), 0);
  m += `\n📊 Kecha: ${jami} ta amal${kecha.claude_xabar ? ` (Claude'ga ${kecha.claude_xabar} ta xabar)` : ''}`;
  m += bilimKutilmoqda ? `\n📚 Tasdiq kutayotgan bilimlar: ${bilimKutilmoqda} ta — «📚 Bilimlar»` : '';
  return m.slice(0, 3900);
}

async function serverQismi() {
  let kecha = {};
  try {
    const d = JSON.parse(fs.readFileSync(path.join(DATA, 'faoliyat.json'), 'utf8'));
    const k = toshkent(new Date(Date.now() - 24 * 3600 * 1000)).kun;
    kecha = (d.kunlar && d.kunlar[k]) || {};
  } catch {}
  let botlar = null;
  try {
    const t = await require('./botlar').guruhHolati();
    const f = t.match(/Faol:\s*(\d+)\/(\d+)/);
    const satrlar = t.split('\n');
    const toxtagan = [];
    satrlar.forEach((s, i) => { if (/TO'XTAGAN/.test(s) && i > 0) toxtagan.push(satrlar[i - 1].replace(/^\S+\s+\S+\s+/, '').trim()); });
    if (f) botlar = { yoniq: Number(f[1]), jami: Number(f[2]), toxtagan };
  } catch {}
  let bilimKutilmoqda = 0;
  try { bilimKutilmoqda = require('./bilim').royxat('kutilmoqda').length; } catch {}
  return { kecha, bilimKutilmoqda, botlar };
}

async function yasa({ buyruq, serverQismi: sq }) {
  const [pc, s] = await Promise.all([buyruq({ amal: 'xulosa' }, 90 * 1000).catch((e) => ({ ok: false, xato: e.message })), sq()]);
  return matnYasash({ pc, ...s });
}

async function vaqtTekshir(now, papka, yordam) {
  const { kun, soat } = toshkent(now);
  const hp = path.join(papka, HOLAT);
  let h = {};
  try { h = JSON.parse(fs.readFileSync(hp, 'utf8')) || {}; } catch {}
  if (soat < SOAT || h.oxirgiKun === kun) return;
  fs.writeFileSync(hp, JSON.stringify({ oxirgiKun: kun })); // avval belgilaymiz - kompyuter 90 s kutilganda qayta boshlanmasin
  await yordam.yubor(await yasa(yordam));
}

function yordamchi() {
  return {
    buyruq: (b, ms) => require('./claude-sessiya').kuzatuvchigaBuyruq(b, ms),
    yubor: (m) => require('./telegram-api').sendMessage(CHAT_ID, m),
    serverQismi,
  };
}

async function handleText(chatId, text) {
  if (String(chatId) !== CHAT_ID || !/^\/xulosa(@\w+)?$/i.test(String(text || '').trim())) return false;
  const y = yordamchi();
  await y.yubor('🌅 Xulosa tayyorlanmoqda (kompyuterdan ma\'lumot olinmoqda)…');
  yasa(y).then((m) => y.yubor(m)).catch((e) => console.error('/xulosa:', e.message)); // fonda - bot kutib qolmasin
  return true;
}

function start() {
  const y = yordamchi();
  const t = setInterval(() => { vaqtTekshir(new Date(), DATA, y).catch((e) => console.error('xulosa:', e.message)); }, 60 * 1000);
  if (t.unref) t.unref();
}

module.exports = { matnYasash, vaqtTekshir, handleText, start };
