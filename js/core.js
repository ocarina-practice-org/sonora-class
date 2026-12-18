/* 陶笛樂團上課系統 core：純邏輯 + demo 資料層（localStorage）
   正式版將 DemoStore 換成 Firebase 資料層，邏輯函式不變。 */
(function (global) {
'use strict';
/* 分部內部值不改（學員 key/名單/既有課程都以此為準），顯示統一用教室名稱：
   港和分部→港和教室、里港分部→里港教室、仙境分部（每月上課）→仙境教室（每月上課）、
   高雄常態班→仙境教室、屏東常態班→屏東教室。舊補課場地名（高雄本部-仙境教室、
   屏東本部-尬陶笛教室）仍認得，顯示與比對都對照到新教室名，既有資料不用搬。 */
var BRANCHES = ['港和分部', '里港分部', '仙境分部（每月上課）', '高雄常態班', '屏東常態班'];
var FIXED_BRANCHES = BRANCHES.slice(0, 3);
var CLASSROOMS = ['仙境教室', '港和教室', '屏東教室', '里港教室'];
var ROOM_ALIAS = { '高雄本部-仙境教室': '仙境教室', '屏東本部-尬陶笛教室': '屏東教室',
  '港和分部': '港和教室', '里港分部': '里港教室',
  '仙境分部（每月上課）': '仙境教室', '高雄常態班': '仙境教室', '屏東常態班': '屏東教室' };
var BRANCH_LABEL = { '港和分部': '港和教室', '里港分部': '里港教室',
  '仙境分部（每月上課）': '仙境教室（每月上課）', '高雄常態班': '仙境教室（高雄常態班）',
  '屏東常態班': '屏東教室（屏東常態班）' };
/* 補課地區：先選地區，再列該地區教室的場次日期 */
var REGIONS = [
  { name: '高雄地區', rooms: ['仙境教室', '港和教室'] },
  { name: '屏東地區', rooms: ['屏東教室', '里港教室'] }
];
/* 補課場地（每週六固定場次種子用仙境/屏東；港和依老師給的日期、里港待排課） */
var MAKEUP_VENUES = [
  { room: '仙境教室', start: '09:00', end: '11:00' },
  { room: '屏東教室', start: '14:30', end: '16:30' }
];
var DAY = 86400000, HOUR = 3600000;

function canonicalRoom(room) { return ROOM_ALIAS[room] || room; }
function displayRoom(room) { return canonicalRoom(room); }
function displayBranch(branch) { return BRANCH_LABEL[branch] || branch; }
/* 上課進度：分教室填寫（下拉順序依老師指定） */
var PROGRESS_ROOMS = ['仙境教室', '港和教室', '里港教室', '屏東教室'];
function roomOfBranch(branch) { return canonicalRoom(branch); }
/* 進度排序：日期新到舊，同日以建立時間新到舊 */
function sortProgress(list) {
  return (list || []).slice().sort(function (a, b) {
    return a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0)
      : (a.date < b.date ? 1 : -1); });
}
function latestProgress(list, room) {
  return sortProgress((list || []).filter(function (p) {
    return canonicalRoom(p.room) === canonicalRoom(room); }))[0] || null;
}
function regionOfRoom(room) {
  var c = canonicalRoom(room);
  for (var i = 0; i < REGIONS.length; i++)
    if (REGIONS[i].rooms.indexOf(c) >= 0) return REGIONS[i].name;
  return '';
}
/* 補課可選場地：四間教室（舊名/分部名對照後判斷，既有場次照常可選） */
function isMakeupRoom(room) { return CLASSROOMS.indexOf(canonicalRoom(room)) >= 0; }
/* 場次種類：kind='makeup' 純補課場；'class' 正式上課（也可開放補課加入）。
   舊資料沒 kind：舊補課場地名推定 makeup，其餘 class。 */
function sessionKind(session) {
  if (!session) return 'class';
  if (session.kind) return session.kind;
  return (session.room === '高雄本部-仙境教室' || session.room === '屏東本部-尬陶笛教室')
    ? 'makeup' : 'class';
}
/* 是否為該學員自己分部的正式課（可請假）：同教室且非純補課場 */
function isOwnClass(student, session) {
  return !!student && !!session && sessionKind(session) !== 'makeup' &&
    canonicalRoom(session.room) === canonicalRoom(student.branch);
}
/* 補課選項依地區分組（兩層選擇第一層用）：只回有場次的地區，場次已排序 */
function makeupByRegion(sessions, fromSession, now, holidays) {
  var opts = makeupOptions(sessions, fromSession, now, holidays);
  return REGIONS.map(function (r) {
    return { region: r.name, rooms: r.rooms,
      sessions: opts.filter(function (s) { return regionOfRoom(s.room) === r.name; }) };
  }).filter(function (g) { return g.sessions.length; });
}
function leaveDeadline(session) { return session.atMs - (session.leaveHrs == null ? 24 : session.leaveHrs) * HOUR; }
function canLeave(student, session, now) {
  if (!student || !session) return { ok: false, reason: '找不到課程' };
  if (!isOwnClass(student, session)) return { ok: false, reason: '只能請自己分部的課' };
  if (now > leaveDeadline(session)) return { ok: false, reason: '已截止請假（課前 ' + (session.leaveHrs == null ? 24 : session.leaveHrs) + ' 小時）' };
  return { ok: true };
}
/* 停課週六：holidays 為 [{id:'2027-01-02',date:'2027-01-02'}] 或日期字串陣列；
   補課場次本身 holiday=true 也視為停課（規則層同步標記）。 */
function dateKey(ms) { var d = new Date(ms);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function isHolidaySession(session, holidays) {
  if (!session) return false;
  if (session.holiday === true) return true;
  var key = dateKey(session.atMs);
  return (holidays || []).some(function (h) { return (typeof h === 'string' ? h : (h.date || h.id)) === key; });
}
function futureSaturdays(now, count) {
  var out = [], d = new Date(now); d.setHours(12, 0, 0, 0);
  var diff = (6 - d.getDay() + 7) % 7; d.setDate(d.getDate() + diff);
  for (var i = 0; i < (count || 12); i++) { out.push(dateKey(d.getTime())); d.setDate(d.getDate() + 7); }
  return out;
}
/* 已預約停課日補課的提醒名單（後台用） */
function holidayAlerts(holidays, sessions, makeups, roster) {
  var byId = {}; sessions.forEach(function (s) { byId[s.id] = s; });
  return makeups.filter(function (m) { return isHolidaySession(byId[m.session], holidays); })
    .map(function (m) { var s = byId[m.session];
      var r = (roster || []).filter(function (x) { return x.id === m.sid; })[0];
      return { sid: m.sid, name: r ? r.name : m.sid, branch: r ? displayBranch(r.branch) : '',
        date: dateKey(s.atMs), atMs: s.atMs, room: displayRoom(s.room), session: s.id, for: m.for }; })
    .sort(function (a, b) { return a.atMs - b.atMs; });
}
function canBookMakeup(leave, fromSession, makeupSession, now, holidays) {
  if (!leave) return { ok: false, reason: '要先請假才能預約補課' };
  if (!makeupSession || !isMakeupRoom(makeupSession.room)) return { ok: false, reason: '補課只限仙境教室、港和教室、屏東教室、里港教室' };
  /* 自己分部的正式課不能當補課（同教室的純補課場可以，如仙境分部→仙境教室補課場） */
  if (sessionKind(makeupSession) !== 'makeup' && sessionKind(fromSession) !== 'makeup' &&
      canonicalRoom(makeupSession.room) === canonicalRoom(fromSession.room))
    return { ok: false, reason: '這是自己分部的課，請選其他教室補課' };
  if (isHolidaySession(makeupSession, holidays)) return { ok: false, reason: '該週六停課（連續假期），請選其他補課日期' };
  if (makeupSession.atMs <= fromSession.atMs) return { ok: false, reason: '補課要在原課之後（同日較晚場次可）' };
  if (makeupSession.atMs > fromSession.atMs + 31 * DAY) return { ok: false, reason: '補課要在原課後 31 天內' };
  if (now >= makeupSession.atMs - HOUR) return { ok: false, reason: '補課預約已截止（補課前 1 小時）' };
  return { ok: true };
}
function makeupOptions(sessions, fromSession, now, holidays) {
  return sessions.filter(function (s) { return canBookMakeup({ id: 'x' }, fromSession, s, now, holidays).ok; })
    .sort(function (a, b) { return a.atMs - b.atMs; });
}
function canCancelLeave(leave, makeup, fromSession, now) {
  if (makeup) return { ok: false, reason: '已有補課預約，請先取消補課' };
  if (now > leaveDeadline(fromSession)) return { ok: false, reason: '已截止取消（同請假截止）' };
  return { ok: true };
}
function canCancelMakeup(fromSession, now) {
  if (now > leaveDeadline(fromSession)) return { ok: false, reason: '已截止取消（同請假截止）' };
  return { ok: true };
}
/* 點名名單：固定分部正式課=該分部名單＋來補課者；常態班/純補課場=只列預約補課者。
   港和教室等以教室名排的正式課，對照回固定分部名單。請假自動標記。 */
function fixedBranchOf(session) {
  if (sessionKind(session) === 'makeup') return null;
  for (var i = 0; i < FIXED_BRANCHES.length; i++)
    if (canonicalRoom(FIXED_BRANCHES[i]) === canonicalRoom(session.room)) return FIXED_BRANCHES[i];
  return null;
}
function rollcallList(session, roster, leaves, makeups, sessionsById) {
  var rows = [], seen = {}, branch = fixedBranchOf(session);
  if (branch) {
    roster.filter(function (r) { return r.branch === branch && r.active !== false; }).forEach(function (r) {
      var leave = leaves.filter(function (l) { return l.sid === r.id && l.session === session.id; })[0];
      var mk = leave && makeups.filter(function (m) { return m.sid === r.id && m.for === session.id; })[0];
      var mkS = mk && sessionsById[mk.session];
      seen[r.id] = true;
      rows.push({ sid: r.id, name: r.name, branch: r.branch, status: leave ? 'leave' : null,
        note: leave ? ('請假' + (mkS ? '→' + fmtDate(mkS.atMs) + ' ' + displayRoom(mkS.room) : '（未預約補課）')) : '' });
    });
  }
  makeups.filter(function (m) { return m.session === session.id && !seen[m.sid]; }).forEach(function (m) {
    var r = roster.filter(function (x) { return x.id === m.sid; })[0];
    if (r) rows.push({ sid: r.id, name: r.name, branch: r.branch, status: null, note: '補課（原課 ' + fmtDate((sessionsById[m.for] || {}).atMs) + '）' });
  });
  return rows;
}
function summaryTSV(branch, sessions, roster, leaves, makeups, att, sessionsById) {
  var cols = sessions.filter(function (s) {
    return sessionKind(s) !== 'makeup' && canonicalRoom(s.room) === canonicalRoom(branch);
  }).sort(function (a, b) { return a.atMs - b.atMs; });
  var lines = [['姓名'].concat(cols.map(function (s) { return fmtDate(s.atMs); })).join('\t')];
  roster.filter(function (r) { return r.branch === branch; }).forEach(function (r) {
    var cells = cols.map(function (s) {
      var leave = leaves.filter(function (l) { return l.sid === r.id && l.session === s.id; })[0];
      if (leave) {
        var mk = makeups.filter(function (m) { return m.sid === r.id && m.for === s.id; })[0];
        if (!mk) return '請假未補';
        var mkAtt = att.filter(function (a) { return a.sid === r.id && a.session === mk.session; })[0];
        return '請假→' + fmtDate((sessionsById[mk.session] || {}).atMs) + '補課' + (mkAtt ? (mkAtt.status === 'present' ? '✓' : '未到') : '');
      }
      var a = att.filter(function (x) { return x.sid === r.id && x.session === s.id; })[0];
      return a ? (a.status === 'present' ? '出席' : '缺席') : '';
    });
    lines.push([r.name].concat(cells).join('\t'));
  });
  return lines.join('\n');
}
function fmtDate(ms) { if (!ms) return ''; var d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate(); }
function fmtDT(ms) { var d = new Date(ms); return fmtDate(ms) + '（' + '日一二三四五六'[d.getDay()] + '）' +
  ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
/* 佇列 job id 每次操作唯一：重複請假/取消/再預約不會撞到舊 calQueue 文件
   （學員對已存在文件 set=update、規則只准老師 update，曾誤報操作失敗） */
function jobUid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function calJob(type, student, session, extra) {
  var title = (type === 'leave' ? '請假：' : type === 'makeup' ? '補課：' : '取消：') +
    student.name + '（' + displayBranch(student.branch) + '）' + (extra || '');
  return { id: 'cal_' + type + '_' + student.id + '_' + session.id + '_' + jobUid(), sid: student.id, kind: 'cal',
    type: type, title: title, startMs: session.atMs, endMs: session.endMs || session.atMs + 2 * HOUR,
    location: displayRoom(session.room), status: 'pending', tries: 0, createdAt: Date.now() };
}
/* 試算表同步 job：與 cal job 共用 calQueue 佇列，kind='sheet' 時橋接走 action 'sheet'。
   欄位對應試算表：日期、學員、分部、類型、場地、時間、備註（+ job id 防重複）。 */
var SHEET_TYPES = { leave: '請假', makeup: '補課', 'cancel-leave': '取消請假',
  'cancel-makeup': '取消補課', present: '出席', absent: '缺席' };
function sheetJob(type, student, session, note) {
  var label = SHEET_TYPES[type] || type;
  return { id: 'sheet_' + type + '_' + student.id + '_' + session.id + '_' + jobUid(), sid: student.id, kind: 'sheet',
    type: type, label: label, title: label + '：' + student.name + '（' + displayBranch(student.branch) + '）',
    date: dateKey(session.atMs), name: student.name, branch: displayBranch(student.branch),
    room: displayRoom(session.room), location: displayRoom(session.room),
    time: fmtDT(session.atMs).slice(-5) + '–' + fmtDT(session.endMs || session.atMs + 2 * HOUR).slice(-5),
    note: note || '', startMs: session.atMs, endMs: session.endMs || session.atMs + 2 * HOUR,
    status: 'pending', tries: 0, createdAt: Date.now() };
}
/* 點名儲存 → 每位學員一列出席/缺席（id 含 status，改狀態會新增一列、重存同狀態防重複） */
function attSheetJobs(session, draft, roster) {
  return Object.keys(draft).map(function (sid) {
    var r = (roster || []).filter(function (x) { return x.id === sid; })[0] ||
      { id: sid, name: sid, branch: '' };
    var j = sheetJob(draft[sid], r, session, '');
    j.id = 'sheet_' + draft[sid] + '_' + sid + '_' + session.id; // 點名重存同狀態防重複（老師有 update 權限）
    return j;
  });
}

/* ---------- Demo 資料層 ---------- */
function nextSaturday(from, addWeeks, hh, mm) {
  var d = new Date(from); d.setHours(hh, mm, 0, 0);
  var diff = (6 - d.getDay() + 7) % 7; if (diff === 0 && d.getTime() <= from) diff = 7;
  d.setDate(d.getDate() + diff + addWeeks * 7); return d.getTime();
}
/* 港和教室上課日期（老師 2026-12-15 提供，週六 09:30–11:30；2026/11/21 已過，補登） */
var GANGHE_DATES = ['2026-11-21', '2026-12-19', '2027-01-16', '2027-02-20', '2027-03-20', '2027-04-17',
  '2027-05-15', '2027-06-19', '2027-08-21', '2027-09-18'];
function gangheSessions() {
  return GANGHE_DATES.map(function (d) {
    var p = d.split('-');
    var at = new Date(+p[0], +p[1] - 1, +p[2], 9, 30, 0, 0).getTime();
    return { id: 'sess_gh_' + d.replace(/-/g, ''), room: '港和教室', kind: 'class',
      atMs: at, endMs: at + 2 * HOUR, leaveHrs: 24 };
  });
}

/* 仙境分部上課日期（老師 2026-12-18 提供，週六 09:00–11:00） */
var XIANJING_DATES = ['2027-01-30', '2027-03-06', '2027-04-03', '2027-05-29', '2027-06-05',
  '2027-07-03', '2027-08-07', '2027-09-04', '2027-10-02', '2027-11-06'];
/* 里港分部上課日期（老師 2026-12-18 提供，週六 09:30–11:30；2026/12/12 已過，補登） */
var LIGANG_DATES = ['2026-12-12', '2027-01-09', '2027-02-13', '2027-03-13', '2027-04-10', '2027-05-08',
  '2027-06-12', '2027-07-10', '2027-08-14', '2027-09-11'];
function classSessions(dates, room, prefix, h, m) {
  return dates.map(function (d) {
    var p = d.split('-');
    var at = new Date(+p[0], +p[1] - 1, +p[2], h, m, 0, 0).getTime();
    return { id: prefix + d.replace(/-/g, ''), room: room, kind: 'class',
      atMs: at, endMs: at + 2 * HOUR, leaveHrs: 24 };
  });
}
function xianjingSessions() { return classSessions(XIANJING_DATES, '仙境分部（每月上課）', 'sess_xj_', 9, 0); }
function ligangSessions() { return classSessions(LIGANG_DATES, '里港教室', 'sess_lg_', 9, 30); }
function seed(now) {
  /* 試作名單：仙境分部真名單（老師 2026-12-15 提供，見 ../學員名單.md） */
  var roster = ['顏慧貞', '林香姣', '王素玲', '林美玲', '魏美珠', '尤慧英'].map(function (name) {
    return { id: studentKey(name, '仙境分部（每月上課）'), name: name, branch: '仙境分部（每月上課）', active: true, uid: '' };
  });
  var sessions = [];
  /* 三分部正式課程（固定 id，匯入防重複；同時開放其他分部補課加入） */
  sessions = sessions.concat(gangheSessions(), xianjingSessions(), ligangSessions());
  for (var w = 0; w < 6; w++) MAKEUP_VENUES.forEach(function (v, i) {
    var p = v.start.split(':'), e = v.end.split(':');
    var at = nextSaturday(now, w, +p[0], +p[1]);
    var end = new Date(at); end.setHours(+e[0], +e[1], 0, 0);
    sessions.push({ id: 'mk_' + i + '_' + at, room: v.room, kind: 'makeup', atMs: at, endMs: end.getTime(), leaveHrs: 24 });
  });
  return { roster: roster, accounts: {}, sessions: sessions, leaves: [], makeups: [], att: [],
    calQueue: [], lineBindings: {}, holidays: [], progress: [], seq: 100 };
}
var KEY = 'ocs_demo_v2'; /* v2：換仙境分部真名單試作，舊示範資料不沿用 */
function load() {
  try { var raw = global.localStorage && global.localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (e) {}
  var db = seed(Date.now()); save(db); return db;
}
function save(db) { try { if (global.localStorage) global.localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} }
/* 學員 key：姓名+分部確定性雜湊（FNV-1a 64bit 近似），同時是 roster 文件 id 與登入帳號前綴 */
function studentKey(name, branch) {
  var s = name + '|' + branch, h1 = 0x811c9dc5, h2 = 0x01000193;
  for (var i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (s.charCodeAt(i) + i), 0x85ebca6b) >>> 0;
  }
  return 's' + ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-8);
}
function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return 'h' + h; }

var api = { BRANCHES: BRANCHES, FIXED_BRANCHES: FIXED_BRANCHES, MAKEUP_VENUES: MAKEUP_VENUES,
  CLASSROOMS: CLASSROOMS, PROGRESS_ROOMS: PROGRESS_ROOMS, roomOfBranch: roomOfBranch,
  sortProgress: sortProgress, latestProgress: latestProgress, REGIONS: REGIONS, GANGHE_DATES: GANGHE_DATES, gangheSessions: gangheSessions, XIANJING_DATES: XIANJING_DATES, LIGANG_DATES: LIGANG_DATES, xianjingSessions: xianjingSessions, ligangSessions: ligangSessions,
  canonicalRoom: canonicalRoom, displayRoom: displayRoom, displayBranch: displayBranch,
  regionOfRoom: regionOfRoom, sessionKind: sessionKind, isOwnClass: isOwnClass,
  makeupByRegion: makeupByRegion,
  isMakeupRoom: isMakeupRoom, dateKey: dateKey, isHolidaySession: isHolidaySession,
  futureSaturdays: futureSaturdays, holidayAlerts: holidayAlerts, canLeave: canLeave, canBookMakeup: canBookMakeup, makeupOptions: makeupOptions,
  canCancelLeave: canCancelLeave, canCancelMakeup: canCancelMakeup, rollcallList: rollcallList,
  summaryTSV: summaryTSV, fmtDate: fmtDate, fmtDT: fmtDT, calJob: calJob, sheetJob: sheetJob, attSheetJobs: attSheetJobs, seed: seed, load: load, save: save, hash: hash, studentKey: studentKey };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.OCS = api;
})(typeof window !== 'undefined' ? window : globalThis);
