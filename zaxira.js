/* 🛟 Kunlik zaxira: server buzilsa bot ma'lumotlari (bilim daftari, guruhlar, sozlamalar...) yo'qolmasin.
Har kecha 03:00 (Toshkent) da data/*.json -> bitta zaxira-YYYY-MM-DD.json.gz, egasiga ovozsiz yuboriladi;
chat to'lmasin deb kechagi zaxira xabari o'chiriladi (doim faqat eng oxirgisi turadi).
Ichida: {vaqt, fayllar: {"bilimlar.json": "<matn>", ...}} - tiklash: har faylni data/ ga qayta yozish. */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DATA = path.join(__dirname, 'data');
const SOAT = '03:00';
const HOLAT = 'zaxira-holat.json';

function yasash(papka = DATA) {
  const fayllar = {};
  for (const f of fs.readdirSync(papka)) {
    if (!f.endsWith('.json') || f === HOLAT) continue;
    const p = path.join(papka, f);
    try { if (fs.statSync(p).isFile()) fayllar[f] = fs.readFileSync(p, 'utf8'); } catch {}
  }
  const buf = zlib.gzipSync(Buffer.from(JSON.stringify({ vaqt: new Date().toISOString(), fayllar }), 'utf8'));
  return { buf, soni: Object.keys(fayllar).length };
}

const toshkent = (now) => {
  const s = new Date(now.getTime() + 5 * 3600 * 1000).toISOString();
  return { kun: s.slice(0, 10), soat: s.slice(11, 16) };
};

async function vaqtTekshir(now, papka, { yubor, ochir }) {
  const { kun, soat } = toshkent(now);
  const hp = path.join(papka, HOLAT);
  let h = {};
  try { h = JSON.parse(fs.readFileSync(hp, 'utf8')) || {}; } catch {}
  if (soat < SOAT || h.oxirgiKun === kun) return;
  const { buf, soni } = yasash(papka);
  const r = await yubor(buf, `zaxira-${kun}.json.gz`, `🛟 Kunlik zaxira (${kun}): ${soni} ta fayl, ${Math.ceil(buf.length / 1024)} KB.\nServer buzilsa - shu fayldan hammasi tiklanadi.`);
  if (!r || !r.ok) return; // keyingi daqiqada qayta urinadi
  if (h.msgId) await ochir(h.msgId).catch(() => {});
  fs.writeFileSync(hp, JSON.stringify({ oxirgiKun: kun, msgId: r.result && r.result.message_id }));
}

function start(chatId) {
  const tg = require('./telegram-api');
  const yordam = {
    yubor: (buf, nomi, izoh) => require('./klaviatura').hujjatYubor(chatId, buf, nomi, izoh, 'sendDocument', 'document', 'application/gzip', true), // ovozsiz - kechasi uyg'otmasin
    ochir: (mid) => tg.apiCall('deleteMessage', { chat_id: chatId, message_id: mid }),
  };
  const t = setInterval(() => {
    vaqtTekshir(new Date(), DATA, yordam).catch((e) => console.error('zaxira:', e.message));
  }, 60 * 1000);
  if (t.unref) t.unref();
}

module.exports = { yasash, vaqtTekshir, start };
