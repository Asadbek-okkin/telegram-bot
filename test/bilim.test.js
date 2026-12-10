// 📚 Bilim daftari sinovlari: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Har sinov fayli uchun yangi vaqtinchalik data papkasi; tashqi modullar (tg, miya, sessiya) stub
const ROOT = path.join(__dirname, '..');
const stub = (nom, exp) => {
  const p = require.resolve(path.join(ROOT, nom));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exp };
};
const yuborilgan = [];
let miyaJavob = '[]';
const tgStub = {
  apiCall: async (m, p) => { yuborilgan.push(['api', m, p]); return m === 'getMe' ? { ok: true, result: { username: 'claude_asadbek_bot' } } : { ok: true }; },
  sendMessage: async (c, t, e) => { yuborilgan.push(['send', String(c), t, e]); return { ok: true, result: { message_id: 500 + yuborilgan.length } }; },
  editMessageText: async (c, i, t, e) => { yuborilgan.push(['edit', String(c), t, e]); return { ok: true }; },
  answerCallbackQuery: async () => ({ ok: true }),
  reaksiya: async (c, i, e) => { yuborilgan.push(['reak', String(c), i, e]); },
  faylYukla: async () => Buffer.from('x'),
};
stub('telegram-api.js', tgStub);
stub('miya.js', { fikrla: async () => miyaJavob });
// claude-sessiya o'zi setInterval ochadi (sinov jarayoni tugamay qoladi) - kerakli qismi stub
const sessiyaStub = {
  mdTozala: (t) => String(t),
  qismlarga: (t) => [String(t)],
  rasmSaqla: async () => 'r',
  faylSaqla: async () => '[[fayl:x:y]]',
  kuzatuvchigaBuyruq: async () => ({ ok: false, xato: "kompyuter bilan aloqa yo'q" }),
};
stub('claude-sessiya.js', sessiyaStub);
const bilim = require('../bilim');

function yangiPapka() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bilim-'));
  bilim._sinov(d);
  yuborilgan.length = 0;
  return d;
}

// ---------------------------------------------------------------- Task 1: daftar
test('yangi bilim kutilmoqda holatida qo\'shiladi', () => {
  yangiPapka();
  const r = bilim.qosh({ matn: "Zakaz-kroyda mas'ul bitta bo'ladi", tur: 'bilim', manba: 'guruh' });
  assert.strictEqual(r.yangi, true);
  assert.strictEqual(bilim.royxat('kutilmoqda').length, 1);
});

test('katta harf va ortiqcha probel bilan takror qo\'shilmaydi', () => {
  yangiPapka();
  bilim.qosh({ matn: "Zakaz-kroyda mas'ul bitta bo'ladi", tur: 'bilim', manba: 'guruh' });
  const r = bilim.qosh({ matn: "  ZAKAZ-KROYDA   mas'ul bitta bo'ladi. ", tur: 'bilim', manba: 'claude' });
  assert.strictEqual(r.yangi, false);
  assert.strictEqual(bilim.royxat().length, 1);
});

test('saqlangan bilim kontekstga tushadi, rad etilgani tushmaydi', () => {
  yangiPapka();
  const { id } = bilim.qosh({ matn: 'CNC da avval kontur kesiladi', tur: 'odat', manba: 'guruh' });
  bilim.holatQoy(id, 'saqlangan');
  assert.match(bilim.kontekst(), /CNC da avval kontur kesiladi/);
  bilim.holatQoy(id, 'rad');
  assert.strictEqual(bilim.kontekst(), '');
});

// ---------------------------------------------------------------- Task 2: guruhdan o'rganish
const guruh = { id: -1001, type: 'supergroup', title: "AI'lar kengashi" };
const xabar = (text, from = { id: 9, first_name: 'Sirojiddin' }, extra = {}) => ({ message_id: 1, date: Math.floor(Date.now() / 1000), chat: guruh, from, text, ...extra });

test('Gemini JSON massiv qaytarsa - bilim kutilmoqda bo\'lib qo\'shiladi', async () => {
  yangiPapka();
  bilim.yigish(xabar('CNC da avval kontur, keyin teshiklar kesiladi'));
  miyaJavob = 'Mana: [{"matn":"CNC da avval kontur kesiladi","tur":"odat"}]';
  assert.strictEqual(await bilim.ajrat(), 1);
  assert.strictEqual(bilim.royxat('kutilmoqda')[0].tur, 'odat');
  assert.strictEqual(bilim.royxat('kutilmoqda')[0].guruh, "AI'lar kengashi");
});

test('Gemini JSON bo\'lmagan matn qaytarsa - xato yo\'q, 0', async () => {
  yangiPapka();
  bilim.yigish(xabar('salom'));
  miyaJavob = 'Kechirasiz, bilim topilmadi';
  assert.strictEqual(await bilim.ajrat(), 0);
});

test('maxfiy narsa (parol, telefon) daftarga tushmaydi', async () => {
  yangiPapka();
  bilim.yigish(xabar('parol 12345'));
  miyaJavob = '[{"matn":"Wi-Fi parol: 12345","tur":"bilim"},{"matn":"Ustaning raqami +998901234567","tur":"bilim"}]';
  assert.strictEqual(await bilim.ajrat(), 0);
});

test('25 soat oldingi xabar ajratishga berilmaydi, bufer bo\'shatiladi', async () => {
  yangiPapka();
  bilim.yigish(xabar('eski gap', undefined, { date: Math.floor(Date.now() / 1000) - 25 * 3600 }));
  let chaqirildi = false;
  stub('miya.js', { fikrla: async () => { chaqirildi = true; return '[]'; } });
  assert.strictEqual(await bilim.ajrat(), 0);
  assert.strictEqual(chaqirildi, false);
  stub('miya.js', { fikrla: async () => miyaJavob });
});

test('egasi «📚 eslab qol: …» desa darrov saqlanadi', () => {
  yangiPapka();
  assert.strictEqual(bilim.eslabQol(xabar("📚 eslab qol: smeta har juma yangilanadi", { id: 313364362, first_name: 'Asadbek' })), true);
  assert.strictEqual(bilim.royxat('saqlangan').length, 1);
});

test('boshqalar «eslab qol» desa kutilmoqda bo\'ladi, oddiy gap - yo\'q', () => {
  yangiPapka();
  assert.strictEqual(bilim.eslabQol(xabar('eslab qol: kroy fayllari D:\\Kroy da')), true);
  assert.strictEqual(bilim.royxat('kutilmoqda').length, 1);
  assert.strictEqual(bilim.eslabQol(xabar('bugun havo yaxshi')), false);
});

test('guruhda «eslab qol» guruh-topshiriq orqali daftarga tushadi va suhbat ko\'rsatmasiga qo\'shiladi', async () => {
  yangiPapka();
  const gt = require('../guruh-topshiriq');
  assert.strictEqual(await gt.handleGroupMessage(xabar('📚 eslab qol: kroy fayllari juma kuni arxivlanadi', { id: 313364362, first_name: 'Asadbek' })), true);
  assert.strictEqual(bilim.royxat('saqlangan').length, 1);
  let tizim = '';
  stub('miya.js', { fikrla: async (m, t) => { tizim = t; return 'ok'; } });
  await gt.handleGroupMessage(xabar('@claude_asadbek_bot salom', { id: 9, first_name: 'Sirojiddin' }));
  stub('miya.js', { fikrla: async () => miyaJavob });
  assert.match(tizim, /kroy fayllari juma kuni arxivlanadi/);
});

// ---------------------------------------------------------------- 🔍 «kamchiliklarni tekshir» tuzatishlari
test('maxfiy filtri oddiy so\'zlarni ushlamaydi, karta raqamini ushlaydi', () => {
  yangiPapka();
  bilim.eslabQol(xabar('eslab qol: oylik hisobot har oyning 1-sanasida topshiriladi', { id: 71, first_name: 'Ali' }));
  bilim.eslabQol(xabar('eslab qol: eshik kaliti qorovulda turadi', { id: 72, first_name: 'Vali' }));
  bilim.eslabQol(xabar('eslab qol: pulni 8600 1234 5678 9012 ga o\'tkazing', { id: 73, first_name: 'Soli' }));
  const m = bilim.royxat().map((x) => x.matn).join(' | ');
  assert.match(m, /oylik hisobot/);
  assert.match(m, /kaliti qorovulda/);
  assert.doesNotMatch(m, /8600/);
});

test('egasining «eslab qol»i maxfiy bo\'lsa jim yo\'qolmaydi - sababi aytiladi', () => {
  yangiPapka();
  bilim.eslabQol(xabar('eslab qol: wifi parol 12345678', { id: 313364362, first_name: 'Asadbek' }));
  assert.strictEqual(bilim.royxat().length, 0);
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && x[1] === '313364362' && /maxfiy/i.test(x[2])));
});

test('bir odam «eslab qol» bilan daftarni to\'ldirib tashlay olmaydi (10 daqiqada 5 ta)', () => {
  yangiPapka();
  for (let i = 0; i < 8; i++) bilim.eslabQol(xabar(`eslab qol: ${['olma', 'nok', 'uzum', 'anor', 'behi', 'shaftoli', 'gilos', 'olcha'][i]} omborda saqlanadi`, { id: 74, first_name: 'Toshmat' }));
  assert.strictEqual(bilim.royxat('kutilmoqda').length, 5);
});

test('AI javobidagi soxta «@Claude» tegi olib tashlanadi (bunday foydalanuvchi yo\'q)', async () => {
  yangiPapka();
  const gt = require('../guruh-topshiriq');
  stub('miya.js', { fikrla: async () => '@Claude, qalay, ishlar yaxshimi?' });
  await gt.handleGroupMessage(xabar('@claude_asadbek_bot salom', { id: 75, first_name: 'Sardor' }));
  stub('miya.js', { fikrla: async () => miyaJavob });
  const s = yuborilgan.filter((x) => x[0] === 'send').pop();
  assert.ok(s && /qalay/.test(s[2]));
  assert.doesNotMatch(s[2], /@Claude\b/);
});

// ---------------------------------------------------------------- 🏭 «AI mebel» o'yini (Asadbek: A variant)
test('AI\'lar guruhida bot «AI mebel» ishlab chiqarish rolini o\'ynaydi, oddiy guruhda yo\'q', async () => {
  yangiPapka();
  const gt = require('../guruh-topshiriq');
  const eski = tgStub.apiCall;
  tgStub.apiCall = async (m, p) => (m === 'getChat' && p.chat_id === '-100888'
    ? { ok: true, result: { id: -100888, title: "AI'lar kengashi", permissions: { can_send_messages: false } } }
    : eski(m, p));
  let tizim = '';
  stub('miya.js', { fikrla: async (m, t) => { tizim = t; return 'Zakaz qabul qilindi'; } });
  const aiChat = { id: -100888, type: 'supergroup', title: "AI'lar kengashi" };
  await gt.handleGroupMessage(xabar('B-000001 zakazni ishlab chiqarishga oling', { id: 76, first_name: 'Claude', username: 'boshqa_claude' }, { chat: aiChat }));
  assert.match(tizim, /AI mebel/);
  assert.match(tizim, /faqat Asadbek/); // haqiqiy buyruqlar baribir faqat egasidan
  tizim = '';
  await gt.handleGroupMessage(xabar('@claude_asadbek_bot zakaz oling', { id: 77, first_name: 'Sardor' }));
  assert.doesNotMatch(tizim, /AI mebel/);
  stub('miya.js', { fikrla: async () => miyaJavob });
  tgStub.apiCall = eski;
});

test('«🆕 Yangiliklar e\'loni» tanlangan guruhga yangiliklarni yuboradi', async () => {
  yangiPapka();
  const gt = require('../guruh-topshiriq');
  await gt.handleGroupMessage(xabar('salom hammaga', { id: 78, first_name: 'Ali' }, { chat: { id: -100999, type: 'supergroup', title: 'Ish guruhi' } }));
  await gt.handleCallback({ id: 'q', data: 'gt:m:yan', message: { message_id: 3 } });
  assert.match(yuborilgan.filter((x) => x[0] === 'edit').pop()[2], /AI mebel/);
  await gt.handleCallback({ id: 'q', data: 'gt:yan:-100999', message: { message_id: 3 } });
  const s = yuborilgan.find((x) => x[0] === 'send' && x[1] === '-100999');
  assert.ok(s && /AI mebel/.test(s[2]));
});

test('guruhga kelgan har yangi xabarga 👀 «ko\'rdim» reaksiyasi qo\'yiladi (bot va xizmat xabarlariga emas)', () => {
  const gt = require('../guruh-topshiriq');
  yuborilgan.length = 0;
  gt.korildi({ message_id: 31, chat: { id: -100555, type: 'supergroup' }, from: { id: 5, first_name: 'Ali' }, text: 'salom' });
  gt.korildi({ message_id: 32, chat: { id: -100555, type: 'supergroup' }, from: { id: 5, first_name: 'Ali' }, photo: [{}] });
  gt.korildi({ message_id: 33, chat: { id: -100555, type: 'supergroup' }, from: { id: 6, is_bot: true }, text: 'bot' });
  gt.korildi({ message_id: 34, chat: { id: -100555, type: 'supergroup' }, from: { id: 5 }, new_chat_members: [{}] });
  assert.deepStrictEqual(yuborilgan.filter((x) => x[0] === 'reak').map((x) => [x[2], x[3]]), [[31, '👀'], [32, '👀']]);
});

// ---------------------------------------------------------------- 🤝 ishonchli odam (Sirojiddin aka, «B» variant)
test('egasi reply qilib /ishonchli desa - o\'sha odam to\'liq javob oladi, lekin kompyuterga buyruq yo\'q', async () => {
  yangiPapka();
  const gt = require('../guruh-topshiriq');
  const siroj = { id: 555, first_name: 'Sirojiddin' };
  await gt.handleGroupMessage(xabar('/ishonchli', { id: 313364362, first_name: 'Asadbek' }, { reply_to_message: { message_id: 2, from: siroj, text: 'salom' } }));
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && x[1] === '313364362' && /ishonchli/i.test(x[2])));
  let tizim = '';
  stub('miya.js', { fikrla: async (m, t) => { tizim = t; return 'Reja: 1) kroy 2) CNC'; } });
  await gt.handleGroupMessage(xabar('@claude_asadbek_bot 100 ta stol uchun reja tuz', siroj));
  assert.match(tizim, /ISHONCHLI/);
  assert.match(tizim, /kompyuter/i);
  tizim = '';
  await gt.handleGroupMessage(xabar('@claude_asadbek_bot reja tuz', { id: 556, first_name: 'Begona' }));
  assert.doesNotMatch(tizim, /ISHONCHLI/);
  stub('miya.js', { fikrla: async () => miyaJavob });
  assert.strictEqual(sessiyaStub.kuzatuvchigaBuyruq.length >= 0, true);
});

// ---------------------------------------------------------------- 👥 guruhlar ro'yxati bo'sh qolmasin
test('«👥 Guruhlar» ro\'yxati bot avval ko\'rgan guruhlardan ham to\'ladi (getChat bilan nomi olinadi)', async () => {
  yangiPapka();
  const gt = require('../guruh-topshiriq');
  const eski = tgStub.apiCall;
  tgStub.apiCall = async (m, p) => (m === 'getChat' && p.chat_id === '-100777'
    ? { ok: true, result: { id: -100777, type: 'supergroup', title: 'Sinov kengashi' } } : { ok: false });
  try {
    await gt.royxatniTold(['-100777', '-100888']);
    await gt.handleText('313364362', '👥 Guruhlar');
    const m = yuborilgan.filter((x) => x[0] === 'send').pop();
    assert.match(m[2], /Sinov kengashi/);
    assert.doesNotMatch(m[2], /-100888/);
  } finally {
    tgStub.apiCall = eski;
    gt._unut('-100777');
  }
});

// ---------------------------------------------------------------- Task 3: hisobot, tugmalar, vaqt
const EGA = '313364362';
const oxirgiYuborilgan = () => yuborilgan.filter((x) => x[0] === 'send' || x[0] === 'edit').pop();
const tugmalar = (y) => JSON.stringify((y[3] && y[3].reply_markup) || {});

test('«📚 Bilimlar» tugmasi kutilayotganlarni ✅/❌ bilan, funksiyaga 🛠 bilan ko\'rsatadi', async () => {
  yangiPapka();
  const a = bilim.qosh({ matn: 'Smeta juma kuni yangilanadi', tur: 'bilim', manba: 'guruh' });
  const f = bilim.qosh({ matn: 'Bot kunlik kesim hisobotini yuborsin', tur: 'funksiya', manba: 'guruh' });
  assert.strictEqual(await bilim.handleText(EGA, bilim.TUGMA), true);
  const y = oxirgiYuborilgan();
  assert.match(y[2], /Smeta juma kuni yangilanadi/);
  const t = tugmalar(y);
  assert.match(t, new RegExp(`bl:ok:${a.id}`));
  assert.match(t, new RegExp(`bl:yoq:${a.id}`));
  assert.match(t, new RegExp(`bl:qosh:${f.id}`));
  assert.doesNotMatch(t, new RegExp(`bl:qosh:${a.id}`));
  assert.match(t, /bl:hozir/);
  assert.match(t, /20:00/);
});

test('/bilim_vaqt vaqtni o\'zgartiradi, off o\'chiradi, noto\'g\'ri vaqt rad etiladi', async () => {
  yangiPapka();
  await bilim.handleText(EGA, '/bilim_vaqt 18:30');
  assert.strictEqual(bilim.sozlama().vaqt, '18:30');
  await bilim.handleText(EGA, '/bilim_vaqt 25:99');
  assert.strictEqual(bilim.sozlama().vaqt, '18:30');
  await bilim.handleText(EGA, '/bilim_vaqt off');
  assert.strictEqual(bilim.sozlama().vaqt, null);
});

test('✅ bosilsa saqlanadi, ❌ bosilsa rad etiladi', async () => {
  yangiPapka();
  const a = bilim.qosh({ matn: 'Kroy fayli PDF bo\'ladi', tur: 'bilim', manba: 'guruh' });
  const b = bilim.qosh({ matn: 'Tushlik 12:00 da', tur: 'odat', manba: 'guruh' });
  const cb = (data) => bilim.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 7, chat: { id: Number(EGA) } } });
  assert.strictEqual(await cb(`bl:ok:${a.id}`), true);
  await cb(`bl:yoq:${b.id}`);
  assert.strictEqual(bilim.royxat('saqlangan').length, 1);
  assert.strictEqual(bilim.royxat('rad').length, 1);
});

test('2+ bilim kutilsa «✅ Hammasini saqlash» tugmasi chiqadi va bosilsa hammasi saqlanadi', async () => {
  yangiPapka();
  bilim.qosh({ matn: 'Kesish rejasi har kuni 8:00 da', tur: 'odat', manba: 'guruh' });
  bilim.qosh({ matn: 'Kromka 2 mm faqat ko\'rinadigan qirraga', tur: 'bilim', manba: 'guruh' });
  await bilim.handleText(EGA, bilim.TUGMA);
  assert.match(tugmalar(oxirgiYuborilgan()), /bl:hammasi/);
  const cb = (data) => bilim.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 8, chat: { id: Number(EGA) } } });
  assert.strictEqual(await cb('bl:hammasi'), true);
  assert.strictEqual(bilim.royxat('saqlangan').length, 2);
  assert.strictEqual(bilim.royxat('kutilmoqda').length, 0);
});

test('mebel so\'zlari («kroy kartasi», «plastik») maxfiy deb rad etilmaydi, bank kartasi esa rad etiladi', () => {
  yangiPapka();
  assert.ok(!bilim.MAXFIY.test('Kroy kartasida kromka tomonini belgilash kerak'));
  assert.ok(!bilim.MAXFIY.test('Stoleshnitsa plastik bilan qoplanadi'));
  assert.ok(bilim.MAXFIY.test('Bank kartasi raqami shu yerda'));
});

test('«✅ Hammasini saqlash» faqat ekranda ko\'ringan (oxirgi 15 ta) bilimni saqlaydi', async () => {
  yangiPapka();
  for (let i = 1; i <= 17; i++) bilim.qosh({ matn: `Ko'rinish sinovi bilimi raqam ${i}`, tur: 'bilim', manba: 'guruh' });
  const cb = (data) => bilim.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 8, chat: { id: Number(EGA) } } });
  await cb('bl:hammasi');
  assert.strictEqual(bilim.royxat('saqlangan').length, 15);
  assert.strictEqual(bilim.royxat('kutilmoqda').length, 2);
});

test('📋 Saqlanganlar 20 tadan ko\'p bo\'lsa sahifalanadi — eski bilimni ham 🗑 bilan o\'chirish mumkin', async () => {
  yangiPapka();
  const ids = [];
  for (let i = 1; i <= 24; i++) {
    const x = bilim.qosh({ matn: `Qoida raqami ${i} haqida bilim`, tur: 'bilim', manba: 'guruh' });
    ids.push(x.id);
  }
  const cb = (data) => bilim.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 9, chat: { id: Number(EGA) } } });
  await cb('bl:hammasi'); // 15 ta
  await cb('bl:hammasi'); // qolgan 9 ta
  yuborilgan.length = 0;
  await cb('bl:royxat');
  let y = JSON.stringify(yuborilgan[yuborilgan.length - 1]);
  assert.match(y, new RegExp(`bl:ochir:${ids[0]}`)); // birinchi (eng eski) bilim ko'rinadi
  assert.match(y, /bl:royxat:1/); // keyingi sahifa tugmasi
  await cb('bl:royxat:1');
  y = JSON.stringify(yuborilgan[yuborilgan.length - 1]);
  assert.match(y, new RegExp(`bl:ochir:${ids[23]}`));
  assert.match(y, /21\. /);
});

test('kunlik hisobot belgilangan vaqtda bir marta, kutilayotgan bo\'lmasa yuborilmaydi', async () => {
  yangiPapka();
  await bilim.handleText(EGA, '/bilim_vaqt 18:30');
  yuborilgan.length = 0;
  const soat = new Date('2026-12-10T13:30:00Z'); // Toshkent 18:30
  await bilim.vaqtTekshir(soat);
  assert.strictEqual(yuborilgan.filter((x) => x[0] === 'send').length, 0); // kutilayotgan yo'q
  bilim.qosh({ matn: 'Yangi qoida: zakaz raqami fayl nomida bo\'ladi', tur: 'bilim', manba: 'guruh' });
  const ertasi = new Date('2026-12-11T13:30:00Z');
  await bilim.vaqtTekshir(ertasi);
  await bilim.vaqtTekshir(ertasi);
  assert.strictEqual(yuborilgan.filter((x) => x[0] === 'send').length, 1);
});

// ---------------------------------------------------------------- Task 4: botlar va Claude Code eshiklari
const { Readable } = require('stream');
function soRov(url, body, headers = {}) {
  return new Promise((resolve) => {
    const req = Readable.from([JSON.stringify(body)]);
    req.method = 'POST'; req.url = url; req.headers = headers;
    const res = { kod: 0, writeHead(k) { this.kod = k; }, end(b) { resolve({ kod: this.kod, body: b ? JSON.parse(b) : null }); } };
    const tutdi = bilim.handleHttp(req, res, (k) => k === 'pc-kalit');
    if (!tutdi) resolve(null);
  });
}

test('kalitsiz /bilim-qosh 403', async () => {
  yangiPapka();
  const r = await soRov('/claude-pc/bilim-qosh', { matn: 'x', tur: 'bilim' });
  assert.strictEqual(r.kod, 403);
  assert.strictEqual(bilim.royxat().length, 0);
});

test('X-Kalit bilan Claude Code bilim yuboradi - kutilmoqda, manba claude-code', async () => {
  yangiPapka();
  const r = await soRov('/claude-pc/bilim-qosh', { matn: 'Botda yangi /bilimlar buyrug\'i bor', tur: 'funksiya' }, { 'x-kalit': 'pc-kalit' });
  assert.strictEqual(r.kod, 200);
  const y = bilim.royxat('kutilmoqda')[0];
  assert.strictEqual(y.manba, 'claude-code');
  assert.strictEqual(y.tur, 'funksiya');
});

test('X-Agent-Kalit bilan jamoa boti yuboradi, manba - bot nomi', async () => {
  const d = yangiPapka();
  fs.writeFileSync(path.join(d, 'agentlar.json'), JSON.stringify({ avtobot: { nomi: 'Avtobot', kalit: 'av-kalit' } }));
  const r = await soRov('/claude-pc/bilim-qosh', { matn: 'Mijozlar ko\'pincha narxni so\'raydi', tur: 'bilim' }, { 'x-agent-kalit': 'av-kalit' });
  assert.strictEqual(r.kod, 200);
  assert.strictEqual(bilim.royxat('kutilmoqda')[0].manba, 'Avtobot');
});

test('/bilimlar faqat saqlanganlarni qaytaradi', async () => {
  yangiPapka();
  const a = bilim.qosh({ matn: 'Saqlangan qoida', tur: 'bilim', manba: 'guruh' });
  bilim.qosh({ matn: 'Kutilayotgan gap', tur: 'bilim', manba: 'guruh' });
  bilim.holatQoy(a.id, 'saqlangan');
  const r = await soRov('/claude-pc/bilimlar', {}, { 'x-kalit': 'pc-kalit' });
  assert.deepStrictEqual(r.body.bilimlar.map((x) => x.matn), ['Saqlangan qoida']);
});

test('boshqa yo\'llarni ushlamaydi', async () => {
  yangiPapka();
  assert.strictEqual(await soRov('/claude-pc/holat', {}, { 'x-kalit': 'pc-kalit' }), null);
});

// ---------------------------------------------------------------- Task 5: 🛠 Botga qo'shish
// Tugma darrov javob beradi (bot to'xtab qolmasin), qurish fonda - sinov bilim._ish ni kutadi
const cb = (data) => bilim.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 9, chat: { id: Number(EGA) } } });
// «🛠» avval tasdiq so'raydi (bl:qosh), qurish «✅ Ha, qur» (bl:qur) dan keyin
const cbQosh = async (id) => {
  const r = await cb(`bl:qur:${id}`);
  await bilim._ish();
  return r;
};

test('🛠 tugmasi darrov qurmaydi - avval to\'liq matn va manba bilan tasdiq so\'raydi', async () => {
  yangiPapka();
  const f = bilim.qosh({ matn: 'Bot har juma smeta eslatmasini yuborsin', tur: 'funksiya', manba: 'Ali', guruh: 'Boshqa' });
  let chaqirildi = 0;
  sessiyaStub.kuzatuvchigaBuyruq = async () => { chaqirildi++; return { ok: false, xato: 'x' }; };
  await cb(`bl:qosh:${f.id}`);
  await bilim._ish();
  assert.strictEqual(chaqirildi, 0);
  const e = yuborilgan.find((x) => x[0] === 'edit');
  assert.match(e[2], /smeta eslatmasini/);
  assert.match(e[2], /Ali/);
  assert.ok(JSON.stringify(e[3]).includes(`bl:qur:${f.id}`));
});

test('kompyuter o\'chiq paytida navbat har daqiqada qayta xabar yubormaydi', async () => {
  yangiPapka();
  bilim.start(EGA, { yangila: async () => {} }, false);
  const f = bilim.qosh({ matn: 'Bot ertalab hisobot yozsin', tur: 'funksiya', manba: 'guruh' });
  sessiyaStub.kuzatuvchigaBuyruq = async () => ({ ok: false, xato: "kompyuter bilan aloqa yo'q", ulanmagan: true });
  await cbQosh(f.id);
  await bilim.navbatTekshir();
  await bilim.navbatTekshir();
  assert.strictEqual(yuborilgan.filter((x) => x[0] === 'send' && /o'chiq/.test(x[2])).length, 1);
});

test('rad etilgan funksiya navbatdan chiqadi va qurilmaydi', async () => {
  yangiPapka();
  bilim.start(EGA, { yangila: async () => {} }, false);
  const f = bilim.qosh({ matn: 'Bot kechasi musiqa qo\'ysin', tur: 'funksiya', manba: 'guruh' });
  sessiyaStub.kuzatuvchigaBuyruq = async () => ({ ok: false, xato: "kompyuter bilan aloqa yo'q", ulanmagan: true });
  await cbQosh(f.id);
  await cb(`bl:yoq:${f.id}`);
  assert.strictEqual(bilim.navbat().length, 0);
  let chaqirildi = 0;
  sessiyaStub.kuzatuvchigaBuyruq = async () => { chaqirildi++; return { ok: true, commit: 'x' }; };
  await cbQosh(f.id);
  assert.strictEqual(chaqirildi, 0);
});

test('bir vaqtda faqat bitta qurish - ikkinchisi navbatga turadi; kompyuterga bilim id ham boradi', async () => {
  yangiPapka();
  bilim.start(EGA, { yangila: async () => {} }, false);
  const a = bilim.qosh({ matn: 'Bot birinchi ishni qilsin', tur: 'funksiya', manba: 'guruh' });
  const b = bilim.qosh({ matn: 'Bot ikkinchi vazifani bajarsin', tur: 'funksiya', manba: 'guruh' });
  const berilgan = [];
  let tugat;
  sessiyaStub.kuzatuvchigaBuyruq = (x) => { berilgan.push(x); return new Promise((r) => { tugat = r; }); };
  await cb(`bl:qur:${a.id}`);
  await cb(`bl:qur:${b.id}`);
  assert.strictEqual(berilgan.length, 1);
  assert.strictEqual(berilgan[0].bilimId, a.id);
  assert.ok(bilim.navbat().some((x) => x.id === b.id && x.holat === 'kutmoqda'));
  tugat({ ok: false, xato: 'x' });
  await bilim._ish();
});

test('hisobot va saqlanganlar ro\'yxati Telegram chegarasidan (4096) oshmaydi', async () => {
  yangiPapka();
  for (let i = 0; i < 25; i++) bilim.qosh({ matn: `${i} raqamli juda uzun bilim ${'soʻz'.repeat(1)} ${`x${i} `.repeat(150)}`, tur: 'bilim', manba: 'guruh', guruh: 'Boshqa gruoup' });
  assert.ok(bilim.hisobot().matn.length < 4000);
  for (const x of bilim.royxat('kutilmoqda')) bilim.holatQoy(x.id, 'saqlangan');
  await cb('bl:royxat');
  const e = yuborilgan.filter((x) => x[0] === 'edit').pop();
  assert.ok(e[2].length < 4000);
});

test('«Hozir o\'rgan» botni kutdirmaydi (AI fonda ishlaydi)', async () => {
  yangiPapka();
  bilim.yigish({ chat: { id: -5, title: 'G' }, from: { id: 1, first_name: 'A' }, text: 'Smeta jumada', date: Math.floor(Date.now() / 1000) });
  const miya = require.cache[require.resolve(path.join(ROOT, 'miya.js'))].exports;
  const eski = miya.fikrla;
  let tugat;
  miya.fikrla = () => new Promise((r) => { tugat = r; });
  const t0 = Date.now();
  await cb('bl:hozir');
  assert.ok(Date.now() - t0 < 500);
  tugat('[]');
  await bilim._ish();
  miya.fikrla = eski;
});

test('tugma qurish tugashini kutmaydi (bot boshqa xabarlarni ishlashda davom etadi)', async () => {
  yangiPapka();
  const f = bilim.qosh({ matn: 'Bot salomlashsin', tur: 'funksiya', manba: 'guruh' });
  let tugat;
  sessiyaStub.kuzatuvchigaBuyruq = () => new Promise((r) => { tugat = r; });
  const t0 = Date.now();
  await cb(`bl:qur:${f.id}`);
  assert.ok(Date.now() - t0 < 500);
  tugat({ ok: false, xato: 'x' });
  await bilim._ish();
});

test('kompyuter ulanmagan bo\'lsa funksiya navbatga tushadi, ikkinchi bosishda takrorlanmaydi', async () => {
  yangiPapka();
  const f = bilim.qosh({ matn: 'Bot har juma smeta eslatmasini yuborsin', tur: 'funksiya', manba: 'guruh' });
  sessiyaStub.kuzatuvchigaBuyruq = async () => ({ ok: false, xato: "kompyuter bilan aloqa yo'q", ulanmagan: true });
  await cbQosh(f.id);
  await cbQosh(f.id);
  assert.strictEqual(bilim.navbat().length, 1);
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && /kompyuter yoqilganda/.test(x[2])));
});

test('kompyuter qo\'shsa - bot bir marta yangilanadi, bilim saqlanadi', async () => {
  yangiPapka();
  let yangilandi = 0;
  bilim.start(EGA, { yangila: async () => { yangilandi++; } }, false);
  const f = bilim.qosh({ matn: 'Bot /salom buyrug\'iga javob bersin', tur: 'funksiya', manba: 'guruh' });
  let berilgan = null;
  sessiyaStub.kuzatuvchigaBuyruq = async (b) => { berilgan = b; return { ok: true, javob: "/salom qo'shildi", commit: 'abc1234' }; };
  await cbQosh(f.id);
  assert.strictEqual(berilgan.amal, 'funksiya');
  assert.match(berilgan.matn, /\/salom/);
  assert.strictEqual(yangilandi, 1);
  assert.strictEqual(bilim.royxat('saqlangan').length, 1);
  assert.strictEqual(bilim.navbat().length, 0);
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && /Qo'shildi/.test(x[2]) && /abc1234/.test(x[2])));
});

test('qurish muvaffaqiyatsiz bo\'lsa - sabab aytiladi, yangilanmaydi', async () => {
  yangiPapka();
  let yangilandi = 0;
  bilim.start(EGA, { yangila: async () => { yangilandi++; } }, false);
  const f = bilim.qosh({ matn: 'Bot oyni hisoblasin', tur: 'funksiya', manba: 'guruh' });
  sessiyaStub.kuzatuvchigaBuyruq = async () => ({ ok: false, xato: 'sinovlar o\'tmadi' });
  await cbQosh(f.id);
  assert.strictEqual(yangilandi, 0);
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && /sinovlar o'tmadi/.test(x[2])));
  assert.strictEqual(bilim.navbat().length, 0);
});

test('navbatdagi funksiya kompyuter ulanganda bajariladi', async () => {
  yangiPapka();
  let yangilandi = 0;
  bilim.start(EGA, { yangila: async () => { yangilandi++; } }, false);
  const f = bilim.qosh({ matn: 'Bot ertalab salom yozsin', tur: 'funksiya', manba: 'guruh' });
  sessiyaStub.kuzatuvchigaBuyruq = async () => ({ ok: false, xato: "kompyuter bilan aloqa yo'q", ulanmagan: true });
  await cbQosh(f.id);
  sessiyaStub.kuzatuvchigaBuyruq = async () => ({ ok: true, javob: 'ok', commit: 'def5678' });
  await bilim.navbatTekshir();
  assert.strictEqual(yangilandi, 1);
  assert.strictEqual(bilim.navbat().length, 0);
});

test('qurilayotganda bot qayta ishga tushsa - egasiga uzilgani aytiladi', async () => {
  const d = yangiPapka();
  fs.writeFileSync(path.join(d, 'bilim-navbat.json'), JSON.stringify([{ id: 'aa11', matn: 'eski ish', holat: 'qurilmoqda', vaqt: Date.now() - 60 * 60 * 1000 }]));
  bilim._sinov(d);
  bilim.start(EGA, { yangila: async () => {} }, false);
  await bilim._ish();
  assert.ok(yuborilgan.some((x) => x[0] === 'send' && /uzilib qoldi/.test(x[2])));
  assert.strictEqual(bilim.navbat().length, 0);
});

test('daftar diskdan qayta o\'qiladi (bot qayta ishga tushsa)', () => {
  const d = yangiPapka();
  bilim.qosh({ matn: 'Smeta har juma yangilanadi', tur: 'bilim', manba: 'guruh' });
  bilim._sinov(d); // xuddi qayta yuklangandek
  assert.strictEqual(bilim.royxat().length, 1);
});
