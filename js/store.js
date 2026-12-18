/* 資料層：demo（localStorage）與正式（Firebase Auth + Firestore）共用同一介面。
   畫面只呼叫 OCSStore，db 為載入後的記憶體快照，寫入同時更新快照與後端。
   正式模式集合：roster/sessions/leaves/makeups/att/calQueue/lineBindings/gens/holidays（停課週六）/progress（上課進度）
   學員帳號：<studentKey>[-世代]@op-students.example.com（重設密碼=世代+1 重新認領） */
(function (global) {
'use strict';
var OCS = global.OCS || (typeof require !== 'undefined' ? require('./core.js') : null);

function err(msg) { var e = new Error(msg); e.userMsg = msg; return e; }
/* Firestore 錯誤轉具體中文原因（畫面不再只顯示「操作失敗」） */
function wrapErr(e, action) {
  if (!e || e.userMsg) return e;
  var code = e.code || '';
  var msg = code === 'permission-denied'
    ? action + '被系統拒絕（權限不足）：可能已經操作過、已截止，或名單狀態異常。請先重新整理確認紀錄；若紀錄已出現，代表其實已成功'
    : (code === 'unavailable' || code === 'deadline-exceeded' || /network|offline/i.test(e.message || ''))
    ? action + '失敗：網路連線不穩，請檢查網路後再試一次'
    : code === 'not-found' ? action + '失敗：找不到這筆資料（可能已被老師處理），請重新整理'
    : action + '失敗' + (code ? '（' + code + '）' : '') + '，請再試一次；持續失敗請截圖給老師';
  var w = err(msg); w.code = code; w.cause = e; return w;
}
function asJobs(job) { return !job ? [] : (Array.isArray(job) ? job : [job]); }
function kindOfRoom(room) {
  return (room === '仙境教室' || room === '屏東教室') ? 'makeup' : 'class';
}
function emptyDb() {
  return { roster: [], accounts: {}, sessions: [], leaves: [], makeups: [], att: [],
    calQueue: [], lineBindings: {}, holidays: [], progress: [], seq: 100 };
}

/* ---------- Demo ---------- */
function DemoStore(config) {
  this.mode = 'demo'; this.config = config || {};
  this.db = OCS.load();
  if (!this.db.holidays) this.db.holidays = []; // 舊 demo 資料補欄位
  if (!this.db.progress) this.db.progress = [];
}
DemoStore.prototype.persist = function () { OCS.save(this.db); };
DemoStore.prototype.studentLogin = function (name, branch, pw) {
  var st = this.db.roster.filter(function (r) {
    return r.name === name && r.branch === branch && r.active !== false; })[0];
  if (!st) return Promise.reject(err('名單裡沒有這位學員，請老師先在後台加入名單'));
  if (this.db.accounts[st.id] && this.db.accounts[st.id] !== OCS.hash(pw))
    return Promise.reject(err('密碼不對，忘記請老師重設'));
  this.db.accounts[st.id] = OCS.hash(pw); this.persist();
  return Promise.resolve(st);
};
DemoStore.prototype.adminLogin = function (id, pw) {
  if (id === 'teacher' && pw === 'demo1234') return Promise.resolve({ email: 'teacher' });
  return Promise.reject(err('帳號或密碼不對'));
};
DemoStore.prototype.logout = function () { return Promise.resolve(); };
DemoStore.prototype.bindLine = function (lineUserId, name, branch, pw) {
  var self = this;
  return this.studentLogin(name, branch, pw).then(function (st) {
    self.db.lineBindings[lineUserId] = st.id; self.persist(); return st;
  });
};
DemoStore.prototype.lineStudent = function (lineUserId) {
  var sid = this.db.lineBindings[lineUserId];
  return Promise.resolve(this.db.roster.filter(function (r) { return r.id === sid; })[0] || null);
};
DemoStore.prototype._queue = function (job) {
  var db = this.db;
  asJobs(job).forEach(function (j) {
    db.calQueue = db.calQueue.filter(function (x) { return x.id !== j.id; });
    db.calQueue.push(j);
  });
};
DemoStore.prototype.saveLeave = function (leave, job) {
  this.db.leaves.push(leave); this._queue(job); this.persist();
  return Promise.resolve();
};
DemoStore.prototype.saveMakeup = function (mk, job) {
  this.db.makeups.push(mk); this._queue(job); this.persist();
  return Promise.resolve();
};
DemoStore.prototype.deleteMakeup = function (sid, forId, job) {
  this.db.makeups = this.db.makeups.filter(function (m) { return !(m.sid === sid && m.for === forId); });
  this._queue(job); this.persist(); return Promise.resolve();
};
DemoStore.prototype.deleteLeave = function (sid, sessionId, job) {
  this.db.leaves = this.db.leaves.filter(function (l) { return !(l.sid === sid && l.session === sessionId); });
  this._queue(job); this.persist(); return Promise.resolve();
};
DemoStore.prototype.saveAtt = function (sessionId, draft, jobs) {
  var db = this.db;
  db.att = db.att.filter(function (a) { return a.session !== sessionId; });
  Object.keys(draft).forEach(function (sid) {
    db.att.push({ sid: sid, session: sessionId, status: draft[sid] }); });
  this._queue(jobs);
  this.persist(); return Promise.resolve();
};
DemoStore.prototype.clearRecords = function () {
  var n = this.db.leaves.length + this.db.makeups.length + this.db.att.length + this.db.calQueue.length;
  this.db.leaves = []; this.db.makeups = []; this.db.att = []; this.db.calQueue = [];
  this.persist(); return Promise.resolve(n);
};
DemoStore.prototype.addStudent = function (name, branch) {
  var id = OCS.studentKey(name, branch);
  if (this.db.roster.some(function (r) { return r.id === id; }))
    return Promise.reject(err('名單裡已有這位學員'));
  var st = { id: id, name: name, branch: branch, active: true, uid: '' };
  this.db.roster.push(st); this.persist(); return Promise.resolve(st);
};
DemoStore.prototype.toggleStudent = function (id) {
  var r = this.db.roster.filter(function (x) { return x.id === id; })[0];
  if (r) { r.active = r.active === false; this.persist(); }
  return Promise.resolve(r);
};
DemoStore.prototype.resetPassword = function (id) {
  delete this.db.accounts[id]; this.persist(); return Promise.resolve();
};
DemoStore.prototype.addSession = function (room, atMs, leaveHrs) {
  var s = { id: 'sess_' + atMs + '_' + OCS.studentKey(room, '').slice(1, 7), room: room,
    kind: kindOfRoom(room),
    atMs: atMs, endMs: atMs + 2 * 3600000, leaveHrs: leaveHrs,
    holiday: OCS.isMakeupRoom(room) && OCS.isHolidaySession({ atMs: atMs }, this.db.holidays) };
  if (this.db.sessions.some(function (x) { return x.id === s.id; }))
    return Promise.reject(err('這個時間已經有這堂課了'));
  this.db.sessions.push(s); this.persist(); return Promise.resolve(s);
};
DemoStore.prototype.importSeed = function () {
  var seed = OCS.seed(Date.now()), added = { roster: 0, sessions: 0 }, db = this.db;
  seed.roster.forEach(function (r) {
    if (!db.roster.some(function (x) { return x.id === r.id; })) { db.roster.push(r); added.roster++; } });
  seed.sessions.forEach(function (s) {
    /* 防重複：同 id，或同教室（新舊名對照）同時段已存在都不再建 */
    if (!db.sessions.some(function (x) { return x.id === s.id ||
        (x.atMs === s.atMs && OCS.canonicalRoom(x.room) === OCS.canonicalRoom(s.room)); }))
      { db.sessions.push(s); added.sessions++; } });
  this.persist(); return Promise.resolve(added);
};
DemoStore.prototype.setHoliday = function (date, on) {
  var db = this.db;
  db.holidays = db.holidays.filter(function (h) { return (h.date || h.id) !== date; });
  if (on) db.holidays.push({ id: date, date: date, at: Date.now() });
  db.sessions.forEach(function (s) {
    if (OCS.isMakeupRoom(s.room) && OCS.dateKey(s.atMs) === date) s.holiday = !!on; });
  this.persist(); return Promise.resolve({ date: date, on: !!on });
};
DemoStore.prototype.loadProgress = function () { return Promise.resolve(this.db.progress); };
DemoStore.prototype.addProgress = function (entry) {
  var p = { id: 'prog_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    room: OCS.canonicalRoom(entry.room), date: entry.date, song: entry.song || '',
    focus: entry.focus || '', homework: entry.homework || '', createdAt: Date.now() };
  this.db.progress.push(p); this.persist(); return Promise.resolve(p);
};
DemoStore.prototype.deleteProgress = function (id) {
  this.db.progress = this.db.progress.filter(function (p) { return p.id !== id; });
  this.persist(); return Promise.resolve();
};
DemoStore.prototype.flushSync = function () { return Promise.resolve(); };
DemoStore.prototype.syncCal = function () {
  if (!this.config.bridgeUrl && this.mode !== 'demo')
    return Promise.resolve({ pendingSetup: true, done: 0 });
  var n = 0;
  this.db.calQueue.forEach(function (j) { if (j.status === 'pending') { j.status = 'done'; j.tries++; n++; } });
  this.persist(); return Promise.resolve({ done: n, simulated: this.mode === 'demo' });
};
DemoStore.prototype.retryCal = function (id) {
  var j = this.db.calQueue.filter(function (x) { return x.id === id; })[0];
  if (j) { j.status = 'done'; j.tries++; this.persist(); }
  return Promise.resolve(j);
};

/* ---------- Firebase ---------- */
var SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
function loadScript(src) {
  return new Promise(function (res, rej) {
    var s = document.createElement('script'); s.src = src;
    s.onload = res; s.onerror = function () { rej(err('Firebase 程式載入失敗，請檢查網路')); };
    document.head.appendChild(s);
  });
}
function FirebaseStore(config, firebaseImpl) {
  this.mode = 'firebase'; this.config = config;
  this.db = emptyDb(); this.fb = firebaseImpl || null; this.me = null; this.isAdmin = false;
}
FirebaseStore.prototype.init = function () {
  var self = this;
  if (this._initPromise) return this._initPromise; // 快取：避免重複載入 SDK
  if (this.fb) { this._wire(); this._initPromise = Promise.resolve(); return this._initPromise; }
  this._initPromise = loadScript(SDK + 'firebase-app-compat.js')
    .then(function () { // auth 與 firestore 平行下載，不再串行等三支
      return Promise.all([loadScript(SDK + 'firebase-auth-compat.js'),
        loadScript(SDK + 'firebase-firestore-compat.js')]);
    })
    .then(function () { self.fb = global.firebase; self._wire(); })
    .catch(function (e) { self._initPromise = null; throw e; });
  return this._initPromise;
};
FirebaseStore.prototype._wire = function () {
  if (!this.fb.apps || !this.fb.apps.length) this.fb.initializeApp(this.config.firebaseConfig);
  this.auth = this.fb.auth(); this.fs = this.fb.firestore();
};
FirebaseStore.prototype._col = function (name) { return this.fs.collection(name); };
FirebaseStore.prototype._getAll = function (name) {
  return this._col(name).get().then(function (snap) {
    var out = []; snap.forEach(function (d) { var v = d.data(); v.id = v.id || d.id; out.push(v); });
    return out;
  });
};
FirebaseStore.prototype._loadStudentData = function (st) {
  var self = this;
  return Promise.all([
    this._getAll('sessions'),
    this._getAll('holidays'),
    this._col('leaves').where('sid', '==', st.id).get(),
    this._col('makeups').where('sid', '==', st.id).get(),
    /* 進度讀取失敗（規則未發佈等）不擋登入，顯示時再提示 */
    this._getAll('progress').catch(function () { return []; })
  ]).then(function (r) {
    self.db.sessions = r[0]; self.db.holidays = r[1];
    self.db.leaves = []; r[2].forEach(function (d) { self.db.leaves.push(d.data()); });
    self.db.makeups = []; r[3].forEach(function (d) { self.db.makeups.push(d.data()); });
    self.db.progress = r[4];
    self.db.roster = [st];
  });
};
FirebaseStore.prototype._loadAdminData = function () {
  var self = this, names = ['roster', 'sessions', 'leaves', 'makeups', 'att', 'calQueue', 'holidays', 'progress'];
  /* progress 規則未發佈前讀不到不擋後台登入 */
  return Promise.all(names.map(function (n) {
    var p = self._getAll(n);
    return n === 'progress' ? p.catch(function () { return []; }) : p;
  })).then(function (r) {
    names.forEach(function (n, i) { self.db[n] = r[i]; });
    return self._getAll('lineBindings').then(function (lb) {
      self.db.lineBindings = {};
      lb.forEach(function (b) { self.db.lineBindings[b.id] = b.sid; });
    });
  });
};
FirebaseStore.prototype.studentLogin = function (name, branch, pw) {
  var self = this, key = OCS.studentKey(name, branch);
  if (!pw || pw.length < 6) return Promise.reject(err('密碼至少 6 個字（正式版規定）'));
  return this.init().then(function () {
    return self._col('gens').doc(key).get();
  }).then(function (g) {
    var gen = g.exists ? (g.data().gen || 0) : 0;
    var email = key + (gen ? '-' + gen : '') + '@op-students.example.com';
    return self.auth.signInWithEmailAndPassword(email, pw)
      .catch(function (e) {
        if (e.code === 'auth/user-not-found' || e.code === 'auth/invalid-credential' ||
            e.code === 'auth/invalid-login-credentials') {
          /* 可能是第一次使用：嘗試建帳號；若帳號已存在則是密碼錯誤 */
          return self.auth.createUserWithEmailAndPassword(email, pw)
            .catch(function (e2) {
              if (e2.code === 'auth/email-already-in-use') throw err('密碼不對，忘記請老師重設');
              throw e2;
            });
        }
        throw e;
      });
  }).then(function (cred) {
    return self._col('roster').doc(key).get().then(function (doc) {
      if (!doc.exists || doc.data().name !== name || doc.data().branch !== branch ||
          doc.data().active === false) {
        return self.auth.signOut().then(function () {
          throw err('名單裡沒有這位學員，請老師先在後台加入名單'); });
      }
      var st = doc.data(); st.id = key; self.me = st;
      var claim = (!st.uid || st.uid !== cred.user.uid)
        ? self._col('roster').doc(key).update({ uid: cred.user.uid }) : Promise.resolve();
      /* 認領 uid 與載入資料互不相依，平行進行少等一趟 */
      return Promise.all([claim, self._loadStudentData(st)]).then(function () { return st; });
    });
  });
};
FirebaseStore.prototype.adminLogin = function (email, pw) {
  var self = this;
  if ((this.config.adminEmails || []).indexOf(email) < 0)
    return Promise.reject(err('這個信箱不是老師帳號'));
  return this.init().then(function () {
    return self.auth.signInWithEmailAndPassword(email, pw);
  }).then(function () {
    self.isAdmin = true; return self._loadAdminData();
  }).then(function () { return { email: email }; })
    .catch(function (e) {
      if (e.userMsg) throw e;
      throw err('帳號或密碼不對');
    });
};
FirebaseStore.prototype.logout = function () {
  this.me = null; this.isAdmin = false; this.db = emptyDb();
  return this.auth ? this.auth.signOut() : Promise.resolve();
};
FirebaseStore.prototype.bindLine = function (lineUserId, name, branch, pw) {
  var self = this;
  return this.studentLogin(name, branch, pw).then(function (st) {
    return self._col('lineBindings').doc(lineUserId)
      .set({ sid: st.id, at: Date.now() }).then(function () {
        self.db.lineBindings[lineUserId] = st.id; return st; });
  });
};
FirebaseStore.prototype.lineStudent = function (lineUserId) {
  /* 綁定後免登入：靠 Firebase 登入狀態保持（關閉 LIFF 再開仍在），
     再核對 lineBindings 的 sid 與登入學員一致才直接進主畫面。
     沒有登入狀態、綁定不存在或不一致（例如換了 LINE 帳號）→ 回傳 null 走綁定流程。 */
  var self = this;
  if (this.me) {
    var bound = this.db.lineBindings[lineUserId];
    return Promise.resolve(!bound || bound === this.me.id ? this.me : null);
  }
  return this.init().then(function () {
    return new Promise(function (resolve) {
      if (!self.auth.onAuthStateChanged) return resolve(self.auth.currentUser || null);
      var unsub = self.auth.onAuthStateChanged(function (user) {
        if (unsub) unsub();
        resolve(user || null);
      });
    });
  }).then(function (user) {
    var email = user && user.email;
    if (!email || email.indexOf('@op-students.example.com') < 0) return null;
    var key = email.split('@')[0].split('-')[0];
    /* 綁定核對與名單讀取平行進行（key 由登入信箱推得，不需等綁定結果） */
    return Promise.all([self._col('lineBindings').doc(lineUserId).get(),
      self._col('roster').doc(key).get()]).then(function (r) {
      var b = r[0], doc = r[1];
      if (!b.exists || b.data().sid !== key) return null;
      if (!doc.exists || doc.data().active === false) return null;
      var st = doc.data(); st.id = key; self.me = st;
      self.db.lineBindings[lineUserId] = key;
      return self._loadStudentData(st).then(function () { return st; });
    });
  }).catch(function () { return null; });
};
FirebaseStore.prototype._queueJob = function (job) {
  var self = this, jobs = asJobs(job);
  if (!jobs.length) return Promise.resolve();
  /* 先把佇列寫進 Firestore（快，確保不漏），橋接同步（Apps Script 較慢）
     改背景執行、不擋畫面；失敗留 pending，後台「立即同步」可重送。
     ⚠️ 佇列寫入失敗絕不能讓已成功的請假/補課被誤報失敗（2026-12-15 實例：
     同 id 佇列文件已存在時，學員 set=update、規則只准老師 update →
     permission-denied，請假其實已寫入卻顯示「操作失敗」且畫面未更新）。
     同 id 已存在就換新 id 重新建立（學員有 create 權限），橋接以新 id
     防重複、試算表也會多一列新紀錄；再失敗就留記憶體 pending 背景直送。 */
  return Promise.all(jobs.map(function (j) {
    self.db.calQueue = self.db.calQueue.filter(function (x) { return x.id !== j.id; });
    self.db.calQueue.push(j);
    return self._col('calQueue').doc(j.id).set(j).catch(function (e) {
      if (!e || e.code !== 'permission-denied') throw e;
      j.id = j.id + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      return self._col('calQueue').doc(j.id).set(j);
    }).catch(function (e) { j.queueError = (e && e.code) || 'queue-failed'; });
  })).catch(function () { /* 佇列任何失敗都不擋主操作 */ }).then(function () {
    self._syncPromise = Promise.all(jobs.map(function (j) { return self._trySend(j); }));
    self._syncPromise.catch(function () {});
  });
};
/* 等背景橋接同步完成（測試/後台需要確認時用；學員畫面不呼叫） */
FirebaseStore.prototype.flushSync = function () {
  return this._syncPromise || Promise.resolve();
};
/* 自動送橋接（行事曆/試算表）：成功標 done；失敗或未填橋接網址留 pending，
   後台同步區可重送，橋接以 job id 防重複。學員無 calQueue update 權限時忽略，
   紀錄維持 pending 由老師同步確認（重送不會重複寫入）。永不 reject，不擋請假流程。 */
FirebaseStore.prototype._trySend = function (job) {
  var self = this;
  if (!this.config.bridgeUrl || typeof fetch === 'undefined') return Promise.resolve(job);
  return this._postBridge(job).then(function (r) {
    if (r && r.ok) {
      job.status = 'done'; job.tries++;
      return self._col('calQueue').doc(job.id)
        .update({ status: 'done', tries: job.tries })
        .catch(function () {}).then(function () { return job; });
    }
    job.tries++;
    return job;
  }).catch(function () { job.tries++; return job; });
};
FirebaseStore.prototype.saveLeave = function (leave, job) {
  var self = this;
  return this._col('leaves').doc(leave.sid + '_' + leave.session).set(leave)
    .then(function () {
      if (!self.db.leaves.some(function (l) { return l.sid === leave.sid && l.session === leave.session; }))
        self.db.leaves.push(leave);
      return self._queueJob(job);
    })
    .catch(function (e) { throw wrapErr(e, '請假'); });
};
FirebaseStore.prototype.saveMakeup = function (mk, job) {
  var self = this;
  return this._col('makeups').doc(mk.sid + '_' + mk.for).set(mk)
    .then(function () {
      if (!self.db.makeups.some(function (m) { return m.sid === mk.sid && m.for === mk.for; }))
        self.db.makeups.push(mk);
      return self._queueJob(job);
    })
    .catch(function (e) { throw wrapErr(e, '預約補課'); });
};
FirebaseStore.prototype.deleteMakeup = function (sid, forId, job) {
  var self = this;
  return this._col('makeups').doc(sid + '_' + forId).delete().then(function () {
    self.db.makeups = self.db.makeups.filter(function (m) { return !(m.sid === sid && m.for === forId); });
    return self._queueJob(job);
  }).catch(function (e) { throw wrapErr(e, '取消補課'); });
};
FirebaseStore.prototype.deleteLeave = function (sid, sessionId, job) {
  var self = this;
  return this._col('leaves').doc(sid + '_' + sessionId).delete().then(function () {
    self.db.leaves = self.db.leaves.filter(function (l) { return !(l.sid === sid && l.session === sessionId); });
    return self._queueJob(job);
  }).catch(function (e) { throw wrapErr(e, '取消請假'); });
};
FirebaseStore.prototype.saveAtt = function (sessionId, draft, jobs) {
  var self = this, batch = this.fs.batch();
  Object.keys(draft).forEach(function (sid) {
    batch.set(self._col('att').doc(sid + '_' + sessionId),
      { sid: sid, session: sessionId, status: draft[sid] });
  });
  return batch.commit().then(function () {
    self.db.att = self.db.att.filter(function (a) { return a.session !== sessionId; });
    Object.keys(draft).forEach(function (sid) {
      self.db.att.push({ sid: sid, session: sessionId, status: draft[sid] }); });
    return self._queueJob(jobs);
  }).catch(function (e) { throw wrapErr(e, '點名儲存'); });
};
FirebaseStore.prototype.clearRecords = function () {
  var self = this, cols = ['leaves', 'makeups', 'att', 'calQueue'], total = 0;
  function clearCol(i) {
    if (i >= cols.length) return Promise.resolve(total);
    return self._col(cols[i]).get().then(function (snap) {
      var docs = [];
      snap.forEach(function (doc) { docs.push(doc); });
      return docs.reduce(function (p, doc) {
        return p.then(function () { return doc.ref.delete(); })
          .then(function () { total++; });
      }, Promise.resolve());
    }).then(function () { return clearCol(i + 1); });
  }
  return clearCol(0).then(function () {
    self.db.leaves = []; self.db.makeups = []; self.db.att = []; self.db.calQueue = [];
    return total;
  }).catch(function (e) { throw wrapErr(e, '清空紀錄'); });
};
FirebaseStore.prototype.addStudent = function (name, branch) {
  var self = this, id = OCS.studentKey(name, branch);
  if (this.db.roster.some(function (r) { return r.id === id; }))
    return Promise.reject(err('名單裡已有這位學員'));
  var st = { id: id, name: name, branch: branch, active: true, uid: '' };
  return this._col('roster').doc(id).set(
    { name: name, branch: branch, active: true, uid: '' })
    .then(function () { self.db.roster.push(st); return st; });
};
FirebaseStore.prototype.toggleStudent = function (id) {
  var r = this.db.roster.filter(function (x) { return x.id === id; })[0];
  if (!r) return Promise.resolve(null);
  var next = r.active === false;
  return this._col('roster').doc(id).update({ active: next })
    .then(function () { r.active = next; return r; });
};
FirebaseStore.prototype.resetPassword = function (id) {
  var self = this;
  return this._col('gens').doc(id).get().then(function (g) {
    var gen = (g.exists ? (g.data().gen || 0) : 0) + 1;
    return self._col('gens').doc(id).set({ gen: gen });
  }).then(function () {
    return self._col('roster').doc(id).update({ uid: '' });
  });
};
FirebaseStore.prototype.addSession = function (room, atMs, leaveHrs) {
  var self = this;
  var s = { id: 'sess_' + atMs + '_' + OCS.studentKey(room, '').slice(1, 7), room: room,
    kind: kindOfRoom(room),
    atMs: atMs, endMs: atMs + 2 * 3600000, leaveHrs: leaveHrs,
    holiday: OCS.isMakeupRoom(room) && OCS.isHolidaySession({ atMs: atMs }, this.db.holidays) };
  if (this.db.sessions.some(function (x) { return x.id === s.id; }))
    return Promise.reject(err('這個時間已經有這堂課了'));
  return this._col('sessions').doc(s.id).set(
    { room: s.room, kind: s.kind, atMs: s.atMs, endMs: s.endMs, leaveHrs: s.leaveHrs, holiday: s.holiday })
    .then(function () { self.db.sessions.push(s); return s; });
};
FirebaseStore.prototype.importSeed = function () {
  var self = this, seed = OCS.seed(Date.now()), added = { roster: 0, sessions: 0 };
  var jobs = [];
  seed.roster.forEach(function (r) {
    if (!self.db.roster.some(function (x) { return x.id === r.id; })) {
      added.roster++;
      jobs.push(self._col('roster').doc(r.id).set(
        { name: r.name, branch: r.branch, active: true, uid: '' })
        .then(function () { self.db.roster.push(r); }));
    }
  });
  seed.sessions.forEach(function (s) {
    if (!self.db.sessions.some(function (x) { return x.id === s.id ||
        (x.atMs === s.atMs && OCS.canonicalRoom(x.room) === OCS.canonicalRoom(s.room)); })) {
      added.sessions++;
      s.holiday = OCS.isMakeupRoom(s.room) && OCS.isHolidaySession(s, self.db.holidays);
      jobs.push(self._col('sessions').doc(s.id).set(
        { room: s.room, kind: s.kind || 'class', atMs: s.atMs, endMs: s.endMs, leaveHrs: s.leaveHrs, holiday: s.holiday })
        .then(function () { self.db.sessions.push(s); }));
    }
  });
  return Promise.all(jobs).then(function () { return added; });
};
FirebaseStore.prototype.setHoliday = function (date, on) {
  var self = this, batch = this.fs.batch();
  var ref = this._col('holidays').doc(date);
  if (on) batch.set(ref, { date: date, at: Date.now() }); else batch.delete(ref);
  /* 同步標記該日補課場次，讓安全規則也能擋下停課日預約 */
  this.db.sessions.forEach(function (s) {
    if (OCS.isMakeupRoom(s.room) && OCS.dateKey(s.atMs) === date)
      batch.update(self._col('sessions').doc(s.id), { holiday: !!on });
  });
  return batch.commit().then(function () {
    self.db.holidays = self.db.holidays.filter(function (h) { return (h.date || h.id) !== date; });
    if (on) self.db.holidays.push({ id: date, date: date, at: Date.now() });
    self.db.sessions.forEach(function (s) {
      if (OCS.isMakeupRoom(s.room) && OCS.dateKey(s.atMs) === date) s.holiday = !!on; });
    return { date: date, on: !!on };
  });
};
FirebaseStore.prototype.loadProgress = function () {
  var self = this;
  return this.init().then(function () { return self._getAll('progress'); })
    .then(function (list) { self.db.progress = list; return list; });
};
FirebaseStore.prototype.addProgress = function (entry) {
  var self = this;
  var p = { room: OCS.canonicalRoom(entry.room), date: entry.date, song: entry.song || '',
    focus: entry.focus || '', homework: entry.homework || '', createdAt: Date.now() };
  var id = 'prog_' + p.createdAt.toString(36) + Math.random().toString(36).slice(2, 8);
  return this._col('progress').doc(id).set({ room: p.room, date: p.date, song: p.song,
    focus: p.focus, homework: p.homework, createdAt: p.createdAt }).then(function () {
    p.id = id; self.db.progress.push(p); return p;
  }).catch(function (e) { throw wrapErr(e, '進度儲存'); });
};
FirebaseStore.prototype.deleteProgress = function (id) {
  var self = this;
  return this._col('progress').doc(id).delete().then(function () {
    self.db.progress = self.db.progress.filter(function (p) { return p.id !== id; });
  }).catch(function (e) { throw wrapErr(e, '進度刪除'); });
};
FirebaseStore.prototype._postBridge = function (job) {
  return fetch(this.config.bridgeUrl, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ secret: this.config.bridgeSecret || '',
      action: job.kind === 'sheet' ? 'sheet' : 'cal', job: job })
  }).then(function (r) { return r.json(); });
};
FirebaseStore.prototype.syncCal = function () {
  var self = this;
  if (!this.config.bridgeUrl) return Promise.resolve({ pendingSetup: true, done: 0 });
  var pending = this.db.calQueue.filter(function (j) { return j.status === 'pending'; });
  var done = 0;
  return pending.reduce(function (p, job) {
    return p.then(function () {
      return self._postBridge(job).then(function (r) {
        if (r && r.ok) {
          job.status = 'done'; job.tries++; done++;
          return self._col('calQueue').doc(job.id).update({ status: 'done', tries: job.tries });
        }
        job.tries++;
        return self._col('calQueue').doc(job.id).update({ tries: job.tries });
      }).catch(function () {
        job.tries++;
        return self._col('calQueue').doc(job.id).update({ tries: job.tries }).catch(function () {});
      });
    });
  }, Promise.resolve()).then(function () { return { done: done, total: pending.length }; });
};
FirebaseStore.prototype.retryCal = function (id) {
  var job = this.db.calQueue.filter(function (x) { return x.id === id; })[0];
  if (!job) return Promise.resolve(null);
  if (!this.config.bridgeUrl) return Promise.resolve({ pendingSetup: true });
  var self = this;
  return this._postBridge(job).then(function (r) {
    if (r && r.ok) {
      job.status = 'done'; job.tries++;
      return self._col('calQueue').doc(id).update({ status: 'done', tries: job.tries })
        .then(function () { return job; });
    }
    return job;
  }).catch(function () { job.tries++; return job; });
};

function create(config, firebaseImpl) {
  config = config || {};
  var formal = !!(config.firebaseConfig && config.firebaseConfig.apiKey &&
    config.adminEmails && config.adminEmails.length);
  return formal ? new FirebaseStore(config, firebaseImpl) : new DemoStore(config);
}
var api = { create: create, DemoStore: DemoStore, FirebaseStore: FirebaseStore };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
global.OCSStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
