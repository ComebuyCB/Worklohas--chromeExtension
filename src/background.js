// Service worker 進入點：只負責依序載入各主題的檔案
// 各檔共用同一個全域範圍，_shared 要先載入，功能檔才用得到裡面的函式
importScripts(
  'background/_shared/messaging.js',
  'background/favicon.js',
  'background/screenshot.js',
  'background/facebook.js'
);
