// ❓ Yordam: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const yuborilgan = [];
const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: { sendMessage: async (c, t) => { yuborilgan.push([String(c), t]); return { ok: true }; } } };
const yordam = require('../yordam');

test('«❓ Yordam» va /yordam barcha asosiy imkoniyatlarni bitta xabarda beradi', async () => {
  for (const t of ['❓ Yordam', '/yordam']) {
    yuborilgan.length = 0;
    assert.strictEqual(await yordam.handleText('1', t), true);
    const m = yuborilgan[0][1];
    for (const s of ['Kompyuter', 'Claude Code', 'Guruhlar', 'Bilimlar', '/xulosa', 'zaxira', 'AI mebel']) assert.match(m, new RegExp(s));
    assert.ok(m.length < 4000);
  }
});

test('boshqa matnga javob bermaydi', async () => {
  yuborilgan.length = 0;
  assert.strictEqual(await yordam.handleText('1', 'salom'), false);
  assert.strictEqual(yuborilgan.length, 0);
});
