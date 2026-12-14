/* "🤖 Claude Code" tugmasi: kompyuterdagi ochiq Claude Code sessiyalari - nechta, mavzusi, holati -
va tanlangan sessiyaga Telegram'dan xabar yuborish.

Kompyuterdagi hook (hooks/claude_telegram.py holat) har hodisada shu serverga holat yuboradi:
  POST /claude-pc/holat {sid, loyiha, mavzu, holat, izoh, ol}  -> {xabarlar: [...]}
     holat: ishlayapti | kutyapti | tayyor | tugadi ;  ol=true bo'lsa navbatdagi xabarlar olinadi (o'chiriladi)
  POST /claude-pc/kut   {sid}  -> {xabarlar: [...]}   (xabar bo'lmasa ~25 s ushlab turadi; bo'sh sessiya kutish uchun) */
const fs = require('fs');
const path = require('path');
const tg = require('./telegram-api');
const statistika = require('./statistika');

const CHAT_ID = '313364362';
const TUGMA = '🤖 Claude Code';
const KEYBOARD_ROWS = [[TUGMA]];
const FAYL = process.env.CLAUDE_SESSIYA_FAYL || path.join(__dirname, 'data', 'claude-sessiyalar.json');
const USHLASH_MS = 25 * 1000;
const UYGONISH_MS = 90 * 1000; // bo'sh sessiya xabarni olgach shuncha ichida ishlay boshlamasa - uyg'onmadi
const UNUTISH_MS = 24 * 60 * 60 * 1000; // shuncha jim sessiya ro'yxatdan o'chadi
const JIM_MS = 15 * 60 * 1000; // "ishlayapti" holatida shuncha xabarsiz - shubhali

let sessiyalar = {}; // sid -> {sid, loyiha, mavzu, holat, izoh, oxirgi, boshlangan, navbat:[{matn, ackId}]}
const kutuvchilar = new Map(); // sid -> Set<{res, timer}>
let yozishSid = null; // "✉️ yozish" bosilgandan keyin keyingi matn shu sessiyaga ketadi

try { sessiyalar = JSON.parse(fs.readFileSync(FAYL, 'utf8')) || {}; } catch {}

function saqla() {
  try {
    fs.mkdirSync(path.dirname(FAYL), { recursive: true });
    fs.writeFileSync(FAYL, JSON.stringify(sessiyalar));
  } catch (e) { console.error('claude-sessiya saqlash:', e.message); }
}

function tozala() {
  const chegara = Date.now() - UNUTISH_MS;
  for (const [sid, s] of Object.entries(sessiyalar)) if (s.oxirgi < chegara) delete sessiyalar[sid];
}

function qachon(ms) {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'hozirgina';
  if (s < 3600) return `${Math.floor(s / 60)} daq. oldin`;
  if (s < 86400) return `${Math.floor(s / 3600)} soat ${Math.floor((s % 3600) / 60)} daq. oldin`;
  return `${Math.floor(s / 86400)} kun ${Math.floor((s % 86400) / 3600)} soat oldin`; // «36 soat» emas — «1 kun 12 soat»
}

// ✏️ Siz bergan nomlar (sid -> nom): sessiya yopilib qayta ochilsa ham saqlanadi
const NOMLAR_FAYL = FAYL.replace(/\.json$/, '-nomlar.json');
let nomlar = {};
try { nomlar = JSON.parse(fs.readFileSync(NOMLAR_FAYL, 'utf8')) || {}; } catch {}
let nomKutSid = null; // «✏️ Nom berish» bosilgan - keyingi matn shu sessiya nomi
let yangiKut = false; // «➕ Yangi sessiya» bosilgan - keyingi matn yangi sessiya topshirig'i

function nomi(s) {
  return nomlar[s.sid] || s.mavzu || 'Yangi sessiya';
}

// 🎨 Har sessiyaning doimiy rangli belgisi - qaysi xabar qaysi sessiyadan ekani bir qarashda ko'rinadi
// (holat belgilari 🟢🟡⚪🟠 doiralar - bular kvadrat, aralashmaydi)
const RANGLAR = ['🟦', '🟩', '🟪', '🟧', '🟥', '🟫', '🟨', '⬛'];
function rang(s) {
  let h = 0;
  for (const c of String(s.sid || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return RANGLAR[h % RANGLAR.length];
}
const sNom = (s) => `${rang(s)} ${nomi(s)}`;

function belgi(s) {
  if (s.holat === 'ishlayapti') return Date.now() - s.oxirgi > JIM_MS ? '🟠' : '🟢';
  if (s.holat === 'kutyapti') return '🟡';
  return '⚪';
}

function holatQisqa(s) {
  if (s.holat === 'ishlayapti') {
    if (Date.now() - s.oxirgi > JIM_MS) return `ishlayapti(?) — ${qachon(s.oxirgi)} dan beri xabar yo'q`;
    return 'ishlayapti';
  }
  if (s.holat === 'kutyapti') return `JAVOBINGIZNI KUTYAPTI${s.izoh ? ` (${s.izoh})` : ''}`;
  return "bo'sh — topshiriq kutyapti";
}

function tartibli() {
  tozala();
  return Object.values(sessiyalar).sort((a, b) => (a.boshlangan || 0) - (b.boshlangan || 0));
}

function ogohlantirish() {
  if (oxirgiRoyxat && Date.now() - oxirgiRoyxat > 3 * 60 * 1000) {
    return `⚠️ Kompyuterdan ma'lumot kelmayapti (oxirgisi ${qachon(oxirgiRoyxat)}) — kompyuter o'chiq bo'lishi mumkin.\n\n`;
  }
  return '';
}

function royxat() {
  const list = tartibli();
  if (!list.length) return { list, matn: `${ogohlantirish()}🤖 Claude Code: ochiq sessiya yo'q.${limitQatori()}` };
  const loyihalar = new Set(list.map((s) => s.loyiha));
  let m = `${ogohlantirish()}🤖 Claude Code — ${list.length} ta sessiya\n`;
  list.forEach((s, i) => {
    m += `\n${belgi(s)} ${i + 1}. ${sNom(s)}`;
    if (loyihalar.size > 1) m += `  📁 ${s.loyiha}`;
    m += `\n      ${holatQisqa(s)}${s.model ? ` · 🧠 ${modelNomi(s.model)}` : ''}`;
  });
  m += '\n\n👇 Sessiyani tanlang — natijasini ko\'rasiz va unga yozasiz.';
  return { list, matn: m + limitQatori() };
}

// 📊 Claude limiti qisqa qatori (to'liq hisobot - "📊 Limit" tugmasi, claude-limit.js)
function limitQatori() {
  try {
    const q = require('./claude-limit').qisqa();
    return q ? `\n\n${q}` : '';
  } catch {
    return '';
  }
}

function qisqart(t, n) {
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function tugmalar(list) {
  const q = list.slice(0, 10).map((s, i) => [{ text: `${belgi(s)} ${i + 1}. ${rang(s)} ${qisqart(nomi(s), 32)}`, callback_data: `cs:och:${s.sid.slice(0, 12)}` }]);
  q.push([{ text: '➕ Yangi sessiya', callback_data: 'cs:yangi' }]); // topshiriq yozasiz -> kompyuterda yangi Claude sessiyasi ochiladi
  q.push([{ text: '🧩 Yopilgan sessiyani ochish', callback_data: 'cs:vs' }]); // avval faqat «Kompyuter» panelida edi
  q.push([{ text: '📊 Limit', callback_data: 'cs:limit' }, { text: '🔄 Yangilash', callback_data: 'cs:yangila' }]);
  return { inline_keyboard: q };
}

// Claude javobi markdown'da: Telegram oddiy matnda ** va ` belgilar xom ko'rinmasin
function mdTozala(t) {
  return String(t)
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, a, b) => (/^https?:/.test(b) ? `${a} (${b})` : a))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^- /gm, '• ');
}

// Bitta sessiya kartasi: holat + oxirgi natija; karta ochiq turganda yozilgan matn shu sessiyaga ketadi.
function karta(s) {
  const raqam = tartibli().findIndex((x) => x.sid === s.sid) + 1;
  let m = `${belgi(s)} ${raqam}. ${sNom(s)}\n📁 ${s.loyiha} · ${holatQisqa(s)}${modelQator(s)}`;
  if (s.natija) {
    const nt = mdTozala(s.natija);
    const n = nt.length > 2500 ? '…' + nt.slice(-2500) : nt;
    m += `\n\n📄 Oxirgi natija (${qachon(s.natijaVaqt || s.oxirgi)}):\n${n}`;
  } else {
    m += '\n\n📄 Hali natija yo\'q.';
  }
  if (s.holat === 'ishlayapti') m += harakatlarMatni(s);
  if (s.navbat && s.navbat.length) m += `\n\n📨 ${s.navbat.length} ta xabaringiz yetkazilishini kutyapti.`;
  m += '\n\n✍️ Shu yerga yozing — xabaringiz shu sessiyaga boradi.';
  return m;
}

function kartaTugmalari(s) {
  const q = [[{ text: '⬅️ Ro\'yxat', callback_data: 'cs:yangila' }]];
  if (s) q.unshift([{ text: '✏️ Nom berish', callback_data: `cs:nom:${s.sid.slice(0, 12)}` },
    { text: '⏹ Sessiyani yopish', callback_data: `cs:yop?:${s.sid.slice(0, 12)}` }]);
  if (s && s.natija && s.natija.length > 2500) q.unshift([{ text: "📄 To'liq javobni o'qish", callback_data: `cs:tol:${s.sid.slice(0, 12)}` }]);
  return { inline_keyboard: q };
}

function json(res, kod, obj) {
  if (res.writableEnded) return;
  res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

// ⏳ Jonli holat: Claude xabarni olgach, tasdiq xabari o'zi yangilanib turadi («ishlayapti… 1:25»), tugagach «✅ Bajarildi».
// Holat faqat xotirada (bot qayta ishga tushsa — eski xabarlar oxirgi holatida qoladi, hech narsa buzilmaydi).
const jarayonlar = new Map(); // sid -> {boshlandi, xabarlar:[{ackId, matn}]}
// Kutayotganda zerikmaslik uchun: har 10 soniyada ibora almashadi (kompyuterdagi Claude spinner'i bilan bir xil ro'yxat).
const IBORALAR = [
  "🤔 O'ylayapman", "☕ Choy ichib o'ylayapman", '🔧 Gayka burayapman', '🚀 Uchiryapman',
  '🧠 Miyani qizdiryapman', '🔍 Qidiryapman', '🛠️ Ustaxonada ishlayapman', "🍉 Tarvuz so'yyapman",
  '🐎 Ot choptiryapman', '🍞 Non yopyapman', '🫖 Choynak qaynatyapman', "🧩 Bo'laklarni teryapman",
  '⚡ Tok ulayapman', '🎯 Nishonga olyapman', '📦 Qadoqlayapman', '🐢 Sekin-asta, lekin aniq',
  '🧹 Supuryapman', '🔥 Qizitib yuboryapman', '😎 Hammasi nazoratda', '🍲 Osh damlayapman',
'🧮 Hisoblayapman', "🛰️ Server bilan gaplashyapman", '🐛 Xato quvlayapman',
  "💪 Zo'r beryapman",
];

function qisqaMatn(m) {
  const t = String(m || '').replace(/\[\[rasm:[0-9a-f]+\]\]/g, '🖼 rasm');
  return t.length > 300 ? `${t.slice(0, 300)}…` : t;
}

function vaqtMatni(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Harakatlar: jami nechta va oxirgilari. (Avvalgi ▓░ chizig'i foiz kabi ko'rinib chalg'itardi — ishning
// umumiy hajmi noma'lum, shuning uchun faqat son ko'rsatiladi.)
function harakatlarMatni(s) {
  if (!s.qadamlar || !s.qadamlar.length) return '';
  const soni = s.qadamSoni || s.qadamlar.length;
  return `\n\n🔧 Bajarilgan harakatlar: ${soni} ta\nOxirgilari:\n${s.qadamlar.map((q) => `${q.b} ${q.m}`).join('\n')}`;
}

// «claude-opus-5-5» -> «Opus 5.5», «claude-haiku-4-5-20251001» -> «Haiku 4.5»
function modelNomi(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?/.exec(String(id || ''));
  if (!m) return String(id || '').slice(0, 40);
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}`;
}
const modelQator = (s) => (s.model ? `\n🧠 Model: ${modelNomi(s.model)}` : '');

function jarayonMatni(s, n, j, i) {
  const ibora = IBORALAR[(j.iboraBosh + i) % IBORALAR.length];
  return `${ibora}… ⏱ ${vaqtMatni(Date.now() - j.boshlandi)}\n🗂 Sessiya: ${sNom(s)}${modelQator(s)}\n\n💬 ${qisqaMatn(n.matn)}${harakatlarMatni(s)}`;
}

function jarayonTugat(sid, s) {
  const j = jarayonlar.get(sid);
  if (!j) return;
  jarayonlar.delete(sid);
  const ms = Date.now() - j.boshlandi;
  const vaqt = vaqtMatni(ms);
  const tez = ms < 60 * 1000; // 1 daqiqadan tez bitgan ish — ⚡, qolgani — 🎉
  const sarlavha = tez ? `⚡ Chaqmoqdek! Bajarildi (${vaqt})` : `✅ Bajarildi (${vaqt})`;
  for (const n of j.xabarlar) {
    tg.editMessageText(CHAT_ID, n.ackId, `${sarlavha} — javob pastda 👇\n🗂 Sessiya: ${sNom(s)}\n\n💬 ${qisqaMatn(n.matn)}`).catch(() => {});
    if (n.asilId) tg.reaksiya(CHAT_ID, n.asilId, tez ? '⚡' : '🎉'); // topshirig'ingizga tabrik reaksiyasi
  }
}

let jarayonQadam = 0;
setInterval(() => { // har 10 soniyada ishlayotgan xabarlarni yangilaymiz (Telegram cheklovidan ancha past)
  jarayonQadam += 1;
  for (const [sid, j] of jarayonlar) {
    const s = sessiyalar[sid];
    if (!s || Date.now() - j.boshlandi > 3 * 3600 * 1000) { jarayonlar.delete(sid); continue; }
    for (const n of j.xabarlar) tg.editMessageText(CHAT_ID, n.ackId, jarayonMatni(s, n, j, jarayonQadam)).catch(() => {});
  }
}, 10000).unref(); // bot jarayonini (va sinovlarni) faqat shu taymer ushlab turmasin

// Bo'sh sessiyaga (Stop hook kutishi orqali) berilgan xabar: sessiya uyg'onib ishlay boshlaguncha «yetkazildi»
// deb saqlanadi. Uyg'onmasa (hook jarayoni o'lik Claude'dan qolgan, VS Code qayta yuklangan...) - navbatga qaytadi.
function navbatniOl(s, kutishga = false) {
  const x = s.navbat || [];
  s.navbat = [];
  if (kutishga && x.length) s.yetkazildi = { vaqt: Date.now(), navbat: [...((s.yetkazildi && s.yetkazildi.navbat) || []), ...x] };
  const yangi = x.filter((n) => n.ackId);
  if (yangi.length) {
    const j = jarayonlar.get(s.sid)
      || { boshlandi: Date.now(), xabarlar: [], iboraBosh: Math.floor(Math.random() * IBORALAR.length) };
    j.xabarlar.push(...yangi.map((n) => ({ ackId: n.ackId, matn: n.matn, asilId: n.asilId })));
    jarayonlar.set(s.sid, j);
    for (const n of yangi) tg.editMessageText(CHAT_ID, n.ackId, jarayonMatni(s, n, j, 0)).catch(() => {});
  }
  return x.map((n) => n.matn);
}

function kutuvchigaBer(sid) {
  const set = kutuvchilar.get(sid);
  const s = sessiyalar[sid];
  if (!set || !set.size || !s || s.uygonmadi || !(s.navbat || []).length) return;
  const k = [...set][0];
  set.delete(k);
  clearTimeout(k.timer);
  json(k.res, 200, { xabarlar: navbatniOl(s, true) });
  saqla();
}

function uygondi(s) {
  delete s.yetkazildi;
  delete s.uygonmadi;
}

// Har 15 s: xabarni olib ham ishlay boshlamagan sessiyalar - xabar navbatga qaytadi, egasi ogohlantiriladi.
// Bunday sessiyaning kutuvchisiga qayta berilmaydi; sessiya ishlay boshlaganda (PostToolUse) oladi.
function yetkazishTekshir(hozir = Date.now()) {
  const ogoh = [];
  for (const s of Object.values(sessiyalar)) {
    const y = s.yetkazildi;
    if (!y || hozir - y.vaqt < UYGONISH_MS) continue;
    s.navbat = [...y.navbat, ...(s.navbat || [])];
    delete s.yetkazildi;
    s.uygonmadi = true;
    ogoh.push(s.sid);
    tg.sendMessage(CHAT_ID, `⚠️ «${sNom(s)}» sessiyasi uyg'onmadi — xabaringiz yo'qolmadi, navbatda turibdi.\n`
      + "Sessiya keyingi harakatida oladi. Tezlashtirish uchun kompyuterda VS Code'da shu sessiyani ochib istalgan xabar yozing.").catch(() => {});
  }
  if (ogoh.length) saqla();
  return ogoh;
}
setInterval(() => yetkazishTekshir(), 15000).unref();

// Kompyuterdagi Claude Code'ning o'z ro'yxati (~/.claude/sessions): ochiq sessiyalarning to'liq to'plami.
// Unda yo'q sessiya - yopilgan; bor, lekin serverda yo'q - hook hali ishlamagan sessiya (qo'shiladi).
let oxirgiRoyxat = 0; // kompyuterdan oxirgi to'liq ro'yxat kelgan vaqt

function royxatniMoslash(royxat) {
  oxirgiRoyxat = Date.now();
  const bor = new Set();
  for (const r of royxat) {
    const sid = String(r.sid || '').slice(0, 64);
    if (!sid) continue;
    bor.add(sid);
    const s = sessiyalar[sid] || { sid, boshlangan: Date.now(), navbat: [], oxirgi: Date.now() };
    s.loyiha = String(r.loyiha || s.loyiha || 'loyiha').slice(0, 80);
    if (r.mavzu) s.mavzu = String(r.mavzu).slice(0, 120);
    const yangi = r.holat;
    const ozgardi = s.holat !== yangi && !(s.holat === 'kutyapti' && yangi === 'ishlayapti');
    if (yangi === 'ishlayapti') uygondi(s); // Claude Code'ning o'zi «busy» dedi - uyg'ongan
    if (!s.holat || ozgardi) {
      s.holat = yangi;
      s.izoh = '';
      s.oxirgi = Date.now();
    } else if (yangi !== 'ishlayapti') {
      s.oxirgi = Date.now(); // bo'sh/kutayotgan sessiya tirik - "ishlayapti(?)" shubhasi faqat ishlayotganlarga
    }
    sessiyalar[sid] = s;
  }
  for (const sid of Object.keys(sessiyalar)) if (!bor.has(sid)) delete sessiyalar[sid];
}

// ---------------------------------------------------------------- 🧩 VS Code: kerakli sessiyani kompyuterda ochish
// Kuzatuvchi (hooks/claude_telegram.py kuzat, foydalanuvchi sessiyasida) har 30 s so'nggi sessiyalarni yuboradi
// (holat.songgi) va POST /vs-kut ni long-poll qiladi. Tugma bosilsa - unga {id, sid} beriladi; kuzatuvchi
// VS Code'da shu sessiya papkasini ochadi va sessiyani davom ettiradi, keyin POST /vs-natija {id, ok, xato}.
let songgi = []; // [{sid, loyiha, mavzu, vaqt}] - yangisi birinchi
// Kompyuterga yuboriladigan buyruqlar navbati [{id, sid, amal, ...}] - kuzatuvchi band bo'lsa ham ketma-ket
// berilgan buyruqlar yo'qolmaydi (avval bitta o'rin edi: keyingisi oldingisini o'chirib yuborardi)
const vsNavbat = [];
const navbatdami = (id) => vsNavbat.some((b) => b.id === id);
function navbatdanOl(id) {
  const i = vsNavbat.findIndex((b) => b.id === id);
  if (i < 0) return false;
  vsNavbat.splice(i, 1);
  return true;
}
const vsKutuvchilar = new Set(); // {res, timer}
const vsYuborilgan = new Map(); // id -> buyruq
let oxirgiVsKut = 0;

function vsUlanganmi() {
  return vsKutuvchilar.size > 0 || Date.now() - oxirgiVsKut < 90 * 1000;
}

function vsRoyxat() {
  const ochiq = new Set(Object.keys(sessiyalar));
  // faqat eng so'nggi 3 ta haqiqiy sessiya (12 ta uzun ro'yxat keraksiz edi). «suhbat-ish» — guruh javoblari uchun
  // ishga tushadigan yordamchi Claude, ochiladigan sessiya emas — ko'rsatilmaydi
  const list = songgi.filter((s) => s.loyiha !== 'suhbat-ish').slice(0, 3);
  if (!vsUlanganmi()) {
    return { list: [], matn: "🧩 VS Code\n\n⚠️ Kompyuterdagi kuzatuvchi ulanmagan (kompyuter o'chiq yoki Windows'ga kirilmagan).\nkuzatuvchini-ornatish.bat ishga tushirilganini tekshiring." };
  }
  if (!list.length) return { list, matn: "🧩 VS Code\n\nClaude Code sessiyalari topilmadi." };
  let m = '🧩 VS Code — Claude Code sessiyalari\n';
  list.forEach((s, i) => {
    m += `\n${ochiq.has(s.sid) ? '🟢' : '⚪'} ${i + 1}. ${s.mavzu || 'Nomsiz sessiya'}\n      📁 ${s.loyiha} · ${qachon(s.vaqt)}`;
  });
  m += "\n\n🟢 — hozir ochiq.\n👇 Sessiyani tanlang — kompyuterda VS Code shu loyihada ochiladi va sessiya davom ettiriladi.";
  return { list, matn: m };
}

function vsTugmalar(list) {
  const q = list.map((s, i) => [{ text: `${i + 1}. ${qisqart(s.mavzu || 'Nomsiz sessiya', 30)} · ${qisqart(s.loyiha, 14)}`, callback_data: `cs:vso:${s.sid.slice(0, 12)}` }]);
  q.push([{ text: '🔄 Yangilash', callback_data: 'cs:vs' }]);
  return { inline_keyboard: q };
}

function vsBuyruqBer() {
  while (vsNavbat.length && vsKutuvchilar.size) {
    const k = [...vsKutuvchilar][0];
    vsKutuvchilar.delete(k);
    clearTimeout(k.timer);
    const b = vsNavbat.shift();
    vsYuborilgan.set(b.id, b);
    json(k.res, 200, { buyruq: { id: b.id, sid: b.sid, amal: b.amal || 'och', nom: b.nom, qil: b.qil, matn: b.matn, bilimId: b.bilimId, kimga: b.kimga } });
  }
}

// Boshqa modullar uchun (botlar.js): kuzatuvchiga buyruq va natijani kutish -> {ok, xato, ...}
function kuzatuvchigaBuyruq(buyruq, muddatMs = 90000) {
  return new Promise((resolve) => {
    if (!vsUlanganmi()) { resolve({ ok: false, xato: "kompyuter bilan aloqa yo'q", ulanmagan: true }); return; }
    const id = require('crypto').randomBytes(6).toString('hex');
    const timer = setTimeout(() => {
      navbatdanOl(id);
      vsYuborilgan.delete(id);
      resolve({ ok: false, xato: 'kompyuter javob bermadi' });
    }, muddatMs);
    vsNavbat.push({ ...buyruq, id, sid: '', vaqt: Date.now(), resolve: (n) => { clearTimeout(timer); resolve(n); } });
    vsBuyruqBer();
  });
}

function vsKut(res) {
  oxirgiVsKut = Date.now();
  const k = { res, timer: null };
  k.timer = setTimeout(() => { vsKutuvchilar.delete(k); oxirgiVsKut = Date.now(); json(res, 200, { buyruq: null }); }, USHLASH_MS);
  vsKutuvchilar.add(k);
  res.on('close', () => { if (!res.writableEnded) { clearTimeout(k.timer); vsKutuvchilar.delete(k); } });
  vsBuyruqBer();
}

async function vsNatija(n) {
  const b = vsYuborilgan.get(String(n.id || ''));
  if (!b) return;
  vsYuborilgan.delete(b.id);
  if (b.resolve) { b.resolve(n); return; }
  if (n.ok) {
    if (b.amal === 'yop') statistika.qayd('claude_yopish');
    else statistika.qayd('vscode');
  }
  if (b.amal === 'yop') {
    const sx = sessiyalar[b.sid] || {};
    if (n.ok) { delete sessiyalar[b.sid]; saqla(); }
    const r = royxat();
    await tg.editMessageText(b.chatId, b.msgId, `${n.ok ? `⏹ Sessiya yopildi: ${nomi(sx)}` : `⚠️ Yopib bo'lmadi: ${String(n.xato || 'xato').slice(0, 200)}`}\n\n${r.matn}`, { reply_markup: tugmalar(r.list) });
    return;
  }
  const s = songgi.find((x) => x.sid === b.sid) || {};
  const bosh = n.ok
    ? `✅ VS Code'da ochildi: ${s.mavzu || 'sessiya'} (📁 ${s.loyiha || ''})`
    : `⚠️ Ochib bo'lmadi: ${String(n.xato || 'xato').slice(0, 200)}`;
  const { list, matn } = vsRoyxat();
  await tg.editMessageText(b.chatId, b.msgId, `${bosh}\n\n${matn}`, { reply_markup: vsTugmalar(list) });
}

function holatKeldi(b) {
  if (b.botlar) require('./botlar').kompyuterdanKeldi(b.botlar);
  if (b.xotira) require('./xotira').keldi(b.xotira); // 🧠 kompyuter RAM to'lsa ogohlantirish
  if (typeof b.bc === 'boolean') require('./kompyuter').bcHolat(b.bc); // 🏭 Boshqa Connect ochiqmi
  if (b.claude_limit) require('./claude-limit').keldi(b.claude_limit); // 📊 Claude haftalik/5 soatlik limit // 🛡 Botlar: kompyuterdagi botlar holati
  if (Array.isArray(b.songgi)) {
    songgi = b.songgi
      .filter((r) => r && /^[0-9a-f-]{36}$/i.test(String(r.sid || '')))
      .slice(0, 20)
      .map((r) => ({ sid: String(r.sid), loyiha: String(r.loyiha || 'loyiha').slice(0, 80), mavzu: String(r.mavzu || '').slice(0, 120), vaqt: Number(r.vaqt) || Date.now() }));
  }
  if (Array.isArray(b.royxat)) royxatniMoslash(b.royxat);
  const sid = String(b.sid || '').slice(0, 64);
  if (!sid) { saqla(); return { xabarlar: [] }; }
  if (b.holat === 'tugadi') {
    if (sessiyalar[sid]) jarayonTugat(sid, sessiyalar[sid]);
    delete sessiyalar[sid];
    saqla();
    return { xabarlar: [] };
  }
  const s = sessiyalar[sid] || { sid, boshlangan: Date.now(), navbat: [] };
  s.loyiha = String(b.loyiha || s.loyiha || 'loyiha').slice(0, 80);
  if (b.mavzu) s.mavzu = String(b.mavzu).slice(0, 120);
  if (b.model) s.model = String(b.model).slice(0, 60);
  if (b.holat) s.holat = b.holat;
  // sessiya ishlayapti yoki navbatdagi javobini tugatdi (Stop + xabar) - tirik, berilgan xabarlar qabul qilingan
  if (b.holat === 'ishlayapti' || b.xabar) uygondi(s);
  s.izoh = b.izoh ? String(b.izoh).slice(0, 80) : '';
  s.oxirgi = Date.now();
  // 🔧 Claude'ning oxirgi harakatlari (VS Code panelidagidek): [{b: belgi, m: matn}] + jami soni
  if (Array.isArray(b.qadamlar)) {
    s.qadamlar = b.qadamlar.slice(-6).map((q) => ({ b: String((q && q.b) || '🔧').slice(0, 4), m: String((q && q.m) || '').slice(0, 90) }));
    s.qadamSoni = Number(b.qadam_soni) || s.qadamlar.length;
  }
  if (b.xabar) { s.natija = String(b.xabar).slice(-20000); s.natijaVaqt = Date.now(); }
  sessiyalar[sid] = s;
  // Claude javobini yubordi (tayyor/kutyapti + natija) — avvalgi «ishlayapti» xabarlari «✅ Bajarildi» bo'ladi;
  // shu hisobotda yangi xabar olinsa (b.ol) — u uchun yangi jarayon pastda boshlanadi
  if (b.xabar && b.holat && b.holat !== 'ishlayapti') jarayonTugat(sid, s);
  // ishlayotgan sessiya (PostToolUse) xabarni shu zahoti oladi; tayyor (Stop hook) - uyg'onishi kerak, kuzatiladi
  const xabarlar = b.ol && !(s.uygonmadi && b.holat !== 'ishlayapti') ? navbatniOl(s, b.holat !== 'ishlayapti') : [];
  saqla();
  if (b.bildir) bildir(s, String(b.xabar || '')).catch((e) => console.error('claude-sessiya bildir:', e.message));
  return { xabarlar };
}

// Claude ishni tugatdi, siz esa kompyuterdan uzoqdasiz: oxirgi xabarini yuboramiz; javob shu sessiyaga boradi.
// Javob to'liq yuboriladi (uzun bo'lsa bir necha qismga bo'linib); istalgan qismiga reply - shu sessiyaga.
function qismlarga(matn, n = 3800) {
  const q = [];
  let x = matn;
  while (x.length > n) {
    let k = x.lastIndexOf('\n', n);
    if (k < n / 2) k = n;
    q.push(x.slice(0, k));
    x = x.slice(k).replace(/^\n+/, '');
  }
  if (x) q.push(x);
  return q;
}

async function bildir(s, xabar, qaydQil = true) {
  if (qaydQil) statistika.qayd('claude_javob');
  let x = xabar.trim();
  if (x.length > 20000) x = '…(boshi qisqartirildi)\n' + x.slice(-20000);
  const bosh = `🤖 Claude javobi — ${sNom(s)}\n📁 ${s.loyiha}${modelQator(s)}\n\n`;
  const oxiri = "\n\n↩️ Javob yozing yoki 🎤 ovozli xabar yuboring — shu sessiyaga boradi va Claude davom etadi.";
  const qismlar = qismlarga(mdTozala(x) || '(matn yo‘q)');
  s.bildirishIdlar = [];
  for (let i = 0; i < qismlar.length; i++) {
    const tartib = qismlar.length > 1 ? `(${i + 1}/${qismlar.length}) ` : '';
    const oxirgi = i === qismlar.length - 1;
    const matn = (i === 0 ? bosh : '') + tartib + qismlar[i] + (oxirgi ? oxiri : '');
    // ↩️ bir nechta sessiya javob bersa - tugma qaysi sessiyaga yozayotganingizni aniq belgilaydi
    const r = await tg.sendMessage(CHAT_ID, matn, oxirgi ? { reply_markup: { inline_keyboard: [[
      { text: `↩️ ${sNom(s).slice(0, 40)} — javob yozish`, callback_data: `cs:jav:${s.sid.slice(0, 12)}` }]] } } : undefined);
    if (r && r.ok) {
      s.bildirishId = r.result.message_id;
      s.bildirishIdlar.push(r.result.message_id);
    }
  }
  s.bildirishVaqt = Date.now();
  saqla();
}

function navbatgaQoy(s, text, ackId, asilId) {
  s.navbat = s.navbat || [];
  s.navbat.push({ matn: text, ackId, asilId });
  saqla();
  kutuvchigaBer(s.sid);
}

function kut(b, res) {
  const sid = String(b.sid || '');
  const s = sessiyalar[sid];
  if (s && !s.uygonmadi && (s.navbat || []).length) { json(res, 200, { xabarlar: navbatniOl(s, true) }); return saqla(); }
  if (!kutuvchilar.has(sid)) kutuvchilar.set(sid, new Set());
  const set = kutuvchilar.get(sid);
  const k = { res, timer: null };
  k.timer = setTimeout(() => { set.delete(k); json(res, 200, { xabarlar: [] }); }, USHLASH_MS);
  k.timer.unref();
  set.add(k);
  res.on('close', () => { if (!res.writableEnded) { clearTimeout(k.timer); set.delete(k); } });
}

function bodyOqi(req, chegara = 100000) {
  return new Promise((resolve) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > chegara) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function handleHttp(req, res, kalitTogri) {
  if (req.method !== 'POST') return false;
  const yol = req.url.split('?')[0].replace(/\/+$/, '');
  const amal = ['/holat', '/vs-kut', '/vs-natija', '/rasm', '/rasm-yubor', '/fayl-yubor', '/kut'].find((a) => yol.endsWith(a));
  if (!amal) return false;
  if (!kalitTogri(req.headers['x-kalit'])) { res.writeHead(403); res.end(); return true; }
  bodyOqi(req, amal === '/rasm-yubor' || amal === '/fayl-yubor' ? 40000000 : 100000).then((b) => {
    try {
      if (amal === '/fayl-yubor') { // kompyuterdagi Claude adminga tayyor faylni (exe, zip...) yuboradi: {fayl: base64, nomi, izoh}
        const buf = Buffer.from(String(b.fayl || ''), 'base64');
        const nomi = String(b.nomi || 'fayl.bin').replace(/[\r\n"\\/]/g, '_').slice(0, 100);
        if (!buf.length) return json(res, 400, { ok: false, xato: "fayl yo'q" });
        require('./klaviatura').hujjatYubor(CHAT_ID, buf, nomi, String(b.izoh || '').slice(0, 1024), 'sendDocument', 'document', 'application/octet-stream')
          .then((r) => json(res, r && r.ok ? 200 : 500, { ok: !!(r && r.ok), xato: r && r.description }))
          .catch((e) => json(res, 500, { ok: false, xato: e.message }));
        return;
      }
      if (amal === '/rasm-yubor') { // kompyuterdagi Claude adminga rasmli qo'llanma yuboradi: {rasm: base64, izoh}
        const buf = Buffer.from(String(b.rasm || ''), 'base64');
        if (buf.length < 100) return json(res, 400, { ok: false, xato: "rasm yo'q" });
        require('./klaviatura').rasmYubor(CHAT_ID, buf, String(b.izoh || '').slice(0, 1024))
          .then(() => json(res, 200, { ok: true }))
          .catch((e) => json(res, 500, { ok: false, xato: e.message }));
        return;
      }
      if (amal === '/holat') return json(res, 200, holatKeldi(b));
      if (amal === '/rasm') { // kompyuterdagi hook Telegram'dan kelgan rasmni yuklab oladi
        const id = String(b.id || '');
        let f = path.join(RASM_PAPKA, `${id}.jpg`);
        if (!fs.existsSync(f)) f = path.join(RASM_PAPKA, `${id}.bin`); // 📎 rasm bo'lmagan fayl
        if (!/^[0-9a-f]{16}$/.test(id) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        return res.end(fs.readFileSync(f));
      }
      if (amal === '/vs-kut') return vsKut(res);
      if (amal === '/vs-natija') {
        vsNatija(b).catch((e) => console.error('claude-sessiya vs-natija:', e.message));
        return json(res, 200, { ok: true });
      }
      return kut(b, res);
    } catch (e) {
      console.error('claude-sessiya:', e.message);
      return json(res, 500, {});
    }
  });
  return true;
}

async function handleText(chatId, text) {
  if (text !== TUGMA) return false;
  yozishSid = null;
  const { list, matn } = royxat();
  await tg.sendMessage(chatId, matn, { reply_markup: tugmalar(list) });
  return true;
}

async function handleCallback(cq) {
  const data = cq.data || '';
  if (!data.startsWith('cs:')) return false;
  const msgId = cq.message.message_id;
  if (data.startsWith('cs:jav:')) { // ↩️ «Claude javobi» ostidagi tugma: keyingi matn/ovoz shu sessiyaga
    const s = Object.values(sessiyalar).find((x) => x.sid.startsWith(data.slice(7)));
    if (!s) { await tg.answerCallbackQuery(cq.id, { text: 'Bu sessiya yopilgan' }); return true; }
    yozishSid = s.sid;
    nomKutSid = null;
    yangiKut = false;
    await tg.answerCallbackQuery(cq.id, { text: `✍️ Yozing — ${nomi(s)} ga boradi` });
    await tg.sendMessage(CHAT_ID, `✍️ ${sNom(s)} sessiyasiga javobingizni yozing yoki 🎤 ovozli yuboring:`);
    return true;
  }
  if (data === 'cs:yangi') { // ➕ kompyuterda yangi Claude sessiyasi (fon rejimida) ochiladi
    await tg.answerCallbackQuery(cq.id);
    yangiKut = true;
    yozishSid = null;
    nomKutSid = null;
    await tg.sendMessage(CHAT_ID, "➕ Yangi sessiya — topshiriqni yozing yoki 🎤 ovozli ayting. Kompyuterda yangi Claude sessiyasi ochilib, shu ishni boshlaydi:");
    return true;
  }
  if (data.startsWith('cs:nom:')) { // ✏️ sessiyaga o'zingiz nom berasiz - hamma xabarda shu nom ko'rinadi
    const s = Object.values(sessiyalar).find((x) => x.sid.startsWith(data.slice(7)));
    await tg.answerCallbackQuery(cq.id);
    if (!s) return true;
    nomKutSid = s.sid;
    yozishSid = null;
    yangiKut = false;
    await tg.sendMessage(CHAT_ID, `✏️ ${sNom(s)} — yangi nomini yozing (masalan: «Klaviatura», «SSH tunnel», «Bot ishlari»):`);
    return true;
  }
  if (data === 'cs:limit') {
    await tg.answerCallbackQuery(cq.id);
    require('./claude-limit').yuborYangi(CHAT_ID, msgId, // kompyuterdan hozirgi foizni so'rab ko'rsatadi (fonda — bot kutib qolmasin)
      { inline_keyboard: [[{ text: '⬅️ Sessiyalar', callback_data: 'cs:yangila' }, { text: '🔄', callback_data: 'cs:limit' }]] }).catch(() => {});
    return true;
  }
  if (data === 'cs:yangila') {
    yozishSid = null;
    const { list, matn } = royxat();
    await tg.answerCallbackQuery(cq.id);
    await tg.editMessageText(CHAT_ID, msgId, matn, { reply_markup: tugmalar(list) });
    return true;
  }
  if (data.startsWith('cs:rs:') || data.startsWith('cs:rk:') || data.startsWith('cs:ra:')) return rasmCallback(cq, data, msgId);
  if (data === 'cs:ai' || data.startsWith('cs:ai:')) { // eski xabarlardagi tugma: AI Studio 2026-12-02 da butunlay o'chirildi
    await tg.answerCallbackQuery(cq.id, { text: "AI Studio o'chirilgan" });
    return true;
  }
  if (data === 'cs:vs') {
    yozishSid = null;
    const { list, matn } = vsRoyxat();
    await tg.answerCallbackQuery(cq.id);
    await tg.editMessageText(CHAT_ID, msgId, matn, { reply_markup: vsTugmalar(list) });
    return true;
  }
  if (data.startsWith('cs:tol:')) {
    const s = Object.values(sessiyalar).find((x) => x.sid.startsWith(data.slice(7)));
    await tg.answerCallbackQuery(cq.id, { text: s && s.natija ? 'Yuborilmoqda' : 'Javob topilmadi' });
    if (s && s.natija) await bildir(s, s.natija, false);
    return true;
  }
  // ⏹ Sessiyani yopish: tasdiq -> kuzatuvchi kompyuterda shu sessiya jarayonini to'xtatadi
  if (data.startsWith('cs:yop?:') || data.startsWith('cs:yop!:')) {
    const tasdiq = data.startsWith('cs:yop!:');
    const bosh = data.slice(8);
    const s = Object.values(sessiyalar).find((x) => x.sid.startsWith(bosh));
    yozishSid = null;
    if (!s) {
      await tg.answerCallbackQuery(cq.id, { text: 'Sessiya allaqachon yopilgan' });
      const r = royxat();
      await tg.editMessageText(CHAT_ID, msgId, r.matn, { reply_markup: tugmalar(r.list) });
      return true;
    }
    if (!tasdiq) {
      await tg.answerCallbackQuery(cq.id);
      await tg.editMessageText(CHAT_ID, msgId, `⏹ «${nomi(s)}» sessiyasi yopilsinmi?\nClaude hozir ishlayotgan bo'lsa, ish to'xtaydi. Suhbat saqlanib qoladi — keyin 🧩 VS Code orqali qayta ochish mumkin.`, {
        reply_markup: { inline_keyboard: [[{ text: '⏹ Ha, yopish', callback_data: `cs:yop!:${bosh}` }, { text: "Yo'q", callback_data: `cs:och:${bosh}` }]] },
      });
      return true;
    }
    if (!vsUlanganmi()) {
      await tg.answerCallbackQuery(cq.id, { text: 'Kompyuter ulanmagan' });
      return true;
    }
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    const id = require('crypto').randomBytes(6).toString('hex');
    vsNavbat.push({ id, amal: 'yop', sid: s.sid, chatId: cq.message.chat.id, msgId, vaqt: Date.now() });
    await tg.editMessageText(CHAT_ID, msgId, `⏳ Yopilmoqda: ${nomi(s)}...`);
    vsBuyruqBer();
    setTimeout(() => {
      const navbatda = navbatdanOl(id);
      if (!vsYuborilgan.delete(id) && !navbatda) return;
      tg.editMessageText(CHAT_ID, msgId, "⚠️ Kompyuter javob bermadi.", { reply_markup: kartaTugmalari(s) }).catch(() => {});
    }, 90 * 1000);
    return true;
  }
  if (data.startsWith('cs:vso:')) {
    const bosh = data.slice(7);
    const s = songgi.find((x) => x.sid.startsWith(bosh));
    if (!s || !vsUlanganmi()) {
      await tg.answerCallbackQuery(cq.id, { text: s ? 'Kompyuter ulanmagan' : 'Sessiya topilmadi' });
      const { list, matn } = vsRoyxat();
      await tg.editMessageText(CHAT_ID, msgId, matn, { reply_markup: vsTugmalar(list) });
      return true;
    }
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    const id = require('crypto').randomBytes(6).toString('hex');
    vsNavbat.push({ id, sid: s.sid, chatId: cq.message.chat.id, msgId, vaqt: Date.now() });
    await tg.editMessageText(CHAT_ID, msgId, `⏳ VS Code ochilmoqda: ${s.mavzu || 'sessiya'} (📁 ${s.loyiha})...`);
    vsBuyruqBer();
    setTimeout(() => {
      const kutilgan = navbatdami(id) || vsYuborilgan.has(id);
      if (!kutilgan) return;
      navbatdanOl(id);
      vsYuborilgan.delete(id);
      const r = vsRoyxat();
      tg.editMessageText(CHAT_ID, msgId, `⚠️ Kompyuter javob bermadi.\n\n${r.matn}`, { reply_markup: vsTugmalar(r.list) }).catch(() => {});
    }, 90 * 1000);
    return true;
  }
  // cs:och: yangi; cs:yoz:/cs:nat: - eski xabarlardagi tugmalar ham karta ochadi
  if (data.startsWith('cs:och:') || data.startsWith('cs:yoz:') || data.startsWith('cs:nat:')) {
    const bosh = data.slice(7);
    const s = Object.values(sessiyalar).find((x) => x.sid.startsWith(bosh));
    await tg.answerCallbackQuery(cq.id);
    if (!s) {
      const { list, matn } = royxat();
      await tg.editMessageText(CHAT_ID, msgId, `Bu sessiya yopilgan.\n\n${matn}`, { reply_markup: tugmalar(list) });
      return true;
    }
    yozishSid = s.sid;
    yangiKut = false;
    s.bildirishId = msgId; // kartaga reply qilinsa ham shu sessiyaga
    saqla();
    await tg.editMessageText(CHAT_ID, msgId, karta(s), { reply_markup: kartaTugmalari(s) });
    return true;
  }
  await tg.answerCallbackQuery(cq.id);
  return true;
}

async function yubor(s, text, message) {
  statistika.qayd(text.includes('[[rasm:') ? 'claude_rasm' : 'claude_xabar');
  const qachonOladi = s.holat === 'ishlayapti'
    ? 'Claude ishlayapti — keyingi qadamida oladi.'
    : s.holat === 'kutyapti'
      ? "Claude hozir boshqa savolingizga javob kutyapti — avval o'sha savolga javob bering; xabar keyin yetkaziladi."
      : 'Claude bo\'sh turgan edi — hozir uyg\'otiladi.';
  const r = await tg.sendMessage(CHAT_ID, `📨 Yuborildi → ${sNom(s)}\n${qachonOladi}`, { reply_to_message_id: message.message_id, tugmasiz: true });
  navbatgaQoy(s, text, r && r.ok ? r.result.message_id : null, message.message_id);
}

// 1-bosqich (claude-savol'dan oldin): "✉️ yozish" bosilgan bo'lsa yoki "Claude ishni tugatdi" xabariga reply qilinsa.
async function handleMessage(message) {
  const text = (message.text || '').trim();
  if (!text) return false;
  if (nomKutSid) { // ✏️ Nom berish
    const sid = nomKutSid;
    nomKutSid = null;
    if (text.startsWith('/') || /^\p{Extended_Pictographic}/u.test(text)) return false; // boshqa tugma bosildi
    nomlar[sid] = text.slice(0, 60);
    try { fs.writeFileSync(NOMLAR_FAYL, JSON.stringify(nomlar)); } catch (e) { console.error('sessiya nomlari:', e.message); }
    const s = sessiyalar[sid] || { sid };
    await tg.sendMessage(CHAT_ID, `✅ Sessiya nomi: ${sNom(s)}`);
    return true;
  }
  if (yangiKut) { // ➕ Yangi sessiya
    yangiKut = false;
    if (text.startsWith('/') || /^\p{Extended_Pictographic}/u.test(text)) return false; // boshqa tugma bosildi
    await tg.sendMessage(CHAT_ID, '⏳ Kompyuterda yangi sessiya ochilmoqda...');
    const r = await kuzatuvchigaBuyruq({ amal: 'yangi_sessiya', matn: text, nom: qisqart(text.replace(/\s+/g, ' '), 40) }, 200000);
    const kechikdi = r && !r.ok && r.xato === 'kompyuter javob bermadi';
    await tg.sendMessage(CHAT_ID, r && r.ok
      ? "✅ Yangi sessiya ochildi va ishni boshladi. Birinchi javobi shu yerga «🤖 Claude javobi» bo'lib keladi, keyin sessiya kompyuterda VS Code'da ham ochiladi."
      : kechikdi
        ? "⏳ Kompyuter band, javobi kechikdi. Sessiya baribir ochilishi mumkin: bir-ikki daqiqadan keyin «🤖 Claude Code» ro'yxatini tekshiring, qayta yubormang."
        : `⚠️ Yangi sessiya ochilmadi: ${String((r && r.xato) || 'xato').slice(0, 300)}`);
    if (r && r.ok) statistika.qayd('claude_yangi');
    return true;
  }
  const replyId = message.reply_to_message && message.reply_to_message.message_id;
  if (replyId) {
    const s = Object.values(sessiyalar).find((x) => x.bildirishId === replyId || (x.bildirishIdlar || []).includes(replyId));
    if (s) { await yubor(s, text, message); return true; }
  }
  if (!yozishSid) return false;
  if (text.startsWith('/') || /^\p{Extended_Pictographic}/u.test(text)) { yozishSid = null; return false; }
  const s = sessiyalar[yozishSid];
  // karta ochiq qoladi: ketma-ket bir nechta xabar yozish mumkin; boshqa tugma bosilsa yopiladi
  if (!s) { yozishSid = null; await tg.sendMessage(CHAT_ID, 'Bu sessiya endi yopilgan, xabar yuborilmadi.'); return true; }
  await yubor(s, text, message);
  return true;
}

// 2-bosqich (claude-savol ochiq savolni olmagan bo'lsa): oddiy matn so'nggi 60 daqiqadagi "ishni tugatdi" sessiyasiga.
// Shaxsiy AI yordamchiga savol ("nima qilyapsan", "claude nima qilyapti", "holat qanday") - Claude sessiyasiga emas
const YORDAMCHI_SAVOL = /(nima\s*(qilyap|ish\s*qilyap|bo'?lyap|gap)|qanday\s*ketyap|holat|limit|qaysi\s*sessiya|kompyuter\s*(yoniq|o'?chiq)|botlar\s*(qanday|ishlay))/i;

// 🧠 AI yordamchi uchun real holat: Claude sessiyalari, ular hozir nima qilyapti (bot.js handleAiChat)
function holatXulosa() {
  const list = tartibli();
  if (!list.length) return "Claude Code: hozir ochiq sessiya yo'q.";
  return `Claude Code sessiyalari (${list.length} ta):\n` + list.map((s, i) => {
    let q = `${i + 1}. «${nomi(s)}» (loyiha: ${s.loyiha}) - ${holatQisqa(s)}, oxirgi faollik ${qachon(s.oxirgi)}`;
    if (s.holat === 'ishlayapti' && s.qadamlar && s.qadamlar.length) {
      q += `\n   hozirgi harakatlar (${s.qadamSoni || s.qadamlar.length} ta): ${s.qadamlar.map((x) => x.m).join('; ')}`;
    }
    if (s.natija) q += `\n   oxirgi javobi (${qachon(s.natijaVaqt || s.oxirgi)}): ${mdTozala(s.natija).replace(/\s+/g, ' ').slice(0, 300)}`;
    return q;
  }).join('\n');
}

async function handleFallback(message) {
  const text = (message.text || '').trim();
  if (!text || text.startsWith('/') || /^\p{Extended_Pictographic}/u.test(text) || message.reply_to_message) return false;
  if (YORDAMCHI_SAVOL.test(text) && text.length < 80) return false; // AI yordamchi javob beradi
  const s = Object.values(sessiyalar)
    .filter((x) => x.holat === 'tayyor' && x.bildirishVaqt && Date.now() - x.bildirishVaqt < 60 * 60 * 1000)
    .sort((a, b) => b.bildirishVaqt - a.bildirishVaqt)[0];
  if (!s) return false;
  await yubor(s, text, message);
  return true;
}

// ---------------------------------------------------------------- 🖼 Skrinshot (rasm + izoh) sessiyaga
// Rasm serverda saqlanadi (data/claude-rasmlar/<id>.jpg); sessiyaga matn ichida [[rasm:<id>]] belgisi boradi,
// kompyuterdagi hook uni POST /rasm orqali yuklab olib, fayl yo'liga almashtiradi (Claude Read bilan ko'radi).
const RASM_PAPKA = path.join(__dirname, 'data', 'claude-rasmlar');
const kutilganRasmlar = new Map(); // kalit -> {message, kanalga, vaqt}

function rasmFaylId(message) {
  if (message.photo && message.photo.length) return message.photo[message.photo.length - 1].file_id;
  const d = message.document;
  if (d && /^image\//.test(d.mime_type || '')) return d.file_id;
  // 📎 boshqa fayllar (zip, pdf, docx...) ham sessiyaga boradi; .b3d - Bazis shifrlashniki
  if (d && !/\.b3d$/i.test(d.file_name || '')) return d.file_id;
  return null;
}

function rasmmi(message) {
  return !!((message.photo && message.photo.length) || (message.document && /^image\//.test(message.document.mime_type || '')));
}

async function rasmniSessiyaga(s, message) {
  fs.mkdirSync(RASM_PAPKA, { recursive: true });
  const eski = Date.now() - 3 * 24 * 3600 * 1000;
  for (const f of fs.readdirSync(RASM_PAPKA)) {
    try { if (fs.statSync(path.join(RASM_PAPKA, f)).mtimeMs < eski) fs.unlinkSync(path.join(RASM_PAPKA, f)); } catch {}
  }
  const id = require('crypto').randomBytes(8).toString('hex');
  const izoh = (message.caption || '').trim();
  if (!rasmmi(message)) {
    const d = message.document;
    if ((d.file_size || 0) > 20 * 1024 * 1024) {
      await tg.sendMessage(CHAT_ID, "📎 Fayl 20 MB dan katta — Telegram bot uni yuklab ololmaydi. Kichikroq qilib (yoki bo'lib) yuboring.", { reply_to_message_id: message.message_id });
      return;
    }
    const faylNomi = String(d.file_name || 'fayl.bin').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'fayl.bin';
    fs.writeFileSync(path.join(RASM_PAPKA, `${id}.bin`), await tg.faylYukla(d.file_id));
    await yubor(s, `${izoh || "(izohsiz fayl - ichini ochib, nima kerakligini tushunib oling)"}\n[[fayl:${id}:${faylNomi}]]`, message);
    return;
  }
  fs.writeFileSync(path.join(RASM_PAPKA, `${id}.jpg`), await tg.faylYukla(rasmFaylId(message)));
  await yubor(s, `${izoh || "(izohsiz rasm - rasmga qarab nima kerakligini tushunib oling)"}\n[[rasm:${id}]]`, message);
}

// true - rasm Claude'ga ketdi yoki qayerga yuborishni so'radik; false - Claude sessiyasi yo'q (kanal postiga)
async function handlePhoto(message, kanalga) {
  if (!rasmFaylId(message)) return false;
  const replyId = message.reply_to_message && message.reply_to_message.message_id;
  let s = replyId ? Object.values(sessiyalar).find((x) => x.bildirishId === replyId || (x.bildirishIdlar || []).includes(replyId)) : null;
  if (!s && yozishSid) s = sessiyalar[yozishSid];
  if (s) { await rasmniSessiyaga(s, message); return true; }
  const list = tartibli();
  if (!list.length && !rasmmi(message)) return false;
  const kalit = String(message.message_id);
  kutilganRasmlar.set(kalit, { message, kanalga, vaqt: Date.now() });
  for (const [k, v] of kutilganRasmlar) if (Date.now() - v.vaqt > 3600 * 1000) kutilganRasmlar.delete(k);
  const q = list.slice(0, 8).map((x, i) => [{ text: `🤖 ${i + 1}. ${qisqart(nomi(x), 34)}`, callback_data: `cs:rs:${kalit}:${x.sid.slice(0, 12)}` }]);
  // Claude sessiyasi bo'lmasa ham rasm darrov kanalga ketmasin: AI yordamchi ko'rib javob beradi yoki kanal posti
  if (rasmmi(message)) q.push([{ text: '🧠 AI yordamchi ko\'rib bersin', callback_data: `cs:ra:${kalit}` }, { text: '📢 Kanalga post', callback_data: `cs:rk:${kalit}` }]);
  await tg.sendMessage(CHAT_ID, rasmmi(message) ? '🖼 Bu rasm qayerga? Claude sessiyasini tanlang:' : '📎 Bu fayl qaysi Claude sessiyasiga?', { reply_to_message_id: message.message_id, reply_markup: { inline_keyboard: q } });
  return true;
}

async function rasmCallback(cq, data, msgId) {
  const [, tur, kalit, bosh] = data.split(':');
  const k = kutilganRasmlar.get(kalit);
  if (!k) {
    await tg.answerCallbackQuery(cq.id, { text: 'Rasm eskirgan — qayta yuboring' });
    return true;
  }
  kutilganRasmlar.delete(kalit);
  await tg.answerCallbackQuery(cq.id);
  if (tur === 'rk') {
    await tg.editMessageText(CHAT_ID, msgId, '📢 Kanal postiga yuborildi.');
    await k.kanalga(k.message);
    return true;
  }
  if (tur === 'ra') { // 🧠 AI yordamchi rasmni ko'rib, izohdagi savolga javob beradi (Gemini vision)
    await tg.editMessageText(CHAT_ID, msgId, '🧠 AI yordamchi rasmni ko\'ryapti…');
    try {
      const buf = await tg.faylYukla(rasmFaylId(k.message));
      const savol = (k.message.caption || '').trim() || "Rasmda nima bor? Muammo bo'lsa, sababi va yechimini ayt.";
      const javob = await require('./gemini-api').rasmSavol(buf, 'image/jpeg', savol,
        "Sen Asadbekning shaxsiy AI yordamchisisan. Rasmni diqqat bilan ko'rib, o'zbek tilida aniq va amaliy javob ber. Markdown ishlatma.");
      await tg.editMessageText(CHAT_ID, msgId, `🧠 ${mdTozala(javob || "Javob bo'lmadi.").slice(0, 4000)}`);
    } catch (e) {
      await tg.editMessageText(CHAT_ID, msgId, `🤷 Rasmni ko'rib bo'lmadi: ${e.message}`);
    }
    return true;
  }
  const s = Object.values(sessiyalar).find((x) => x.sid.startsWith(bosh));
  if (!s) { await tg.editMessageText(CHAT_ID, msgId, 'Bu sessiya yopilgan, rasm yuborilmadi.'); return true; }
  await tg.editMessageText(CHAT_ID, msgId, `${rasmmi(k.message) ? '🖼' : '📎'} → ${sNom(s)}`);
  await rasmniSessiyaga(s, k.message);
  return true;
}

// ---------------------------------------------------------------- 👥 guruh topshiriqlari (guruh-topshiriq.js)
// Telegram faylini (rasm) sessiya rasmlari papkasiga saqlaydi -> [[rasm:id]] uchun id
async function rasmSaqla(fileId) {
  fs.mkdirSync(RASM_PAPKA, { recursive: true });
  const id = require('crypto').randomBytes(8).toString('hex');
  fs.writeFileSync(path.join(RASM_PAPKA, `${id}.jpg`), await tg.faylYukla(fileId));
  return id;
}

// 🎬 video/ovoz/boshqa fayl -> [[fayl:id:nomi]] belgisi (hook kompyuterga ~/.claude/tg-sessiya/fayllar/ ga yuklaydi)
async function faylSaqla(fileId, nomi) {
  fs.mkdirSync(RASM_PAPKA, { recursive: true });
  const id = require('crypto').randomBytes(8).toString('hex');
  const toza = String(nomi || 'fayl.bin').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'fayl.bin';
  fs.writeFileSync(path.join(RASM_PAPKA, `${id}.bin`), await tg.faylYukla(fileId));
  return `[[fayl:${id}:${toza}]]`;
}

module.exports = { rasmSaqla, faylSaqla, qismlarga, mdTozala, KEYBOARD_ROWS, handleHttp, handleText, handleCallback, handleMessage, handleFallback, handlePhoto, kuzatuvchigaBuyruq, holatXulosa, jarayonMatni, yetkazishTekshir, modelNomi, rang, tugmalar,
  _sinov: { navbatgaQoy, sessiya: (sid) => sessiyalar[sid] } };
