/* 設定：填入 firebaseConfig + adminEmails 後自動切正式模式，未填維持 demo。
   金鑰類（LINE channel secret、access token）絕對不要放這裡，
   只放 Apps Script 的 Script Properties。firebaseConfig 是公開設定，非密碼。 */
window.OCS_CONFIG = {
  firebaseConfig: {
    apiKey: "AIzaSyBPt_h7GO0MIhav-BqKGd6j5mGlqV6GMcA",
    authDomain: "sonora-class.firebaseapp.com",
    projectId: "sonora-class",
    storageBucket: "sonora-class.firebasestorage.app",
    messagingSenderId: "622841911055",
    appId: "1:622841911055:web:137705c409885d2522507a"
  },
  adminEmails: ['elfland95@gmail.com'],
  liffId: '2013195758-uU2KHKjz', // 正式：LINE LIFF ID（公開），未填時 LINE 按鈕顯示待設定
  bridgeUrl: 'https://script.google.com/macros/s/AKfycbx79v5Ux3VCKl7nD-HAIj_fhh1-w7kD4ZfZBL0A_ZKCKk-orTsXpMV4xcW3ZYRgX3OU/exec',              // 正式：Apps Script Web App URL（行事曆/LINE 橋接），未填時同步顯示待設定
  sheetUrl: '', // 上課總表網址（重建後自動記住，也可填死在這裡）
  bridgeSecret: 'kn0oGDoQOuC2KosQvGogdogFdzHRpOze'            // 選填：與 Apps Script BRIDGE_SECRET 相同字串（僅防隨意呼叫，非真正金鑰）
};
window.OCS_CONFIG.mode =
  (window.OCS_CONFIG.firebaseConfig && window.OCS_CONFIG.firebaseConfig.apiKey &&
   window.OCS_CONFIG.adminEmails && window.OCS_CONFIG.adminEmails.length)
    ? 'firebase' : 'demo';
