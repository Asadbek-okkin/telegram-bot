// ⏰ Xodimlarga topshiriq va eslatma (guruhda, teg bilan)
// Egasi guruhda xodimning xabariga reply qilib (yoki @username bilan) yozadi:
//   /topshiriq stol oyoqlarini kes 15:00      (ertaga 9:30 | 2 soatda | 30 daqiqada | vaqtsiz = 17:30)
// Bot guruhga teg bilan topshiriq + «✅ Bajarildi» tugmasini chiqaradi. Tugmani faqat xodim (yoki egasi) bosa oladi,
// bosilsa egasiga xabar boradi. Muddat o'tsa - guruhda teg bilan eslatma va egasiga «bajarmadi» xabari (bir marta).
// /topshiriqlar (shaxsiy chatda) - ochiq topshiriqlar ro'yxati.
// /bajarganlari - xodim bajargan ishlar ro'yxati (egasiga, shaxsiy chatda): guruhda xodim xabariga reply qilib
// (faqat shu guruhdagilari) yoki shaxsiy chatda /bajarganlari @username (barcha guruhlar). Oxirgi 30 kun.
const fs = require('fs');
const path = require('path');
const tg = require('./telegram-api');

const CHAT_ID = '313364362';
const SOAT = 3600e3;
const TOSHKENT = 5 * SOAT; // UTC+5
const SAQLASH_KUN = 30; // bajarilgan topshiriqlar shuncha kun saqlanadi
let FAYL = path.join(__dirname, 'data', 'topshiriqlar.json');
let royxat = oqi();

function oqi() { try { return JSON.parse(fs.readFileSync(FAYL, 'utf8')) || []; } catch { return []; } }
function saqla() {
  try { fs.mkdirSync(path.dirname(FAYL), { recursive: true }); fs.writeFileSync(FAYL, JSON.stringify(royxat)); } catch (e) { console.error('topshiriq saqlash:', e.message); }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const teg = (k) => (k.username ? '@' + k.username : `<a href="tg://user?id=${k.id}">${esc(k.ism || 'xodim')}</a>`);
const nomi = (k) => k.ism || (k.username ? '@' + k.username : 'xodim');

// Toshkent kunidagi soat:daqiqa -> UTC ms (kun = 0 bugun, 1 ertaga)
function kunSoat(now, kun, h, m) {
  const t = new Date(now + TOSHKENT);
  return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + kun, h, m) - TOSHKENT;
}
function vaqtMatn(ms) {
  const t = new Date(ms + TOSHKENT);
  const d = (n) => String(n).padStart(2, '0');
  return `${d(t.getUTCDate())}.${d(t.getUTCMonth() + 1)} ${d(t.getUTCHours())}:${d(t.getUTCMinutes())}`;
}

// Matndan muddatni ajratadi: {matn, muddat}
function muddatAjrat(matn, now = Date.now()) {
  let s = String(matn);
  let muddat = null;
  // «2 soatda», «30 daqiqadan keyin», «1 soat keyin» — lekin «3 soatlik ish» muddat emas
  const nisbiy = s.match(/(?:^|\s)(\d{1,3})\s*(soat|daqiqa|minut)(?:da|dan\s+keyin|dan\s+so['‘’ʻ]ng|\s+keyin|\s+so['‘’ʻ]ng)(?=\s|$)/i);
  if (nisbiy) {
    muddat = now + Number(nisbiy[1]) * (/^soat/i.test(nisbiy[2]) ? SOAT : 60e3);
    s = s.replace(nisbiy[0], ' ');
  } else {
    // «15:00» har doim; nuqtali «9.30» faqat «ertaga/bugun/soat» bilan (aks holda «1.20 lik stol» o'lchami muddat bo'lib qolardi)
    const soat = s.match(/(?:^|\s)(?:(ertaga|bugun)\s+)?(?:soat\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/i)
      || s.match(/(?:^|\s)(?:(ertaga|bugun)\s+(?:soat\s+)?|(soat)\s+)([01]?\d|2[0-3])\.([0-5]\d)(?=\s|$)/i)
        ?.filter((_, i) => i !== 2);
    if (soat) {
      const kun = /ertaga/i.test(soat[1] || '') ? 1 : 0;
      muddat = kunSoat(now, kun, Number(soat[2]), Number(soat[3]));
      if (!soat[1] && muddat <= now) muddat = kunSoat(now, 1, Number(soat[2]), Number(soat[3]));
      s = s.replace(soat[0], ' ');
    }
  }
  if (muddat === null) {
    muddat = kunSoat(now, 0, 17, 30);
    if (muddat <= now + 30 * 60e3) muddat = kunSoat(now, 1, 17, 30);
  }
  return { matn: s.replace(/\s+/g, ' ').trim(), muddat };
}

const YORDAM = `⏰ Topshiriq berish (guruhda):
• xodimning xabariga reply qilib: /topshiriq stol oyoqlarini kes 15:00
• yoki: /topshiriq @username kromkani tekshir ertaga 9:30
Muddat: 15:00 | ertaga 9:30 | 2 soatda | 30 daqiqada | yozilmasa — 17:30.
Xodim «✅ Bajarildi» ni bosadi; muddat o'tsa guruhda eslataman va sizga aytaman.
/topshiriqlar — ochiq topshiriqlar ro'yxati.
/bajarganlari @username (yoki guruhda xodim xabariga reply qilib) — u bajargan ishlar.`;

// 📊 Xodim bajargan ishlar (id yoki username bo'yicha; gid berilsa faqat shu guruh), yangisi birinchi
const shuKishimi = (a, b) => (a.id && b.id && String(a.id) === String(b.id))
  || (a.username && b.username && a.username.toLowerCase() === b.username.toLowerCase());
function bajarganlari(kim, gid = null) {
  return royxat.filter((k) => k.holat === 'bajarildi' && shuKishimi(k.kim, kim) && (!gid || k.gid === String(gid)))
    .sort((a, b) => b.bajarildi - a.bajarildi);
}
function bajarganlariMatni(kim, gid = null) {
  const b = bajarganlari(kim, gid);
  const kimM = nomi(b.length ? b[0].kim : kim);
  if (!b.length) return `📊 ${kimM}: oxirgi ${SAQLASH_KUN} kunda bajarilgan topshiriq yo'q.`;
  const q = b.map((k, i) => `${i + 1}. ${k.matn.slice(0, 200)}\n   👥 ${k.guruh} · ✅ ${vaqtMatn(k.bajarildi)}${k.bajarildi > k.muddat ? ` (${Math.round((k.bajarildi - k.muddat) / 60e3)} daq kech)` : ''}`);
  return `📊 ${kimM} bajargan ishlar (${b.length}, oxirgi ${SAQLASH_KUN} kun):\n\n${q.join('\n')}`.slice(0, 4000);
}

async function handleGroupMessage(message, now = Date.now()) {
  // 🎙 /ovoz matn (faqat egasi) - «Claude Asadbek» akkaunti shu guruhga ovozli xabar yuboradi
  const ov = String(message.text || '').match(/^\/ovoz(?:@\w+)?\s+([\s\S]+)$/i);
  if (ov) {
    if (!message.from || String(message.from.id) !== CHAT_ID) return false;
    tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: message.message_id }).catch(() => {});
    akkauntga('ovozli', String(message.chat.id), ov[1].trim().slice(0, 600)).then((r) => { // fonda — bot kutib qolmasin
      if (!r || !r.ok) return tg.sendMessage(CHAT_ID, `⚠️ Ovozli xabar yuborilmadi: ${(r && r.xato) || "kompyuter bilan aloqa yo'q"}`);
      return null;
    }).catch(() => {});
    return true;
  }
  const bj = String(message.text || '').match(/^\/bajarganlari(?:@\w+)?(?:\s+@(\w{4,}))?\s*$/i);
  if (bj) {
    if (!message.from || String(message.from.id) !== CHAT_ID) return false;
    tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: message.message_id }).catch(() => {});
    const r = message.reply_to_message;
    const kim = r && r.from && !r.from.is_bot ? { id: r.from.id, ism: [r.from.first_name, r.from.last_name].filter(Boolean).join(' '), username: r.from.username || null }
      : bj[1] ? { id: null, ism: null, username: bj[1] } : null;
    await tg.sendMessage(CHAT_ID, kim ? bajarganlariMatni(kim, message.chat.id) : "📊 /bajarganlari: xodimning xabariga reply qilib yoki @username bilan yozing.");
    return true;
  }
  const b = String(message.text || '').match(/^\/(?:topshiriq|vazifa)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (!b || !message.from || String(message.from.id) !== CHAT_ID) return false;
  let matn = (b[1] || '').trim();
  let kim = null;
  const r = message.reply_to_message;
  if (r && r.from && !r.from.is_bot && String(r.from.id) !== CHAT_ID) {
    kim = { id: r.from.id, ism: [r.from.first_name, r.from.last_name].filter(Boolean).join(' '), username: r.from.username || null };
  } else {
    const u = matn.match(/(?:^|\s)@(\w{4,})/);
    if (u) { kim = { id: null, ism: null, username: u[1] }; matn = matn.replace(u[0], ' '); }
  }
  const m = muddatAjrat(matn, now);
  if (!kim || !m.matn) {
    await tg.sendMessage(CHAT_ID, `⚠️ Topshiriq tushunarsiz: kimga va nima ekani kerak.\n\n${YORDAM}`);
    return true;
  }
  const k = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, gid: String(message.chat.id), guruh: message.chat.title || 'guruh', kim, matn: m.matn.slice(0, 1000), muddat: m.muddat, holat: 'ochiq', yaratildi: now };
  const res = await tg.sendMessage(k.gid, `📌 Topshiriq — ${teg(kim)}\n${esc(k.matn)}\n⏰ Muddat: ${vaqtMatn(k.muddat)}`, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '✅ Bajarildi', callback_data: `tp:ok:${k.id}` }]] },
  });
  if (!res || !res.ok) {
    await tg.sendMessage(CHAT_ID, `⚠️ «${k.guruh}»ga topshiriq yuborilmadi: ${(res && res.description) || 'xato'}`);
    return true;
  }
  k.msgId = res.result.message_id;
  royxat.push(k);
  saqla();
  // 💬 akkaunt xodimga shaxsiy xabar ham yozadi (guruhda ko'rmay qolmasin)
  akkauntga('xabar', kimgaManzil(kim), `📌 Assalomu alaykum! Asadbek aka «${k.guruh}» guruhida sizga topshiriq berdi:\n\n${k.matn}\n⏰ Muddat: ${vaqtMatn(k.muddat)}\n\nBajargach, guruhdagi «✅ Bajarildi» tugmasini bosing.`);
  return true;
}

// Guruhdagi topshiriq xabari matni (holatga qarab)
function guruhMatni(k) {
  return `📌 Topshiriq — ${teg(k.kim)}\n${esc(k.matn)}\n⏰ Muddat: ${vaqtMatn(k.muddat)}`;
}
const OK_TUGMA = (k) => ({ inline_keyboard: [[{ text: '✅ Bajarildi', callback_data: `tp:ok:${k.id}` }]] });

// 📋 Egasi uchun ochiq topshiriqlar ro'yxati + har biriga ❌ / ⏰ +1 soat / 📅 ertaga
function royxatXabari() {
  const o = ochiqlar();
  const q = o.map((k, i) => `${i + 1}. ${nomi(k.kim)} — ${k.matn.slice(0, 200)}\n   👥 ${k.guruh} · ⏰ ${vaqtMatn(k.muddat)}${k.eslatildi ? ' ⚠️ muddati o\'tgan' : ''}`);
  const matn = `${o.length ? `📋 Ochiq topshiriqlar (${o.length}):\n\n${q.join('\n').slice(0, 3000)}` : "📋 Ochiq topshiriq yo'q."}\n\n${YORDAM}`;
  const tugma = o.slice(0, 20).map((k, i) => [
    { text: `❌ ${i + 1}`, callback_data: `tp:x:${k.id}` },
    { text: `⏰ ${i + 1} +1 soat`, callback_data: `tp:s:${k.id}` },
    { text: `📅 ${i + 1} ertaga`, callback_data: `tp:e:${k.id}` },
  ]);
  return { matn, tugma: { inline_keyboard: tugma } };
}

async function boshqarish(cq, amal, id) {
  if (String((cq.from || {}).id) !== CHAT_ID) { await tg.answerCallbackQuery(cq.id, { text: 'Bu tugma faqat Asadbek aka uchun.', show_alert: true }); return true; }
  const k = royxat.find((x) => x.id === id && x.holat === 'ochiq');
  if (!k) { await tg.answerCallbackQuery(cq.id, { text: 'Bu topshiriq allaqachon yopilgan.' }); return true; }
  const now = Date.now();
  if (amal === 'x') {
    k.holat = 'bekor';
    k.bajarildi = now;
    await tg.editMessageText(k.gid, k.msgId, `📌 Topshiriq — ${teg(k.kim)}\n${esc(k.matn)}\n❌ Bekor qilindi (${vaqtMatn(now)})`, { parse_mode: 'HTML' });
  } else {
    if (amal === 's') k.muddat = Math.max(now, k.muddat) + SOAT;
    else { const t = new Date(k.muddat + TOSHKENT); k.muddat = kunSoat(now, 1, t.getUTCHours(), t.getUTCMinutes()); }
    delete k.eslatildi;
    delete k.qongiroqQilindi;
    await tg.editMessageText(k.gid, k.msgId, guruhMatni(k), { parse_mode: 'HTML', reply_markup: OK_TUGMA(k) });
  }
  saqla();
  await tg.answerCallbackQuery(cq.id, { text: amal === 'x' ? '❌ Bekor qilindi' : `⏰ Yangi muddat: ${vaqtMatn(k.muddat)}` });
  const { matn, tugma } = royxatXabari();
  if (cq.message) await tg.editMessageText(cq.message.chat.id, cq.message.message_id, matn, { reply_markup: tugma });
  return true;
}

async function handleCallback(cq) {
  const b = String(cq.data || '').match(/^tp:(x|s|e):(\w+)$/);
  if (b) return boshqarish(cq, b[1], b[2]);
  const d = String(cq.data || '').match(/^tp:ok:(\w+)$/);
  if (!d) return false;
  const k = royxat.find((x) => x.id === d[1]);
  if (!k || k.holat === 'bajarildi') { await tg.answerCallbackQuery(cq.id, { text: 'Bu topshiriq allaqachon yopilgan.' }); return true; }
  const f = cq.from || {};
  const egasi = String(f.id) === CHAT_ID;
  const ozi = (k.kim.id && String(f.id) === String(k.kim.id)) || (k.kim.username && String(f.username || '').toLowerCase() === k.kim.username.toLowerCase());
  if (!egasi && !ozi) { await tg.answerCallbackQuery(cq.id, { text: 'Bu topshiriq sizga emas 🙂', show_alert: true }); return true; }
  const now = Date.now();
  if (ozi) k.kim = { id: f.id, ism: [f.first_name, f.last_name].filter(Boolean).join(' ') || k.kim.ism, username: f.username || k.kim.username };
  k.holat = 'bajarildi';
  k.bajarildi = now;
  saqla();
  await tg.answerCallbackQuery(cq.id, { text: '✅ Rahmat!' });
  await tg.editMessageText(k.gid, k.msgId, `📌 Topshiriq — ${teg(k.kim)}\n${esc(k.matn)}\n✅ Bajarildi: ${vaqtMatn(now)}${egasi && !ozi ? ' (Asadbek aka yopdi)' : ''}`, { parse_mode: 'HTML' });
  if (!egasi) await tg.sendMessage(CHAT_ID, `✅ ${nomi(k.kim)} topshiriqni bajardi (${k.guruh}):\n${k.matn}${now > k.muddat ? `\n(muddatdan ${Math.round((now - k.muddat) / 60e3)} daqiqa kech)` : ''}`);
  return true;
}

const QONGIROQ_KECH = 30 * 60e3;
// akkaunt odamni username orqali ishonchliroq topadi (raqamli id faqat oldin yozishgan bo'lsa ishlaydi)
const kimgaManzil = (kim) => kim.username || kim.id;

async function vaqtTekshir(now = Date.now()) {
  let ozgardi = false;
  for (const k of royxat) {
    if (k.holat !== 'ochiq' || k.muddat > now) continue;
    // 📞 muddatdan 30 daqiqa o'tib ham bajarilmasa — bir marta qo'ng'iroq (kompyuter o'chiq bo'lsa jim o'tadi)
    if (k.eslatildi && !k.qongiroqQilindi && now - k.muddat >= QONGIROQ_KECH) {
      k.qongiroqQilindi = now;
      ozgardi = true;
      qongiroq(kimgaManzil(k.kim), `${k.kim.ism || ''}, assalomu alaykum. Asadbek aka bergan topshiriq muddati o'tdi: ${k.matn}. Bajargan bo'lsangiz, guruhda bajarildi tugmasini bosing.`);
      continue;
    }
    if (k.eslatildi) continue;
    // guruhga yetmasa (internet uzildi...) - eslatildi qo'yilmaydi, keyingi daqiqada qayta urinadi
    const r = await tg.sendMessage(k.gid, `⏰ ${teg(k.kim)}, topshiriq muddati keldi:\n${esc(k.matn)}\nBajargan bo'lsangiz «✅ Bajarildi» ni bosing.`, { parse_mode: 'HTML', reply_to_message_id: k.msgId, allow_sending_without_reply: true })
      .catch((e) => ({ ok: false, description: e.message }));
    if (!(r && r.ok) && (k.urinish = (k.urinish || 0) + 1) < 10) continue; // 10 marta yetmasa - guruhsiz davom
    k.eslatildi = now;
    ozgardi = true;
    await tg.sendMessage(CHAT_ID, `⚠️ ${nomi(k.kim)} hali bajarmadi (${k.guruh}, muddat ${vaqtMatn(k.muddat)}):\n${k.matn}`);
    // 💬 «Claude Asadbek» akkaunti xodimga shaxsiy eslatma (guruhdagi ovozli xabar olib tashlandi — matn yetarli)
    akkauntga('xabar', kimgaManzil(k.kim), `⏰ Topshiriq muddati keldi:\n${k.matn}\n\nBajargan bo'lsangiz, «${k.guruh}» guruhidagi «✅ Bajarildi» tugmasini bosing.`);
  }
  // yopilganlarni tozalaymiz: bekor qilingan - 7 kun, bajarilgan - 30 kun (/bajarganlari uchun)
  const oldin = royxat.length;
  royxat = royxat.filter((k) => k.holat === 'ochiq' || now - (k.bajarildi || k.yaratildi) < (k.holat === 'bajarildi' ? SAQLASH_KUN : 7) * 24 * SOAT);
  if (ozgardi || royxat.length !== oldin) saqla();
}

const ochiqlar = () => royxat.filter((k) => k.holat === 'ochiq');

// 📞 kompyuterdagi akkauntga qo'ng'iroq buyrug'i (kuzatuvchi orqali)
function akkauntga(amal, kimga, matn) {
  if (!kimga) return Promise.resolve({ ok: false });
  return require('./claude-sessiya').kuzatuvchigaBuyruq({ amal, kimga, matn }, 30000).catch(() => ({ ok: false }));
}
const qongiroq = (kimga, matn) => akkauntga('qongiroq', kimga, matn);

async function handleText(chatId, text) {
  if (String(chatId) !== CHAT_ID) return false;
  const qb = String(text).trim().match(/^\/qongiroq(?:@\w+)?(?:\s+([\s\S]+))?$/i);
  if (qb) {
    const matn = (qb[1] || "Bu Claude Asadbekning sinov qo'ng'irog'i.").trim();
    await tg.sendMessage(CHAT_ID, `📞 Akkaunt sizga qo'ng'iroq qiladi va o'qib beradi: «${matn.slice(0, 200)}»`);
    // fonda: kompyuter javobini (30 s gacha) kutib bot boshqa xabarlarni to'xtatib qo'ymasin
    qongiroq(Number(CHAT_ID), matn).then((r) => {
      if (!r || !r.ok) return tg.sendMessage(CHAT_ID, `⚠️ Qo'ng'iroq bo'lmadi: ${(r && r.xato) || 'kompyuter bilan aloqa yo\'q'}`);
      return null;
    }).catch(() => {});
    return true;
  }
  const bj = String(text).trim().match(/^\/bajarganlari(?:@\w+)?(?:\s+@?(\w{4,}))?$/i);
  if (bj) {
    await tg.sendMessage(CHAT_ID, bj[1] ? bajarganlariMatni({ id: null, ism: null, username: bj[1] }) : "📊 Kimning bajargan ishlari? /bajarganlari @username yozing (yoki guruhda xodimning xabariga reply qilib /bajarganlari).");
    return true;
  }
  if (!/^\/(topshiriqlar|vazifalar)(@\w+)?$/i.test(String(text).trim())) return false;
  const { matn, tugma } = royxatXabari();
  await tg.sendMessage(CHAT_ID, matn, { reply_markup: tugma });
  return true;
}

function start() {
  const t = setInterval(() => vaqtTekshir().catch((e) => console.error('topshiriq eslatma:', e.message)), 60e3);
  if (t.unref) t.unref();
}

function _sinov(papka) { FAYL = path.join(papka, 'topshiriqlar.json'); royxat = []; }

module.exports = { bajarganlari, muddatAjrat, handleGroupMessage, handleCallback, vaqtTekshir, handleText, ochiqlar, start, YORDAM, _sinov };
