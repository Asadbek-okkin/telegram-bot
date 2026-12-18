/* Mustaqil, doimiy ishlaydigan Telegram bot: pack-master yoki boshqa biror loyihaga bog'liq
emas. Tugma bosilganda DARROV javob beradi (long-polling, getUpdates). G'oyalar
arxivi shu faylda; mebel-kanal boshqaruvi (post, autoposting, kalit so'z, guruh) - moderator.js. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');
const tg = require('./telegram-api');
const moderator = require('./moderator');
const kompyuter = require('./kompyuter');
const claudeSavol = require('./claude-savol');
const claudeSessiya = require('./claude-sessiya');
const claude = require('./claude-api');
const gemini = require('./gemini-api');
const bazisShifr = require('./bazis-shifr');
const statistika = require('./statistika');
const botlar = require('./botlar');
const agentlar = require('./agentlar');
const serverlar = require('./serverlar');

const CHAT_ID = '313364362';
const OFFSET_FILE = path.join(os.homedir(), '.claude', 'pm-telegram-offset.txt');
const IDEAS_FILE = path.join(__dirname, 'data', 'ideas.json');

// Gemini kaliti bo'lsa o'sha ishlatiladi (bepul), aks holda Claude (agar balans/kalit bo'lsa).
const aiProvider = gemini.API_KEY ? gemini : claude;

const AI_SYSTEM_PROMPT = "Sen Asadbekning shaxsiy AI yordamchisisan - shu Telegram bot orqali suhbatlashasan. "
  + "Foydalanuvchi qaysi tilda yozsa (o'zbek, rus yoki ingliz), o'sha tilda javob ber. "
  + "Aniq, foydali va samimiy javob ber, keraksiz cho'zib o'tirma. "
  + "Bu Telegram matn xabari - Markdown belgilaridan (**, *, #, backtick, ```) foydalanma, faqat oddiy matn yoz.";
const HISTORY_MAX = 20; // oxirgi shuncha xabar (user+assistant) xotirada saqlanadi
let conversation = [];
let awaitingIdea = false;

function getOffset() {
  try {
    const raw = fs.readFileSync(OFFSET_FILE, 'utf8').trim();
    const n = parseInt(raw, 10);
    return isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function setOffset(n) {
  try {
    fs.mkdirSync(path.dirname(OFFSET_FILE), { recursive: true });
    fs.writeFileSync(OFFSET_FILE, String(n));
  } catch (e) {
    console.error('offset write error', e.message);
  }
}

function appendIdea(text) {
  statistika.qayd('goya');
  let list = [];
  try { list = JSON.parse(fs.readFileSync(IDEAS_FILE, 'utf8')); } catch {}
  list.push({ text, at: new Date().toISOString() });
  fs.mkdirSync(path.dirname(IDEAS_FILE), { recursive: true });
  fs.writeFileSync(IDEAS_FILE, JSON.stringify(list, null, 2));
}

function ideasArchiveReport() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(IDEAS_FILE, 'utf8')); } catch {}
  if (!list.length) return "Hali hech qanday g'oya yozilmagan.";
  const MAX_SHOWN = 30;
  const shown = list.length > MAX_SHOWN ? list.slice(-MAX_SHOWN) : list;
  const skippedTxt = list.length > MAX_SHOWN ? ` (oxirgi ${MAX_SHOWN} tasi, jami ${list.length})` : '';
  const lines = shown.map((idea, i) => {
    const date = new Date(idea.at).toLocaleString('uz-UZ');
    const mark = idea.seen ? '✓' : '•';
    return `${mark} ${i + 1}. [${date}] ${idea.text}`;
  });
  return `G'oyalar ombori${skippedTxt} (✓ = Claude Code ko'rib chiqgan):\n` + lines.join('\n');
}

// G'oyalar tugmalari bitta tugma ichida (asosiy klaviatura ixcham bo'lsin).
// Kanal tugmalari (Autoposting, Kalit so'zlar, Guruhlar) yashirildi - kanal hozircha ishlatilmayapti.
const BOSHQA_TUGMA = "💡 G'oyalar";
const ESKI_BOSHQA_TUGMA = "🗂 G'oyalar va kanal"; // eski klaviaturasi qolgan Telegram uchun
const ORQAGA_TUGMA = '⬅️ Orqaga';

function mainKeyboard() {
  return {
    keyboard: [
      [...kompyuter.KEYBOARD_ROWS[0], '🛡 Botlar'],
      [...claudeSessiya.KEYBOARD_ROWS[0], require('./guruh-topshiriq').TUGMA],
      ['📊 Statistika', serverlar.TUGMA, '🔄 Botni yangilash'],
      ['🏛 Majlis', require('./bilim').TUGMA],
      [BOSHQA_TUGMA, require('./yordam').TUGMA],
    ],
    resize_keyboard: true,
    // is_persistent YO'Q: u bo'lsa kompyuterdagi Telegram ⊞ (tugmalarni ochish/yopish) belgisini ko'rsatmaydi.
    // Tugmalar yo'qolmasligini telegram-api.tugmaQosh ta'minlaydi (har oddiy xabar tugmalar bilan ketadi).
  };
}

// «Меню» tugmasidagi buyruqlar: tugmalar yo'qolsa /start ularni qaytaradi
function buyruqlarniOrnat() {
  tg.apiCall('setMyCommands', { commands: [
    { command: 'start', description: '🏠 Tugmalarni qaytarish (asosiy menyu)' },
    { command: 'yordam', description: '❓ Bot nimalar qila oladi' },
    { command: 'xulosa', description: '🌅 Ertalabki xulosa (hozir)' },
    { command: 'tahlil', description: '🧾 Guruh yozishmalari tahlili va xulosasi' },
    { command: 'topshiriqlar', description: '⏰ Xodimlarga berilgan ochiq topshiriqlar' },
    { command: 'qongiroq', description: "📞 Akkaunt sizga qo'ng'iroq qilib matnni o'qiydi" },
    { command: 'limit', description: '📊 Claude limiti' },
    { command: 'miya', description: '🧠 AI yordamchi holati' },
    { command: 'jamoa', description: '🤝 Botlar jamoasi' },
    { command: 'serverlar', description: '🖥 Serverlar: joy, xotira, loyihalar' },
  ] }).catch(() => {});
  // 🎨 profil matnlari (bot sahifasida va «Start» oldidan ko'rinadi)
  tg.apiCall('setMyShortDescription', { short_description: "🤖 Asadbek akaning AI yordamchisi — kompyuter, botlar, guruhlar va topshiriqlar bir joyda." }).catch(() => {});
  tg.apiCall('setMyDescription', { description: "🤖 Claude Asadbek — «Boshqa Connect» mebel ishxonasining AI yordamchisi.\n\n💻 Kompyuter va botlarni boshqaradi\n👥 Guruhlarda yordam beradi\n⏰ Topshiriqlarni eslatadi\n🌅 Har tong xulosa beradi\n📚 Jamoa bilimlarini yig'adi" }).catch(() => {});
}

function boshqaKeyboard() {
  return {
    keyboard: [
      ["💡 G'oya yozaman", "📋 G'oyalar ombori"],
      [ORQAGA_TUGMA],
    ],
    resize_keyboard: true,
  };
}

// Versiya = commitlar soni (v57 kabi), har yangilanishda o'sadi.
const YANGILANDI_FAYL = path.join(__dirname, 'data', 'yangilandi.json');
let joriyOffset = 0; // pollLoop'dagi offset - qayta ishga tushishdan oldin saqlash uchun
let joriyXabarVaqti = 0; // ishlanayotgan Telegram xabarining vaqti (ms)
const BOSHLANGAN_VAQT = Date.now();

function git(buyruq) {
  return execSync(`git ${buyruq}`, { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function versiya() {
  try {
    return {
      raqam: `v${git('rev-list --count HEAD')}`,
      sana: git('log -1 --format=%cd --date=format:"%d.%m.%Y %H:%M"'),
      hash: git('rev-parse HEAD'),
    };
  } catch {
    return { raqam: 'v?', sana: '', hash: '' };
  }
}

function ozgarishlar(oraliq, max = 10) {
  try {
    const qatorlar = git(`log --format=%s ${oraliq}`).split('\n').filter(Boolean);
    const korsat = qatorlar.slice(0, max).map((q) => `• ${q.length > 120 ? q.slice(0, 119) + '…' : q}`);
    if (qatorlar.length > max) korsat.push(`… va yana ${qatorlar.length - max} ta`);
    return korsat.join('\n');
  } catch {
    return '';
  }
}

function botFayli(f) {
  return /^[^/]+\.js$/.test(f) || f === 'package.json' || f === 'package-lock.json';
}

// 🆕 Har soat GitHub tekshiriladi: yangi commit bo'lsa bir marta "Yangi versiya chiqdi — yangilang" + tugma
let eslatilganVersiya = null;
function yangiVersiyaKuzat() {
  const tekshir = async () => {
    try {
      git('fetch --quiet');
      const masofaviy = git('rev-parse @{u}');
      if (masofaviy === versiya().hash || masofaviy === eslatilganVersiya) return;
      // Faqat botning o'zi (ildizdagi .js, package.json) o'zgargan bo'lsa yangilash so'raladi.
      // Kompyuter tomoni (hooks/, kompyuter/, deploy/, hujjatlar) o'zgarsa - jim tortib olinadi, bot qayta ishga tushmaydi.
      const ozgargan = git('diff --name-only HEAD @{u}').split('\n').filter(Boolean);
      if (!ozgargan.some(botFayli)) {
        try { git('pull --ff-only --quiet'); } catch (e) { console.error('jim pull:', (e.message || '').slice(0, 200)); }
        return;
      }
      eslatilganVersiya = masofaviy;
      await tg.sendMessage(CHAT_ID, `🆕 Yangi versiya chiqdi — yangilang!\n\nNimalar o'zgardi:\n${ozgarishlar('HEAD..@{u} -- "*.js" package.json') || '•'}`, {
        reply_markup: { inline_keyboard: [[{ text: '🔄 Yangilash', callback_data: 'yangila:hozir' }]] },
      });
    } catch (e) {
      console.error('yangi versiya tekshiruvi:', (e.message || '').slice(0, 200));
    }
  };
  setTimeout(tekshir, 2 * 60 * 1000);
  setInterval(tekshir, 10 * 60 * 1000); // har 10 daqiqa (git fetch - GitHub API limitiga kirmaydi)
}

async function handleSelfUpdate() {
  const eski = versiya();
  // Bitta xabar o'zi yangilanib boradi (avval 3-4 ta alohida xabar kelardi): tekshirilmoqda → yuklandi → (qayta ishga tushgach) ✅
  const bosh = await tg.sendMessage(CHAT_ID, `🔄 Yangilanish tekshirilmoqda…\n📦 Hozirgi versiya: ${eski.raqam}`, { tugmasiz: true });
  const holatId = bosh && bosh.ok ? bosh.result.message_id : null;
  const yoz = (t) => (holatId ? tg.editMessageText(CHAT_ID, holatId, t) : tg.sendMessage(CHAT_ID, t));
  try {
    git('fetch --quiet');
    const masofaviy = git('rev-parse @{u}');
    if (masofaviy === eski.hash) {
      await yoz(`✅ Bot so'nggi versiyada — yangilash shart emas.\n\n📦 Versiya: ${eski.raqam}\n📅 ${eski.sana}\n\nOxirgi o'zgarish:\n${ozgarishlar('-1')}`);
      return;
    }
    const yangiliklar = ozgarishlar('HEAD..@{u}');
    git('pull --ff-only --quiet');
    const yangi = versiya();
    try {
      fs.mkdirSync(path.dirname(YANGILANDI_FAYL), { recursive: true });
      fs.writeFileSync(YANGILANDI_FAYL, JSON.stringify({ eski: eski.raqam, yangi: yangi.raqam, yangiliklar, holatId }));
    } catch {}
    await yoz(`⬇️ Yangi versiya yuklandi: ${eski.raqam} → ${yangi.raqam}\n\n♻️ Bot qayta ishga tushmoqda…`);
    // shu "Botni yangilash" bosilishini o'qilgan deb belgilaymiz - aks holda qayta ishga tushgach Telegram
    // uni yana yuboradi va bot ikkinchi marta tekshirib "so'nggi versiyada" deb chiqarardi.
    setOffset(joriyOffset);
    process.exit(0); // systemd avtomatik qayta ishga tushiradi
  } catch (e) {
    await tg.sendMessage(CHAT_ID, `❌ Yangilashda xato:\n${(e.stderr || e.message || '').toString().trim().slice(0, 1500)}`);
  }
}

function ishgaTushishXabari() {
  const v = versiya();
  let y = null;
  try {
    y = JSON.parse(fs.readFileSync(YANGILANDI_FAYL, 'utf8'));
    fs.unlinkSync(YANGILANDI_FAYL);
  } catch {}
  if (y) {
    // oraliq «tekshirilmoqda/yuklandi» xabari o'chiriladi — chatda bitta yakuniy xabar qoladi (tugmalar shunga biriktiriladi)
    if (y.holatId) tg.apiCall('deleteMessage', { chat_id: CHAT_ID, message_id: y.holatId }).catch(() => {});
    return `✅ Bot yangilandi va ishga tushdi!\n\n📦 Versiya: ${y.eski} → ${v.raqam}\n📅 ${v.sana}${y.yangiliklar ? `\n\nNimalar o'zgardi:\n${String(y.yangiliklar).slice(0, 3000)}` : ''}`;
  }
  return `🟢 Bot ishga tushdi\n📦 Versiya: ${v.raqam} (${v.sana})`;
}

// 🧠 Shaxsiy yordamchi real holatni biladi: Claude hozir nima qilyapti, limit, kompyuter, botlar.
// Har savolda yangidan yig'iladi (bir necha qator) - "nima qilyapsan?" deganda aniq javob beradi.
function realHolat() {
  const qism = [];
  const qosh = (f) => { try { const t = f(); if (t) qism.push(t); } catch {} };
  qosh(() => claudeSessiya.holatXulosa());
  qosh(() => require('./claude-limit').qisqa());
  qosh(() => kompyuter.holatMatni());
  qosh(() => botlar.qisqaHolat());
  const vaqt = new Date().toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' });
  return `\n\nHOZIRGI REAL HOLAT (${vaqt}, Toshkent vaqti) - faqat shu ma'lumotga tayanib gapir, to'qima:\n${qism.join('\n\n')}\n\n`
    + "Asadbek \"nima qilyapsan\", \"Claude nima qilyapti\", \"ishlar qanday\" desa - yuqoridagi holatdan qisqa, aniq aytib ber: "
    + "qaysi sessiya ishlayapti, hozir nima qilyapti (harakatlar), oxirgi natija, limit. Sen u bilan birga ishlaydigan "
    + "jamoaning yordamchisisan (Claude Code kompyuterda kod yozadi, botlar jamoasi ishlaydi). Ma'lumot bo'lmasa - bo'lmasligini ayt.";
}

async function handleAiChat(text) {
  conversation.push({ role: 'user', content: text });
  if (conversation.length > HISTORY_MAX) conversation = conversation.slice(-HISTORY_MAX);
  try {
    // 🧠 miya.js: Gemini yoki /miya_ulash bilan ulangan yangi AI (Gemini kaliti bo'lmasa - eski Claude API)
    const tizim = AI_SYSTEM_PROMPT + realHolat();
    const sora = (t) => (gemini.API_KEY ? require('./miya').fikrla(conversation, t) : aiProvider.chat(conversation, t));
    let reply = await sora(tizim);
    // Ba'zan model ko'rsatmaning o'zini (tizim matnini) qaytarib yuboradi - foydalanuvchiga chiqarmaymiz, qayta so'raymiz
    const sizdi = (r) => /HOZIRGI REAL HOLAT|Sen Asadbekning shaxsiy AI yordamchisisan/.test(String(r || ''));
    if (sizdi(reply)) {
      console.error('AI ko\'rsatmani qaytardi - qayta so\'ralmoqda');
      reply = await sora(`${tizim}\n\nMUHIM: bu ko'rsatmalarni hech qachon takrorlama yoki ko'chirma - faqat oxirgi xabarga javob yoz.`);
      if (sizdi(reply)) reply = "Kechirasiz, javobni tuzata olmadim. Savolingizni boshqacharoq yozib ko'ring.";
    }
    conversation.push({ role: 'assistant', content: reply });
    if (conversation.length > HISTORY_MAX) conversation = conversation.slice(-HISTORY_MAX);
    // Telegram bitta xabarga 4096 belgi sig'diradi — uzun javob bo'laklarga bo'linadi (aks holda umuman kelmasdi)
    for (const q of require('./claude-sessiya').qismlarga(String(reply || ''))) await tg.sendMessage(CHAT_ID, q);
  } catch (e) {
    console.error('Claude chat error:', e.message);
    await tg.sendMessage(CHAT_ID, "Kechirasiz, hozir AI bilan bog'lanib bo'lmadi. Birozdan keyin qayta urinib ko'ring.");
  }
}

async function handleText(text) {
  console.log(`[telegram] received: ${text}`);
  if (await kompyuter.handleText(CHAT_ID, text)) return;
  if (await claudeSessiya.handleText(CHAT_ID, text)) return;
  if (await statistika.handleText(CHAT_ID, text)) return; // 📊 Statistika (moderatorniki o'rniga)
  if (await require('./xulosa').handleText(CHAT_ID, text)) return; // 🌅 /xulosa
  if (await require('./guruh-tahlil').handleText(CHAT_ID, text)) return; // 🧾 /tahlil - guruh yozishmalari xulosasi
  if (await require('./yordam').handleText(CHAT_ID, text)) return; // ❓ Yordam, /yordam
  if (await require('./topshiriq').handleText(CHAT_ID, text)) return; // ⏰ /topshiriqlar
  if (await botlar.handleText(CHAT_ID, text)) return; // 🛡 Botlar
  if (await serverlar.handleText(CHAT_ID, text)) return; // 🖥 Serverlar (Oracle)
  if (await require('./claude-limit').handleText(CHAT_ID, text)) return; // 📊 /limit - Claude limiti
  if (await agentlar.handleText(CHAT_ID, text)) return; // 🏛 Majlis, /bot_qosh, /jamoa
  if (await require('./miya').handleText(CHAT_ID, text)) return; // 🧠 /miya, /miya_ulash, /miya_gemini
  if (await require('./klaviatura').handleText(CHAT_ID, text)) return; // ⌨️ Sof Özbek klaviatura APK
  if (await require('./klaviatura-xizmat').handleText(CHAT_ID, text)) return; // ⌨️ /klaviatura_hisobot, /lugat_ochir
  if (await require('./guruh-topshiriq').handleText(CHAT_ID, text)) return; // 👋 /tanishtir - guruhlarga o'zini tanishtirish
  if (await require('./bilim').handleText(CHAT_ID, text)) return; // 📚 Bilimlar, /bilim_vaqt
  if (await moderator.handleText(text)) return;
  switch (text) {
    case "💡 G'oya yozaman":
      awaitingIdea = true;
      await tg.sendMessage(CHAT_ID, "Mayli, g'oyangizni yozing - keyingi xabaringiz saqlanadi.");
      return;
    case "📋 G'oyalar ombori":
      await tg.sendMessage(CHAT_ID, ideasArchiveReport());
      return;
    case BOSHQA_TUGMA:
    case ESKI_BOSHQA_TUGMA:
      await tg.sendMessage(CHAT_ID, "💡 G'oyalar — yangi g'oya yozing yoki omborni ko'ring", { reply_markup: boshqaKeyboard() });
      return;
    case ORQAGA_TUGMA:
      await tg.sendMessage(CHAT_ID, 'Asosiy menyu', { reply_markup: mainKeyboard() });
      return;
    case '🔄 Botni yangilash':
      // bot ishga tushishidan oldin bosilgan (qayta yuborilgan) tugma - yangilash allaqachon bo'ldi,
      // ishga tushish xabari versiyani ko'rsatgan; qayta tekshirib chalkashtirmaymiz
      if (joriyXabarVaqti && joriyXabarVaqti < BOSHLANGAN_VAQT) return;
      await handleSelfUpdate();
      return;
    case '/start':
    case '/menu':
      await tg.sendMessage(CHAT_ID, '🏠 Asosiy menyu — tugmalar pastda 👇', { reply_markup: mainKeyboard() });
      return;
  }
  if (awaitingIdea) {
    awaitingIdea = false;
    appendIdea(text);
    await tg.sendMessage(CHAT_ID, `Qabul qilindi va saqlandi: "${text}"`);
    return;
  }
  await handleAiChat(text);
}

// Shaxsiy chatdagi bitta xabar. Natija: 'ok' | 'izohlangan' (o'zi sababini yozdi) | 'tushunmadim'
async function shaxsiyXabar(message) {
  // 🎤 ovozli xabar -> matn; keyin oddiy matn kabi Claude sessiyasiga/savoliga yo'naltiriladi
  const ovoz = message.voice || message.audio || message.video_note;
  if (ovoz && !message.text) {
    try {
      const buf = await tg.faylYukla(ovoz.file_id);
      const matn = await gemini.transkript(buf, ovoz.mime_type || (message.video_note ? 'video/mp4' : 'audio/ogg'));
      if (!matn) {
        await tg.sendMessage(CHAT_ID, '🤷 Tushunmadim — ovozli xabarda gap eshitilmadi.', { reply_to_message_id: message.message_id });
        return 'izohlangan';
      }
      await tg.sendMessage(CHAT_ID, `🎤 Eshitdim: ${matn}`, { reply_to_message_id: message.message_id });
      statistika.qayd('ovoz');
      message.text = matn;
    } catch (e) {
      console.error('ovoz:', e.message);
      await tg.sendMessage(CHAT_ID, `🤷 Tushunmadim — ovozni matnga aylantirib bo'lmadi: ${e.message}`, { reply_to_message_id: message.message_id });
      return 'izohlangan';
    }
  }
  // 🎙 «👥 Guruhlar → gaplashish» mavzu kutyapti - matn Claude sessiyasiga emas, mavzu bo'lib ketsin
  if (message.text && require('./guruh-topshiriq').kutyaptimi() && (await require('./guruh-topshiriq').handleText(CHAT_ID, message.text))) return 'ok';
  if (message.text && (await claudeSessiya.handleMessage(message))) return 'ok';
  // 💡 G'oya / mavzu / autopost soati kutilayotgan bo'lsa — matn o'sha yerga ketadi, «oxirgi Claude sessiyasi»ga emas
  const javobKutilyapti = awaitingIdea || moderator.kutyaptimi() || agentlar.kutyaptimi();
  if (message.text && !javobKutilyapti && (await claudeSavol.handleMessage(message))) return 'ok';
  if (message.text && !javobKutilyapti && (await claudeSessiya.handleFallback(message))) return 'ok';
  // 🖼 skrinshot + izoh -> Claude sessiyasiga (reply / ochiq karta / tanlash); sessiya yo'q bo'lsa - kanal posti
  if ((message.photo || message.document)
    && (await claudeSessiya.handlePhoto(message, (m) => (m.photo ? moderator.handlePhoto(m) : tg.sendMessage(CHAT_ID, 'Kanalga faqat rasm (fayl emas) yuboriladi.'))))) return 'ok';
  if (message.document && (await bazisShifr.handleDocument(CHAT_ID, message))) return 'ok';
  if (message.photo) {
    await moderator.handlePhoto(message);
    return 'ok';
  }
  if (message.text) {
    joriyXabarVaqti = (message.date || 0) * 1000;
    await handleText(message.text);
    return 'ok';
  }
  return 'tushunmadim'; // stiker, noma'lum fayl va h.k.
}

async function pollLoop() {
  if (!tg.TOKEN) {
    console.log('Telegram bot: PM_TELEGRAM_BOT_TOKEN topilmadi - bot ochirilgan.');
    return;
  }
  console.log('Telegram bot: tinglash boshlandi (darrov javob beradi).');
  tg.standartTugmaniOrnat(CHAT_ID, mainKeyboard); // ⌨️ har oddiy xabar bilan tugmalar - kompyuter Telegram'ida yo'qolmasin
  await tg.sendMessage(CHAT_ID, ishgaTushishXabari(), { reply_markup: mainKeyboard() });
  moderator.startAutopostLoop();
  kompyuter.startKuzatuv(CHAT_ID);
  botlar.start(CHAT_ID, claudeSessiya.kuzatuvchigaBuyruq);
  serverlar.start(); // 🖥 har soat serverlar tarixi (tahlil uchun)
  yangiVersiyaKuzat();
  buyruqlarniOrnat();
  require('./claude-limit').start(CHAT_ID, botlar.guruhniOl);
  agentlar.start(CHAT_ID, botlar.guruhniOl, botlar.guruhHolati); // 🏛 kunlik majlis
  require('./klaviatura').start(CHAT_ID); // ⌨️ klaviatura yangi versiyasini obunachilarga yuboradi
  require('./klaviatura-xizmat').start(CHAT_ID); // ⌨️ 4 kunlik reja: yangi so'zlar va fikrlar hisoboti
  require('./bilim').start(CHAT_ID, { yangila: handleSelfUpdate }); // 📚 kunlik o'rganish + hisobot, 🛠 funksiya navbati
  require('./zaxira').start(CHAT_ID); // 🛟 har kecha 03:00 da data/*.json zaxirasi egasiga
  require('./topshiriq').start(); // ⏰ har daqiqa: muddati o'tgan topshiriqlarga eslatma
  require('./xulosa').start(); // 🌅 har kuni 08:00 da ertalabki xulosa (/xulosa - istalgan vaqtda)
  let offset = getOffset();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const resp = await tg.getUpdates(offset);
      if (resp && resp.ok && resp.result) {
        for (const update of resp.result) {
          offset = Math.max(offset, update.update_id + 1);
          joriyOffset = offset;
          if (update.callback_query) {
            const cq = update.callback_query;
            if (await require('./guruh-tahlil').handleCallback(cq)) continue; // 🧾 /tahlil guruh tanlash
            if (await require('./topshiriq').handleCallback(cq)) continue; // ⏰ guruhdagi «✅ Bajarildi» (xodimlar bosadi)
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await require('./guruh-topshiriq').handleCallback(cq))) continue; // 👋 /tanishtir tugmalari
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await require('./bilim').handleCallback(cq))) continue; // 📚 bilim tasdig'i
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await claudeSavol.handleCallback(cq))) continue;
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await claudeSessiya.handleCallback(cq))) continue;
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await statistika.handleCallback(cq))) continue;
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await botlar.handleCallback(cq))) continue;
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await serverlar.handleCallback(cq))) continue;
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await agentlar.handleCallback(cq))) continue;
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await require('./klaviatura').handleCallback(cq))) continue; // ⌨️ noma'lum odamga ruxsat
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && cq.data === 'yangila:hozir') {
              await tg.answerCallbackQuery(cq.id, { text: 'Yangilanmoqda…' });
              await handleSelfUpdate(); // 🆕 "Yangi versiya chiqdi" xabaridagi tugma
              continue;
            }
            if (String(cq.message && cq.message.chat.id) === CHAT_ID && (await kompyuter.handleCallback(cq))) continue;
            await moderator.handleCallback(cq);
            continue;
          }
          const message = update.message;
          if (!message) continue;
          const chatIdStr = String(message.chat.id);
          if (chatIdStr === CHAT_ID) {
            // 👀 = xabar ko'rildi, ishlanmoqda; 👌 = bajarildi; 🤷 = tushunmadi (Telegram reaksiyalarida ✅ yo'q)
            tg.reaksiya(CHAT_ID, message.message_id, '👀');
            let natija;
            try {
              natija = await shaxsiyXabar(message);
            } catch (e) {
              console.error('xabar ishlovi:', e.message);
              natija = 'xato';
            }
            if (natija === 'ok') {
              tg.reaksiya(CHAT_ID, message.message_id, '👌');
            } else {
              tg.reaksiya(CHAT_ID, message.message_id, '🤷');
              if (natija === 'tushunmadim') {
                await tg.sendMessage(CHAT_ID, "🤷 Tushunmadim. Matn, 🎤 ovozli xabar yoki 🖼 rasm yuboring, yoki pastdagi tugmalardan foydalaning.", { reply_to_message_id: message.message_id });
              } else if (natija === 'xato') {
                await tg.sendMessage(CHAT_ID, "🤷 Tushunmadim — ishlashda xato chiqdi. Qayta urinib ko'ring.", { reply_to_message_id: message.message_id });
              }
            }
          } else if (message.chat.type === 'private') {
            await require('./klaviatura').begona(message); // ⌨️ do'stlar /start -> klaviatura APK
          } else if (message.chat.type === 'group' || message.chat.type === 'supergroup') {
            require('./guruh-tahlil').yoz(message); // 🧾 yozishmalarni eslab qoladi (48 soat) - /tahlil uchun
            if (await require('./guruh-tahlil').handleGroupMessage(message)) continue; // 🧾 /tahlil - xulosa egasiga shaxsiy chatda
            if (await require('./klaviatura-xizmat').guruhXabari(message)) continue; // ⌨️ /klaviatura_guruh, /klaviatura_stat
            if (await botlar.handleGroupMessage(message)) continue; // 🛡 botlar taxtasi guruhi
            if (await require('./topshiriq').handleGroupMessage(message)) continue; // ⏰ /topshiriq - xodimga topshiriq va eslatma
            if (await require('./guruh-topshiriq').handleGroupMessage(message)) continue; // 👥 egasining tegi -> «Guruh» Claude sessiyasi, javob shaxsiy chatga
            await moderator.handleGroupMessage(message);
          }
        }
        setOffset(offset);
      }
    } catch (e) {
      console.error('Telegram poll error:', e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

// Ko'chish (2026-10-27): bot RDPWS2019 (Windows) dan Hetzner serverga ko'chdi. Windows nusxasi "Botni yangilash"
// dan keyin shu yerga keladi: ma'lumotini yangi serverga yuboradi va tinglamaydi — bitta tokenni ikki nusxa
// tinglasa, Telegram 409 xato beradi va xabarlar yo'qoladi.
async function windowsdanKochish() {
  const crypto = require('crypto');
  const https = require('https');
  const files = {};
  for (const f of ['moderator.json', 'ideas.json']) {
    try { files[f] = fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'); } catch {}
  }
  try { files.offset = fs.readFileSync(OFFSET_FILE, 'utf8'); } catch {}
  const body = JSON.stringify({ files, kompyuter: os.hostname() });
  const kalit = crypto.createHash('sha256').update('kochish|' + (process.env.PM_TELEGRAM_BOT_TOKEN || '')).digest('hex');
  const yubor = () => new Promise((resolve) => {
    const req = https.request('https://inok.uz/claude-bot-kochish/', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-kalit': kalit, 'content-length': Buffer.byteLength(body) }, timeout: 30000,
    }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => req.destroy());
    req.end(body);
  });
  for (let i = 0; i < 60 && !(await yubor()); i++) await new Promise((r) => setTimeout(r, 30000));
  try { await tg.sendMessage(CHAT_ID, `Bot ${os.hostname()} dan yangi serverga ko'chirildi, bu nusxa to'xtadi.`); } catch {}
  setInterval(() => {}, 1 << 30); // jim turadi: start-bot-loop.ps1 qayta-qayta yoqmasin
}

if (require.main === module) {
  if (process.platform === 'win32' && fs.existsSync(path.join(__dirname, 'KOCHDI'))) windowsdanKochish();
  else pollLoop();
}

module.exports = { pollLoop };
