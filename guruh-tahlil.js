// 🧾 Guruh yozishmalari tahlili: bot guruhlardagi matnli xabarlarni oxirgi 48 soat davomida eslab qoladi
// (data/guruh-yozishma.json, git'da emas). Egasi so'rasa AI qisqa xulosa chiqaradi: asosiy mavzular,
// kelishuvlar, muammolar, kim nima qilishi kerak. Xulosa faqat egasiga - shaxsiy chatga ketadi.
//   guruhda: /tahlil       (yoki /tahlil 6 - oxirgi 6 soat) - buyruq o'chiriladi, guruhga hech narsa yozilmaydi
//   shaxsiy chatda: /tahlil - xabari bor guruhlar ro'yxati, tugmani bosib tanlanadi
const fs = require('fs');
const path = require('path');
const tg = require('./telegram-api');

const CHAT_ID = '313364362';
const SOAT = 3600e3;
const SAQLASH = 48 * SOAT;
const GURUH_MAX = 500; // har guruhda eng ko'pi shuncha xabar
const TAHLIL_BELGI = 30000; // AI'ga beriladigan yozishma hajmi (oxiridan)
let FAYL = path.join(__dirname, 'data', 'guruh-yozishma.json');
let baza = oqi(); // gid -> { nomi, x: [{v, k, t}] }
let sora = (msgs, tizim) => (require('./gemini-api').API_KEY ? require('./miya').fikrla(msgs, tizim) : require('./claude-api').chat(msgs, tizim));
let saqlashTaymer = null;

function oqi() { try { return JSON.parse(fs.readFileSync(FAYL, 'utf8')) || {}; } catch { return {}; } }
function saqla() {
  try { fs.mkdirSync(path.dirname(FAYL), { recursive: true }); fs.writeFileSync(FAYL, JSON.stringify(baza)); } catch (e) { console.error('guruh-tahlil saqlash:', e.message); }
}
function keyinSaqla() { // har xabarda diskka yozmaymiz - 30 s da bir
  if (saqlashTaymer) return;
  saqlashTaymer = setTimeout(() => { saqlashTaymer = null; saqla(); }, 30e3);
  if (saqlashTaymer.unref) saqlashTaymer.unref();
}

const ism = (f = {}) => [f.first_name, f.last_name].filter(Boolean).join(' ') || (f.username ? '@' + f.username : 'kimdir');
const BUYRUQ = /^\/tahlil(?:@\w+)?(?:\s+(\d{1,2}))?\s*$/i;

// Har bir guruh xabarini yozib boradi (hech narsani "yutmaydi")
function yoz(message) {
  const matn = message.text || message.caption;
  if (!matn || !message.chat || /^\//.test(matn)) return;
  const gid = String(message.chat.id);
  const g = baza[gid] || (baza[gid] = { nomi: '', x: [] });
  g.nomi = message.chat.title || g.nomi || 'guruh';
  g.x.push({ v: (message.date || Math.floor(Date.now() / 1000)) * 1000, k: ism(message.from), t: String(matn).slice(0, 1000) });
  if (g.x.length > GURUH_MAX) g.x = g.x.slice(-GURUH_MAX);
  keyinSaqla();
}

function xabarlar(gid, now = Date.now(), soat = 48) {
  const g = baza[String(gid)];
  if (!g) return [];
  g.x = g.x.filter((x) => now - x.v < SAQLASH);
  return g.x.filter((x) => now - x.v < soat * SOAT);
}

const TIZIM = "Sen ishxona guruhidagi yozishmalarni tahlil qiluvchi yordamchisan. Rahbar (Asadbek aka) uchun o'zbek tilida qisqa xulosa yoz: "
  + "1) asosiy mavzular, 2) kelishuvlar va qarorlar, 3) muammolar yoki shikoyatlar, 4) kim nima qilishi kerak (ism bilan), 5) javobsiz qolgan savollar. "
  + "Bo'sh bandni tashlab ket. Faqat yozishmadagi narsani ayt, o'zingdan qo'shma. Markdown belgilarisiz (**, #, `) oddiy matn yoz.";

async function tahlil(gid, soat = 24, now = Date.now()) {
  const g = baza[String(gid)];
  const x = xabarlar(gid, now, soat);
  const nomi = (g && g.nomi) || 'guruh';
  if (!x.length) return `🧾 «${nomi}»: oxirgi ${soat} soatda tahlil qilinadigan xabar yo'q.`;
  const t = (v) => new Date(v + 5 * SOAT).toISOString().slice(11, 16);
  const matn = x.map((m) => `[${t(m.v)}] ${m.k}: ${m.t}`).join('\n').slice(-TAHLIL_BELGI);
  const javob = await sora([{ role: 'user', content: `«${nomi}» guruhi, oxirgi ${soat} soat (${x.length} ta xabar):\n\n${matn}` }], TIZIM);
  return `🧾 «${nomi}» — oxirgi ${soat} soat tahlili (${x.length} ta xabar)\n\n${String(javob || '').trim()}`;
}

function yubor(gid, soat, now = Date.now()) { // fonda - AI javobini kutib bot to'xtab qolmasin
  return tahlil(gid, soat, now)
    .then((m) => tg.sendMessage(CHAT_ID, m.slice(0, 4000)))
    .catch((e) => tg.sendMessage(CHAT_ID, `⚠️ Tahlil bo'lmadi: ${e.message}`).catch(() => {}));
}

async function handleGroupMessage(message, now = Date.now()) {
  const b = String(message.text || '').trim().match(BUYRUQ);
  if (!b || !message.from || String(message.from.id) !== CHAT_ID) return false;
  tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: message.message_id }).catch(() => {});
  yubor(message.chat.id, Math.min(48, Number(b[1]) || 24), now);
  return true;
}

async function handleText(chatId, text) {
  if (String(chatId) !== CHAT_ID || !BUYRUQ.test(String(text || '').trim())) return false;
  const now = Date.now();
  const g = Object.keys(baza).map((gid) => ({ gid, nomi: baza[gid].nomi, n: xabarlar(gid, now, 24).length })).filter((x) => x.n);
  if (!g.length) {
    await tg.sendMessage(CHAT_ID, "🧾 Oxirgi 24 soatda guruhlarda yozishma yo'q (bot faqat o'zi a'zo guruhlardagi xabarlarni ko'radi).");
    return true;
  }
  await tg.sendMessage(CHAT_ID, `🧾 Qaysi guruh yozishmalarini tahlil qilay? (oxirgi 24 soat)\n\n${g.map((x) => `👥 ${x.nomi} — ${x.n} ta xabar`).join('\n')}\n\nGuruhning o'zida /tahlil 6 — oxirgi 6 soat.`, {
    reply_markup: { inline_keyboard: g.slice(0, 20).map((x) => [{ text: `🧾 ${x.nomi} (${x.n})`.slice(0, 60), callback_data: `gx:${x.gid}` }]) },
  });
  return true;
}

async function handleCallback(cq) {
  const d = String(cq.data || '').match(/^gx:(-?\d+)$/);
  if (!d) return false;
  if (String((cq.from || {}).id) !== CHAT_ID) { await tg.answerCallbackQuery(cq.id, { text: 'Bu tugma faqat Asadbek aka uchun.', show_alert: true }); return true; }
  await tg.answerCallbackQuery(cq.id, { text: '🧾 Tahlil qilinmoqda…' });
  yubor(d[1], 24);
  return true;
}

function _sinov(papka, soraFn) { FAYL = path.join(papka, 'guruh-yozishma.json'); baza = {}; if (soraFn) sora = soraFn; }

module.exports = { yoz, xabarlar, tahlil, handleGroupMessage, handleText, handleCallback, _sinov };
