/* 📚 Bilim daftari: botlar guruhlardan, bir-biridan va Claude Code'dan o'rganadi; Asadbek tasdiqlaydi.
Loyiha: docs/superpowers/specs/2026-12-10-bilim-daftari-design.md

Yozuv: {id, matn, tur: bilim|odat|funksiya, manba, guruh, vaqt, holat: kutilmoqda|saqlangan|rad}
Faqat «saqlangan» bilimlar boshqa botlarga va suhbatlarga tarqaladi (kontekst()). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let PAPKA = path.join(__dirname, 'data');
const fayl = (nom) => path.join(PAPKA, nom);

let daftar = [];

function oqi(nom, standart) {
  try { return JSON.parse(fs.readFileSync(fayl(nom), 'utf8')); } catch { return standart; }
}
function yoz(nom, d) {
  try {
    fs.mkdirSync(PAPKA, { recursive: true });
    fs.writeFileSync(fayl(nom), JSON.stringify(d, null, 1));
  } catch (e) { console.error(`bilim ${nom}:`, e.message); }
}
const saqla = () => yoz('bilimlar.json', daftar);

function yukla() {
  daftar = oqi('bilimlar.json', []);
  if (!Array.isArray(daftar)) daftar = [];
}
yukla();

// Takrorni aniqlash: kichik harf, tinish belgilarisiz, probellar siqilgan
function normal(m) {
  return String(m || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
function oxshashlik(a, b) {
  const A = new Set(normal(a).split(' ').filter(Boolean));
  const B = new Set(normal(b).split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let k = 0;
  for (const s of A) if (B.has(s)) k++;
  return k / (A.size + B.size - k);
}
function takrormi(matn) {
  const n = normal(matn);
  return daftar.find((x) => x.holat !== 'rad' && (normal(x.matn) === n || oxshashlik(x.matn, matn) >= 0.8)) || null;
}

const TURLAR = ['bilim', 'odat', 'funksiya'];

function qosh({ matn, tur, manba, guruh }, holat = 'kutilmoqda') {
  matn = String(matn || '').trim().slice(0, 600);
  if (!matn) return { id: null, yangi: false };
  const bor = takrormi(matn);
  if (bor) return { id: bor.id, yangi: false };
  const y = {
    id: crypto.randomBytes(4).toString('hex'), matn, tur: TURLAR.includes(tur) ? tur : 'bilim',
    manba: String(manba || "noma'lum").slice(0, 60), guruh: guruh ? String(guruh).slice(0, 80) : null, vaqt: Date.now(), holat,
  };
  daftar.push(y);
  saqla();
  return { id: y.id, yangi: true };
}

function holatQoy(id, holat) {
  const y = daftar.find((x) => x.id === id);
  if (!y) return null;
  y.holat = holat;
  saqla();
  return y;
}

function royxat(holat) {
  return holat ? daftar.filter((x) => x.holat === holat) : daftar.slice();
}

// Saqlangan bilimlar - AI ko'rsatmalariga qo'shiladigan matn ('' - hali yo'q)
function kontekst(n = 30) {
  const s = royxat('saqlangan').slice(-n);
  return s.length ? s.map((x) => `• ${x.matn}`).join('\n') : '';
}

// ---------------------------------------------------------------- guruhlardan o'rganish
const EGASI = '313364362';
const KUN_MS = 24 * 3600 * 1000;
let bufer = {}; // gid -> {nomi, xabarlar: [{kim, matn, vaqt}]}

function kimNomi(u) {
  return u ? ([u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || String(u.id)) : "noma'lum";
}

// Guruhdagi har matnli xabar buferga (faqat matn, 24 soat)
function yigish(message) {
  const matn = String(message.text || message.caption || '').trim();
  if (!matn || matn.startsWith('/')) return;
  const gid = String(message.chat.id);
  const g = bufer[gid] || { nomi: message.chat.title || 'guruh', xabarlar: [] };
  g.nomi = message.chat.title || g.nomi;
  g.xabarlar.push({ kim: kimNomi(message.from), matn: matn.slice(0, 1000), vaqt: (message.date ? message.date * 1000 : Date.now()) });
  if (g.xabarlar.length > 400) g.xabarlar = g.xabarlar.slice(-400);
  bufer[gid] = g;
  yoz('bilim-bufer.json', bufer);
}

const MAXFIY = /parol|password|kalit|token|api[\s_-]?key|\+?998\d{9}|\b\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b|karta|plastik|maosh|oylik/i;

const AJRAT_TIZIM = `Sen ish guruhi yozishmalaridan BILIM ajratuvchisan. Faqat quyidagilarni ol:
- aniq aytilgan, ish uchun foydali qoida yoki ma'lumot (tur: "bilim");
- jamoaning takrorlanadigan ish odati, tartibi (tur: "odat");
- botga qo'shilishi mumkin bo'lgan yangi funksiya g'oyasi, aniq so'ralgan bo'lsa (tur: "funksiya").
OLMA: hazil, taxmin, gap-so'z, kimningdir xatosi, shaxsiy narsa, parol/kalit/telefon/pul, bir martalik gap.
Har bilim — o'zbekcha (lotin), bitta qisqa mustaqil gap. Faqat JSON massiv qaytar:
[{"matn":"...","tur":"bilim|odat|funksiya"}]. Hech narsa bo'lmasa: []`;

function jsonMassiv(javob) {
  const m = String(javob || '').match(/\[[\s\S]*\]/);
  if (!m) return [];
  try {
    const a = JSON.parse(m[0]);
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}

// Har guruh buferini AI'ga beradi -> yangi yozuvlar soni; bufer bo'shatiladi
async function ajrat() {
  let soni = 0;
  const chegara = Date.now() - KUN_MS;
  for (const [gid, g] of Object.entries(bufer)) {
    const xabarlar = g.xabarlar.filter((x) => x.vaqt >= chegara);
    delete bufer[gid];
    if (!xabarlar.length) continue;
    const matn = xabarlar.map((x) => `${x.kim}: ${x.matn}`).join('\n').slice(-30000);
    let javob = '';
    try {
      javob = await require('./miya').fikrla([{ role: 'user', content: `«${g.nomi}» guruhi yozishmalari:\n\n${matn}` }], AJRAT_TIZIM);
    } catch (e) {
      console.error('bilim ajrat:', e.message);
      continue;
    }
    for (const b of jsonMassiv(javob)) {
      if (!b || !b.matn || MAXFIY.test(String(b.matn))) continue;
      if (qosh({ matn: b.matn, tur: b.tur, manba: 'guruh', guruh: g.nomi }).yangi) soni++;
    }
  }
  yoz('bilim-bufer.json', bufer);
  return soni;
}

// «📚 eslab qol: …» (guruhda) - egasi yozsa darrov saqlanadi, boshqalarniki tasdiqqa
function eslabQol(message) {
  const m = String(message.text || message.caption || '').match(/^\s*(?:📚\s*)?eslab\s*qol\s*[:\-–—]\s*([\s\S]+)/i);
  if (!m) return false;
  const egasi = String(message.from && message.from.id) === EGASI;
  if (MAXFIY.test(m[1])) return true; // maxfiy - saqlanmaydi, jim
  qosh({ matn: m[1], tur: 'bilim', manba: kimNomi(message.from), guruh: message.chat && message.chat.title }, egasi ? 'saqlangan' : 'kutilmoqda');
  try { require('./telegram-api').reaksiya(message.chat.id, message.message_id, '👌'); } catch {}
  return true;
}

function _sinov(papka) {
  PAPKA = papka;
  yukla();
  bufer = oqi('bilim-bufer.json', {});
}

bufer = oqi('bilim-bufer.json', {});

module.exports = { qosh, holatQoy, royxat, kontekst, yigish, ajrat, eslabQol, _sinov };
