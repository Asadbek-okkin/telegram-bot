// 🛟 Kunlik zaxira: data/*.json -> bitta .json.gz, egasiga har kecha 03:00 da (ovozsiz), kechagisi o'chiriladi
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const zaxira = require('../zaxira');

function papka() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zaxira-'));
  fs.writeFileSync(path.join(d, 'bilimlar.json'), JSON.stringify([{ id: 'a', matn: 'Smeta jumada' }]));
  fs.writeFileSync(path.join(d, 'guruhlar-royxat.json'), '{"-100":"AI kengashi"}');
  fs.writeFileSync(path.join(d, 'bot.log'), 'katta log');
  fs.mkdirSync(path.join(d, 'rasmlar'));
  fs.writeFileSync(path.join(d, 'rasmlar', 'x.json'), '{}');
  return d;
}

test('zaxira faqat data ichidagi .json fayllarni oladi va to\'liq tiklanadi', () => {
  const d = papka();
  const { buf, soni } = zaxira.yasash(d);
  const ichi = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
  assert.strictEqual(soni, 2);
  assert.deepStrictEqual(Object.keys(ichi.fayllar).sort(), ['bilimlar.json', 'guruhlar-royxat.json']);
  assert.match(ichi.fayllar['bilimlar.json'], /Smeta jumada/);
});

test('03:00 da bir marta yuboriladi, kechagi zaxira xabari o\'chiriladi', async () => {
  const d = papka();
  const yuborildi = [];
  const ochirildi = [];
  const yordam = {
    yubor: async (buf, nomi, izoh) => { yuborildi.push(nomi); return { ok: true, result: { message_id: 100 + yuborildi.length } }; },
    ochir: async (mid) => { ochirildi.push(mid); },
  };
  const t = (soat) => new Date(`2026-12-11T${soat}:00+05:00`);
  await zaxira.vaqtTekshir(t('02:59'), d, yordam);
  assert.strictEqual(yuborildi.length, 0);
  await zaxira.vaqtTekshir(t('03:00'), d, yordam);
  await zaxira.vaqtTekshir(t('03:01'), d, yordam);
  assert.deepStrictEqual(yuborildi, ['zaxira-2026-12-11.json.gz']);
  assert.deepStrictEqual(ochirildi, []);
  await zaxira.vaqtTekshir(new Date('2026-12-12T03:05:00+05:00'), d, yordam);
  assert.deepStrictEqual(yuborildi, ['zaxira-2026-12-11.json.gz', 'zaxira-2026-12-12.json.gz']);
  assert.deepStrictEqual(ochirildi, [101]);
});

test('yuborish muvaffaqiyatsiz bo\'lsa - keyingi daqiqada qayta urinadi', async () => {
  const d = papka();
  let urinish = 0;
  const yordam = { yubor: async () => { urinish++; return { ok: urinish > 1, result: { message_id: 7 } }; }, ochir: async () => {} };
  await zaxira.vaqtTekshir(new Date('2026-12-11T03:00:00+05:00'), d, yordam);
  await zaxira.vaqtTekshir(new Date('2026-12-11T03:01:00+05:00'), d, yordam);
  await zaxira.vaqtTekshir(new Date('2026-12-11T03:02:00+05:00'), d, yordam);
  assert.strictEqual(urinish, 2);
});
