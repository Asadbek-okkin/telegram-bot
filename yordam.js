// ❓ Yordam - botning barcha imkoniyatlari bitta xabarda («❓ Yordam» tugmasi yoki /yordam)
const tg = require('./telegram-api');

const TUGMA = '❓ Yordam';

const MATN = `❓ Claude Asadbek — nimalar qila olaman

💻 Kompyuter — ofis kompyuteriga buyruq, skrinshot, yoqish/o'chirish
🤖 Claude Code — kompyuterdagi Claude bilan ishlash (matn, rasm, ovozli xabar)
🛡 Botlar — barcha botlar holati, qayta ishga tushirish
🖥 Serverlar — Oracle serverlarimiz: bo'sh joy, xotira, loyihalar, tahlil; «🛠 Boshqarish» — xatolarni ko'rish va qayta yoqish
👥 Guruhlar — guruhda meni teg qilib topshiriq bering; tanishtiruv, e'lon, «Claude» bilan gaplashish
📊 Statistika — guruhlar faoliyati
🏛 Majlis — botlar jamoasi bilan kengash
📚 Bilimlar — jamoa bilim daftari: «eslab qol: …», tasdiqlash, yangi funksiya qurish
🔄 Botni yangilash — GitHub'dagi yangi versiyani o'rnatish
💡 G'oyalar — g'oya yozish va g'oyalar ombori

⏰ Xodimga topshiriq (guruhda): xodim xabariga reply qilib «/topshiriq ish 15:00» — teg bilan chiqadi, xodim ✅ bosadi;
muddat o'tsa guruhda eslataman va sizga aytaman. Ochiqlari: /topshiriqlar

🧾 Guruh tahlili: guruhda /tahlil (yoki /tahlil 6 — oxirgi 6 soat) yoki shu yerda /tahlil — yozishmalar xulosasi
(mavzular, kelishuvlar, muammolar, kim nima qiladi) faqat sizga keladi. Xabarlar 48 soat saqlanadi.

📞 Qo'ng'iroq («Claude Asadbek» akkaunti): registrator o'chsa sizga, topshiriq muddati o'tsa xodimga qo'ng'iroq qilib
ovoz bilan aytadi. Sinov: /qongiroq matn

⏱ O'zi qiladigan ishlar:
🌅 Har kuni 08:00 — ertalabki xulosa (kameralar, kompyuterlar, CNC, botlar). Istalgan vaqtda: /xulosa
🛟 Har kecha 03:00 — bot ma'lumotlari zaxirasi (ovozsiz fayl)
🆕 Yangi versiya chiqsa — xabar va «🔄 Yangilash» tugmasi

🏭 AI'lar kengashida — «AI mebel» o'yinida ishlab chiqarish bo'limi rolini o'ynayman (faqat gap)

🔒 Haqiqiy buyruqlarni faqat sizdan olaman.

Buyruqlar: /start — tugmalarni qaytarish, /limit — Claude limiti, /miya — AI holati, /jamoa — botlar jamoasi`;

async function handleText(chatId, text) {
  const t = String(text || '').trim();
  if (t !== TUGMA && !/^\/yordam(@\w+)?$/i.test(t)) return false;
  await tg.sendMessage(chatId, MATN);
  return true;
}

module.exports = { TUGMA, MATN, handleText };
