/* 👥 Guruhdan topshiriq -> kompyuterdagi alohida «Guruh» Claude sessiyasi -> javob Asadbekka (shaxsiy chat).

Bot admin bo'lgan istalgan guruhda FAQAT bot egasi (Asadbek, CHAT_ID) botni teg qilsa (@claude_asadbek_bot) -
odatda kerakli xabarga reply qilib - yoki botning xabariga reply qilsa:
  1) guruhdagi xabarga 👀, keyin ✍ qo'yiladi; tasdiq so'ralmaydi;
  2) topshiriq (+ reply qilingan xabar matni, rasm, video, ovoz, fayl) kuzatuvchiga {amal:'guruh'} buyrug'i
     bo'lib boradi; u VS Code'dagi ish sessiyalariga tegmasdan alohida fon sessiyasida bajaradi
     (hooks/claude_telegram.py guruh_bajar: claude -p --resume, ~/claude-guruh);
  3) javob FAQAT shaxsiy chatga yoziladi; guruhda faqat reaksiya: 👌 (bajarildi) yoki 🤷 (xato).
Boshqa a'zolarning tegiga bot jim turadi: Claude kompyuterda to'liq huquq bilan ishlaydi. */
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
  let m = `👥 GURUH TOPSHIRIG'I («${k.guruh}» Telegram guruhi; Asadbek teg qildi).\n\n${k.matn || '(alohida matn yo\'q — topshiriq quyidagi xabarda)'}`;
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

// bot.js: guruh xabari. true - bizniki (egasining botga qaratilgan topshirig'i)
async function handleGroupMessage(message) {
  if (!message.from || String(message.from.id) !== CHAT_ID) return false; // faqat egasi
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

module.exports = { handleGroupMessage };
