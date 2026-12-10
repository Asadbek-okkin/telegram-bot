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

function _sinov(papka) {
  PAPKA = papka;
  yukla();
}

module.exports = { qosh, holatQoy, royxat, kontekst, _sinov };
