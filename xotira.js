/* 🧠 Ofis kompyuterining operativ xotirasi (RAM) to'lsa - egasiga ogohlantirish.
Kompyuterdagi kuzatuvchi (hooks/claude_telegram.py kuzat) har 30 s {jami, bosh, eng} yuboradi:
  jami/bosh - GB, eng - [[dastur, MB], ...] eng ko'p xotira olgan dasturlar (faqat to'la paytda). */
const tg = require('./telegram-api');

const CHAT_ID = '313364362';
const CHEGARA = 0.92;        // shundan ko'p band - to'la
const KETMA_KET = 3;         // shuncha hisobot ketma-ket to'la bo'lsa (~1.5 daqiqa) - bir lahzalik sakrash emas
const JIMLIK_MS = 3 * 3600e3; // ogohlantirishdan keyin shuncha jim

let toliqSoni = 0;
let oxirgiOgoh = 0;

function keldi(x, hozir = Date.now()) {
  const jami = Number(x && x.jami);
  const bosh = Number(x && x.bosh);
  if (!(jami > 0) || !(bosh >= 0)) return;
  if ((jami - bosh) / jami < CHEGARA) { toliqSoni = 0; return; }
  toliqSoni += 1;
  if (toliqSoni < KETMA_KET || hozir - oxirgiOgoh < JIMLIK_MS) return;
  oxirgiOgoh = hozir;
  const eng = Array.isArray(x.eng) ? x.eng.slice(0, 5) : [];
  const royxat = eng.length ? '\n\nEng ko\'p olayotganlar:\n' + eng.map(([n, mb]) => `• ${String(n).slice(0, 40)} — ${(Number(mb) / 1024).toFixed(1)} GB`).join('\n') : '';
  tg.sendMessage(CHAT_ID, `🧠 Kompyuter xotirasi to'ldi: ${jami.toFixed(1)} GB dan atigi ${bosh.toFixed(1)} GB bo'sh — kompyuter sekinlashadi.`
    + royxat + "\n\n💡 Ishlatilmayotgan VS Code oynalari / Claude sessiyalarini yoping.").catch(() => {});
}

module.exports = { keldi, _sinov: () => { toliqSoni = 0; oxirgiOgoh = 0; } };
