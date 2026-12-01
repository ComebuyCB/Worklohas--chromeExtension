// ── 訊息收發 ──────────────────────────────────────────────
// 各主題用 onMessages 登記自己的訊息類型，這裡統一接收、回應
// 訊息類型以功能為前綴：auth_、clip_、pm_、favicon_、screenshot_
// 收件者名稱沿用 'background.js'（popup、content script 都用這個名稱送訊息），不是實際檔名
// 處理函式回傳的物件就是回應的 data；沒有回傳時回應 { status: 'success' }，丟錯時回應 { status: 'error', error }
const MESSAGE_HANDLERS = {};

// handlers：{ 訊息類型: async (context) => data }
// context：{ message, sender, data }，經 wrapHandlers 包裝後可再多出其他欄位（例如 token、sheetId）
function onMessages(handlers) {
  Object.entries(handlers).forEach(([type, handler]) => {
    if (MESSAGE_HANDLERS[type]) throw new Error(`訊息類型重複登記：${type}`);
    MESSAGE_HANDLERS[type] = handler;
  });
}

// 包裝一組處理函式：先執行 before 補充 context（丟錯就中止），再交給原本的處理函式
function wrapHandlers(handlers, before) {
  return Object.fromEntries(Object.entries(handlers).map(([type, handler]) => [
    type,
    async context => handler(await before(context))
  ]));
}

function errorText(error) {
  return error?.message || String(error);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.from || message.to !== 'background.js') return false;
  const handler = MESSAGE_HANDLERS[message.type];
  if (!handler) return false;

  const reply = data => sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data });
  (async () => {
    try {
      const data = await handler({ message, sender, data: message.data || {} });
      reply(data ?? { status: 'success' });
    } catch (error) {
      reply({ status: 'error', error: errorText(error) });
    }
  })();
  return true;
});
