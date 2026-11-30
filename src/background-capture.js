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

// 整頁截圖：和 F12「Capture full size screenshot」相同，透過偵錯介面截取整個網頁（含捲動範圍）
// 做法也和 F12 相同：暫時把頁面尺寸設成整頁大小再截圖，截完還原；只靠 captureBeyondViewport 時，超出一個畫面的部分會重複第一個畫面
// 接上偵錯介面時 Chrome 會在分頁上方顯示提示列，截完立刻中斷連線，提示列就會消失
const FULL_PAGE_SETTLE_DELAY = 300; // 整頁截圖改尺寸後，等網頁重畫的毫秒數

async function captureFullPage(tabId) {
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    const metrics = await chrome.debugger.sendCommand(target, 'Page.getLayoutMetrics');
    // cssContentSize 是 CSS 像素；舊版 Chrome 只有 contentSize
    const size = metrics.cssContentSize || metrics.contentSize;
    const width = Math.ceil(size.width);
    const height = Math.ceil(size.height);
    const { result } = await chrome.debugger.sendCommand(target, 'Runtime.evaluate', { expression: 'window.devicePixelRatio', returnByValue: true });
    const deviceScaleFactor = result?.value || 1;

    await chrome.debugger.sendCommand(target, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    try {
      // 改尺寸後要等網頁用新尺寸重畫，馬上截圖的話超出一個畫面的部分仍是舊畫面
      await new Promise(resolve => setTimeout(resolve, FULL_PAGE_SETTLE_DELAY));
      const { data } = await chrome.debugger.sendCommand(target, 'Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      return { dataUrl: `data:image/png;base64,${data}`, width, height };
    } finally {
      await chrome.debugger.sendCommand(target, 'Emulation.clearDeviceMetricsOverride').catch(() => {});
    }
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.to !== 'background.js' || message.type !== 'captureFullPage') return false;

  (async () => {
    try {
      // 只允許目前顯示中分頁的主框架截自己的整頁
      if (!sender.tab?.active || sender.frameId !== 0) throw new Error('分頁未顯示');
      const result = await captureFullPage(sender.tab.id);
      sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: result });
    } catch (e) {
      sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { dataUrl: null, error: e.message } });
    }
  })();
  return true;
});
