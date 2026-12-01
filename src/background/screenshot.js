// ── 截圖標註：注入工具、換頁接回、快捷鍵 ─────────────────────
// 不需要 Google 登入
const SCREENSHOT_COMMAND = 'open-screenshot-editor';
const SCREENSHOT_CSS = 'src/inject/_screenshot/screenshot.css';
const SCREENSHOT_TAB_KEY = 'wl_report_tab'; // 開著工具的分頁，換頁後要接回去；瀏覽器關閉就不需要了，存 session
const SCREENSHOT_FILES = [
  'static/plugins/jquery-3.6.4/jquery.min.js',
  'src/inject/_screenshot/screenshot.js'
];

// method：open 是使用者開啟，resume 是換頁後接回；extra 是額外傳給工具的選項
async function injectScreenshotEditor(tabId, method, extra = {}) {
  const res = await fetch(chrome.runtime.getURL(SCREENSHOT_CSS));
  const cssText = await res.text();
  const commands = await chrome.commands.getAll();
  const shortcut = commands.find(command => command.name === SCREENSHOT_COMMAND)?.shortcut || '';
  const target = { tabId };

  await chrome.scripting.executeScript({ target, files: SCREENSHOT_FILES });
  await chrome.scripting.executeScript({
    target,
    func: (method, options) => window.wlScreenshot[method](options),
    args: [method, { cssText, shortcut, ...extra }]
  });
}

// isIdle：從 popup 開啟，不直接進入截圖模式，維持一般模式
async function openScreenshotEditor(tabId, { isIdle = false } = {}) {
  await injectScreenshotEditor(tabId, 'open', { isIdle });
  await chrome.storage.session.set({ [SCREENSHOT_TAB_KEY]: tabId });
}

// 同一分頁換頁後，網頁內的工具會跟著消失，載入完成時接回去
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  const stored = await chrome.storage.session.get(SCREENSHOT_TAB_KEY);
  if (stored[SCREENSHOT_TAB_KEY] !== tabId) return;
  // 瀏覽器內建頁、商店頁無法注入，回到一般網頁時會再接回
  injectScreenshotEditor(tabId, 'resume').catch(error => console.log('[截圖標註] 此頁無法接回工具', error.message));
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== SCREENSHOT_COMMAND || !tab?.id) return;
  openScreenshotEditor(tab.id).catch(error => console.error('[截圖標註] 無法開啟', error));
});

onMessages({
  // popup 按鈕開啟：只接受擴充功能自己的頁面，網頁內的腳本不能指定要注入的分頁
  async screenshot_open({ sender, data }) {
    if (sender.tab) throw new Error('不允許的來源');
    await openScreenshotEditor(data.tabId, { isIdle: true });
  },

  // 使用者在目前記錄的分頁按結束；被其他分頁接手時不會送這個訊息
  async screenshot_closed({ sender }) {
    const stored = await chrome.storage.session.get(SCREENSHOT_TAB_KEY);
    if (stored[SCREENSHOT_TAB_KEY] === sender.tab?.id) await chrome.storage.session.remove(SCREENSHOT_TAB_KEY);
  },
});

// ── 截圖標註：擷取畫面 ────────────────────────────────────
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
