// ⏸ Kanal ishlatilmaydi: yoqilib qolgan avtopost bir marta o'chiriladi, keyin qo'lda yoqilsa tegilmaydi
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: { sendMessage: async () => ({ ok: true }) } };
const m = require('../moderator');

test('yoqilgan avtopost bir marta o\'chiriladi; qayta yoqilsa ikkinchi marta o\'chirilmaydi', () => {
  const d = { autopost: { yoniq: true, soat: '10:00' } };
  assert.strictEqual(m.kanalAvtopostOchir(d), true);
  assert.strictEqual(d.autopost.yoniq, false);
  d.autopost.yoniq = true; // egasi qo'lda qayta yoqdi
  assert.strictEqual(m.kanalAvtopostOchir(d), false);
  assert.strictEqual(d.autopost.yoniq, true);
});

test('o\'chiq avtopost - xabar yuborilmaydi', () => {
  const d = { autopost: { yoniq: false } };
  assert.strictEqual(m.kanalAvtopostOchir(d), false);
});
