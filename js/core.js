/* 陶笛樂團上課系統 core：純邏輯 + demo 資料層（localStorage）
   正式版將 DemoStore 換成 Firebase 資料層，邏輯函式不變。 */
(function (global) {
'use strict';
var BRANCHES = ['港和分部', '里港分部', '仙境分部（每月上課）', '高雄常態班', '屏東常態班'];
var FIXED_BRANCHES = BRANCHES.slice(0, 3);
var MAKEUP_VENUES = [
  { room: '高雄本部-仙境教室', start: '09:00', end: '11:00' },
  { room: '屏東本部-尬陶笛教室', start: '14:30', end: '16:30' }
];
var DAY = 86400000, HOUR = 3600000;

function isMakeupRoom(room) { return MAKEUP_VENUES.some(function (v) { return v.room === room; }); }
function leaveDeadline(session) { return session.atMs - (session.leaveHrs == null ? 24 : session.leaveHrs) * HOUR; }
function canLeave(student, session, now) {
  if (!student || !session) return { ok: false, reason: '找不到課程' };
  if (session.room !== student.branch) return { ok: false, reason: '只能請自己分部的課' };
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
      return { sid: m.sid, name: r ? r.name : m.sid, branch: r ? r.branch : '',
        date: dateKey(s.atMs), atMs: s.atMs, room: s.room, session: s.id, for: m.for }; })
    .sort(function (a, b) { return a.atMs - b.atMs; });
}
function canBookMakeup(leave, fromSession, makeupSession, now, holidays) {
  if (!leave) return { ok: false, reason: '要先請假才能預約補課' };
  if (!makeupSession || !isMakeupRoom(makeupSession.room)) return { ok: false, reason: '補課只限高雄仙境教室、屏東尬陶笛教室' };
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
/* 點名名單：固定分部=該分部名單；常態班/補課場=只列預約補課者。請假自動標記。 */
function rollcallList(session, roster, leaves, makeups, sessionsById) {
  var rows = [];
  if (FIXED_BRANCHES.indexOf(session.room) >= 0) {
    roster.filter(function (r) { return r.branch === session.room && r.active !== false; }).forEach(function (r) {
      var leave = leaves.filter(function (l) { return l.sid === r.id && l.session === session.id; })[0];
      var mk = leave && makeups.filter(function (m) { return m.sid === r.id && m.for === session.id; })[0];
      var mkS = mk && sessionsById[mk.session];
      rows.push({ sid: r.id, name: r.name, branch: r.branch, status: leave ? 'leave' : null,
        note: leave ? ('請假' + (mkS ? '→' + fmtDate(mkS.atMs) + ' ' + mkS.room : '（未預約補課）')) : '' });
    });
  } else {
    makeups.filter(function (m) { return m.session === session.id; }).forEach(function (m) {
      var r = roster.filter(function (x) { return x.id === m.sid; })[0];
      if (r) rows.push({ sid: r.id, name: r.name, branch: r.branch, status: null, note: '補課（原課 ' + fmtDate((sessionsById[m.for] || {}).atMs) + '）' });
    });
  }
  return rows;
}
function summaryTSV(branch, sessions, roster, leaves, makeups, att, sessionsById) {
  var cols = sessions.filter(function (s) { return s.room === branch; }).sort(function (a, b) { return a.atMs - b.atMs; });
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
function calJob(type, student, session, extra) {
  var title = (type === 'leave' ? '請假：' : type === 'makeup' ? '補課：' : '取消：') +
    student.name + '（' + student.branch + '）' + (extra || '');
  return { id: 'cal_' + type + '_' + student.id + '_' + session.id, sid: student.id, kind: 'cal',
    type: type, title: title, startMs: session.atMs, endMs: session.endMs || session.atMs + 2 * HOUR,
    location: session.room, status: 'pending', tries: 0, createdAt: Date.now() };
}
/* 試算表同步 job：與 cal job 共用 calQueue 佇列，kind='sheet' 時橋接走 action 'sheet'。
   欄位對應試算表：日期、學員、分部、類型、場地、時間、備註（+ job id 防重複）。 */
var SHEET_TYPES = { leave: '請假', makeup: '補課', 'cancel-leave': '取消請假',
  'cancel-makeup': '取消補課', present: '出席', absent: '缺席' };
function sheetJob(type, student, session, note) {
  var label = SHEET_TYPES[type] || type;
  return { id: 'sheet_' + type + '_' + student.id + '_' + session.id, sid: student.id, kind: 'sheet',
    type: type, label: label, title: label + '：' + student.name + '（' + student.branch + '）',
    date: dateKey(session.atMs), name: student.name, branch: student.branch,
    room: session.room, location: session.room,
    time: fmtDT(session.atMs).slice(-5) + '–' + fmtDT(session.endMs || session.atMs + 2 * HOUR).slice(-5),
    note: note || '', startMs: session.atMs, endMs: session.endMs || session.atMs + 2 * HOUR,
    status: 'pending', tries: 0, createdAt: Date.now() };
}
/* 點名儲存 → 每位學員一列出席/缺席（id 含 status，改狀態會新增一列、重存同狀態防重複） */
function attSheetJobs(session, draft, roster) {
  return Object.keys(draft).map(function (sid) {
    var r = (roster || []).filter(function (x) { return x.id === sid; })[0] ||
      { id: sid, name: sid, branch: '' };
    return sheetJob(draft[sid], r, session, '');
  });
}

/* ---------- Demo 資料層 ---------- */
function nextSaturday(from, addWeeks, hh, mm) {
  var d = new Date(from); d.setHours(hh, mm, 0, 0);
  var diff = (6 - d.getDay() + 7) % 7; if (diff === 0 && d.getTime() <= from) diff = 7;
  d.setDate(d.getDate() + diff + addWeeks * 7); return d.getTime();
}
function seed(now) {
  /* 試作名單：仙境分部真名單（老師 2026-12-15 提供，見 ../學員名單.md） */
  var roster = ['顏慧貞', '林香姣', '王素玲', '林美玲', '魏美珠', '尤慧英'].map(function (name) {
    return { id: studentKey(name, '仙境分部（每月上課）'), name: name, branch: '仙境分部（每月上課）', active: true, uid: '' };
  });
  var sessions = [];
  /* 試作課程：下一週六 09:00 仙境分部一堂（正式排課待老師提供） */
  var classAt = nextSaturday(now, 1, 9, 0);
  sessions.push({ id: 'sess_xj_' + classAt, room: '仙境分部（每月上課）', atMs: classAt, endMs: classAt + 2 * HOUR, leaveHrs: 24 });
  for (var w = 0; w < 6; w++) MAKEUP_VENUES.forEach(function (v, i) {
    var p = v.start.split(':'), e = v.end.split(':');
    var at = nextSaturday(now, w, +p[0], +p[1]);
    var end = new Date(at); end.setHours(+e[0], +e[1], 0, 0);
    sessions.push({ id: 'mk_' + i + '_' + at, room: v.room, atMs: at, endMs: end.getTime(), leaveHrs: 24 });
  });
  return { roster: roster, accounts: {}, sessions: sessions, leaves: [], makeups: [], att: [],
    calQueue: [], lineBindings: {}, holidays: [], seq: 100 };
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
  isMakeupRoom: isMakeupRoom, dateKey: dateKey, isHolidaySession: isHolidaySession,
  futureSaturdays: futureSaturdays, holidayAlerts: holidayAlerts, canLeave: canLeave, canBookMakeup: canBookMakeup, makeupOptions: makeupOptions,
  canCancelLeave: canCancelLeave, canCancelMakeup: canCancelMakeup, rollcallList: rollcallList,
  summaryTSV: summaryTSV, fmtDate: fmtDate, fmtDT: fmtDT, calJob: calJob, sheetJob: sheetJob, attSheetJobs: attSheetJobs, seed: seed, load: load, save: save, hash: hash, studentKey: studentKey };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.OCS = api;
})(typeof window !== 'undefined' ? window : globalThis);
