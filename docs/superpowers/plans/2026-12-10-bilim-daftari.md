# 📚 Bilim daftari — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Botlar guruhlardan, bir-biridan va Claude Code'dan bilim/odat/funksiya o'rganadi; Asadbek tasdiqlaydi; tasdiqlangan funksiya botga avtomatik qo'shiladi.

**Architecture:** Yangi `bilim.js` moduli — daftar (data/bilimlar.json), guruh xabarlari buferi, Gemini (miya.fikrla) orqali ajratish, hisobot/tugmalar, HTTP eshiklar. Boshqa modullar unga faqat eksport qilingan funksiyalar orqali ulanadi. «🛠 Botga qo'shish» kompyuterdagi kuzatuvchiga `{amal:'funksiya'}` buyrug'ini beradi; kuzatuvchi repoda fon Claude Code ishga tushiradi.

**Tech Stack:** Node 24 (CommonJS, built-in `node:test`), Telegram Bot API (telegram-api.js), Gemini (miya.js), Python 3.14 kuzatuvchi (hooks/claude_telegram.py), claude.exe -p.

**Spec:** `docs/superpowers/specs/2026-12-10-bilim-daftari-design.md`

## Global Constraints

- Matnlar o'zbekcha (lotin); commit sarlavhalari oddiy o'zbekcha (botdagi «Nimalar o'zgardi» ro'yxatiga chiqadi).
- Faqat egasi (CHAT_ID `313364362`) tasdiqlaydi, vaqtni o'zgartiradi, «🛠 Botga qo'shish» bosadi.
- Hisobot standart vaqti `20:00` Toshkent; `/bilim_vaqt HH:MM` va `/bilim_vaqt off`.
- Guruh xabarlari buferi 24 soatdan keyin o'chiriladi; faqat matn saqlanadi.
- JS fayllar faqat Edit/Write bilan tahrirlanadi (backslash himoyasi); har o'zgarishdan keyin `node --check`.
- Tur qiymatlari: `bilim | odat | funksiya`; holat: `kutilmoqda | saqlangan | rad`.
- `--setting-sources project,local --permission-mode auto` — har bir fon claude.exe ishga tushishida.

## Review Focus

- Gemini JSON o'rniga matn/markdown qaytarsa → ajratish jim o'tadi, daftar buzilmaydi (Task 2 testi).
- Bir xil bilim ikki guruhdan yoki ikki kuni kelsa → bitta yozuv (Task 1 testi).
- Maxfiy narsa (parol, kalit, telefon raqami) xabarlarda bo'lsa → daftarga tushmaydi (Task 2 testi: filtr).
- Bot qayta ishga tushsa → bufer va daftar diskdan tiklanadi, kunlik hisobot ikki marta yuborilmaydi (Task 3 testi).
- «🛠 Botga qo'shish» paytida kompyuter o'chiq → navbatda turadi, egasiga aytiladi, ikki marta bajarilmaydi (Task 5 testi).

---

### Task 1: Daftar (saqlash, takror tekshiruvi, holatlar)

**Files:**
- Create: `bilim.js`
- Test: `test/bilim.test.js`

**Interfaces:**
- Produces: `qosh({matn, tur, manba, guruh}) -> {id, yangi: boolean}`; `holatQoy(id, holat) -> yozuv|null`;
  `royxat(holat?) -> yozuv[]`; `kontekst(n = 30) -> string` (saqlanganlar, har biri «• matn» qatori, bo'sh bo'lsa '');
  `_sinov(papka)` — testlar uchun data papkasini almashtiradi.
- Yozuv: `{id: 8-belgili hex, matn, tur, manba, guruh, vaqt, holat}`.

- [ ] **Step 1: Failing test** — `test/bilim.test.js` (`node:test`, `assert`): vaqtinchalik papka bilan `_sinov`;
  `qosh({matn:"Zakaz-kroyda mas'ul bitta bo'ladi", tur:'bilim', manba:'guruh'})` → `yangi === true`, `royxat('kutilmoqda').length === 1`;
  xuddi shu matnni katta harf/ortiqcha probel bilan qayta qo'shish → `yangi === false`;
  `holatQoy(id,'saqlangan')` → `kontekst()` shu matnni o'z ichiga oladi; `holatQoy(id,'rad')` → `kontekst() === ''`.
- [ ] **Step 2:** `node --test test/` → FAIL (`Cannot find module '../bilim'`).
- [ ] **Step 3: Implement** — takror: kichik harf, tinish belgilarisiz, probellar siqilgan matn teng bo'lsa yoki
  so'zlar to'plamining Jaccard o'xshashligi ≥ 0.8 bo'lsa — takror. Fayl: `data/bilimlar.json`, har yozuvdan keyin saqlanadi.
- [ ] **Step 4:** `node --test test/` → PASS.
- [ ] **Step 5:** `git add bilim.js test/bilim.test.js && git commit -m "📚 Bilim daftari: saqlash va takrorni tekshirish"`

### Task 2: Guruhdan yig'ish va Gemini bilan ajratish

**Files:** Modify `bilim.js`, `guruh-topshiriq.js` (handleGroupMessage boshida), Test `test/bilim.test.js`

**Interfaces:**
- Produces: `yigish(message)` — guruh matnli xabarini buferga (`data/bilim-bufer.json`: `{gid: [{kim, matn, vaqt}]}`);
  `ajrat() -> Promise<number>` — har guruh buferini `miya.fikrla` ga beradi, natijani `qosh` qiladi, buferni bo'shatadi, yangi yozuvlar sonini qaytaradi;
  `eslabQol(message) -> boolean` — «📚 eslab qol: …» / «eslab qol: …» bo'lsa qo'shadi (egasi yozsa darrov `saqlangan`), guruhga 📚 reaksiya.
- Consumes: `qosh`, `holatQoy` (Task 1); `require('./miya').fikrla(messages, tizim)`.

- [ ] **Step 1: Failing tests** — miya stub (require.cache) qaytaradi:
  (a) `'[{"matn":"CNC da avval kontur kesiladi","tur":"odat"}]'` → `ajrat()` 1 qaytaradi;
  (b) `'Kechirasiz, bilim topilmadi'` (JSON emas) → 0, xato otilmaydi;
  (c) `'[{"matn":"parol: 12345","tur":"bilim"}]'` → 0 (maxfiy filtr: parol|kalit|token|\+?998\d{9}|karta);
  (d) bufer 25 soatlik xabarni `ajrat` ga bermaydi; (e) `eslabQol` egasidan → `royxat('saqlangan').length === 1`.
- [ ] **Step 2:** `node --test test/` → FAIL.
- [ ] **Step 3: Implement** — ajratish ko'rsatmasi: «Faqat aniq aytilgan, ish uchun foydali qoida/ma'lumot/odat yoki
  botga qo'shilishi mumkin bo'lgan funksiya g'oyasi; hazil, taxmin, shaxsiy narsa emas. Faqat JSON massiv:
  [{"matn","tur"}]. Yo'q bo'lsa []». Javobdan birinchi `[...]` bo'lagi ajratib olinadi. `guruh-topshiriq.js`
  `handleGroupMessage` da `guruhniEsla` dan keyin: `require('./bilim').yigish(message)`; egasi emas/egasi
  tarmog'idan oldin `if (require('./bilim').eslabQol(message)) return true;`. `SUHBAT_TIZIM` ga `kontekst()` qo'shiladi
  (suhbat() va gapOch() da tizim = SUHBAT_TIZIM + kontekst); `sessiyaMatni` oxiriga ham.
- [ ] **Step 4:** `node --test test/` → PASS; `node --check guruh-topshiriq.js`.
- [ ] **Step 5:** commit «📚 Bot guruhlardan va «eslab qol» dan o'rganadi».

### Task 3: Hisobot, tugmalar, vaqt, «📚 Bilimlar»

**Files:** Modify `bilim.js`, `bot.js` (mainKeyboard, handleText zanjiri, callback zanjiri, pollLoop start), Test `test/bilim.test.js`

**Interfaces:**
- Produces: `TUGMA = '📚 Bilimlar'`; `handleText(chatId, text) -> boolean` (TUGMA, `/bilimlar`, `/bilim_vaqt`);
  `handleCallback(cq) -> boolean` (`bl:` prefiks: `bl:ok:<id>`, `bl:yoq:<id>`, `bl:qosh:<id>`, `bl:ochir:<id>`,
  `bl:hozir`, `bl:vaqt`, `bl:royxat`); `start(chatId, {yangila})` — har daqiqa tekshiradi, sozlama `data/bilim-sozlama.json`
  `{vaqt:'20:00'|null, oxirgiKun:'YYYY-MM-DD'}`; `hisobot() -> {matn, tugma}`.
- Consumes: Task 1–2; `yangila` = bot.js `handleSelfUpdate` (Task 5 ishlatadi).

- [ ] **Step 1: Failing tests** — tg stub: (a) `handleText(CHAT_ID,'📚 Bilimlar')` → kutilayotgan har yozuvga ✅/❌ qatori,
  `funksiya` turida qo'shimcha `bl:qosh:` tugmasi, pastda «🔍 Hozir o'rgan» va «🕗 Vaqt: 20:00»;
  (b) `/bilim_vaqt 18:30` → sozlama `vaqt === '18:30'`; `/bilim_vaqt off` → `null`; `/bilim_vaqt 25:99` → xato matni, o'zgarmaydi;
  (c) soat 18:30 da tekshiruv ikki marta chaqirilsa — bitta yuborish (oxirgiKun); kutilayotgan yo'q bo'lsa — yuborilmaydi.
- [ ] **Step 2:** FAIL. **Step 3:** implement; bot.js `mainKeyboard`: Majlis qatori `['🏛 Majlis', require('./bilim').TUGMA]`,
  `BOSHQA_TUGMA` alohida oxirgi qatorga `[BOSHQA_TUGMA]`. Callback zanjiriga
  `require('./bilim').handleCallback`, handleText zanjiriga `require('./bilim').handleText`, pollLoop'da
  `require('./bilim').start(CHAT_ID, { yangila: handleSelfUpdate })`.
- [ ] **Step 4:** PASS + `node --check bot.js`. **Step 5:** commit «📚 «Bilimlar» tugmasi, kunlik hisobot va vaqtni o'zgartirish».

### Task 4: Botlar va Claude Code uchun eshiklar + skill

**Files:** Modify `bilim.js`, `kompyuter.js:259` (HTTP zanjiri), `agentlar.js:135` (kontekst), Create `C:/Users/admin/.claude/skills/bot-bilimlari/SKILL.md`, `BOT-ULASH.md` (bo'lim), Test `test/bilim.test.js`

**Interfaces:**
- Produces: `handleHttp(req, res, kalitTogri) -> boolean`: `POST …/bilim-qosh {matn, tur}` va `POST …/bilimlar` →
  `{bilimlar:[{matn,tur}]}`; ruxsat: `X-Kalit` (kalitTogri) yoki `X-Agent-Kalit` (agentlar.json dagi biror kalit);
  manba = agent nomi yoki 'claude-code'. Kalitsiz → 403.
- agentlar.js: `kontekst` ga `require('./bilim').kontekst()` qo'shiladi (bo'sh bo'lmasa «📚 Jamoa bilimlari:» sarlavhasi bilan).

- [ ] **Step 1: Failing tests** — soxta req/res: kalitsiz → 403; to'g'ri X-Kalit → `kutilmoqda` yozuv, manba 'claude-code';
  `/bilimlar` faqat `saqlangan`larni qaytaradi.
- [ ] **Step 2–4:** FAIL → implement → PASS, `node --check kompyuter.js agentlar.js`.
- [ ] **Step 5: Skill** — `bot-bilimlari/SKILL.md`: qachon (telegram-bot repoda funksiya qo'shganda; sessiya boshida),
  qanday (curl `https://inok.uz/claude-pc/bilim-qosh` X-Kalit `C:/ProgramData/KompyuterAgent/kalit.txt` dan;
  `/bilimlar` bilan o'qish), tur tanlash qoidasi. BOT-ULASH.md ga ikki eshik tavsifi.
- [ ] **Step 6:** commit «📚 Botlar va Claude Code bilim yubora oladi va o'qiydi».

### Task 5: «🛠 Botga qo'shish» — avtonom funksiya qurish

**Files:** Modify `bilim.js` (`bl:qosh:`), `hooks/claude_telegram.py` (vs_tsikl: `amal == "funksiya"`), Test `test/bilim.test.js`

**Interfaces:**
- Consumes: `require('./claude-sessiya').kuzatuvchigaBuyruq({amal:'funksiya', matn}, 40*60*1000) -> {ok, xato, javob, commit}`; `start` dagi `yangila`.
- Produces (Python): `funksiya_qur(matn) -> {"ok", "xato", "javob", "commit"}` — cwd `C:\Users\admin\telegram-bot`;
  avval `git status --porcelain` toza va `git pull` bo'lishi shart (aks holda ok=False «repo toza emas»);
  claude.exe -p (Global Constraints flaglari, 30 daqiqa) ko'rsatmasi: funksiyani qo'sh, `node --check` va
  `node --test test/` o'tsin, o'zbekcha sarlavha bilan commit qil, PUSH QILMA. So'ng kuzatuvchi o'zi tekshiradi:
  yangi commit bormi + `node --test test/` o'tadimi → ha: `git push`, commit hash qaytaradi; yo'q:
  `git reset --hard <boshlang'ich>` va ok=False sabab bilan. Alohida oqimda (guruh_fonda kabi).
- Server: navbat `data/bilim-navbat.json` `{id, matn, vaqt}`; kuzatuvchi ulanmagan bo'lsa navbatda qoladi, egasiga
  «💻 kompyuter yoqilganda qo'shiladi»; har daqiqalik tekshiruvda ulanib qolsa — yuboradi; bir id bir marta.
  ok → `yangila()` va egasiga «✅ Qo'shildi: … (commit)».

- [ ] **Step 1: Failing tests** — kuzatuvchigaBuyruq stub: ulanmagan → navbatga, ikkinchi bosishda takror qo'shilmaydi;
  ok → `yangila` 1 marta chaqiriladi, yozuv holati `saqlangan`; ok=false → egasiga sabab, yangila chaqirilmaydi.
- [ ] **Step 2–4:** FAIL → implement → PASS; Python: `python -c "import ast; ast.parse(open('hooks/claude_telegram.py', encoding='utf-8').read())"`.
- [ ] **Step 5: Python qo'lda sinov** — vaqtinchalik klon repoda `funksiya_qur("test/ ga 1+1=2 ni tekshiradigan sinov qo'sh")`,
  push o'rniga dry-run bayrog'i (`BILIM_DRY_RUN=1`) bilan: commit bor, testlar o'tdi, push qilinmadi.
- [ ] **Step 6:** commit «🛠 «Botga qo'shish» — tasdiqlangan funksiya botga avtomatik qo'shiladi»; kuzatuvchini qayta ishga tushirish.

### Task 6: E'lon matnini haqiqatga moslash va yakuniy tekshiruv

**Files:** Modify `guruh-topshiriq.js` (BILIM_ELON), `👥 Guruhlar` menyusiga «📚 Bilim daftari e'loni» tugmasi

- [ ] **Step 1:** BILIM_ELON dagi har va'da qurilgan funksiyaga mos ekanini tekshirish (eslab qol, tasdiq, avtomatik qo'shish).
- [ ] **Step 2:** `node --test test/` hammasi PASS; barcha o'zgargan .js lar `node --check`.
- [ ] **Step 3:** push; memory'ga qisqa qayd; foydalanuvchiga «Botni yangilash» va sinash tartibi.
