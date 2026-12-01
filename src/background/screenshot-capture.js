// ── 截圖標註：擷取畫面 ────────────────────────────────────
// 注意：這個檔案不可加入 Google 登入或對外連線的程式，否則防毒（Emsisoft）會把整個檔案誤判為 Generic.JS.SpyVPN.A
// 擷取目前可見畫面（框選截圖、捲動拼接都用它），以及用偵錯介面截整頁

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

onMessages({
  // 只允許目前顯示中的分頁截自己的畫面，避免截到使用者已切換過去的其他分頁
  async screenshot_capture({ sender }) {
    try {
      if (!sender.tab?.active) throw new Error('分頁未顯示');
      return { dataUrl: await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' }) };
    } catch (error) {
      return { dataUrl: null, error: errorText(error) };
    }
  },

  // 只允許目前顯示中分頁的主框架截自己的整頁；失敗時 screenshot.js 改用捲動拼接
  async screenshot_captureFullPage({ sender }) {
    try {
      if (!sender.tab?.active || sender.frameId !== 0) throw new Error('分頁未顯示');
      return await captureFullPage(sender.tab.id);
    } catch (error) {
      return { dataUrl: null, error: errorText(error) };
    }
  },
});
