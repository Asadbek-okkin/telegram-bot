/* 👥 Guruhdan topshiriq -> kompyuterdagi Claude Code -> javob guruhga.

Bot admin bo'lgan istalgan guruhda FAQAT bot egasi (Asadbek, CHAT_ID) botni teg qilsa (@claude_asadbek_bot) -
odatda kerakli xabarga reply qilib - yoki botning xabariga reply qilsa:
  1) guruhdagi xabarga 👀, keyin ✍ qo'yiladi; tasdiq so'ralmaydi;
  2) topshiriq (+ reply qilingan xabar matni/rasmi) bo'sh turgan, bo'lmasa eng so'nggi faol Claude Code
     sessiyasiga boradi (claude-sessiya.tashqiYubor); shaxsiy chatda jarayon xabari chiqadi;
  3) Claude javob bergach - javob guruhdagi asl xabarga reply bo'lib yoziladi (claude-sessiya.holatKeldi), 👌.
Boshqa a'zolarning tegiga bot jim turadi: Claude Code kompyuterda to'liq huquq bilan ishlaydi.
handleCallback - avvalgi versiyadagi (tasdiqli) kartalar tugmalari uchun qoldi. */
const fs = require('fs');
const path = require('path');
const tg = require('./telegram-api');

const CHAT_ID = '313364362';
const FAYL = path.join(__dirname, 'data', 'guruh-topshiriqlar.json');
const ESKIRISH_MS = 24 * 3600 * 1000;

let kutilgan = {}; // kalit -> {chatId, guruh, msgId, kim, matn, reply:{kim, matn}, rasmFileId, vaqt, kartaId}
try { kutilgan = JSON.parse(fs.readFileSync(FAYL, 'utf8')) || {}; } catch {}

function saqla() {
  const chegara = Date.now() - ESKIRISH_MS;
  for (const [k, v] of Object.entries(kutilgan)) if (v.vaqt < chegara) delete kutilgan[k];
  try {
    fs.mkdirSync(path.dirname(FAYL), { recursive: true });
    fs.writeFileSync(FAYL, JSON.stringify(kutilgan));
  } catch (e) { console.error('guruh-topshiriq saqlash:', e.message); }
}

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

function kartaMatni(k) {
  let m = `👥 Guruhdan topshiriq — «${k.guruh}»\n👤 ${k.kim}\n\n💬 ${k.matn || '(faqat teg — topshiriq reply qilingan xabarda)'}`;
  if (k.reply) m += `\n\n↩️ Reply qilingan xabar (${k.reply.kim}):\n${k.reply.matn || '(matnsiz)'}`;
  if (k.rasmFileId) m += '\n🖼 Rasm ham bor — Claude ko\'radi.';
  if (k.media) m += `\n${MEDIA_NOMI[k.media.tur]} ham bor — Claude ko'rib tahlil qiladi.`;
  return m;
}

// bot.js: guruh xabari. true - bizniki (botga qaratilgan topshiriq)
async function handleGroupMessage(message) {
  // faqat bot egasi (Asadbek) teg qilsa - boshqalarning tegiga bot jim turadi
  if (!message.from || String(message.from.id) !== CHAT_ID) return false;
  const matn = await botgaQaratilgan(message);
  if (matn === null) return false;
  const r = message.reply_to_message;
  const botReply = r && r.from && r.from.is_bot;
  const reply = r && !botReply ? { kim: kimNomi(r.from), matn: String(r.text || r.caption || '').slice(0, 3000) } : null;
  if (!matn && !reply && !rasmId(message) && !mediaOl(message)) {
    await tg.sendMessage(message.chat.id, "✍️ Topshiriqni yozing: botni teg qilib nima qilish kerakligini yozing yoki kerakli xabarga reply qilib teg qiling.", { reply_to_message_id: message.message_id });
    return true;
  }
  tg.reaksiya(message.chat.id, message.message_id, '👀');
  const k = {
    chatId: String(message.chat.id), guruh: message.chat.title || 'guruh', msgId: message.message_id,
    kim: kimNomi(message.from), matn: matn.slice(0, 3000), reply,
    rasmFileId: rasmId(message) || (botReply ? null : rasmId(r)), vaqt: Date.now(),
    media: mediaOl(message) || (botReply ? null : mediaOl(r)),
  };
  if (k.media && k.media.hajm > 20 * 1024 * 1024) { // Telegram bot API 20 MB dan kattasini yuklab bermaydi
    tg.reaksiya(message.chat.id, message.message_id, '🤷');
    await tg.sendMessage(message.chat.id, `⚠️ ${MEDIA_NOMI[k.media.tur]} ${Math.round(k.media.hajm / 1048576)} MB — bot faqat 20 MB gacha yuklab oladi. Qisqaroq/siqilgan holda yuboring.`, { reply_to_message_id: message.message_id });
    return true;
  }
  const cs = require('./claude-sessiya');
  const list = cs.sessiyalarRoyxati();
  // Egasining o'zi buyurdi - tasdiqsiz: bo'sh turgan (eng so'nggi faol) sessiyaga, bo'lmasa eng so'nggi sessiyaga
  const tanlangan = list.filter((s) => s.holat === 'tayyor').sort((a, b) => b.oxirgi - a.oxirgi)[0]
    || list.slice().sort((a, b) => b.oxirgi - a.oxirgi)[0];
  if (!tanlangan) {
    tg.reaksiya(message.chat.id, message.message_id, '🤷');
    await tg.sendMessage(message.chat.id, "⚠️ Hozir kompyuterda ochiq Claude Code sessiyasi yo'q — sessiya ochilgach qayta teg qiling.", { reply_to_message_id: message.message_id });
    return true;
  }
  let rasmBelgi = '';
  if (k.rasmFileId) {
    try { rasmBelgi = `[[rasm:${await cs.rasmSaqla(k.rasmFileId)}]]`; } catch (e) { console.error('guruh rasm:', e.message); }
  }
  if (k.media) {
    try {
      const belgi = await cs.faylSaqla(k.media.fileId, k.media.nomi);
      const yolriq = k.media.tur === 'video'
        ? "Bu VIDEO: uni ko'rib tahlil qil — ffmpeg bilan kadrlar ajratib (masalan har 2-3 soniyada) Read bilan ko'r, gap bo'lsa tovushini matnga o'gir; nima ko'rinayotgani va topshiriq bo'yicha xulosangni yoz."
        : k.media.tur === 'ovoz'
          ? "Bu OVOZLI XABAR/AUDIO: matnga o'girib, mazmuni bo'yicha topshiriqni bajar."
          : 'Bu FAYL: ochib, ichini o\'rganib topshiriqni bajar.';
      rasmBelgi += `${rasmBelgi ? '\n' : ''}${belgi}\n${yolriq}`;
    } catch (e) {
      console.error('guruh media:', e.message);
      rasmBelgi += `${rasmBelgi ? '\n' : ''}(${MEDIA_NOMI[k.media.tur]} yuklab olinmadi: ${e.message})`;
    }
  }
  const ack = await tg.sendMessage(CHAT_ID, kartaMatni(k));
  cs.tashqiYubor(tanlangan.sid.slice(0, 12), sessiyaMatni(k, rasmBelgi), ack && ack.ok ? ack.result.message_id : null, { chatId: k.chatId, msgId: k.msgId });
  tg.reaksiya(k.chatId, k.msgId, '✍');
  return true;
}

// Sessiyaga boradigan matn: kim, qaysi guruh, topshiriq; javob guruhga yozilishini Claude bilsin
function sessiyaMatni(k, rasmBelgi) {
  let m = `👥 GURUH TOPSHIRIG'I («${k.guruh}» Telegram guruhi, yozgan: ${k.kim} — Asadbekning o'zi).\n\n${k.matn || '(alohida matn yo\'q — topshiriq quyidagi xabarda)'}`;
  if (k.reply) m += `\n\nReply qilingan xabar (${k.reply.kim}):\n${k.reply.matn || '(matnsiz)'}`;
  if (rasmBelgi) m += `\n${rasmBelgi}`;
  m += '\n\nJavobing to\'liq holda shu guruhga yuboriladi — guruh a\'zolari uchun o\'zbekcha, qisqa va aniq yoz.';
  return m;
}

// bot.js: shaxsiy chatdagi tugmalar (gt:...)
async function handleCallback(cq) {
  const data = cq.data || '';
  if (!data.startsWith('gt:')) return false;
  const [, amal, kalit, bosh] = data.split(':');
  const k = kutilgan[kalit];
  const msgId = cq.message.message_id;
  if (!k) {
    await tg.answerCallbackQuery(cq.id, { text: 'Topshiriq eskirgan yoki bajarilgan' });
    return true;
  }
  const cs = require('./claude-sessiya');
  if (amal === 'yangi') {
    const list = cs.sessiyalarRoyxati();
    const q = list.slice(0, 8).map((s, i) => [{ text: `▶️ ${i + 1}. ${s.nomi.slice(0, 34)}`, callback_data: `gt:ok:${kalit}:${s.sid.slice(0, 12)}` }]);
    if (!list.length) q.push([{ text: '🔄 Sessiyalarni yangilash', callback_data: `gt:yangi:${kalit}` }]);
    q.push([{ text: '❌ Rad etish', callback_data: `gt:yoq:${kalit}` }]);
    await tg.answerCallbackQuery(cq.id, { text: list.length ? `${list.length} ta sessiya` : "Hali sessiya yo'q" });
    await tg.editMessageText(CHAT_ID, msgId, kartaMatni(k) + (list.length ? '\n\n👇 Qaysi Claude Code sessiyasi bajarsin?' : "\n\n⚠️ Hozir ochiq Claude Code sessiyasi yo'q."), { reply_markup: { inline_keyboard: q } });
    return true;
  }
  delete kutilgan[kalit];
  saqla();
  if (amal === 'yoq') {
    await tg.answerCallbackQuery(cq.id, { text: 'Rad etildi' });
    await tg.editMessageText(CHAT_ID, msgId, `${kartaMatni(k)}\n\n❌ Rad etildi.`);
    tg.reaksiya(k.chatId, k.msgId, '🤷');
    await tg.sendMessage(k.chatId, '❌ Bu topshiriq hozircha bajarilmaydi.', { reply_to_message_id: k.msgId });
    return true;
  }
  await tg.answerCallbackQuery(cq.id, { text: 'Claude\'ga yuborildi' });
  let rasmBelgi = '';
  if (k.rasmFileId) {
    try { rasmBelgi = `[[rasm:${await cs.rasmSaqla(k.rasmFileId)}]]`; } catch (e) { console.error('guruh rasm:', e.message); }
  }
  const ok = cs.tashqiYubor(bosh, sessiyaMatni(k, rasmBelgi), msgId, { chatId: k.chatId, msgId: k.msgId });
  if (!ok) {
    kutilgan[kalit] = k;
    saqla();
    await tg.editMessageText(CHAT_ID, msgId, `${kartaMatni(k)}\n\n⚠️ Bu sessiya yopilgan — boshqasini tanlang.`, {
      reply_markup: { inline_keyboard: [[{ text: '🔄 Sessiyalar', callback_data: `gt:yangi:${kalit}` }], [{ text: '❌ Rad etish', callback_data: `gt:yoq:${kalit}` }]] },
    });
    return true;
  }
  tg.reaksiya(k.chatId, k.msgId, '✍');
  return true;
}

module.exports = { handleGroupMessage, handleCallback };
