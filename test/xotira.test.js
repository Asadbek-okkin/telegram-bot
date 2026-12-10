// 🧠 Kompyuter operativ xotirasi to'lsa - egasiga ogohlantirish
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const yuborilgan = [];
const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: { sendMessage: async (c, t) => { yuborilgan.push(t); return { ok: true }; } } };
const xotira = require('../xotira');

const T0 = Date.parse('2026-12-11T05:00:00Z');
const toliq = { jami: 7.9, bosh: 0.4, eng: [['Code', 3072], ['svchost', 1438], ['Boshqa Connect', 777]] };
const yaxshi = { jami: 7.9, bosh: 3.5 };

test('xotira 3 marta ketma-ket to\'la bo\'lsa - bir marta ogohlantiradi, kim ko\'p yeyotgani bilan', () => {
  xotira._sinov();
  yuborilgan.length = 0;
  xotira.keldi(toliq, T0);
  xotira.keldi(toliq, T0 + 30e3);
  assert.strictEqual(yuborilgan.length, 0); // bir lahzalik sakrash - jim
  xotira.keldi(toliq, T0 + 60e3);
  assert.strictEqual(yuborilgan.length, 1);
  assert.match(yuborilgan[0], /0\.4 GB/);
  assert.match(yuborilgan[0], /Code/);
  xotira.keldi(toliq, T0 + 90e3);
  xotira.keldi(toliq, T0 + 3600e3);
  assert.strictEqual(yuborilgan.length, 1); // 3 soat ichida takrorlanmaydi
});

test('xotira bo\'shasa hisob qaytadan boshlanadi; 3 soatdan keyin yana ogohlantiradi', () => {
  xotira._sinov();
  yuborilgan.length = 0;
  xotira.keldi(toliq, T0);
  xotira.keldi(toliq, T0 + 30e3);
  xotira.keldi(yaxshi, T0 + 60e3);
  xotira.keldi(toliq, T0 + 90e3);
  assert.strictEqual(yuborilgan.length, 0);
  for (let i = 0; i < 3; i++) xotira.keldi(toliq, T0 + 120e3 + i * 30e3);
  assert.strictEqual(yuborilgan.length, 1);
  for (let i = 0; i < 3; i++) xotira.keldi(toliq, T0 + 4 * 3600e3 + i * 30e3);
  assert.strictEqual(yuborilgan.length, 2);
});
