// Service worker 進入點：只負責依序載入各主題的檔案
// 各檔共用同一個全域範圍，_shared 要先載入，功能檔才用得到裡面的函式
// 注意：截圖擷取（screenshot-capture.js）不可和 Google 登入、對外連線的程式寫在同一個檔案，否則會被防毒誤判為 Generic.JS.SpyVPN.A
importScripts(
  'background/_shared/messaging.js',
  'background/_shared/google-auth.js',
  'background/_shared/google-sheet.js',
  'background/account.js',
  'background/clipboard.js',
  'background/password-manager.js',
  'background/favicon.js',
  'background/screenshot.js',
  'background/screenshot-capture.js'
);
