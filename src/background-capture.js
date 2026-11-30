// 截圖標註：擷取目前分頁的可見畫面，由 background.js 用 importScripts 載入
// 和 Google 登入、試算表的程式分開放，各檔只做一件事
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.to !== 'background.js' || message.type !== 'captureScreen') return false;

  (async () => {
    try {
      // 只允許目前顯示中的分頁截自己的畫面，避免截到使用者已切換過去的其他分頁
      if (!sender.tab?.active) throw new Error('分頁未顯示');
      const dataUrl = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' });
      sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { dataUrl } });
    } catch (e) {
      sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { dataUrl: null, error: e.message } });
    }
  })();
  return true;
});
