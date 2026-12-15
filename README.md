# 陶笛樂團上課系統（本地版）

只做上課：老師點名、學員請假、預約補課、Google 行事曆同步、LINE 官方帳號結合。
不做派作業／樂譜／收費／續課。草圖見上一層 `畫面草圖和使用流程.md`。

## 本地預覽（demo 模式）

```
cd site && python3 -m http.server 8000
```
- 學員頁 http://localhost:8000/（試作名單：仙境分部顏慧貞、林香姣、王素玲、林美玲、魏美珠、尤慧英，自設密碼；試作課程為下一週六 09:00 仙境分部一堂，正式排課待老師提供）
- 老師後台 http://localhost:8000/admin.html（teacher / demo1234）
- demo 資料存瀏覽器 localStorage；清掉瀏覽器資料即重置。LINE 綁定與行事曆同步為模擬。

測試：`node test/run-tests.js && node test/store-tests.js`（後者含正式模式 mock 寫入形狀測試）

## 免費架構（正式版）

| 部分 | 方案 | 費用 |
|---|---|---|
| 網站 | GitHub Pages（學員頁同時是 LIFF 頁） | 免費 |
| 資料/登入 | Firebase Spark：Auth + Firestore | 免費（額度內） |
| 後端橋接 | Google Apps Script Web App（老師帳號執行） | 免費 |
| LINE | 官方帳號輕用量 + Messaging API + LIFF | 月費 0，每月主動訊息免費 200 則；回覆訊息不扣額度 |

為什麼需要橋接：行事曆寫入要用老師身分、LINE webhook/push 要保管 channel secret 與
access token，純前端做不到也不能放金鑰。Cloud Functions 需 Blaze 付費方案，故改用
Apps Script（`apps-script/Code.gs`）：以老師帳號執行、直接寫專用行事曆
「陶笛樂團請假補課」、保管 LINE 金鑰（Script Properties）、接收 LINE webhook、
每日時間觸發器發提醒。網站把請假/補課/取消寫入 Firestore 後，呼叫橋接同步行事曆
並推 LINE 確認訊息；失敗進 `calQueue`，後台可重送。

注意：橋接呼叫帶 `BRIDGE_SECRET` 驗證；正式版再加強為驗證 Firebase ID token。
LINE webhook 正式版需驗證 X-Line-Signature。LIFF 綁定時以 LINE ID token 向 LINE
verify endpoint 驗證 userId，不可只信前端傳值。

## 正式模式說明

`js/config.js` 填入 `firebaseConfig` + `adminEmails`（老師 Gmail）後自動切正式模式，
未填維持 demo。正式模式：Firebase Auth email/密碼；學員帳號
`<studentKey>[-世代]@op-students.example.com`（姓名+分部雜湊，老師重設密碼=世代+1
重新認領，密碼至少 6 字）；老師以 Gmail 登入後台（須先在 Firebase Auth 建該使用者）。
Firestore 集合：roster/sessions/leaves/makeups/att/calQueue/lineBindings/gens，
請假/補課限制在 `firestore.rules` 資料庫層同步擋。首次正式啟動：老師登入後台
「名單」→「一鍵匯入仙境分部 6 人名單＋試作課程」（防重複，可重按）。
LINE 綁定與行事曆同步走 calQueue + Apps Script 橋接：`bridgeUrl` 未填時後台顯示
待設定、紀錄排入佇列不遺失；`liffId` 未填時 LINE 按鈕顯示待設定。

## 上線步驟清單（老師操作，我可代操作控制台、老師親自登入）

1. **建 Firebase 專案**（Spark 免費，不綁卡）：控制台新增專案 → 新增網頁應用程式，
   取得 firebaseConfig。
2. **啟用 Auth**：Authentication → 登入方式 → 啟用 Email/密碼；使用者頁新增老師
   Gmail 使用者（密碼老師親自設定）。
3. **建 Firestore**：正式模式、地區 asia-east1（台灣）。
4. **發佈規則**：`firestore.rules` 的 TEACHER_GMAIL_HERE 換成老師 Gmail →
   Firestore → 規則貼上發佈。
5. **填 config**：firebaseConfig + adminEmails 填入 `js/config.js`（自動切正式模式）。
6. **建 repo 推 Pages**：新 GitHub repo 上傳本資料夾（apps-script/、test/ 可不上傳），
   開 GitHub Pages（main / 根目錄）。推之前先經老師確認。
7. **老師登入匯入名單**：開後台以老師 Gmail 登入 → 名單 → 一鍵匯入仙境分部
   6 人＋試作課程 → 學員頁以任一學員姓名+分部+自設密碼（6 字以上）實測請假補課。
2. **Google 行事曆**：建專用行事曆「陶笛樂團請假補課」→ Apps Script 貼 `Code.gs` →
   指令碼屬性填金鑰 → 部署 Web App（執行身分：我；存取：所有人）→ 授權行事曆存取
   （官方授權畫面按同意，不用給密碼）→ URL 填 `bridgeUrl`。
3. **LINE**：開官方帳號（輕用量）→ LINE Developers 建 Messaging API channel →
   取得 channel secret / access token 填 Apps Script 指令碼屬性 → webhook URL 填
   Apps Script Web App URL 並啟用 → 建 LIFF app（endpoint 指學員頁網址）→ LIFF ID
   填 `js/config.js` → 官方帳號後台設圖文選單：我要請假／預約補課／我的紀錄
   （都連 LIFF 網址，可帶參數分流）→ 學員加好友。

## 需要的金鑰清單（不寫進程式）

- LINE channel secret、LINE channel access token → Apps Script 指令碼屬性
- BRIDGE_SECRET（自訂隨機字串）→ Apps Script 指令碼屬性（網站呼叫時帶上）
- 公開設定（可放 config.js）：firebaseConfig、LIFF ID、bridgeUrl、老師 Gmail

## 需要老師提供

學員名單（姓名＋分部）、排課資料（各分部日期時間）、老師 Gmail；
並完成上面 Firebase／行事曆授權／LINE 官方帳號三項一次性設定。

## 規則摘要

請假只能自己分部、課前 24 小時截止（每堂 leaveHrs 可改）；先請假才能預約補課；
補課只限高雄本部-仙境教室（六 09:00–11:00）、屏東本部-尬陶笛教室（六 14:30–16:30），
31 天內（同日較晚可），補課前 1 小時截止；有補課不可直接取消請假；取消截止同請假。
港和/里港/仙境固定名單每月一堂；高雄/屏東常態班有人補課才點名、只列補課者。
