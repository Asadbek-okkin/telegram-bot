// 📊 Claude limiti: haftalik limit tiklanganda «Limit yangilandi» xabari; 5 soatlik oyna yo'q bo'lsa tushunarli matn
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.CLAUDE_LIMIT_FAYL = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'limit-')), 'claude-limit.json');
const tg = require('../telegram-api');
const yuborilgan = [];
tg.sendMessage = async (chat, matn) => { yuborilgan.push([chat, matn]); return { ok: true }; };
const L = require('../claude-limit');

const SOAT = 3600;
const hozir = Math.floor(Date.now() / 1000);

test('haftalik limit tiklanish vaqti o\'tganda egaga va guruhga «Limit yangilandi» bir marta keladi', () => {
  L.start(111, () => -222);
  L.keldi({ vaqt: hozir, seven_day: { foiz: 64, tiklanadi: hozir + SOAT } });
  yuborilgan.length = 0;
  L.tiklanishTekshir((hozir + SOAT - 60) * 1000); // hali vaqt bor
  assert.strictEqual(yuborilgan.length, 0);
  L.tiklanishTekshir((hozir + SOAT + 30) * 1000);
  assert.strictEqual(yuborilgan.length, 2);
  assert.ok(yuborilgan.every(([, m]) => /Limit yangilandi/.test(m)));
  assert.deepStrictEqual(yuborilgan.map(([c]) => c).sort(), [-222, 111].sort());
  L.tiklanishTekshir((hozir + SOAT + 120) * 1000); // qayta yuborilmaydi
  assert.strictEqual(yuborilgan.length, 2);
});

test('tiklangandan keyin kompyuterdan yangi davr kelsa xabar takrorlanmaydi', () => {
  yuborilgan.length = 0;
  L.keldi({ vaqt: hozir + SOAT + 200, seven_day: { foiz: 0, tiklanadi: hozir + SOAT + 7 * 24 * SOAT } });
  L.tiklanishTekshir((hozir + SOAT + 300) * 1000);
  assert.strictEqual(yuborilgan.length, 0);
});

test('bot o\'chiq turib tiklanishni o\'tkazib yuborsa, yangi ma\'lumot kelganda xabar beriladi', () => {
  const t = hozir + 30 * 24 * SOAT;
  L.keldi({ vaqt: t, seven_day: { foiz: 50, tiklanadi: t + SOAT } });
  yuborilgan.length = 0;
  L.keldi({ vaqt: t + 2 * SOAT, seven_day: { foiz: 1, tiklanadi: t + SOAT + 7 * 24 * SOAT } }, (t + 2 * SOAT) * 1000);
  assert.strictEqual(yuborilgan.filter(([, m]) => /Limit yangilandi/.test(m)).length, 2);
});

test('🔕 ogohlantirish faqat 50/75/90/100% da (10, 20, 30… da emas)', () => {
  const t = hozir + 60 * 24 * SOAT;
  L.keldi({ vaqt: t, seven_day: { foiz: 5, tiklanadi: t + 5 * 24 * SOAT } }, t * 1000);
  yuborilgan.length = 0;
  L.keldi({ vaqt: t + 60, seven_day: { foiz: 32, tiklanadi: t + 5 * 24 * SOAT } }, t * 1000);
  assert.strictEqual(yuborilgan.length, 0);
  L.keldi({ vaqt: t + 120, seven_day: { foiz: 51, tiklanadi: t + 5 * 24 * SOAT } }, t * 1000);
  assert.strictEqual(yuborilgan.filter(([, m]) => /50% ga yetdi/.test(m)).length, 2);
});

test('🔕 soatlik limit hisoboti guruhga standart holatda o\'chiq', () => {
  assert.strictEqual(L.hisobotOraligi(), 0);
});

test('5 soatlik oyna yo\'q bo\'lsa «Anthropic ko\'rsatmadi» emas, «hozir cheklov yo\'q» deyiladi', () => {
  L.keldi({ vaqt: Math.floor(Date.now() / 1000), seven_day: { foiz: 1, tiklanadi: hozir + 5 * 24 * SOAT } });
  const m = L.matn();
  assert.ok(!/ko'rsatmadi/.test(m));
  assert.match(m, /5 soatlik: hozir cheklov yo'q/);
});
