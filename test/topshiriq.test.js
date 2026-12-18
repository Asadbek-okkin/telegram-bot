// ⏰ Xodimlarga topshiriq/eslatma: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const yuborilgan = [];
const tgStub = {
  apiCall: async (m, p) => { yuborilgan.push(['api', m, p]); return { ok: true }; },
  sendMessage: async (c, t, e) => { yuborilgan.push(['send', String(c), t, e]); return { ok: true, result: { message_id: 900 + yuborilgan.length } }; },
  editMessageText: async (c, i, t, e) => { yuborilgan.push(['edit', String(c), t, e]); return { ok: true }; },
  answerCallbackQuery: async (id, e) => { yuborilgan.push(['javob', id, e]); return { ok: true }; },
};
const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: tgStub };
const buyruqlar = [];
const cs = require.resolve(path.join(__dirname, '..', 'claude-sessiya.js'));
require.cache[cs] = { id: cs, filename: cs, loaded: true, exports: { kuzatuvchigaBuyruq: async (b) => { buyruqlar.push(b); return { ok: true }; } } };
const tp = require('../topshiriq');

const EGA = '313364362';
const T = (s) => Date.parse(s); // UTC vaqt; Toshkent = UTC+5
const yangi = () => { tp._sinov(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-'))); yuborilgan.length = 0; };
const guruh = { id: -100555, type: 'supergroup', title: 'Ish guruhi' };
const ishchi = { id: 42, first_name: 'Bobur', username: 'bobur_usta' };
const buyruq = (text, extra = {}) => ({ message_id: 7, chat: guruh, from: { id: Number(EGA), first_name: 'Asadbek' }, text, ...extra });

test('muddat: soat, ertaga, N soat, standart 17:30 (Toshkent vaqti)', () => {
  const now = T('2026-12-10T05:00:00Z'); // Toshkentda 10:00
  assert.deepStrictEqual(tp.muddatAjrat('stol oyoqlarini kes 15:00', now), { matn: 'stol oyoqlarini kes', muddat: T('2026-12-10T10:00:00Z') });
  assert.strictEqual(tp.muddatAjrat('kroyni tayyorla ertaga 9:30', now).muddat, T('2026-12-11T04:30:00Z'));
  assert.strictEqual(tp.muddatAjrat('2 soatda zakazni qadoqla', now).muddat, now + 2 * 3600e3);
  assert.strictEqual(tp.muddatAjrat('30 daqiqada qo\'ng\'iroq qil', now).muddat, now + 30 * 60e3);
  assert.strictEqual(tp.muddatAjrat('omborni tartibla', now).muddat, T('2026-12-10T12:30:00Z'));
  assert.strictEqual(tp.muddatAjrat('omborni tartibla', T('2026-12-10T13:00:00Z')).muddat, T('2026-12-11T12:30:00Z')); // 18:00 dan keyin - ertaga
  assert.strictEqual(tp.muddatAjrat('eshikni yop 8:00', now).muddat, T('2026-12-11T03:00:00Z')); // o'tib ketgan soat - ertaga
  // o'lchamlar muddat emas: «1.20 lik stol», «3 soatlik ish» matnda qoladi
  assert.strictEqual(tp.muddatAjrat('1.20 lik stol yasa', now).matn, '1.20 lik stol yasa');
  assert.strictEqual(tp.muddatAjrat('3 soatlik ishni boshla', now).matn, '3 soatlik ishni boshla');
  assert.strictEqual(tp.muddatAjrat('kroy ertaga 9.30', now).muddat, T('2026-12-11T04:30:00Z')); // nuqta faqat «ertaga/bugun/soat» bilan
  assert.strictEqual(tp.muddatAjrat('3 soatdan keyin qadoqla', now).muddat, now + 3 * 3600e3);
});

test('egasi xodim xabariga reply qilib /topshiriq yozsa - guruhda teg bilan topshiriq va ✅ tugmasi chiqadi', async () => {
  yangi();
  const ok = await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'men keldim' } }), T('2026-12-10T05:00:00Z'));
  assert.strictEqual(ok, true);
  const s = yuborilgan.find((x) => x[0] === 'send' && x[1] === String(guruh.id));
  assert.match(s[2], /@bobur_usta/);
  assert.match(s[2], /stol oyoqlarini kes/);
  assert.match(s[2], /15:00/);
  assert.match(JSON.stringify(s[3].reply_markup), /tp:ok:/);
  assert.strictEqual(tp.ochiqlar().length, 1);
});

test('@username bilan ham beriladi; ismi bor, username yo\'q xodim HTML teg bilan', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq @sardor_k kromkani tekshir'), T('2026-12-10T05:00:00Z'));
  assert.match(yuborilgan.find((x) => x[0] === 'send')[2], /@sardor_k/);
  yuborilgan.length = 0;
  await tp.handleGroupMessage(buyruq('/topshiriq yuk mashinasini kut', { reply_to_message: { message_id: 6, from: { id: 43, first_name: 'Ali <usta>' }, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  const s = yuborilgan.find((x) => x[0] === 'send');
  assert.match(s[2], /tg:\/\/user\?id=43/);
  assert.match(s[2], /Ali &lt;usta&gt;/);
  assert.strictEqual(s[3].parse_mode, 'HTML');
});

test('kimga ekani aytilmasa yoki egasi bo\'lmasa - topshiriq yaratilmaydi', async () => {
  yangi();
  assert.strictEqual(await tp.handleGroupMessage(buyruq('/topshiriq nimadir qil')), true); // yordam matni chiqadi
  assert.strictEqual(tp.ochiqlar().length, 0);
  assert.strictEqual(await tp.handleGroupMessage({ ...buyruq('/topshiriq @x bir ish'), from: ishchi }), false);
  assert.strictEqual(tp.ochiqlar().length, 0);
});

test('✅ ni faqat xodimning o\'zi (yoki egasi) bosa oladi; bosilsa egasiga xabar boradi', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  const id = tp.ochiqlar()[0].id;
  const cq = (from) => ({ id: 'c', data: `tp:ok:${id}`, from, message: { message_id: 950, chat: guruh } });
  assert.strictEqual(await tp.handleCallback(cq({ id: 99, first_name: 'Begona' })), true);
  assert.strictEqual(tp.ochiqlar().length, 1);
  assert.match(JSON.stringify(yuborilgan.filter((x) => x[0] === 'javob').pop()), /sizga emas/);
  await tp.handleCallback(cq(ishchi));
  assert.strictEqual(tp.ochiqlar().length, 0);
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && x[1] === EGA && /Bobur.*bajardi/s.test(x[2])));
});

test('muddat o\'tsa - guruhda teg bilan eslatma va egasiga xabar, faqat bir marta', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  yuborilgan.length = 0;
  await tp.vaqtTekshir(T('2026-12-10T09:59:00Z'));
  assert.strictEqual(yuborilgan.length, 0);
  await tp.vaqtTekshir(T('2026-12-10T10:00:30Z'));
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && x[1] === String(guruh.id) && /@bobur_usta/.test(x[2]) && /⏰/.test(x[2])));
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && x[1] === EGA && /bajarmadi/.test(x[2])));
  const n = yuborilgan.length;
  await tp.vaqtTekshir(T('2026-12-10T10:05:00Z'));
  assert.strictEqual(yuborilgan.length, n);
});

test('internet uzilib eslatma yuborilmasa - keyingi tekshiruvda qayta urinadi (yo\'qolmaydi)', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  const asl = tgStub.sendMessage;
  tgStub.sendMessage = async () => { throw new Error('ETIMEDOUT'); };
  await tp.vaqtTekshir(T('2026-12-10T10:00:30Z'));
  tgStub.sendMessage = asl;
  yuborilgan.length = 0;
  await tp.vaqtTekshir(T('2026-12-10T10:01:30Z'));
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && x[1] === String(guruh.id) && /⏰/.test(x[2])));
});

test('📞 qo\'ng\'iroq muddatdan 30 daqiqa keyin ham bajarilmasa ketadi (bir marta), username bo\'lsa unga', async () => {
  yangi();
  buyruqlar.length = 0;
  await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  await tp.vaqtTekshir(T('2026-12-10T10:00:30Z'));
  assert.strictEqual(buyruqlar.filter((b) => b.amal === 'qongiroq').length, 0); // muddat zahoti — hali qo'ng'iroq yo'q
  await tp.vaqtTekshir(T('2026-12-10T10:31:00Z'));
  await tp.vaqtTekshir(T('2026-12-10T10:45:00Z'));
  const q = buyruqlar.filter((b) => b.amal === 'qongiroq');
  assert.strictEqual(q.length, 1);
  assert.strictEqual(String(q[0].kimga), ishchi.username || '42');
  assert.match(q[0].matn, /stol oyoqlarini kes/);
});

test('🔕 muddat o\'tganda guruhga ovozli xabar ketmaydi (matn eslatmasi yetarli)', async () => {
  yangi();
  buyruqlar.length = 0;
  await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  await tp.vaqtTekshir(T('2026-12-10T10:00:30Z'));
  await tp.vaqtTekshir(T('2026-12-10T10:31:00Z'));
  assert.strictEqual(buyruqlar.filter((b) => b.amal === 'ovozli').length, 0);
});

test('🎙 egasi guruhda /ovoz matn yozsa - akkaunt shu guruhga ovozli xabar yuboradi, buyruq o\'chiriladi', async () => {
  yangi();
  buyruqlar.length = 0;
  assert.strictEqual(await tp.handleGroupMessage(buyruq('/ovoz Ertaga ish soat 8 da boshlanadi')), true);
  const o = buyruqlar.find((b) => b.amal === 'ovozli');
  assert.ok(o);
  assert.strictEqual(String(o.kimga), String(guruh.id));
  assert.match(o.matn, /soat 8/);
  assert.ok(yuborilgan.some((x) => x[0] === 'api' && x[1] === 'deleteMessage'));
  assert.strictEqual(await tp.handleGroupMessage({ ...buyruq('/ovoz salom'), from: ishchi }), false);
});

test('💬 topshiriq berilganda va muddati o\'tganda xodimga shaxsiy xabar ham boradi', async () => {
  yangi();
  buyruqlar.length = 0;
  await tp.handleGroupMessage(buyruq('/topshiriq stol oyoqlarini kes 15:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z'));
  let x = buyruqlar.filter((b) => b.amal === 'xabar');
  assert.strictEqual(x.length, 1);
  assert.strictEqual(String(x[0].kimga), 'bobur_usta'); // username raqamli id'dan ishonchli
  assert.match(x[0].matn, /stol oyoqlarini kes/);
  assert.match(x[0].matn, /15:00/);
  await tp.vaqtTekshir(T('2026-12-10T10:00:30Z'));
  x = buyruqlar.filter((b) => b.amal === 'xabar');
  assert.strictEqual(x.length, 2);
  assert.match(x[1].matn, /muddat/i);
});

test('📞 /qongiroq matn - egasiga sinov qo\'ng\'irog\'i', async () => {
  buyruqlar.length = 0;
  yuborilgan.length = 0;
  assert.strictEqual(await tp.handleText(EGA, '/qongiroq soat 5 da yig\'ilish bor'), true);
  assert.strictEqual(buyruqlar[0].amal, 'qongiroq');
  assert.strictEqual(String(buyruqlar[0].kimga), EGA);
  assert.match(buyruqlar[0].matn, /yig'ilish/);
  assert.ok(yuborilgan.some((x) => x[1] === EGA && /📞/.test(x[2])));
});

test('/topshiriqlar egasiga ochiq topshiriqlar ro\'yxatini beradi', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq @sardor_k kromkani tekshir 16:00'), T('2026-12-10T05:00:00Z'));
  yuborilgan.length = 0;
  assert.strictEqual(await tp.handleText(EGA, '/topshiriqlar'), true);
  assert.match(yuborilgan[0][2], /kromkani tekshir/);
  assert.match(yuborilgan[0][2], /Ish guruhi/);
});

const tpOchiq = () => tp.ochiqlar()[0];
const egaBosdi = (data) => tp.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 1, chat: { id: Number(EGA) } } });

test('/topshiriqlar ro\'yxatida har topshiriqqa ❌ bekor, ⏰ +1 soat, 📅 ertaga tugmalari bor', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq @sardor_k kromkani tekshir 16:00'), T('2026-12-10T05:00:00Z'));
  yuborilgan.length = 0;
  await tp.handleText(EGA, '/topshiriqlar');
  const t = JSON.stringify(yuborilgan[0][3]);
  const id = tpOchiq().id;
  assert.match(t, new RegExp(`tp:x:${id}`));
  assert.match(t, new RegExp(`tp:s:${id}`));
  assert.match(t, new RegExp(`tp:e:${id}`));
});

test('❌ bekor qilinsa topshiriq yopiladi va guruhdagi xabar yangilanadi', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq @sardor_k kromkani tekshir 16:00'), T('2026-12-10T05:00:00Z'));
  const id = tpOchiq().id;
  yuborilgan.length = 0;
  assert.strictEqual(await egaBosdi(`tp:x:${id}`), true);
  assert.strictEqual(tp.ochiqlar().length, 0);
  assert.ok(yuborilgan.some((x) => x[0] === 'edit' && x[1] === String(guruh.id) && /Bekor qilindi/.test(x[2])));
});

test('⏰ +1 soat muddatni cho\'zadi va eslatma qayta ishlaydi; xodim bu tugmani bosa olmaydi', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq @sardor_k kromkani tekshir 16:00'), T('2026-12-10T05:00:00Z'));
  const k = tpOchiq();
  await tp.vaqtTekshir(T('2026-12-10T11:00:30Z')); // eslatildi
  const eski = k.muddat;
  await tp.handleCallback({ id: 'q', data: `tp:s:${k.id}`, from: { id: 42, username: 'sardor_k' }, message: { message_id: 1, chat: { id: 42 } } });
  assert.strictEqual(tpOchiq().muddat, eski); // xodim cho'za olmaydi
  await egaBosdi(`tp:s:${k.id}`);
  assert.ok(tpOchiq().muddat >= Date.now() + 59 * 60e3);
  assert.ok(!tpOchiq().eslatildi);
});

test('📅 ertaga — muddat ertangi kunning shu soatiga o\'tadi', async () => {
  yangi();
  await tp.handleGroupMessage(buyruq('/topshiriq @sardor_k kromkani tekshir 16:00'), T('2026-12-10T05:00:00Z'));
  const k = tpOchiq();
  await egaBosdi(`tp:e:${k.id}`);
  const t = new Date(tpOchiq().muddat + 5 * 3600e3);
  assert.strictEqual(t.getUTCHours(), 16);
  assert.ok(tpOchiq().muddat > Date.now());
});

// 📊 /bajarganlari - xodim bajargan ishlar ro'yxati (egasiga, shaxsiy chatda)
const bajarsin = async (kimdan, matn, now) => {
  await tp.handleGroupMessage(buyruq(`/topshiriq ${matn}`, { reply_to_message: { message_id: 5, from: kimdan, text: 'x' } }), now);
  const k = tp.ochiqlar().find((x) => x.matn === matn.replace(/\s+\d{1,2}:\d{2}$/, ''));
  await tp.handleCallback({ id: 'c', data: `tp:ok:${k.id}`, from: kimdan, message: { message_id: 950, chat: guruh } });
};

test('📊 guruhda xodim xabariga reply qilib /bajarganlari - faqat uning bajargan ishlari egasiga boradi', async () => {
  yangi();
  const boshqa = { id: 77, first_name: 'Sardor', username: 'sardor_k' };
  await bajarsin(ishchi, 'stol oyoqlarini kes 15:00', T('2026-12-10T05:00:00Z'));
  await bajarsin(boshqa, 'omborni tartibla 16:00', T('2026-12-10T05:00:00Z'));
  await tp.handleGroupMessage(buyruq('/topshiriq kromkani tekshir 17:00', { reply_to_message: { message_id: 5, from: ishchi, text: 'x' } }), T('2026-12-10T05:00:00Z')); // ochiq - ro'yxatga kirmaydi
  yuborilgan.length = 0;
  assert.strictEqual(await tp.handleGroupMessage(buyruq('/bajarganlari', { reply_to_message: { message_id: 8, from: ishchi, text: 'salom' } })), true);
  const s = yuborilgan.find((x) => x[0] === 'send' && x[1] === EGA);
  assert.match(s[2], /Bobur/);
  assert.match(s[2], /stol oyoqlarini kes/);
  assert.doesNotMatch(s[2], /omborni tartibla/);
  assert.doesNotMatch(s[2], /kromkani tekshir/);
  assert.ok(!yuborilgan.some((x) => x[0] === 'send' && x[1] === String(guruh.id))); // guruhga hech narsa yozilmaydi
  assert.ok(yuborilgan.some((x) => x[0] === 'api' && x[1] === 'deleteMessage'));
  // xodim o'zi yozsa - buyruq emas
  assert.strictEqual(await tp.handleGroupMessage({ ...buyruq('/bajarganlari', { reply_to_message: { message_id: 8, from: boshqa, text: 'x' } }), from: ishchi }), false);
});

test('📊 shaxsiy chatda /bajarganlari @username; bajargani yo\'q bo\'lsa shuni aytadi', async () => {
  yangi();
  await bajarsin(ishchi, 'stol oyoqlarini kes 15:00', T('2026-12-10T05:00:00Z'));
  yuborilgan.length = 0;
  assert.strictEqual(await tp.handleText(EGA, '/bajarganlari @Bobur_usta'), true);
  assert.match(yuborilgan[0][2], /stol oyoqlarini kes/);
  assert.match(yuborilgan[0][2], /Ish guruhi/);
  yuborilgan.length = 0;
  await tp.handleText(EGA, '/bajarganlari @sardor_k');
  assert.match(yuborilgan[0][2], /bajarilgan topshiriq yo'q/i);
  yuborilgan.length = 0;
  await tp.handleText(EGA, '/bajarganlari');
  assert.match(yuborilgan[0][2], /@username/);
});

test('📊 bajarilgan topshiriqlar 30 kun saqlanadi (7 kunda o\'chib ketmaydi)', async () => {
  yangi();
  const now = Date.now();
  await bajarsin(ishchi, 'stol oyoqlarini kes 15:00', now);
  await tp.vaqtTekshir(now + 10 * 24 * 3600e3);
  yuborilgan.length = 0;
  await tp.handleText(EGA, '/bajarganlari @bobur_usta');
  assert.match(yuborilgan[0][2], /stol oyoqlarini kes/);
});
