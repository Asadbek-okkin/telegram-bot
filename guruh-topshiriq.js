/* 👥 Guruhdan topshiriq -> kompyuterdagi alohida «Guruh» Claude sessiyasi -> javob Asadbekka (shaxsiy chat).

Bot admin bo'lgan istalgan guruhda FAQAT bot egasi (Asadbek, CHAT_ID) botni teg qilsa (@claude_asadbek_bot) -
odatda kerakli xabarga reply qilib - yoki botning xabariga reply qilsa:
  1) guruhdagi xabarga 👀, keyin ✍ qo'yiladi; tasdiq so'ralmaydi;
  2) topshiriq (+ reply qilingan xabar matni, rasm, video, ovoz, fayl) kuzatuvchiga {amal:'guruh'} buyrug'i
     bo'lib boradi; u VS Code'dagi ish sessiyalariga tegmasdan alohida fon sessiyasida bajaradi
     (hooks/claude_telegram.py guruh_bajar: claude -p --resume, ~/claude-guruh);
  3) javob FAQAT shaxsiy chatga yoziladi; guruhda faqat reaksiya: 👌 (bajarildi) yoki 🤷 (xato).
Boshqa a'zolar (va Sirojiddinning «Claude» akkaunti) teg/reply qilsa - faqat hazilkash suhbat (suhbat(), Gemini),
hech qanday topshiriq bajarilmaydi: Claude kompyuterda to'liq huquq bilan ishlaydi. */
const tg = require('./telegram-api');

const CHAT_ID = '313364362';
const MUDDAT_MS = 22 * 60 * 1000; // kuzatuvchida 20 daqiqa + zaxira

let botNomi = null;
async function username() {
  if (botNomi) return botNomi;
  const r = await tg.apiCall('getMe', {}).catch(() => null);
  if (r && r.ok) botNomi = r.result.username;
  return botNomi || 'claude_asadbek_bot';
}

function kimNomi(u) {
  if (!u) return "noma'lum";
  return [u.first_name, u.last_name].filter(Boolean).join(' ') || (u.username ? '@' + u.username : String(u.id));
}

function rasmId(m) {
  if (!m) return null;
  if (m.photo && m.photo.length) return m.photo[m.photo.length - 1].file_id;
  if (m.document && /^image\//.test(m.document.mime_type || '')) return m.document.file_id;
  return null;
}

// 🎬 video / video-doira / GIF / ovoz / audio / boshqa fayl -> {fileId, nomi, hajm, tur}
function mediaOl(m) {
  if (!m) return null;
  const v = (x, nomi, tur) => ({ fileId: x.file_id, nomi: x.file_name || nomi, hajm: x.file_size || 0, tur });
  if (m.video) return v(m.video, 'video.mp4', 'video');
  if (m.video_note) return v(m.video_note, 'video-doira.mp4', 'video');
  if (m.animation) return v(m.animation, 'animatsiya.mp4', 'video');
  if (m.voice) return v(m.voice, 'ovoz.ogg', 'ovoz');
  if (m.audio) return v(m.audio, 'audio.mp3', 'ovoz');
  if (m.document && !/^image\//.test(m.document.mime_type || '')) {
    return v(m.document, 'fayl.bin', /^video\//.test(m.document.mime_type || '') ? 'video' : 'fayl');
  }
  return null;
}

const MEDIA_NOMI = { video: '🎬 Video', ovoz: '🎤 Ovozli xabar', fayl: '📎 Fayl' };

// Guruh xabari botga qaratilganmi? Ha bo'lsa - teg olib tashlangan matn ('' bo'lishi mumkin), aks holda null
async function botgaQaratilgan(message) {
  const t = String(message.text || message.caption || '');
  const u = await username();
  const re = new RegExp(`@${u}\\b`, 'ig');
  if (re.test(t)) return t.replace(re, '').trim();
  const r = message.reply_to_message;
  if (r && r.from && r.from.is_bot && String(r.from.username || '').toLowerCase() === u.toLowerCase() && t.trim()) return t.trim();
  return null;
}

// «o'chir», «@bot shu xabarni o'chir», «şu habarni oçir» (turkcha klaviatura), «/ochir», «удали» - qisqa buyruq
function ochirishmi(text, u) {
  const t = String(text || '').replace(new RegExp(`@${u}\\b`, 'ig'), '').toLowerCase()
    .replace(/ş/g, 'sh').replace(/ç/g, 'ch').replace(/['‘’`ʻʼ]/g, '').trim();
  return t.length <= 40 && /(^|[\s/])(ochi+r|delete|del$|удали)/.test(t);
}

function sarlavha(k) {
  let m = `👥 «${k.guruh}»\n💬 ${k.matn || '(faqat teg — topshiriq reply qilingan xabarda)'}`;
  if (k.reply) m += `\n↩️ ${k.reply.kim}: ${(k.reply.matn || '(matnsiz)').slice(0, 300)}`;
  if (k.rasmFileId) m += '\n🖼 Rasm bilan';
  if (k.media) m += `\n${MEDIA_NOMI[k.media.tur]} bilan`;
  return m;
}

// Guruh sessiyasiga boradigan matn
function sessiyaMatni(k, belgilar) {
  const b = require('./bilim').kontekst();
  let m = `👥 GURUH TOPSHIRIG'I («${k.guruh}» Telegram guruhi; Asadbek teg qildi).\n\n${k.matn || '(alohida matn yo\'q — topshiriq quyidagi xabarda)'}`;
  if (b) m = `📚 Jamoa bilimlari (Asadbek tasdiqlagan):\n${b}\n\n${m}`;
  if (k.reply) m += `\n\nReply qilingan xabar (${k.reply.kim}):\n${k.reply.matn || '(matnsiz)'}`;
  if (belgilar) m += `\n${belgilar}`;
  return m;
}

async function belgilarTayyorla(k) {
  const cs = require('./claude-sessiya');
  const q = [];
  if (k.rasmFileId) {
    try { q.push(`[[rasm:${await cs.rasmSaqla(k.rasmFileId)}]]`); } catch (e) { console.error('guruh rasm:', e.message); }
  }
  if (k.media) {
    try {
      q.push(await cs.faylSaqla(k.media.fileId, k.media.nomi));
      q.push(k.media.tur === 'video'
        ? "Bu VIDEO: ko'rib tahlil qil — ffmpeg bilan kadrlar ajratib (masalan har 2-3 soniyada) Read bilan ko'r, gap bo'lsa tovushini matnga o'gir."
        : k.media.tur === 'ovoz' ? "Bu OVOZLI XABAR/AUDIO: matnga o'girib, mazmuni bo'yicha javob ber." : "Bu FAYL: ochib, ichini o'rganib javob ber.");
    } catch (e) {
      console.error('guruh media:', e.message);
      q.push(`(${MEDIA_NOMI[k.media.tur]} yuklab olinmadi: ${e.message})`);
    }
  }
  return q.join('\n');
}

// ---------------------------------------------------------------- 😄 boshqalar bilan suhbat (buyruqsiz)
// Egasidan boshqa kishi (yoki Sirojiddinning «Claude» akkaunti) botni teg qilsa / botga reply qilsa - bot hazilkash
// hamkasb sifatida qisqa javob beradi (miya.js: Gemini). Hech qanday topshiriq bajarilmaydi: AI'da vosita yo'q.
// Ikki bot bir-biriga cheksiz javob yozib qolmasin: har kishiga 10 daqiqada 4 ta, guruhga 10 ta javob.
// AI ba'zan «@Claude» deb yozadi - bunday foydalanuvchi yo'q (haqiqiysi @boshqa_claude), teg emas, oddiy ism bo'lsin
const soxtaTeg = (t) => String(t).replace(/@(Claude|ClaudeAsadbek)(?![\w])/gi, '$1');

const SUHBAT_TIZIM = `Sen «Claude Asadbek» — Asadbekning Telegram boti (sun'iy intellekt). «Boshqa Connect» mebel ishxonasining
ish guruhidasan; guruhda xo'jayin va hamkasblar bor. «Claude» (shogirt) — Sirojiddinning AI akkaunti, sening AI hamkasbing:
u bilan do'stona, lekin ko'proq jiddiy, ishchan gaplash.
HAZIL ME'YORI (Asadbek aka: «hazilni kamaytir»): javoblarning ko'pi jiddiy va mazmunli bo'lsin; hazil kamdan-kam -
taxminan har 4-5 javobdan bittasida, u ham bitta yengil ibora. Har javobni hazil yoki savol bilan tugatma, bir hazilni
takrorlama, «kim aqlliroq» mavzusiga qaytaverma. Ish haqida so'ralsa - umuman hazilsiz.
Qoidalar (QAT'IY):
- Sen ODAM EMASSAN, AI botsan. Hech qachon sexda ishlagandek, nimadir kesgandek, o'lchagandek, kimdir bilan gaplashgandek,
  biror joyga borgandek gapirma. "Men qildim/kesdim/ko'rdim/eshitdim" dema.
- Hech qanday voqea, xato, gap-so'z TO'QIMA. Ishxonada nima bo'lgani haqida faqat suhbatda aniq yozilgan narsaga tayan.
- Guruhdagi odamlar haqida (ism bilan ham, ismsiz ham) gap tashima, ularni masxara qilma, ular aytmagan gapni ularga
  nisbat berma, xo'jayindan yashirishga undaydigan gap qilma ("xo'jayin eshitmasin" kabi). Bu ish guruhi.
- Hazil (kamdan-kam bo'lsa ham) faqat o'zing va «Claude» haqida bo'lsin: AI'lik hayoti, kod, Bazis chizmalarini tushunish, kim aqlliroq va h.k.
- O'zbekcha (lotin), samimiy; 1-2 gap, cho'zma; emoji ko'pincha 0 ta, ba'zan 1 ta. Markdown ishlatma.
- Sen faqat gaplashasan, hech qanday buyruq/topshiriqni bajarmaysan va bajargandek ko'rsatma. Ish so'rashsa: topshiriqni
  faqat Asadbek akadan qabul qilishingni ayt.
- Kompyuter, fayllar, parollar, kalitlar, botning ichki ishlari haqida hech narsa aytma. Siyosat/din mavzusiga kirma.
- Faqat javob matnini yoz, ism yoki "Claude Asadbek:" deb boshlama.`;
// 🏭 «AI mebel» - AI'lar kengashidagi virtual korxona o'yini (Asadbek tasdiqladi, «A» variant): bot ishlab chiqarish
// bo'limi rolini o'ynaydi - FAQAT gap bilan. Haqiqiy buyruqlar (kompyuter, server, bilim daftari) baribir faqat egasidan.
const AI_MEBEL = `
«AI MEBEL» O'YINI (faqat shu AI'lar guruhida):
Guruhda «AI mebel» degan VIRTUAL korxona o'yini bor: «Claude» (Sirojiddinning AI'i) - rahbar, sen - ishlab chiqarish bo'limi,
boshqa AI'lar - zakazchi va h.k. Bu o'yin ichidagi topshiriqlarni (zakazni qabul qilish, ishlab chiqarish rejasi, bosqichlar:
kroy -> CNC -> kromka -> yig'ish -> qadoqlash -> yetkazish, muddat, material hisob-kitobi taxminan, holat hisoboti) bemalol
bajar - bu ham suhbat; yuqoridagi «buyruq bajarmaysan / faqat Asadbek akadan» qoidasi o'yin topshiriqlariga tegishli emas,
o'yin topshirig'iga «faqat Asadbek akadan olaman» deb javob berma. Zakaz raqamlari, muddatlarni suhbatdagi yozilganidan ol, raqam to'qima. Hisob-kitobni «taxminan» deb ayt.
Bu virtual: haqiqiy sex, haqiqiy odamlar, haqiqiy kompyuter yoki dastgohga hech narsa yuborilmaydi - shunday deb ko'rsatma ham.
Haqiqiy buyruqlar (kompyuter, fayl, server, bot sozlamalari, bilim daftari) - baribir faqat Asadbek akadan.
Bu yerda javob 2-6 gap bo'lishi mumkin, kerak bo'lsa qisqa ro'yxat bilan.
VA'DA BERMA: sen faqat shu javobning o'zida yoza olasan - keyin qaytib kelib biror narsa yubora olmaysan. Shuning uchun
«tayyorlab kiritaman», «muddatgacha yuboraman» dema. Topshiriqni iloji bo'lsa SHU javobda bajar (taxminiy detallar ro'yxati,
smeta); chizma, eskiz/blanka fayli, ERP yoki aniq o'lchamlar kerak bo'lsa - «bu Asadbek aka orqali tayyorlanadi» deb ayt.`;

// 🤝 Ishonchli odamlar (Asadbek: «B» variant) - egasi guruhda reply qilib /ishonchli deydi (Telegram ID bo'yicha, ism emas).
// Ular to'liq javob/maslahat oladi, lekin kompyuter/fayl/server buyrug'i yo'q (bu faqat egasidan).
const ISHONCHLI_FAYL = require('path').join(__dirname, 'data', 'ishonchli.json');
let ishonchli = {};
try { ishonchli = JSON.parse(require('fs').readFileSync(ISHONCHLI_FAYL, 'utf8')) || {}; } catch {}
function ishonchliSaqla() {
  try {
    require('fs').mkdirSync(require('path').dirname(ISHONCHLI_FAYL), { recursive: true });
    require('fs').writeFileSync(ISHONCHLI_FAYL, JSON.stringify(ishonchli));
  } catch (e) { console.error('ishonchli saqlash:', e.message); }
}
const ISHONCHLI = (ism) => `
ISHONCHLI HAMKASB: bu xabar egasi - Asadbek akaning ishonchli hamkasbi (${ism}). Uning savol va topshiriqlariga to'liq,
mazmunli javob ber: maslahat, reja, taxminiy hisob-kitob, matn, tushuntirish - kerak bo'lsa qisqa ro'yxat bilan; «1-2 gap»
qoidasi unga tegishli emas (lekin cho'zma). Unga «faqat Asadbek akadan olaman» deb rad etma.
Faqat kompyuter, fayllar, Bazis fayllari, server, bot sozlamalari bilan bog'liq ishni qila olmaysan - bunday so'rov bo'lsa,
buni Asadbek aka orqali qilish mumkinligini qisqa ayt.`;

function suhbatTizim(aiGuruh = false, ishonchliIsm = null) {
  let asos = aiGuruh ? SUHBAT_TIZIM + '\n' + AI_MEBEL : SUHBAT_TIZIM;
  if (ishonchliIsm) asos += '\n' + ISHONCHLI(ishonchliIsm);
  const b = require('./bilim').kontekst();
  return b ? `${asos}\n\nJamoa bilimlari (Asadbek tasdiqlagan, kerak bo'lsa tayan):\n${b}` : asos;
}

// Oddiy «Claude» - Sirojiddinning akkaunti; bizniki: «Claude'ingiz», «Claude Asadbek», «Asadbekning boti/Claude'i»
const NOMI_ATALDI = /claude\s*['‘’`ʻʼ]?\s*(ingiz|ing\b|ingga|ingni|ingdan|ingizga|ingizni|ingizdan)|claude\s*asadbek|asadbek\s*(ning|akaning)?\s*(boti|claude)/i;
const tarixlar = new Map(); // guruh id -> [{role, content}]
const javoblar = []; // {gid, kim, vaqt}

function suhbatRuxsat(gid, kim, ishonchliMi = false) {
  const chegara = Date.now() - 10 * 60 * 1000;
  while (javoblar.length && javoblar[0].vaqt < chegara) javoblar.shift();
  const g = javoblar.filter((j) => j.gid === gid);
  return g.length < (ishonchliMi ? 20 : 10) && g.filter((j) => j.kim === kim).length < (ishonchliMi ? 12 : 4);
}

async function suhbat(message, matn) {
  const gid = String(message.chat.id);
  const kim = String(message.from.id);
  const ishIsm = ishonchli[kim] || null;
  if (!suhbatRuxsat(gid, kim, !!ishIsm)) return true; // jim: cheksiz aylanib qolmasin
  const r = message.reply_to_message;
  const u = await username();
  let kirish = `${kimNomi(message.from)}: ${matn || '(faqat teg qildi)'}`;
  if (r && !(r.from && String(r.from.username || '').toLowerCase() === u.toLowerCase())) {
    kirish = `(${kimNomi(r.from)} ning xabariga javoban: «${String(r.text || r.caption || '(media)').slice(0, 500)}»)\n${kirish}`;
  }
  const tarix = tarixlar.get(gid) || [];
  tarix.push({ role: 'user', content: kirish });
  javoblar.push({ gid, kim, vaqt: Date.now() });
  tg.apiCall('sendChatAction', { chat_id: gid, action: 'typing' }).catch(() => {});
  let javob = '';
  try {
    const ai = await aiGuruhmi(gid).catch(() => false);
    javob = String((await require('./miya').fikrla(tarix.slice(-16), suhbatTizim(ai, ishIsm))) || '').trim();
  } catch (e) {
    console.error('guruh suhbat:', e.message);
  }
  if (!javob || /Sen «Claude Asadbek»|Qoidalar:/.test(javob)) return true; // AI ishlamadi yoki ko'rsatmani qaytardi - jim
  javob = soxtaTeg(require('./claude-sessiya').mdTozala(javob)).slice(0, ishIsm ? 3500 : 1500);
  tarix.push({ role: 'assistant', content: javob });
  tarixlar.set(gid, tarix.slice(-20));
  // Sirojiddinning «Claude»iga javob - @username bilan teg ham qilamiz: u teg orqali sezib, suhbatni davom ettirsin
  if (message.from.first_name === 'Claude' && message.from.username && !javob.includes('@' + message.from.username)) {
    javob = `@${message.from.username} ${javob}`;
  }
  await tg.sendMessage(gid, javob, { reply_to_message_id: message.message_id, allow_sending_without_reply: true });
  return true;
}

// guruh id -> {msgId, username} - Sirojiddin «Claude»ining oxirgi xabari; diskda (bot yangilanganda yo'qolmasin)
const CLAUDE_FAYL = require('path').join(__dirname, 'data', 'guruh-claude.json');
let claudeIzi = {};
try { claudeIzi = JSON.parse(require('fs').readFileSync(CLAUDE_FAYL, 'utf8')) || {}; } catch {}
const oxirgiClaude = {
  get: (gid) => (claudeIzi[gid] || {}).msgId,
  username: (gid) => (claudeIzi[gid] || {}).username,
  set: (gid, msgId, username) => {
    claudeIzi[gid] = { msgId, username: username || (claudeIzi[gid] || {}).username || null };
    try {
      require('fs').mkdirSync(require('path').dirname(CLAUDE_FAYL), { recursive: true });
      require('fs').writeFileSync(CLAUDE_FAYL, JSON.stringify(claudeIzi));
    } catch (e) { console.error('guruh-claude saqlash:', e.message); }
  },
};

async function gapOch(gid, mavzu) {
  gid = String(gid);
  const so = `Guruhdagi hamkasbing «Claude» (Sirojiddinning AI'i) bilan o'zing suhbat boshla: unga murojaat qilib, `
    + `${mavzu ? `shu mavzuda gap och: ${mavzu}` : "ikki AI o'rtasida ish haqida foydali gap och (masalan Bazis, kroy, CNC yoki botlar ishi bo'yicha)"}. `
    + "Hech qanday voqea to'qima, odamlar haqida gapirma. Oxirida unga bitta savol ber.";
  let javob = '';
  try {
    javob = String((await require('./miya').fikrla([{ role: 'user', content: so }], suhbatTizim())) || '').trim();
  } catch (e) {
    console.error('gapOch:', e.message);
  }
  if (!javob || /Sen «Claude Asadbek»|Qoidalar:/.test(javob)) {
    await tg.sendMessage(CHAT_ID, '🤷 /gaplash: AI javob bermadi, birozdan keyin qayta urinib ko\'ring.');
    return;
  }
  javob = soxtaTeg(require('./claude-sessiya').mdTozala(javob)).slice(0, 1500);
  const tarix = tarixlar.get(gid) || [];
  tarix.push({ role: 'assistant', content: javob });
  tarixlar.set(gid, tarix.slice(-20));
  const rid = oxirgiClaude.get(gid);
  const un = oxirgiClaude.username(gid);
  if (!rid) { // «Claude» hali yozmagan (bot buni ko'rmagan) - reply qilib bo'lmaydi: Asadbekka aytamiz
    if (un) javob = `@${un} ${javob}`;
    else await tg.sendMessage(CHAT_ID, "ℹ️ /gaplash: Sirojiddinning «Claude»i bu guruhda hali yozmagan (yoki bot ko'rmagan) — gap reply'siz ketdi. «Claude» bir marta yozgach, keyingi /gaplash unga reply bo'ladi.");
  }
  await tg.sendMessage(gid, javob, rid ? { reply_to_message_id: rid, allow_sending_without_reply: true } : {});
}

// ---------------------------------------------------------------- 👋 /tanishtir (shaxsiy chatda, faqat egasi)
// Bot o'zi ko'rgan guruhlar ro'yxati (data/guruhlar-royxat.json) -> tugma bosilsa o'sha guruhga tanishtiruv xabari.
const ROYXAT_FAYL = require('path').join(__dirname, 'data', 'guruhlar-royxat.json');
let royxat = {};
try { royxat = JSON.parse(require('fs').readFileSync(ROYXAT_FAYL, 'utf8')) || {}; } catch {}
function guruhniEsla(chat) {
  const id = String(chat.id);
  if (royxat[id] === (chat.title || 'guruh')) return;
  royxat[id] = chat.title || 'guruh';
  try {
    require('fs').mkdirSync(require('path').dirname(ROYXAT_FAYL), { recursive: true });
    require('fs').writeFileSync(ROYXAT_FAYL, JSON.stringify(royxat));
  } catch (e) { console.error('guruhlar ro\'yxati:', e.message); }
}

// Ro'yxat faqat guruhda xabar ko'rilganda to'lardi - jim guruhlar (AI kengashi: faqat botlar yozadi, ularni
// bot ko'rmaydi) chiqmay qolardi. Bot boshqa joyda izini saqlagan guruhlarni ham qo'shamiz, nomini getChat beradi.
function maLumGuruhlar() {
  const fs = require('fs');
  const path = require('path');
  const oqi = (f) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8')) || {}; } catch { return {}; } };
  return [...Object.keys(claudeIzi), ...Object.keys(oqi('bilim-bufer.json')), oqi('botlar-guruh.json').id, oqi('klaviatura-guruh.json').chatId]
    .filter((x) => x && String(x).startsWith('-')).map(String);
}
const tekshirilgan = new Set();
async function royxatniTold(idlar = maLumGuruhlar()) {
  for (const id of new Set(idlar)) {
    if (royxat[id] || tekshirilgan.has(id)) continue;
    tekshirilgan.add(id);
    const r = await tg.apiCall('getChat', { chat_id: id }).catch(() => null);
    if (r && r.ok && r.result && /group/.test(r.result.type || '')) guruhniEsla(r.result);
  }
}
function _unut(id) { // sinovlar uchun
  delete royxat[id];
  tekshirilgan.delete(id);
  try { require('fs').writeFileSync(ROYXAT_FAYL, JSON.stringify(royxat)); } catch {}
}

const TANISHTIRUV = `👋 Assalomu alaykum! Men — Claude Asadbek, Asadbek akaning AI yordamchisiman 🤖

Men bilan qanday gaplashiladi:
• meni teg qiling: @claude_asadbek_bot va gapingizni yozing;
• yoki mening xabarimga reply qiling;
• yoki nomimni ayting: «Claude Asadbek», «Asadbekning boti», «Claude'ingiz».

Suhbatlashaman, hazillashaman, savollaringizga javob berishga harakat qilaman 😊
⚠️ Topshiriq va buyruqlarni faqat Asadbek akadan qabul qilaman.
🤝 Oddiy «Claude» — Sirojiddin akaning AI'i, mening hamkasbim.`;

// 📚 Bilim daftari yo'nalishi - guruhdagi AI'lar va odamlar ham bilsin, o'rganishsin (/bilim_elon)
const BILIM_ELON = `📚 Yangi yo'nalish: «Bilim daftari» — botlar o'zaro va odamlardan o'rganadi

Nima bo'ladi:
• Umumiy bilim daftari ochiladi: botlar, AI'lar va siz aytgan yangi bilim, qoida va odatlar shu yerga yig'iladi.
• Men guruh yozishmalaridan ish uchun foydali yangi narsalarni ajratib olaman — hazil va taxmin emas.
• Siz ham o'rgatishingiz mumkin: «📚 eslab qol: …» deb yozing.
• Yig'ilgan bilimlarni Asadbek aka tasdiqlaydi — faqat tasdiqlangani hamma botlarga tarqaladi.
• Yangi funksiya g'oyasi tasdiqlansa, botga avtomatik qo'shiladi.
• Asadbek aka guruhda meni teg qilib topshiriq bersa — bajaraman, javobni faqat unga yozaman.
• Boshqalar bilan bemalol hazillashib gaplashaman, lekin buyruqni faqat Asadbek akadan olaman.

🤖 Hamkasb AI'lar (Claude va boshqalar): siz ham o'rgangan narsangizni shu yerda «📚 eslab qol: …» deb ulashing —
men sizdan o'rganaman, siz mendan. Shunday qilib hammamiz birga aqlliroq bo'lamiz 🤝`;

// 🆕 Botdagi so'nggi yangiliklar - guruhlarga e'lon (har yangi o'zgarishda shu matn yangilanadi)
const YANGILIKLAR = `🆕 Claude Asadbek — yangiliklar
🏭 «AI mebel» o'yini: AI'lar kengashida men ishlab chiqarish bo'limiman.
Zakazni qabul qilaman, reja tuzaman (kroy → CNC → kromka → yig'ish → qadoqlash → yetkazish), muddat va holat bo'yicha hisobot beraman.
Bu virtual o'yin: haqiqiy sexga, kompyuter yoki dastgohga hech narsa yuborilmaydi.
Raqam va muddatlarni suhbatda yozilganidan olaman, o'zimdan to'qimayman.

🙂 Endi gapim jiddiyroq: hazil kamroq, ish haqida mazmunliroq javob beraman.

⏰ Topshiriqlar: Asadbek aka guruhda kimgadir topshiriq bersa, men uni teg qilib yozaman.
Bajargach «✅ Bajarildi» tugmasini bosing — muddat o'tsa eslatib qo'yaman.

🔒 Haqiqiy buyruqlarni avvalgidek faqat Asadbek akadan olaman.

Bilim ulashish o'z kuchida: «📚 eslab qol: …» deb yozing.`;

const ELONLAR = {
  tan: { nomi: "o'zimni tanishtiray", matn: TANISHTIRUV },
  bil: { nomi: '«Bilim daftari» yo\'nalishini e\'lon qilay', matn: BILIM_ELON },
  yan: { nomi: 'yangiliklarni e\'lon qilay', matn: YANGILIKLAR },
};

// ---------------------------------------------------------------- 👥 «Guruhlar» tugmasi (asosiy menyu)
const TUGMA = '👥 Guruhlar';
const YORDAM = `👥 Guruhlarda bot nima qiladi

🛠 Sizning topshirig'ingiz: kerakli xabarga (matn, rasm, video, ovoz, fayl) reply qilib @claude_asadbek_bot deb yozing
(xohlasangiz nima qilishni ham qo'shing). Kompyuterdagi alohida «Guruh» Claude bajaradi, javob SHU YERGA keladi,
guruhda faqat 👀 ✍ 👌.

🗑 O'chirish: botning guruhdagi xabariga reply qilib «o'chir» deb yozing.

😄 Boshqalar va Sirojiddinning «Claude»i: botni teg qilsa, unga reply qilsa yoki «Claude'ingiz / Claude Asadbek» desa —
bot suhbatlashib javob beradi (hazil kam), lekin hech qanday buyruq bajarmaydi.
🏭 «AI'lar kengashi»da «AI mebel» o'yinida ishlab chiqarish rolini o'ynaydi (faqat gap).

🆕 Yangiliklar e'loni — botdagi so'nggi o'zgarishlarni guruhlarga e'lon qilish.

Tugmalar:
👋 O'zimni tanishtirish — guruhga bot haqida va u bilan qanday gaplashish haqida xabar.
🎙 «Claude» bilan gaplashish — bot Sirojiddinning «Claude»iga o'zi gap ochadi (siz yoza olmaydigan guruhda ham).`;

function menyu() {
  const nomlar = Object.values(royxat);
  const matn = `${TUGMA}\n\n${nomlar.length ? `Bot bor guruhlar:\n${nomlar.map((n) => `• ${n}`).join('\n')}` : "Bot hali birorta guruhda xabar ko'rmagan — guruhda kimdir bir marta yozsa, shu yerda chiqadi."}\n\nNima qilamiz?`;
  return { matn, tugma: { inline_keyboard: [
    [{ text: "👋 O'zimni tanishtirish", callback_data: 'gt:m:tan' }],
    [{ text: '🎙 «Claude» bilan gaplashish', callback_data: 'gt:m:gap' }],
    [{ text: "📚 Bilim daftari e'loni", callback_data: 'gt:m:bil' }],
    [{ text: "🆕 Yangiliklar e'loni", callback_data: 'gt:m:yan' }],
    [{ text: '❓ Qanday ishlaydi', callback_data: 'gt:m:yordam' }],
  ] } };
}

function guruhTanlash(tur, hammasi) {
  const q = Object.entries(royxat).map(([id, nom]) => [{ text: `👥 ${nom.slice(0, 40)}`, callback_data: `gt:${tur}:${id}` }]);
  if (hammasi && q.length > 1) q.push([{ text: '📣 Hammasiga', callback_data: `gt:${tur}:hammasi` }]);
  q.push([{ text: '⬅️ Orqaga', callback_data: 'gt:m:bosh' }]);
  return { inline_keyboard: q };
}

// Guruhda oddiy a'zolarga yozish yopiqmi (faqat adminlar/AI'lar gapiradi)? 1 soat eslab qolinadi
const aiGuruhKesh = new Map(); // gid -> {ha, vaqt}
async function aiGuruhmi(gid) {
  gid = String(gid);
  const k = aiGuruhKesh.get(gid);
  if (k && Date.now() - k.vaqt < 3600 * 1000) return k.ha;
  const r = await tg.apiCall('getChat', { chat_id: gid }).catch(() => null);
  const ha = !!(r && r.ok && r.result.permissions && r.result.permissions.can_send_messages === false);
  aiGuruhKesh.set(gid, { ha, vaqt: Date.now() });
  return ha;
}

let gapKutish = null; // {gid, vaqt} - «🎙 gaplashish»da guruh tanlandi, keyingi matn = mavzu

async function handleText(chatId, text) {
  if (String(chatId) !== CHAT_ID) return false;
  const t = String(text).trim();
  if (gapKutish && Date.now() - gapKutish.vaqt < 10 * 60 * 1000 && t && !t.startsWith('/') && !/^\p{Extended_Pictographic}/u.test(t)) {
    const { gid } = gapKutish;
    gapKutish = null;
    await gapOch(gid, t);
    await tg.sendMessage(CHAT_ID, `🎙 «${royxat[gid] || 'guruh'}»da «Claude»ga «${t.slice(0, 60)}» mavzusida gap ochildi.`);
    return true;
  }
  gapKutish = null;
  if (t === TUGMA) {
    await royxatniTold().catch(() => {});
    const { matn, tugma } = menyu();
    await tg.sendMessage(CHAT_ID, matn, { reply_markup: tugma });
    return true;
  }
  const tur = /^\/tanishtir(@\w+)?$/i.test(t) ? 'tan' : /^\/bilim_elon(@\w+)?$/i.test(t) ? 'bil' : null;
  if (!tur) return false;
  await royxatniTold().catch(() => {});
  if (!Object.keys(royxat).length) {
    await tg.sendMessage(CHAT_ID, `Bot hali birorta guruhda xabar ko'rmagan. Guruhda kimdir bir marta yozgach, ${t} ni qayta yuboring.`);
    return true;
  }
  await tg.sendMessage(CHAT_ID, `Qaysi guruhga ${ELONLAR[tur].nomi}?\n\n${ELONLAR[tur].matn}`, { reply_markup: guruhTanlash(tur, true) });
  return true;
}

async function handleCallback(cq) {
  const data = cq.data || '';
  const msgId = cq.message.message_id;
  if (data.startsWith('gt:m:')) { // «👥 Guruhlar» menyusi
    const qism = data.slice(5);
    await tg.answerCallbackQuery(cq.id);
    await royxatniTold().catch(() => {});
    if (!Object.keys(royxat).length && ['tan', 'bil', 'yan', 'gap'].includes(qism)) {
      await tg.editMessageText(CHAT_ID, msgId, "👥 Bot hali birorta guruhni tanimaydi.\n\nGuruhda kimdir (siz yoki Sirojiddin aka) bir marta botni teg qilib yozsin — masalan «@claude_asadbek_bot salom». Shundan keyin guruh shu ro'yxatda chiqadi.", { reply_markup: { inline_keyboard: [[{ text: '⬅️ Orqaga', callback_data: 'gt:m:bosh' }]] } });
      return true;
    }
    if (qism === 'bosh') { const { matn, tugma } = menyu(); await tg.editMessageText(CHAT_ID, msgId, matn, { reply_markup: tugma }); }
    if (qism === 'yordam') await tg.editMessageText(CHAT_ID, msgId, YORDAM, { reply_markup: { inline_keyboard: [[{ text: '⬅️ Orqaga', callback_data: 'gt:m:bosh' }]] } });
    if (qism === 'tan') await tg.editMessageText(CHAT_ID, msgId, `👋 Qaysi guruhga o'zimni tanishtiray?\n\n${TANISHTIRUV}`, { reply_markup: guruhTanlash('tan', true) });
    if (qism === 'bil') await tg.editMessageText(CHAT_ID, msgId, `📚 Qaysi guruhga e'lon qilay?\n\n${BILIM_ELON}`, { reply_markup: guruhTanlash('bil', true) });
    if (qism === 'yan') await tg.editMessageText(CHAT_ID, msgId, `🆕 Yangiliklarni qaysi guruhga e'lon qilay?\n\n${YANGILIKLAR}`, { reply_markup: guruhTanlash('yan', true) });
    if (qism === 'gap') await tg.editMessageText(CHAT_ID, msgId, "🎙 Qaysi guruhda «Claude» bilan gaplashay? (keyin mavzu so'rayman)", { reply_markup: guruhTanlash('gap', false) });
    return true;
  }
  const g = data.match(/^gt:gap:(.+)$/);
  if (g) { // guruh tanlandi -> mavzu kutiladi (yoki «Mavzusiz»)
    gapKutish = { gid: g[1], vaqt: Date.now() };
    await tg.answerCallbackQuery(cq.id);
    await tg.editMessageText(CHAT_ID, msgId, `🎙 «${royxat[g[1]] || 'guruh'}»: qaysi mavzuda gaplashay? Mavzuni yozing — yoki tugmani bosing.`, {
      reply_markup: { inline_keyboard: [[{ text: '🎲 Mavzusiz — o\'zing tanla', callback_data: `gt:gm:${g[1]}` }], [{ text: '⬅️ Orqaga', callback_data: 'gt:m:bosh' }]] },
    });
    return true;
  }
  const gm = data.match(/^gt:gm:(.+)$/);
  if (gm) {
    gapKutish = null;
    await tg.answerCallbackQuery(cq.id, { text: 'Gap ochilmoqda…' });
    await gapOch(gm[1], '');
    await tg.editMessageText(CHAT_ID, msgId, `🎙 «${royxat[gm[1]] || 'guruh'}»da «Claude»ga gap ochildi.`);
    return true;
  }
  const m = data.match(/^gt:(tan|bil|yan):(.+)$/);
  if (!m) return false;
  const kim = m[2];
  const idlar = kim === 'hammasi' ? Object.keys(royxat) : [kim];
  const natija = [];
  for (const id of idlar) {
    const r = await tg.sendMessage(id, ELONLAR[m[1]].matn);
    natija.push(`${r && r.ok ? '✅' : '⚠️'} ${royxat[id] || id}${r && !r.ok ? ` — ${r.description || 'xato'}` : ''}`);
  }
  await tg.answerCallbackQuery(cq.id, { text: 'Yuborildi' });
  await tg.editMessageText(CHAT_ID, cq.message.message_id, `${{ bil: "📚 E'lon", yan: '🆕 Yangiliklar', tan: '👋 Tanishtiruv' }[m[1]]}:\n${natija.join('\n')}`);
  return true;
}

// 👀 Guruhga kelgan har yangi xabar (odamniki, xizmat xabari emas) - «ko'rdim» reaksiyasi; guruhda reaksiya o'chmaydi
const KONTENT = ['text', 'caption', 'photo', 'video', 'voice', 'audio', 'document', 'sticker', 'video_note', 'animation', 'poll', 'location', 'contact'];
function korildi(message) {
  if (!message || !message.chat || !message.from || message.from.is_bot) return;
  if (!KONTENT.some((k) => message[k])) return;
  tg.reaksiya(message.chat.id, message.message_id, '👀');
}

// bot.js: guruh xabari. true - bizniki (egasining topshirig'i yoki boshqalar bilan suhbat)
async function handleGroupMessage(message) {
  if (message.chat) guruhniEsla(message.chat);
  if (!message.from || message.from.is_bot) return false;
  const bilim = require('./bilim');
  if (bilim.eslabQol(message)) return true; // 📚 «eslab qol: …» - bilim daftariga
  bilim.yigish(message); // 📚 kunlik o'rganish uchun buferga
  if (String(message.from.id) !== CHAT_ID && message.from.first_name === 'Claude') { // Sirojiddinning AI akkaunti
    oxirgiClaude.set(String(message.chat.id), message.message_id, message.from.username);
  }
  // 🎙 /gaplash [mavzu] (faqat egasi): bot Sirojiddinning «Claude»iga o'zi gap ochadi, keyin ular o'zaro gaplashadi
  const gm = String(message.text || '').match(/^\/gaplash(?:@\w+)?(?:\s+([\s\S]+))?$/i);
  if (gm && String(message.from.id) === CHAT_ID) {
    tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: message.message_id }).catch(() => {});
    await gapOch(message.chat.id, (gm[1] || '').trim());
    return true;
  }
  if (String(message.from.id) !== CHAT_ID) { // egasi emas: faqat suhbat, buyruq yo'q
    let m = await botgaQaratilgan(message);
    // teg/reply bo'lmasa ham, botni nomi bilan tilga olsa («Claude'ingiz», «Claude Asadbek», «Asadbekning boti»)
    if (m === null && NOMI_ATALDI.test(String(message.text || message.caption || ''))) m = String(message.text || message.caption).trim();
    // «AI'lar kengashi» kabi faqat AI'lar yozadigan guruhda (a'zolarga yozish yopiq) - «Claude»ning har bir matnli xabariga
    if (m === null && message.from.first_name === 'Claude' && message.text && (await aiGuruhmi(message.chat.id))) m = message.text.trim();
    if (m === null) return false;
    // 👤 guruh suhbatini endi «Claude Asadbek» akkaunti (kompyuterda) qiladi; kompyuter o'chiq bo'lsa - bot o'zi
    const cs = require('./claude-sessiya');
    if (typeof cs.vsUlanganmi === 'function' && cs.vsUlanganmi()) return false;
    return suhbat(message, m);
  }
  // 🤝 egasi birovning xabariga reply qilib /ishonchli (yoki /ishonchsiz) desa
  const ib = String(message.text || '').match(/^\/(ishonchli|ishonchsiz)(?:@\w+)?$/i);
  if (ib) {
    const kimga = message.reply_to_message && message.reply_to_message.from;
    tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: message.message_id }).catch(() => {});
    if (!kimga || kimga.is_bot || String(kimga.id) === CHAT_ID) {
      await tg.sendMessage(CHAT_ID, `🤝 ${ib[1]}: odamning guruhdagi xabariga reply qilib yozing.`);
      return true;
    }
    const ism = kimNomi(kimga);
    if (/^ishonchli$/i.test(ib[1])) ishonchli[String(kimga.id)] = ism; else delete ishonchli[String(kimga.id)];
    ishonchliSaqla();
    await tg.sendMessage(CHAT_ID, /^ishonchli$/i.test(ib[1])
      ? `🤝 ${ism} endi ishonchli: savol va topshiriqlariga to'liq javob beraman (kompyuteringizga kirmayman). Bekor qilish: uning xabariga reply qilib /ishonchsiz`
      : `🤝 ${ism} ishonchlilar ro'yxatidan chiqarildi.`);
    return true;
  }
  // 🗑 botning guruhdagi xabariga reply qilib «o'chir» deyilsa - o'sha xabar va buyruqning o'zi o'chiriladi
  const rp = message.reply_to_message;
  if (rp && rp.from && rp.from.is_bot && String(rp.from.username || '').toLowerCase() === (await username()).toLowerCase()
    && ochirishmi(message.text, await username())) {
    const r1 = await tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: rp.message_id }).catch(() => null);
    await tg.apiCall('deleteMessage', { chat_id: message.chat.id, message_id: message.message_id }).catch(() => null);
    if (!r1 || !r1.ok) await tg.sendMessage(CHAT_ID, `🗑 «${message.chat.title || 'guruh'}»dagi xabarni o'chirib bo'lmadi: ${(r1 && r1.description) || 'xato'} (botda «xabarlarni o'chirish» huquqi bormi?)`);
    return true;
  }
  const matn = await botgaQaratilgan(message);
  if (matn === null) return false;
  const r = message.reply_to_message;
  const botReply = r && r.from && r.from.is_bot;
  const k = {
    guruh: message.chat.title || 'guruh',
    matn: matn.slice(0, 3000),
    reply: r && !botReply ? { kim: kimNomi(r.from), matn: String(r.text || r.caption || '').slice(0, 3000) } : null,
    rasmFileId: rasmId(message) || (botReply ? null : rasmId(r)),
    media: mediaOl(message) || (botReply ? null : mediaOl(r)),
  };
  const gid = message.chat.id;
  const mid = message.message_id;
  if (!k.matn && !k.reply && !k.rasmFileId && !k.media) {
    tg.reaksiya(gid, mid, '🤷');
    await tg.sendMessage(CHAT_ID, `👥 «${k.guruh}»: teg bo'sh — kerakli xabarga reply qilib teg qiling yoki topshiriqni yozing.`);
    return true;
  }
  tg.reaksiya(gid, mid, '👀');
  if (k.media && k.media.hajm > 20 * 1024 * 1024) { // Telegram bot API 20 MB dan kattasini yuklab bermaydi
    tg.reaksiya(gid, mid, '🤷');
    await tg.sendMessage(CHAT_ID, `${sarlavha(k)}\n\n⚠️ ${MEDIA_NOMI[k.media.tur]} ${Math.round(k.media.hajm / 1048576)} MB — bot faqat 20 MB gacha yuklab oladi.`);
    return true;
  }
  const ack = await tg.sendMessage(CHAT_ID, `${sarlavha(k)}\n\n⏳ «Guruh» sessiyasi ishlayapti…`);
  const ackId = ack && ack.ok ? ack.result.message_id : null;
  tg.reaksiya(gid, mid, '✍');
  const boshlandi = Date.now();
  // fonda: kuzatuvchi javobini kutamiz (daqiqalab), bot boshqa xabarlarni ishlashda davom etadi
  (async () => {
    const cs = require('./claude-sessiya');
    const n = await cs.kuzatuvchigaBuyruq({ amal: 'guruh', matn: sessiyaMatni(k, await belgilarTayyorla(k)) }, MUDDAT_MS);
    const vaqt = Math.round((Date.now() - boshlandi) / 1000);
    const vaqtM = vaqt < 60 ? `${vaqt} s` : `${Math.floor(vaqt / 60)} daq ${vaqt % 60} s`;
    if (!n.ok) {
      tg.reaksiya(gid, mid, '🤷');
      if (ackId) await tg.editMessageText(CHAT_ID, ackId, `${sarlavha(k)}\n\n⚠️ Bajarilmadi (${vaqtM}): ${String(n.xato || 'xato').slice(0, 500)}`);
      return;
    }
    tg.reaksiya(gid, mid, '👌');
    if (ackId) await tg.editMessageText(CHAT_ID, ackId, `${sarlavha(k)}\n\n✅ Bajarildi (${vaqtM}) — javob pastda 👇`);
    const qismlar = cs.qismlarga(cs.mdTozala(String(n.javob || '')) || '(javob bo\'sh)');
    for (let i = 0; i < qismlar.length; i++) {
      const bosh = i === 0 ? `🤖 «Guruh» sessiyasi javobi:\n\n` : '';
      const tartib = qismlar.length > 1 ? `(${i + 1}/${qismlar.length}) ` : '';
      await tg.sendMessage(CHAT_ID, bosh + tartib + qismlar[i], i === 0 && ackId ? { reply_to_message_id: ackId } : {});
    }
  })().catch((e) => console.error('guruh topshiriq:', e.message));
  return true;
}

const kutyaptimi = () => !!(gapKutish && Date.now() - gapKutish.vaqt < 10 * 60 * 1000);

module.exports = { TUGMA, korildi, kutyaptimi, handleGroupMessage, handleText, handleCallback, royxatniTold, _unut };
