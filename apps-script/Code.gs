/**
 * 橋接程式（Google Apps Script，免費）：行事曆寫入 + 上課總表同步 + LINE webhook/push。
 * 部署：老師 Google 帳號的 Apps Script 專案貼上本檔 → 部署為 Web App
 * （執行身分：我；存取權：所有人；更新時選「新版本」沿用同一 URL）。
 * 金鑰放「專案設定 > 指令碼屬性」：LINE_CHANNEL_SECRET、LINE_ACCESS_TOKEN、BRIDGE_SECRET。
 *
 * 上課總表（2026-12-17 起取代舊「出缺席總表」連動，舊表不再寫入）：
 * 新系統自己的 Google 試算表「陶笛樂團上課總表」，建在老師雲端硬碟、只有老師能看。
 * 分頁：補課清單 / 各分部（人名×上課日期，格內 出席/請假/缺席/補課…＋次數統計）/ 明細。
 * 明細是原始紀錄（每筆 job 一列，job id 防重複）；分部頁與補課清單每次由明細重建，
 * 不怕被其他程式洗掉。後台「重建上課總表」送全部既有紀錄＋名單＋正式課程日期一次重建。
 */
var CAL_NAME = '陶笛樂團請假補課';
var NEW_SHEET_NAME = '陶笛樂團上課總表';
var DETAIL_TAB = '明細';
var MAKEUP_TAB = '補課清單';
var DETAIL_HEADER = ['日期', '學員', '分部', '類型', '場地', '時間', '備註', '建立時間', 'job id'];
var BRANCH_TABS = ['港和分部', '里港分部', '仙境分部', '高雄常態班', '屏東常態班'];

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

/* ---------- 上課總表 ---------- */
function newSheet() {
  var id = props().getProperty('NEW_SHEET_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    var files = DriveApp.getFilesByName(NEW_SHEET_NAME);
    while (files.hasNext()) {
      var f = files.next();
      if (f.getMimeType() === MimeType.GOOGLE_SHEETS) { ss = SpreadsheetApp.openById(f.getId()); break; }
    }
  }
  if (!ss) ss = SpreadsheetApp.create(NEW_SHEET_NAME);
  props().setProperty('NEW_SHEET_ID', ss.getId());
  return ss;
}
function tabOf(sh, name) { return sh.getSheetByName(name) || sh.insertSheet(name); }
/* 顯示分部/教室 → 總表分頁名 */
function branchTab(branch) {
  branch = String(branch || '');
  if (branch.indexOf('港和') >= 0) return '港和分部';
  if (branch.indexOf('里港') >= 0) return '里港分部';
  if (branch.indexOf('高雄常態') >= 0) return '高雄常態班';
  if (branch.indexOf('屏東常態') >= 0 || branch === '屏東教室') return '屏東常態班';
  if (branch.indexOf('仙境') >= 0) return '仙境分部';
  return null;
}
function mmdd(dateStr) {
  var p = String(dateStr || '').split('-');
  return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : dateStr;
}
/* 補課 job 的備註「原課 12/26（六）09:00」→ 原課日期 yyyy-MM-dd（年份以補課日推） */
function origDate(job) {
  var m = String(job.note || '').match(/原課\s*(\d{1,2})\/(\d{1,2})/);
  if (!m) return '';
  var p = String(job.date || '').split('-');
  if (p.length !== 3) return '';
  var year = +p[0];
  if ((+m[1]) * 100 + (+m[2]) > (+p[1]) * 100 + (+p[2])) year--;
  return year + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
}
function detailSheet(ss) {
  var sh = tabOf(ss, DETAIL_TAB);
  if (sh.getLastRow() === 0) { sh.appendRow(DETAIL_HEADER); sh.setFrozenRows(1); }
  return sh;
}
function jobRow(job) {
  return [job.date || '', job.name || '', job.branch || '', job.label || '',
    job.room || '', job.time || '', job.note || '',
    job.createdAt ? new Date(job.createdAt).toISOString() : '', job.id || ''];
}
/* 由明細重建分部頁＋補課清單。名單/正式課程日期存在指令碼屬性（重建時送入），
   讓還沒有紀錄的學員與日期也先出現在總表。 */
function rebuild(ss) {
  var detail = detailSheet(ss);
  var rows = detail.getLastRow() > 1
    ? detail.getRange(2, 1, detail.getLastRow() - 1, DETAIL_HEADER.length).getValues() : [];
  var events = rows.map(function (r, i) {
    return { date: fmtCellDate(r[0]), name: String(r[1]).trim(), branch: String(r[2]),
      label: String(r[3]), room: String(r[4]), time: String(r[5]), note: String(r[6]),
      createdAt: Date.parse(r[7]) || 0, order: i };
  }).filter(function (e) { return e.name && e.date; })
    .sort(function (a, b) { return a.createdAt - b.createdAt || a.order - b.order; });

  var roster = [], sessions = [];
  try { roster = JSON.parse(props().getProperty('ROSTER_JSON') || '[]'); } catch (e) {}
  try { sessions = JSON.parse(props().getProperty('SESSIONS_JSON') || '[]'); } catch (e) {}

  var names = {}, dates = {}, cells = {}; // tab -> {name:true} / {date:true} / name|date -> cell
  BRANCH_TABS.forEach(function (t) { names[t] = {}; dates[t] = {}; cells[t] = {}; });
  roster.forEach(function (r) {
    var t = branchTab(r.branch); if (t && r.name) names[t][String(r.name).trim()] = true;
  });
  sessions.forEach(function (s) {
    var t = branchTab(s.room); if (t && s.date) dates[t][s.date] = true;
  });
  events.forEach(function (e) {
    var t = branchTab(e.branch); if (!t) return;
    names[t][e.name] = true;
    var key, orig;
    if (e.label === '出席' || e.label === '缺席' || e.label === '請假') {
      dates[t][e.date] = true;
      cells[t][e.name + '|' + e.date] = { kind: e.label, value: e.label, branch: e.branch };
    } else if (e.label === '取消請假') {
      delete cells[t][e.name + '|' + e.date];
    } else if (e.label === '補課') {
      orig = origDate(e) || e.date;
      dates[t][orig] = true;
      cells[t][e.name + '|' + orig] = { kind: '補課', branch: e.branch,
        value: '補課 ' + mmdd(e.date) + ' ' + e.room.replace('教室', '') + ' ' + e.time,
        makeupDate: e.date, makeupRoom: e.room, makeupTime: e.time };
    } else if (e.label === '取消補課') {
      orig = origDate(e);
      if (!orig) { // 舊紀錄備註沒原課：找同人補課日相同者
        Object.keys(cells[t]).forEach(function (k) {
          var c = cells[t][k];
          if (k.indexOf(e.name + '|') === 0 && c.kind === '補課' && c.makeupDate === e.date)
            orig = k.split('|')[1];
        });
      }
      if (orig) cells[t][e.name + '|' + orig] = { kind: '請假', value: '請假', branch: e.branch };
    }
  });

  BRANCH_TABS.forEach(function (t) {
    var nameList = Object.keys(names[t]).sort();
    var dateList = Object.keys(dates[t]).sort();
    if (!nameList.length && !dateList.length) return;
    var sh = tabOf(ss, t);
    var header = ['學員'].concat(dateList.map(function (d) { return d.replace(/-/g, '/'); }))
      .concat(['出席', '請假', '補課', '缺席']);
    var out = [header];
    nameList.forEach(function (name) {
      var count = { '出席': 0, '請假': 0, '補課': 0, '缺席': 0 };
      var row = [name].concat(dateList.map(function (d) {
        var c = cells[t][name + '|' + d];
        if (!c) return '';
        count[c.kind]++;
        return c.value;
      })).concat([count['出席'], count['請假'], count['補課'], count['缺席']]);
      out.push(row);
    });
    sh.clear();
    sh.getRange(1, 1, out.length, header.length).setValues(out);
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold');
    sh.setFrozenRows(1); sh.setFrozenColumns(1);
    sh.setColumnWidth(1, 110);
    for (var c = 2; c <= header.length; c++) sh.setColumnWidth(c, 150);
  });

  var mk = [['分部', '學員', '原課日期', '狀態', '補課日期', '補課地點', '補課時間']];
  BRANCH_TABS.forEach(function (t) {
    Object.keys(cells[t]).sort().forEach(function (k) {
      var c = cells[t][k], parts = k.split('|');
      if (c.kind === '請假') mk.push([t, parts[0], parts[1].replace(/-/g, '/'), '尚未約補課', '', '', '']);
      if (c.kind === '補課') mk.push([t, parts[0], parts[1].replace(/-/g, '/'), '已預約補課',
        c.makeupDate.replace(/-/g, '/'), c.makeupRoom, c.makeupTime]);
    });
  });
  mk = [mk[0]].concat(mk.slice(1).sort(function (a, b) {
    return a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : (a[1] < b[1] ? -1 : 1);
  }));
  var mkSh = tabOf(ss, MAKEUP_TAB);
  mkSh.clear();
  mkSh.getRange(1, 1, mk.length, mk[0].length).setValues(mk);
  mkSh.getRange(1, 1, 1, mk[0].length).setFontWeight('bold');
  mkSh.setFrozenRows(1);
  [110, 110, 110, 110, 110, 110, 130].forEach(function (w, i) { mkSh.setColumnWidth(i + 1, w); });

  // 刪掉空白預設分頁與舊版程式留下的錯誤分頁，補課清單排第一、明細排最後
  var legacyTabs = ['仙境教室（每月上課）', '港和教室', '里港教室',
    '仙境教室（高雄常態班）', '屏東教室（屏東常態班）'];
  ss.getSheets().forEach(function (sh) {
    if (ss.getSheets().length > 1 && BRANCH_TABS.indexOf(sh.getName()) < 0 &&
        sh.getName() !== DETAIL_TAB && sh.getName() !== MAKEUP_TAB &&
        (sh.getLastRow() === 0 || legacyTabs.indexOf(sh.getName()) >= 0)) ss.deleteSheet(sh);
  });
  ss.setActiveSheet(mkSh); ss.moveActiveSheet(1);
  ss.setActiveSheet(detail); ss.moveActiveSheet(ss.getSheets().length);
  ss.setActiveSheet(mkSh);
  return { url: ss.getUrl(), id: ss.getId() };
}
function fmtCellDate(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Taipei', 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}
/* 單筆同步：寫明細（job id 已存在不重複）→ 重建分部頁/補課清單 */
function handleSheet(job) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = newSheet(), detail = detailSheet(ss);
    var ids = detail.getLastRow() > 1
      ? detail.getRange(2, DETAIL_HEADER.length, detail.getLastRow() - 1, 1).getValues()
          .map(function (r) { return String(r[0]); }) : [];
    if (ids.indexOf(String(job.id)) < 0) detail.appendRow(jobRow(job));
    var info = rebuild(ss);
    return { ok: true, sheetUrl: info.url };
  } finally { lock.releaseLock(); }
}
/* 後台重建：{jobs:[全部 sheet job], roster:[{name,branch}], sessions:[{date,room}]}
   明細整批重寫（去重、依建立時間），名單/課程日期存屬性供日後單筆重建使用。 */
function handleSheetRebuild(body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    if (body.roster) props().setProperty('ROSTER_JSON', JSON.stringify(body.roster));
    if (body.sessions) props().setProperty('SESSIONS_JSON', JSON.stringify(body.sessions));
    var ss = newSheet(), detail = detailSheet(ss);
    var seen = {}, jobs = (body.jobs || []).filter(function (j) {
      if (!j || !j.id || seen[j.id]) return false;
      seen[j.id] = true; return true;
    }).sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    detail.clear();
    var out = [DETAIL_HEADER].concat(jobs.map(jobRow));
    detail.getRange(1, 1, out.length, DETAIL_HEADER.length).setValues(out);
    detail.setFrozenRows(1);
    var info = rebuild(ss);
    return { ok: true, count: jobs.length, sheetUrl: info.url };
  } finally { lock.releaseLock(); }
}
/* 手動執行一次：建立總表並印出網址（部署後驗證用） */
function setupNewSheet() {
  var ss = newSheet(), info = rebuild(ss);
  Logger.log('上課總表：' + info.url);
  return info.url;
}
/* 定時觸發（舊每10分鐘）：只重建新總表，不再寫舊出缺席總表 */
function refillAll() { rebuild(newSheet()); }

/* LINE push / reply（金鑰未設定時不啟用，見 README） */
function linePush(userId, text) {
  var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + props().getProperty('LINE_ACCESS_TOKEN') },
    payload: JSON.stringify({ to: userId, messages: [{ type: 'text', text: text }] }),
    muteHttpExceptions: true
  });
  return { ok: res.getResponseCode() === 200, code: res.getResponseCode() };
}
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
  if (body.events) {
    body.events.forEach(function (ev) {
      if (ev.type === 'message' && ev.replyToken)
        lineReply(ev.replyToken, '請點下方選單「請假補課」操作 🎵');
      if (ev.type === 'follow' && ev.replyToken)
        lineReply(ev.replyToken, '歡迎加入陶笛樂團！點下方選單即可請假、預約補課。');
    });
    return json({ ok: true });
  }
  if (body.secret !== props().getProperty('BRIDGE_SECRET'))
    return json({ ok: false, error: 'unauthorized' });
  if (body.action === 'cal') return json(handleCal(body.job));
  if (body.action === 'sheet') return json(handleSheet(body.job));
  if (body.action === 'sheetRebuild') return json(handleSheetRebuild(body));
  if (body.action === 'linePush') return json(linePush(body.userId, body.text));
  return json({ ok: false, error: 'unknown action' });
}
function dailyReminders() { /* TODO 正式版接 Firestore */ }
