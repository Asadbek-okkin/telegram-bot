/* Telegram Bot API ustidan yupqa qatlam - faqat HTTP chaqiruvlar, biznes-mantiq yo'q.
bot.js (holat/g'oyalar) va moderator.js (mebel kanal boshqaruvi) shu modulni baham ko'radi. */
const https = require('https');

const TOKEN = process.env.PM_TELEGRAM_BOT_TOKEN;

function apiCall(method, params) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(params);
    const req = https.request(
      {
        hostname: 'api.telegram.org',
        path: `/bot${TOKEN}/${method}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
        });
      }
    );
    req.on('error', reject);
    // aloqa yarim uzilib qolsa (javob kelmasa) bot abadiy kutib qolmasin
    req.setTimeout(60000, () => req.destroy(new Error(`Telegram ${method}: 60 s javob yo'q`)));
    req.write(data);
    req.end();
  });
}

// ⌨️ Kompyuterdagi Telegram pastki tugmalarni faqat ular kelgan xabardan topadi: undan keyin ko'p xabar kelsa
// (Claude javoblari, eslatmalar) tugmalar yo'qolib qoladi. Shuning uchun egasiga ketadigan, o'z tugmasi
// bo'lmagan har bir oddiy xabarga asosiy tugmalar qo'shib yuboriladi (telefonda farqi sezilmaydi).
let standartChat = null;
let standartTugma = null;
function standartTugmaniOrnat(chatId, fn) {
  standartChat = String(chatId);
  standartTugma = fn;
}
// DIQQAT: pastki tugmali xabarni keyin editMessageText bilan o'zgartirib bo'lmaydi (Telegram rad etadi).
// Keyin tahrirlanadigan xabarlar (⏳ jarayon, «tekshirilmoqda…») { tugmasiz: true } bilan yuborilsin.
function tugmaQosh(chatId, extra) {
  if (extra && extra.tugmasiz) {
    const { tugmasiz, ...qolgan } = extra;
    return qolgan;
  }
  if (!standartTugma || String(chatId) !== standartChat || (extra && extra.reply_markup)) return extra;
  return { ...(extra || {}), reply_markup: standartTugma() };
}

function sendMessage(chatId, text, extra) {
  return apiCall('sendMessage', { chat_id: chatId, text, ...tugmaQosh(chatId, extra) }).catch((e) => console.error('Telegram sendMessage error:', e.message));
}

function sendPhoto(chatId, photo, extra) {
  return apiCall('sendPhoto', { chat_id: chatId, photo, ...extra }).catch((e) => console.error('Telegram sendPhoto error:', e.message));
}

function editMessageText(chatId, messageId, text, extra) {
  return apiCall('editMessageText', { chat_id: chatId, message_id: messageId, text, ...extra }).catch((e) => console.error('Telegram editMessageText error:', e.message));
}

function answerCallbackQuery(callbackQueryId, extra) {
  return apiCall('answerCallbackQuery', { callback_query_id: callbackQueryId, ...extra }).catch(() => {});
}

function getUpdates(offset) {
  return new Promise((resolve, reject) => {
    https
      .get(`https://api.telegram.org/bot${TOKEN}/getUpdates?offset=${offset}&timeout=25`, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
        });
      })
      .on('error', reject)
      // long-poll 25 s; 45 s ichida javob kelmasa aloqa uzilgan — xato bilan qaytamiz, sikl qayta ulanadi
      .setTimeout(45000, function () { this.destroy(new Error("getUpdates: 45 s javob yo'q")); });
  });
}

// Telegram'dagi faylni (masalan ovozli xabarni) yuklab olish -> Buffer
async function faylYukla(fileId) {
  const r = await apiCall('getFile', { file_id: fileId });
  if (!r || !r.ok) throw new Error('getFile xato');
  return new Promise((resolve, reject) => {
    https.get(`https://api.telegram.org/file/bot${TOKEN}/${r.result.file_path}`, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`fayl yuklanmadi: HTTP ${res.statusCode}`)); return; }
      const ch = [];
      res.on('data', (c) => ch.push(c));
      res.on('end', () => resolve(Buffer.concat(ch)));
    }).on('error', reject)
      .setTimeout(120000, function () { this.destroy(new Error("fayl yuklash: 120 s javob yo'q")); });
  });
}

// Xabarga reaksiya (faqat Telegram ruxsat bergan emojilar: 👀 👌 🤷 ...). Xato bo'lsa jim o'tadi.
// Yakuniy reaksiyalar (👌 🤷 ⚡ 🎉 ...) REAKSIYA_SONG_MS dan keyin o'zi o'chadi - chat toza tursin.
// «Ishlanmoqda» belgilari (👀 ✍) ish tugaguncha qoladi; yangi reaksiya eski o'chirish taymerini bekor qiladi.
const REAKSIYA_SONG_MS = 10 * 1000;
const JARAYON = new Set(['👀', '✍']);
const ochirishTaymer = new Map(); // "chat:msg" -> timer
function reaksiya(chatId, messageId, emoji, { api = apiCall, kechikish = REAKSIYA_SONG_MS } = {}) {
  // Guruhlarda bot hech qachon reaksiya qo'ymaydi (Asadbek qoidasi 15.12: boshqalarga xalaqit beradi)
  if (String(chatId).startsWith('-')) return Promise.resolve();
  const k = `${chatId}:${messageId}`;
  clearTimeout(ochirishTaymer.get(k));
  ochirishTaymer.delete(k);
  return api('setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: [{ type: 'emoji', emoji }] })
    .then((r) => {
      if (r && !r.ok) { console.error('reaksiya:', r.description); return; }
      if (JARAYON.has(emoji)) return;
      const t = setTimeout(() => {
        ochirishTaymer.delete(k);
        api('setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: [] }).catch(() => {});
      }, kechikish);
      if (t.unref) t.unref();
      ochirishTaymer.set(k, t);
    })
    .catch(() => {});
}

module.exports = { TOKEN, apiCall, faylYukla, reaksiya, standartTugmaniOrnat, tugmaQosh, sendMessage, sendPhoto, editMessageText, answerCallbackQuery, getUpdates };
