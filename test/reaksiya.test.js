// Reaksiyalar: yakuniy (👌 🤷 ⚡ 🎉) bir necha soniyadan keyin o'chadi, jarayon (👀 ✍) qoladi
const test = require('node:test');
const assert = require('node:assert');
const { reaksiya } = require('../telegram-api');

const kut = (ms) => new Promise((r) => setTimeout(r, ms));
const yozuvchi = () => {
  const chaqiriqlar = [];
  return { chaqiriqlar, api: async (m, p) => { chaqiriqlar.push([m, p]); return { ok: true }; } };
};

test('yakuniy reaksiya belgilangan vaqtdan keyin olib tashlanadi', async () => {
  const y = yozuvchi();
  await reaksiya(1, 10, '👌', { api: y.api, kechikish: 30 });
  assert.deepStrictEqual(y.chaqiriqlar[0][1].reaction, [{ type: 'emoji', emoji: '👌' }]);
  await kut(60);
  assert.strictEqual(y.chaqiriqlar.length, 2);
  assert.deepStrictEqual(y.chaqiriqlar[1][1].reaction, []);
});

test('«ishlanmoqda» reaksiyasi (👀, ✍) o\'chirilmaydi', async () => {
  const y = yozuvchi();
  await reaksiya(1, 11, '👀', { api: y.api, kechikish: 30 });
  await kut(60);
  assert.strictEqual(y.chaqiriqlar.length, 1);
});

test('yangi reaksiya qo\'yilsa eskisining o\'chirish taymeri bekor bo\'ladi', async () => {
  const y = yozuvchi();
  await reaksiya(1, 12, '👌', { api: y.api, kechikish: 30 });
  await reaksiya(1, 12, '👀', { api: y.api, kechikish: 30 });
  await kut(60);
  assert.strictEqual(y.chaqiriqlar.length, 2); // 👌, 👀 - bo'sh reaksiya yuborilmadi
});

test('guruhlarda bot umuman reaksiya qo\'ymaydi (Asadbek qoidasi 15.12)', async () => {
  const y = yozuvchi();
  await reaksiya(-100555, 13, '👌', { api: y.api, kechikish: 30 });
  await reaksiya(-5530632685, 14, '👀', { api: y.api, kechikish: 30 });
  await kut(60);
  assert.strictEqual(y.chaqiriqlar.length, 0);
});
