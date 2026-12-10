/* "💻 Kompyuter" tugmasi: ofisdagi kompyuter yoniqmi - ko'rish va bot orqali o'chirish.
Kompyuterdagi kompyuter/agent.py o'zi shu botga ulanib turadi (long-poll, tashqaridan kompyuterga kirilmaydi):
  nginx  https://inok.uz/claude-pc/  ->  http://127.0.0.1:8099/   (POST /aloqa, X-Kalit sarlavhasi)
Agent ulanib turgan bo'lsa - kompyuter yoniq; 90 s dan ortiq jim bo'lsa - o'chiq. Yoqilsa/o'chsa bot o'zi xabar beradi.
Sozlash (Hetzner /etc/claude-asadbek-bot.env): PC_KALIT=<kompyuterdagi C:\ProgramData\KompyuterAgent\kalit.txt> */
const http = require('http');
const crypto = require('crypto');
const tg = require('./telegram-api');
const claudeSavol = require('./claude-savol');
const claudeSessiya = require('./claude-sessiya');
const statistika = require('./statistika');

const PC_KALIT = process.env.PC_KALIT || '';
const DASTUR_NOMI = { yandex: 'Yandex Brauzer', telegram: 'Telegram', bazis: 'Bazis-Mebelshik', '1c': '1C' };
const PORT = parseInt(process.env.PC_PORT || '8099', 10);
const TUGMA = '💻 Kompyuter';
const KEYBOARD_ROWS = [[TUGMA]];
const USHLASH_MS = 25 * 1000; // buyruq bo'lmasa agent so'rovi shuncha ushlab turiladi
const OCHIQ_CHEGARA_MS = 90 * 1000; // agent shuncha jim bo'lsa - kompyuter o'chiq
const BUYRUQ_MUDDAT_MS = 60 * 1000;

let CHAT_ID = null;
let pc = null; // agentning oxirgi holati
let bcIshlayapti = null; // 🏭 Boshqa Connect ochiqmi (kuzatuvchidan); null - hali ma'lum emas
let oxirgiAloqa = 0;
const kutayotganlar = new Set(); // ushlab turilgan agent so'rovlari: {res, timer}
let navbat = null; // {id, amal, kechikish, chatId, msgId, vaqt}
let oxirgiYoniq = null;

function yoniqmi() {
  return kutayotganlar.size > 0 || Date.now() - oxirgiAloqa < OCHIQ_CHEGARA_MS;
}

function davomiylik(s) {
  const kun = Math.floor(s / 86400);
  const soat = Math.floor((s % 86400) / 3600);
  const daq = Math.floor((s % 3600) / 60);
  return (kun ? `${kun} kun ` : '') + (kun || soat ? `${soat} soat ` : '') + `${daq} daqiqa`;
}

function toshkentVaqti(ms = Date.now()) {
  return new Date(ms).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });
}

function yakshanbami() {
  return new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Tashkent', weekday: 'short' }) === 'Sun';
}

function holatMatni() {
  if (!PC_KALIT) return "Kompyuter boshqaruvi sozlanmagan (serverda PC_KALIT yo'q).";
  if (!yoniqmi() || !pc) {
    const oxirgi = oxirgiAloqa ? `\nOxirgi aloqa: ${toshkentVaqti(oxirgiAloqa)}` : '';
    const uyg = uygotuvchiUlanganmi() ? "\n⚡ Uyg'otuvchi ulangan — yoqish mumkin." : "\n⚠️ Uyg'otuvchi (192.168.1.68) ulanmagan — yoqish ishlamasligi mumkin.";
    return `🔴 Kompyuter O'CHIQ (yoki internetga ulanmagan).${oxirgi}${uyg}${ikkinchiKompMatni()}`;
  }
  // agent so'rovi kelganidan beri o'tgan vaqtni ham qo'shamiz
  const yoniqS = pc.yoniq_s + Math.floor((Date.now() - pc._olingan) / 1000);
  const holatNomi = (h) => (/^(Active|Активно)$/i.test(h) ? 'faol' : /^(Disc|Диск)/i.test(h) ? 'uzilgan' : h);
  const kirgan = (pc.foydalanuvchilar || []).map((f) => `${f.ism} (${holatNomi(f.holat)})`).join(', ');
  let m = `🟢 Kompyuter YONIQ — ${pc.kompyuter}\n`
    + `Yoqilgan: ${pc.boshlangan} (${davomiylik(yoniqS)} oldin)\n`
    + `Windows'ga kirgan: ${kirgan || 'hech kim (kirish oynasida turibdi)'}`;
  if (pc.dasturlar) {
    m += '\n\nDasturlar:\n' + Object.keys(DASTUR_NOMI).map((d) => `${pc.dasturlar[d] ? '🟢' : '⚪'} ${DASTUR_NOMI[d]}`).join('\n');
  }
  if (pc.ochirish) m += `\n\n⏻ O'chirish rejalashtirilgan — ${Math.max(0, pc.ochirish - Math.floor(Date.now() / 1000))} soniyadan keyin.`;
  return m + ikkinchiKompMatni();
}

// ---------------------------------------------------------------- yoqish (Wake-on-LAN)
// Server ofis tarmog'ida emas, shuning uchun o'zi "uyg'ot" signalini yubora olmaydi. Ofisdagi doim yoniq
// kompyuter (192.168.1.68, Jarvis uyg'otuvchisi) har 15 s da POST /uygotuvchi so'raydi; tugma bosilgan
// bo'lsa {uygot:true} oladi va tarmoqqa Wake-on-LAN paketini yuboradi.
let uygotishSorovi = null; // {vaqt, chatId, msgId}
let oxirgiUygotuvchi = 0; // uyg'otuvchi oxirgi marta qachon so'radi
const UYGOTISH_MUDDAT_MS = 3 * 60 * 1000;

const UYGOTUVCHI_JIM_MS = 3 * 60 * 1000; // shuncha jim bo'lsa - doim yoniq kompyuter bilan aloqa yo'q
let oxirgiUygotuvchiHolat = null;

function uygotuvchiUlanganmi() {
  return Date.now() - oxirgiUygotuvchi < UYGOTUVCHI_JIM_MS;
}

function ikkinchiKompMatni() {
  if (!oxirgiUygotuvchi) return "\n\n🖥 Doim yoniq kompyuter (192.168.1.68): hali ulanmagan.";
  return uygotuvchiUlanganmi()
    ? "\n\n🖥 Doim yoniq kompyuter (192.168.1.68): 🟢 aloqa bor"
    : `\n\n🖥 Doim yoniq kompyuter (192.168.1.68): 🔴 aloqa yo'q (oxirgi: ${toshkentVaqti(oxirgiUygotuvchi)})`;
}

function holatTugmalari() {
  if (!yoniqmi() || !pc) {
    return { inline_keyboard: [
      [{ text: '⚡ Kompyuterni yoqish', callback_data: 'pc:yoq' }],
      [{ text: '🔄 Qayta tekshirish', callback_data: 'pc:yangila' }],
    ] };
  }
  // Tartib: dasturlar (2 tadan) → VS Code → ⚡ quvvat (yoqish · qayta yuklash · o'chirish, alohida qator) → yangilash
  const QISQA = { yandex: 'Yandex', telegram: 'Telegram', bazis: 'Bazis', '1c': '1C' };
  const dasturlar = pc.dasturlar
    ? Object.keys(DASTUR_NOMI).map((d) => (pc.dasturlar[d]
      // ✖/▶ belgisi tushunarsiz edi — amal so'z bilan yoziladi
      ? { text: `🟢 ${QISQA[d] || DASTUR_NOMI[d]} — yopish`, callback_data: `pc:d:${d}:yop` }
      : { text: `⚪ ${QISQA[d] || DASTUR_NOMI[d]} — ochish`, callback_data: `pc:d:${d}:yoq` }))
    : [];
  const dasturQatorlari = [];
  for (let i = 0; i < dasturlar.length; i += 2) dasturQatorlari.push(dasturlar.slice(i, i + 2));
  if (bcIshlayapti !== null) { // 🏭 Boshqa Connect (holatini kuzatuvchi yuboradi)
    dasturQatorlari.push([bcIshlayapti
      ? { text: '🟢 Boshqa Connect — yopish', callback_data: 'pc:bc:yop' }
      : { text: '⚪ Boshqa Connect — ochish', callback_data: 'pc:bc:och' }]);
  }
  const quvvat = pc.ochirish
    ? [{ text: "✖ O'chirish/qayta yuklashni bekor qilish", callback_data: 'pc:bekor' }]
    : [ // kompyuter yoniq — «⚡ Yoqish» tugmasi bu yerda keraksiz edi
      { text: '🔁 Qayta yuklash', callback_data: 'pc:qayta?' },
      { text: "⏻ O'chirish", callback_data: 'pc:ochir?' },
    ];
  return { inline_keyboard: [
    ...dasturQatorlari,
    [{ text: '🧩 VS Code', callback_data: 'cs:vs' }], // claude-sessiya.js
    quvvat,
    [{ text: '📺 Tablo (devor ekrani)', callback_data: 'pc:tablo' }],
    ...(!uygotuvchiUlanganmi()
      ? [[{ text: '⚡ Serverni (.68) yoqish', callback_data: 'pc:server:yoq' }]]
      : [[{ text: "⏻ Serverni (.68) o'chirish", callback_data: 'pc:server:ochir?' }]]),
    [{ text: '🔄 Yangilash', callback_data: 'pc:yangila' }],
  ] };
}

// ---------------------------------------------------------------- Tablo (.22) — .68 (doim yoniq) agenti orqali
// Admin komp o'chiq bo'lsa ham ishlaydi: tablo-agent.ps1 .68 da /tablo-aloqa ga ulanadi (long-poll).
let tAgentOxirgi = 0;          // .68 Tablo agenti oxirgi aloqa
let tabloHolat = null;         // {tablo: bool}
const tKutayotgan = new Set();
let tNavbat = null;
const tYuborilgan = new Map();
const T_USHLASH_MS = 25 * 1000;
function tabloAgentUlangan() { return tKutayotgan.size > 0 || Date.now() - tAgentOxirgi < 90 * 1000; }
function tabloYoniq() { return !!(tabloHolat && tabloHolat.tablo); }

function tabloMatni() {
  if (!tabloAgentUlangan()) return "📺 Tablo (devordagi ekran, 192.168.1.22)\n\n⚠️ Tablo agenti (.68 doim yoniq server) ulanmagan — biroz keyin qayta urinib ko'ring.";
  return `📺 Tablo — devordagi ekran (192.168.1.22)\nHolat: ${tabloYoniq() ? '🟢 YONIQ' : "🔴 O'CHIQ"}\n\n`
    + "O'chirish/yoqish doim yoniq .68 server orqali — admin komp o'chiq bo'lsa ham ishlaydi.\nHar kuni 8:00 da Tablo o'zi yonadi.";
}

function tabloTugmalari() {
  const amal = tabloAgentUlangan()
    ? [tabloYoniq()
      ? { text: "⏻ Tablo'ni o'chirish", callback_data: 'pc:tablo:ochir?' }
      : { text: '⚡ Tablo\'ni yoqish', callback_data: 'pc:tablo:yoq' }]
    : [];
  return { inline_keyboard: [
    ...(amal.length ? [amal] : []),
    [{ text: '🔄 Yangilash', callback_data: 'pc:tablo' }, { text: '⬅️ Kompyuter', callback_data: 'pc:yangila' }],
  ] };
}

// .68 Tablo agenti bilan HTTP kanali (/tablo-aloqa)
function tJavobBer(k, buyruq) {
  clearTimeout(k.timer); tKutayotgan.delete(k);
  try { k.res.writeHead(200, { 'Content-Type': 'application/json' }); k.res.end(JSON.stringify({ buyruq: buyruq || null })); } catch {}
}
function tabloBuyruqYubor(b) {
  tNavbat = { ...b, id: crypto.randomBytes(6).toString('hex'), vaqt: Date.now() };
  const k = tKutayotgan.values().next().value;
  if (k) { const bn = tNavbat; tNavbat = null; tYuborilgan.set(bn.id, bn); tJavobBer(k, { id: bn.id, amal: bn.amal }); }
  const id = tNavbat ? tNavbat.id : null;
  setTimeout(() => {
    if (tNavbat && tNavbat.id === id) { const b2 = tNavbat; tNavbat = null; tg.editMessageText(b2.chatId, b2.msgId, "Tablo agenti (.68) javob bermadi.", { reply_markup: tabloTugmalari() }).catch(() => {}); }
  }, 60 * 1000);
}
async function tNatijaKeldi(n) {
  const b = tYuborilgan.get(n.id); if (!b) return; tYuborilgan.delete(n.id);
  const bosh = n.ok
    ? (b.amal === 'yoq' ? "⚡ Tablo'ga uyg'otish signali yuborildi — 10-20 soniyada yonadi." : "⏻ Tablo o'chirildi.")
    : `⚠️ Tablo: ${n.xato || "noma'lum xato"}`;
  await tg.editMessageText(b.chatId, b.msgId, `${bosh}\n\n${tabloMatni()}`, { reply_markup: tabloTugmalari() });
}

// ---------------------------------------------------------------- agent bilan aloqa (HTTP)
function javobBer(k, buyruq) {
  clearTimeout(k.timer);
  kutayotganlar.delete(k);
  try {
    k.res.writeHead(200, { 'Content-Type': 'application/json' });
    k.res.end(JSON.stringify({ buyruq: buyruq || null }));
  } catch {}
}

function buyruqYubor(b) {
  navbat = { ...b, id: crypto.randomBytes(6).toString('hex'), vaqt: Date.now() };
  const k = kutayotganlar.values().next().value;
  if (k) {
    const bn = navbat;
    navbat = null;
    javobBer(k, { id: bn.id, amal: bn.amal, kechikish: bn.kechikish, nom: bn.nom, qil: bn.qil });
    yuborilgan.set(bn.id, bn);
  }
  const id = navbat ? navbat.id : null;
  setTimeout(() => {
    if (navbat && navbat.id === id) {
      const b2 = navbat;
      navbat = null;
      tg.editMessageText(b2.chatId, b2.msgId, "Kompyuter buyruqni qabul qilmadi (aloqa yo'q).", { reply_markup: holatTugmalari() });
    }
  }, BUYRUQ_MUDDAT_MS + 1000);
}

const yuborilgan = new Map(); // id -> buyruq (natija kelganda xabarni yangilash uchun)

async function natijaKeldi(n) {
  const b = yuborilgan.get(n.id);
  if (!b) return;
  yuborilgan.delete(n.id);
  if (n.ok && b.amal === 'ochir') statistika.qayd('pc_ochirish');
  if (n.ok && b.amal === 'dastur') statistika.qayd('pc_dastur');
  if (b.amal === 'ochir' || b.amal === 'qayta') {
    if (n.ok) {
      await tg.editMessageText(b.chatId, b.msgId, b.amal === 'qayta'
        ? `🔁 Kompyuter ${n.kechikish} soniyadan keyin qayta yuklanadi.\nQayta yongach bot o'zi xabar beradi.`
        : `⏻ Kompyuter ${n.kechikish} soniyadan keyin o'chadi.\nO'chgach bot o'zi xabar beradi.`, {
        reply_markup: { inline_keyboard: [[{ text: '✖ Bekor qilish', callback_data: 'pc:bekor' }]] },
      });
    } else {
      await tg.editMessageText(b.chatId, b.msgId, `O'chirib bo'lmadi: ${n.xato || "noma'lum xato"}`, { reply_markup: holatTugmalari() });
    }
  } else if (b.amal === 'dastur') {
    const nomi = DASTUR_NOMI[b.nom] || b.nom;
    const amalNomi = b.qil === 'yoq' ? 'yoqildi' : 'yopildi';
    const bosh = n.ok ? `✅ ${nomi} ${amalNomi}.` : `⚠️ ${nomi}: ${n.xato || 'xato'}`;
    const tugmalar = holatTugmalari();
    if (!n.ok && b.qil === 'yop') tugmalar.inline_keyboard.unshift([{ text: `⛔ ${nomi} — majburan yopish (saqlanmaydi)`, callback_data: `pc:d:${b.nom}:majburan` }]);
    await tg.editMessageText(b.chatId, b.msgId, `${bosh}\n\n${holatMatni()}`, { reply_markup: tugmalar });
  } else if (b.amal === 'bekor') {
    await tg.editMessageText(b.chatId, b.msgId, (n.ok ? "✖ O'chirish bekor qilindi.\n\n" : `Bekor qilib bo'lmadi: ${n.xato || ''}\n\n`) + holatMatni(), { reply_markup: holatTugmalari() });
  } else if (b.amal === 'tablo_yoq' || b.amal === 'tablo_ochir') {
    const bosh = n.ok
      ? (b.amal === 'tablo_yoq' ? "⚡ Tablo'ga uyg'otish signali yuborildi — 10-20 soniyada yonadi." : "⏻ Tablo o'chirildi.")
      : `⚠️ Tablo: ${n.xato || "noma'lum xato"}`;
    await tg.editMessageText(b.chatId, b.msgId, `${bosh}\n\n${tabloMatni()}`, { reply_markup: tabloTugmalari() });
  } else if (b.amal === 'server_yoq') {
    await tg.editMessageText(b.chatId, b.msgId, (n.ok
      ? "⚡ .68 serverga uyg'otish signali yuborildi — 1-2 daqiqada yonadi."
      : `⚠️ Server: ${n.xato || "noma'lum xato"}`) + "\n\n" + holatMatni(), { reply_markup: holatTugmalari() });
  } else if (b.amal === 'server_ochir') {
    await tg.editMessageText(b.chatId, b.msgId, (n.ok
      ? "⏻ .68 server o'chirilyapti."
      : `⚠️ Server: ${n.xato || "noma'lum xato"}`) + "\n\n" + holatMatni(), { reply_markup: holatTugmalari() });
  }
}

function kalitTogri(berilgan) {
  const a = Buffer.from(String(berilgan || ''));
  const b = Buffer.from(PC_KALIT);
  return PC_KALIT && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function serverniBoshla() {
  const srv = http.createServer((req, res) => {
    if (require('./reliz').handleHttp(req, res)) return; // GitHub reliz oynasi (Kamera AI yangilanishi)
    if (require('./klaviatura-xizmat').handleHttp(req, res)) return; // ⌨️ klaviatura: fikrlar, yangi so'zlar, lug'at
    if (require('./bilim').handleHttp(req, res, kalitTogri)) return; // 📚 bilim daftari: botlar va Claude Code yozadi/o'qiydi
    if (claudeSavol.handleHttp(req, res, kalitTogri)) return; // Claude Code savollari (claude-savol.js)
    if (claudeSessiya.handleHttp(req, res, kalitTogri)) return; // Claude Code sessiyalari (claude-sessiya.js)
    if (req.method === 'POST' && req.url.replace(/\/+$/, '').endsWith('/uygotuvchi')) {
      if (!kalitTogri(req.headers['x-kalit'])) { res.writeHead(403); return res.end(); }
      oxirgiUygotuvchi = Date.now();
      let uygot = false;
      if (uygotishSorovi && Date.now() - uygotishSorovi.vaqt < UYGOTISH_MUDDAT_MS) {
        uygot = true;
        const s = uygotishSorovi;
        uygotishSorovi = null;
        tg.editMessageText(s.chatId, s.msgId, "⚡ Uyg'otish signali yuborildi. Kompyuter 1-2 daqiqada yonadi — yonganda bot o'zi xabar beradi.")
          .catch(() => {});
        setTimeout(() => {
          if (!(yoniqmi() && pc)) {
            tg.sendMessage(s.chatId, "⚠️ Kompyuter 4 daqiqada yonmadi. BIOS'da Wake on LAN yoqilganini tekshiring.", { reply_markup: holatTugmalari() }).catch(() => {});
          }
        }, 4 * 60 * 1000);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ uygot }));
    }
    // Tablo agenti (.68 doim yoniq): Tablo'ni yoqish/o'chirish — admin kompdan mustaqil
    if (req.method === 'POST' && req.url.replace(/\/+$/, '').endsWith('/tablo-aloqa')) {
      if (!kalitTogri(req.headers['x-kalit'])) { res.writeHead(403); return res.end(); }
      let s = '';
      req.on('data', (c) => { s += c; if (s.length > 100000) req.destroy(); });
      req.on('end', () => {
        let body = {}; try { body = JSON.parse(s || '{}'); } catch {}
        if (body.holat) tabloHolat = body.holat;
        tAgentOxirgi = Date.now();
        if (body.natija) tNatijaKeldi(body.natija).catch((e) => console.error('tablo natija:', e.message));
        for (const eski of [...tKutayotgan]) tJavobBer(eski, null);
        const k = { res, timer: null };
        if (tNavbat) { const bn = tNavbat; tNavbat = null; tYuborilgan.set(bn.id, bn); tKutayotgan.add(k); return tJavobBer(k, { id: bn.id, amal: bn.amal }); }
        k.timer = setTimeout(() => { tAgentOxirgi = Date.now(); tJavobBer(k, null); }, T_USHLASH_MS);
        tKutayotgan.add(k);
        res.on('close', () => { if (!res.writableEnded) { clearTimeout(k.timer); tKutayotgan.delete(k); } });
      });
      return;
    }
    if (req.method !== 'POST' || !req.url.replace(/\/+$/, '').endsWith('/aloqa')) {
      res.writeHead(404); return res.end();
    }
    if (!kalitTogri(req.headers['x-kalit'])) {
      res.writeHead(403); return res.end();
    }
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 100000) req.destroy(); });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(s || '{}'); } catch {}
      if (body.holat) pc = { ...body.holat, _olingan: Date.now() };
      oxirgiAloqa = Date.now();
      if (body.natija) natijaKeldi(body.natija).catch((e) => console.error('kompyuter natija:', e.message));
      // boshqa (eski) ushlab turilgan so'rovlarni bo'shatamiz - bir vaqtda bitta agent so'rovi ushlanadi
      for (const eski of [...kutayotganlar]) javobBer(eski, null);
      const k = { res, timer: null };
      if (navbat) {
        const bn = navbat;
        navbat = null;
        yuborilgan.set(bn.id, bn);
        kutayotganlar.add(k);
        return javobBer(k, { id: bn.id, amal: bn.amal, kechikish: bn.kechikish, nom: bn.nom, qil: bn.qil });
      }
      k.timer = setTimeout(() => { oxirgiAloqa = Date.now(); javobBer(k, null); }, USHLASH_MS);
      kutayotganlar.add(k);
      // agent uzilib qolsa (javob berilmasdan) - ro'yxatdan olib tashlaymiz
      res.on('close', () => { if (!res.writableEnded) { clearTimeout(k.timer); kutayotganlar.delete(k); } });
    });
  });
  srv.on('error', (e) => console.error(`kompyuter server (port ${PORT}):`, e.message));
  srv.listen(PORT, '127.0.0.1', () => console.log(`kompyuter agent serveri: 127.0.0.1:${PORT}`));
}

// ---------------------------------------------------------------- Telegram
async function handleText(chatId, text) {
  if (text !== TUGMA) return false;
  await tg.sendMessage(chatId, holatMatni(), { reply_markup: holatTugmalari() });
  return true;
}

async function handleCallback(cq) {
  const data = cq.data || '';
  if (!data.startsWith('pc:')) return false;
  const chatId = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const tahrir = (matn, tugmalar) => tg.editMessageText(chatId, msgId, matn, tugmalar ? { reply_markup: tugmalar } : {});

  if (data === 'pc:yangila') {
    await tg.answerCallbackQuery(cq.id, { text: yoniqmi() ? 'Yoniq' : "O'chiq" });
    await tahrir(holatMatni(), holatTugmalari());
  } else if (data === 'pc:yoq') {
    if (yoniqmi() && pc) {
      await tg.answerCallbackQuery(cq.id, { text: 'Kompyuter allaqachon yoniq' });
      await tahrir(holatMatni(), holatTugmalari());
      return true;
    }
    await tg.answerCallbackQuery(cq.id, { text: "Yoqish buyrug'i berildi" });
    uygotishSorovi = { vaqt: Date.now(), chatId, msgId };
    await tahrir(uygotuvchiUlanganmi()
      ? "⏳ Yoqish buyrug'i berildi — uyg'otuvchi 15 soniya ichida signal yuboradi..."
      : "⏳ Yoqish buyrug'i berildi, lekin uyg'otuvchi (192.168.1.68) hozir ulanmagan. U ulanishi bilan (3 daqiqa ichida) signal yuboriladi.");
  } else if (data === 'pc:ochir?') {
    await tg.answerCallbackQuery(cq.id);
    await tahrir("Kompyuter o'chirilsinmi?\nOchiq dasturlardagi saqlanmagan ishlar yo'qoladi.", {
      inline_keyboard: [
        [{ text: '⏻ Ha, 1 daqiqadan keyin', callback_data: 'pc:ochir:60' }, { text: '⏻ Ha, hozir', callback_data: 'pc:ochir:5' }],
        [{ text: "Yo'q", callback_data: 'pc:yangila' }],
      ],
    });
  } else if (data === 'pc:qayta?') {
    await tg.answerCallbackQuery(cq.id);
    await tahrir("Kompyuter qayta yuklansinmi (perezagruzka)?\nOchiq dasturlardagi saqlanmagan ishlar yo'qoladi. Kompyuter 1-2 daqiqada qayta yonadi.", {
      inline_keyboard: [
        [{ text: '🔁 Ha, 1 daqiqadan keyin', callback_data: 'pc:qayta:60' }, { text: '🔁 Ha, hozir', callback_data: 'pc:qayta:5' }],
        [{ text: "Yo'q", callback_data: 'pc:yangila' }],
      ],
    });
  } else if (data.startsWith('pc:qayta:')) {
    if (!yoniqmi()) {
      await tg.answerCallbackQuery(cq.id, { text: "Kompyuter o'chiq" });
      await tahrir(holatMatni(), holatTugmalari());
      return true;
    }
    const kechikish = parseInt(data.split(':')[2], 10) || 60;
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    await tahrir('⏳ Qayta yuklash buyrug\'i kompyuterga yuborildi...');
    // foydalanuvchi sessiyasidagi kuzatuvchi orqali (Windows'ga kirilgan bo'lsa), bo'lmasa - SYSTEM agent
    const r = await claudeSessiya.kuzatuvchigaBuyruq({ amal: 'qayta_yukla', qil: String(kechikish) }, 30000);
    if (r && r.ok) {
      statistika.qayd('pc_ochirish');
      await tahrir(`🔁 Kompyuter ${kechikish} soniyadan keyin qayta yuklanadi.\nQayta yongach bot o'zi xabar beradi.`,
        { inline_keyboard: [[{ text: '✖ Bekor qilish', callback_data: 'pc:bekor' }]] });
    } else {
      buyruqYubor({ amal: 'qayta', kechikish, chatId, msgId });
    }
  } else if (data === 'pc:bc:yop' || data === 'pc:bc:och') {
    // 🏭 Boshqa Connect - foydalanuvchi sessiyasidagi kuzatuvchi orqali yopiladi/ochiladi
    const qil = data.endsWith('yop') ? 'yop' : 'och';
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    await tahrir(`⏳ Boshqa Connect: ${qil === 'yop' ? 'yopilmoqda' : 'ochilmoqda'}...`);
    const r = await claudeSessiya.kuzatuvchigaBuyruq({ amal: 'bc', qil }, 30000);
    if (r && r.ok) bcIshlayapti = qil === 'och';
    await tahrir((r && r.ok ? `✅ Boshqa Connect ${qil === 'yop' ? 'yopildi' : 'ochildi'}\n\n`
      : `⚠️ Boshqa Connect: ${(r && r.xato) || "kompyuter javob bermadi"}\n\n`) + holatMatni(), holatTugmalari());
  } else if (data.startsWith('pc:d:')) {
    if (!yoniqmi()) {
      await tg.answerCallbackQuery(cq.id, { text: "Kompyuter o'chiq" });
      await tahrir(holatMatni(), holatTugmalari());
      return true;
    }
    const [, , nom, qil] = data.split(':');
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    await tahrir(`⏳ ${DASTUR_NOMI[nom] || nom}: ${qil === 'yoq' ? 'yoqilmoqda' : 'yopilmoqda'}...`);
    buyruqYubor({ amal: 'dastur', nom, qil, chatId, msgId });
  } else if (data.startsWith('pc:ochir:') || data === 'pc:bekor') {
    if (!yoniqmi()) {
      await tg.answerCallbackQuery(cq.id, { text: "Kompyuter o'chiq" });
      await tahrir(holatMatni(), holatTugmalari());
      return true;
    }
    const amal = data === 'pc:bekor' ? 'bekor' : 'ochir';
    const kechikish = amal === 'ochir' ? parseInt(data.split(':')[2], 10) || 60 : 0;
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    await tahrir('⏳ Buyruq kompyuterga yuborildi...');
    buyruqYubor({ amal, kechikish, chatId, msgId });
  } else if (data === 'pc:tablo') {
    await tg.answerCallbackQuery(cq.id);
    await tahrir(tabloMatni(), tabloTugmalari());
  } else if (data === 'pc:tablo:yoq') {
    if (!tabloAgentUlangan()) { await tg.answerCallbackQuery(cq.id, { text: "Tablo agenti (.68) ulanmagan" }); await tahrir(tabloMatni(), tabloTugmalari()); return true; }
    await tg.answerCallbackQuery(cq.id, { text: "Yoqish signali yuborildi" });
    await tahrir("⏳ Tablo'ga uyg'otish signali yuborilyapti...");
    tabloBuyruqYubor({ amal: 'yoq', chatId, msgId });
  } else if (data === 'pc:tablo:ochir?') {
    await tg.answerCallbackQuery(cq.id);
    await tahrir("📺 Tablo o'chirilsinmi?", { inline_keyboard: [
      [{ text: "⏻ Ha, o'chir", callback_data: 'pc:tablo:ochir' }, { text: "Yo'q", callback_data: 'pc:tablo' }],
    ] });
  } else if (data === 'pc:tablo:ochir') {
    if (!tabloAgentUlangan()) { await tg.answerCallbackQuery(cq.id, { text: "Tablo agenti (.68) ulanmagan" }); await tahrir(tabloMatni(), tabloTugmalari()); return true; }
    await tg.answerCallbackQuery(cq.id, { text: 'Buyruq yuborildi' });
    await tahrir("⏳ Tablo o'chirilyapti...");
    tabloBuyruqYubor({ amal: 'ochir', chatId, msgId });
  } else if (data === 'pc:server:yoq') {
    if (!yoniqmi() || !pc) { await tg.answerCallbackQuery(cq.id, { text: "Admin kompyuter o'chiq — uyg'ota olmaydi" }); return true; }
    await tg.answerCallbackQuery(cq.id, { text: "Serverga signal yuborildi" });
    await tahrir("⏳ .68 serverga uyg'otish signali yuborilyapti...");
    buyruqYubor({ amal: 'server_yoq', chatId, msgId });
  } else if (data === 'pc:server:ochir?') {
    await tg.answerCallbackQuery(cq.id);
    await tahrir("⏻ .68 serverni o'chirasizmi? (Tablo off/on .68 orqali ishlaydi — o'chirsangiz Tablo ham boshqarilmaydi)", { inline_keyboard: [
      [{ text: "⏻ Ha, o'chir", callback_data: 'pc:server:ochir' }, { text: "Yo'q", callback_data: 'pc:yangila' }],
    ] });
  } else if (data === 'pc:server:ochir') {
    if (!yoniqmi() || !pc) { await tg.answerCallbackQuery(cq.id, { text: "Admin kompyuter o'chiq — buyruq yuborolmaydi" }); return true; }
    await tg.answerCallbackQuery(cq.id, { text: "O'chirish buyrug'i yuborildi" });
    await tahrir("⏳ .68 server o'chirilyapti...");
    buyruqYubor({ amal: 'server_ochir', chatId, msgId });
  } else {
    await tg.answerCallbackQuery(cq.id);
  }
  return true;
}

// Har 30 s: yoqildi / o'chdi bo'lsa xabar beradi
async function tekshir() {
  const yoniq = yoniqmi() && !!pc;
  if (yoniq !== oxirgiYoniq) console.log(`[kompyuter] yoniq=${yoniq} oldingi=${oxirgiYoniq} kutayotgan=${kutayotganlar.size} jim=${Math.round((Date.now() - oxirgiAloqa) / 1000)}s`);
  if (oxirgiYoniq !== null && yoniq !== oxirgiYoniq) {
    if (yoniq) {
      statistika.qayd('pc_yoqish');
      const izoh = yakshanbami() ? "\n\nBugun yakshanba — kerak bo'lmasa o'chirib qo'ying." : '';
      await tg.sendMessage(CHAT_ID, `💻 Kompyuter YOQILDI (${toshkentVaqti()}).${izoh}\n\n${holatMatni()}`, { reply_markup: holatTugmalari() });
    } else {
      await tg.sendMessage(CHAT_ID, `🔴 Kompyuter O'CHDI (${toshkentVaqti(oxirgiAloqa)}).`);
    }
  }
  oxirgiYoniq = yoniq;

  // Doim yoniq kompyuter (192.168.1.68, uyg'otuvchi) bilan aloqa uzilsa / tiklansa - bir marta xabar
  const ulangan = oxirgiUygotuvchi ? uygotuvchiUlanganmi() : null;
  if (ulangan !== null && oxirgiUygotuvchiHolat !== null && ulangan !== oxirgiUygotuvchiHolat) {
    await tg.sendMessage(CHAT_ID, ulangan
      ? `🖥 Doim yoniq kompyuter (192.168.1.68) bilan aloqa TIKLANDI (${toshkentVaqti()}).`
      : `⚠️ Doim yoniq kompyuter (192.168.1.68) bilan aloqa UZILDI (oxirgi: ${toshkentVaqti(oxirgiUygotuvchi)}).\n`
        + "U o'chgan, interneti uzilgan yoki uyg'otuvchi dasturi to'xtagan. Shu paytda kompyuterni masofadan yoqib bo'lmaydi.");
  }
  if (ulangan !== null) oxirgiUygotuvchiHolat = ulangan;
}

function startKuzatuv(chatId) {
  if (!PC_KALIT) return;
  CHAT_ID = chatId;
  serverniBoshla();
  // bot qayta ishga tushganda agent ~1 daqiqada qayta ulanadi - shu vaqt ichida "o'chdi/yoqildi" deb xato xabar bermaslik uchun
  setTimeout(() => {
    oxirgiYoniq = yoniqmi() && !!pc;
    setInterval(() => tekshir().catch((e) => console.error('kompyuter kuzatuv:', e.message)), 30 * 1000);
  }, OCHIQ_CHEGARA_MS);
}

module.exports = { KEYBOARD_ROWS, handleText, handleCallback, startKuzatuv, holatMatni,
  bcHolat: (x) => { bcIshlayapti = !!x; } };
