/**
 * Apps Script 編輯器裡只貼這一份 loader（2026-12-18 起）。
 * 真正的橋接程式在 GitHub repo 的 apps-script/Code.gs，每次執行時抓最新版來跑，
 * 之後改橋接程式只要 push repo，不用再進編輯器貼上、不用重新部署。
 * 部署：Web App（執行身分：我；存取權：所有人），沿用既有部署 URL。
 * 金鑰仍放「專案設定 > 指令碼屬性」：BRIDGE_SECRET 等，不要寫進程式。
 */
var CODE_URL = 'https://raw.githubusercontent.com/ocarina-practice-org/sonora-class/main/apps-script/Code.gs';
function loadImpl_() {
  var code = UrlFetchApp.fetch(CODE_URL + '?t=' + Date.now()).getContentText();
  code = code.replace('function doPost', 'function doPostImpl')
             .replace('function setupNewSheet', 'function setupNewSheetImpl')
             .replace('function refillAll', 'function refillAllImpl');
  (0, eval)(code);
}
function doPost(e) { loadImpl_(); return doPostImpl(e); }
function setupNewSheet() { loadImpl_(); return setupNewSheetImpl(); }
function refillAll() { loadImpl_(); return refillAllImpl(); }
/* 權限範圍宣告：讓 Apps Script 偵測到 eval 程式用到的服務（不會真的執行） */
function scopes_() {
  if (false) {
    DriveApp.getFilesByName('');
    SpreadsheetApp.create('');
    CalendarApp.getCalendarsByName('');
    LockService.getScriptLock();
    PropertiesService.getScriptProperties();
  }
}
