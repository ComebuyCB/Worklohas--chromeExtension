// ── 截圖標註：注入工具、換頁接回、快捷鍵 ─────────────────────
// 擷取畫面在 screenshot-capture.js，不需要 Google 登入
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
