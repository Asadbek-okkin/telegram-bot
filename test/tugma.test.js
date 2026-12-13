// ⌨️ Pastki tugmalar kompyuterdagi Telegram'da yo'qolmasin: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const tg = require('../telegram-api');

const KLAV = { keyboard: [['A']], resize_keyboard: true, is_persistent: true };

test('egasiga oddiy xabar asosiy tugmalar bilan ketadi', () => {
  tg.standartTugmaniOrnat('313364362', () => KLAV);
  assert.deepStrictEqual(tg.tugmaQosh('313364362', undefined), { reply_markup: KLAV });
  assert.deepStrictEqual(tg.tugmaQosh(313364362, { parse_mode: 'HTML' }), { parse_mode: 'HTML', reply_markup: KLAV });
});

test('keyin tahrirlanadigan xabar { tugmasiz: true } bilan tugmasiz ketadi (aks holda edit ishlamaydi)', () => {
  tg.standartTugmaniOrnat('313364362', () => KLAV);
  assert.deepStrictEqual(tg.tugmaQosh('313364362', { tugmasiz: true }), {});
  assert.deepStrictEqual(tg.tugmaQosh('313364362', { tugmasiz: true, reply_to_message_id: 7 }), { reply_to_message_id: 7 });
});

test('o\'z tugmasi bor xabar, guruh va boshqa odam o\'zgarmaydi', () => {
  tg.standartTugmaniOrnat('313364362', () => KLAV);
  const inline = { reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: 'y' }]] } };
  assert.strictEqual(tg.tugmaQosh('313364362', inline), inline);
  assert.strictEqual(tg.tugmaQosh('-100123', undefined), undefined);
  assert.strictEqual(tg.tugmaQosh('555', { a: 1 }).reply_markup, undefined);
});
