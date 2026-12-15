/**
 * 橋接程式（Google Apps Script，免費）：行事曆寫入 + LINE webhook/push + 提醒排程。
 * 部署：老師 Google 帳號建立 Apps Script 專案貼上本檔 → 部署為 Web App
 * （執行身分：我；存取權：所有人）→ 把 URL 填入網站 js/config.js 的 bridgeUrl。
 * 金鑰放「專案設定 > 指令碼屬性」，不要寫進程式：
 *   LINE_CHANNEL_SECRET、LINE_ACCESS_TOKEN、BRIDGE_SECRET（自訂一組隨機字串）
 * 行事曆：先在 Google 行事曆建專用行事曆「陶笛樂團請假補課」。
 */
var CAL_NAME = '陶笛樂團請假補課';

function props() { return PropertiesService.getScriptProperties(); }
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function calendar() {
  var cals = CalendarApp.getCalendarsByName(CAL_NAME);
  return cals.length ? cals[0] : CalendarApp.createCalendar(CAL_NAME);
}

/* 網站呼叫：{secret, action:'cal', job:{type,title,startMs,endMs,location,id}}
   取消類（cancel-*）刪除同標題對應事件；其餘建立事件並在描述寫 job id 防重複。 */
function handleCal(job) {
  var cal = calendar(), start = new Date(job.startMs), end = new Date(job.endMs);
  var existing = cal.getEvents(new Date(job.startMs - 60000), new Date(job.endMs + 60000))
    .filter(function (e) { return e.getDescription().indexOf(job.id) >= 0; });
  if (job.type.indexOf('cancel') === 0) {
    // 刪除原事件：標題去掉「取消：」前綴比對
    var origTitle = job.title.replace(/^取消：/, '');
    cal.getEvents(new Date(job.startMs - 60000), new Date(job.endMs + 60000))
      .filter(function (e) { return e.getTitle().indexOf(origTitle.split('（')[0]) >= 0; })
      .forEach(function (e) { e.deleteEvent(); });
    return { ok: true, deleted: true };
  }
  if (existing.length) return { ok: true, duplicated: true };
  cal.createEvent(job.title, start, end, { location: job.location, description: job.id });
  return { ok: true };
}

/* LINE push：{secret, action:'linePush', userId, text}（主動訊息扣免費額度） */
function linePush(userId, text) {
  var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + props().getProperty('LINE_ACCESS_TOKEN') },
    payload: JSON.stringify({ to: userId, messages: [{ type: 'text', text: text }] }),
    muteHttpExceptions: true
  });
  return { ok: res.getResponseCode() === 200, code: res.getResponseCode() };
}
/* LINE reply（回覆使用者訊息，不扣額度） */
function lineReply(replyToken, text) {
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + props().getProperty('LINE_ACCESS_TOKEN') },
    payload: JSON.stringify({ replyToken: replyToken, messages: [{ type: 'text', text: text }] }),
    muteHttpExceptions: true
  });
}

function doPost(e) {
  var body = JSON.parse(e.postData.contents || '{}');
  // LINE webhook：有 events 欄位。正式版應驗證 X-Line-Signature（HMAC-SHA256，
  // 用 LINE_CHANNEL_SECRET；Apps Script 以 Utilities.computeHmacSha256Signature 驗證，
  // 需在部署設定取得原始 body 與 header，細節見 README）。
  if (body.events) {
    body.events.forEach(function (ev) {
      if (ev.type === 'message' && ev.replyToken) {
        lineReply(ev.replyToken, '請點下方選單「我要請假」或「預約補課」操作 🎵');
      }
      if (ev.type === 'follow' && ev.replyToken) {
        lineReply(ev.replyToken, '歡迎加入陶笛樂團！點下方選單即可請假、預約補課。');
      }
    });
    return json({ ok: true });
  }
  if (body.secret !== props().getProperty('BRIDGE_SECRET')) return json({ ok: false, error: 'unauthorized' });
  if (body.action === 'cal') return json(handleCal(body.job));
  if (body.action === 'linePush') return json(linePush(body.userId, body.text));
  return json({ ok: false, error: 'unknown action' });
}

/* 提醒排程：在 Apps Script 設每日時間觸發器執行本函式。
   正式版從 Firestore REST 讀明日課程/補課名單（需服務帳戶或公開讀取規則評估），
   對已綁定 LINE 的學員 linePush 提醒。本地版先留骨架。 */
function dailyReminders() { /* TODO 正式版接 Firestore */ }
