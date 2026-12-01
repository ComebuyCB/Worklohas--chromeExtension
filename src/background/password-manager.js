// ── 測試帳密管理（inject/worklohas.com，經 content.js 轉送）──────
// 存在試算表的 Passwords 分頁，A:網站 B:帳號 C:密碼 D:時間
const PM_TAB = 'Passwords';

// 帳密管理只開放給這些網域的分頁主框架（content.js 也有一份，先擋一次）
const PM_HOSTS = ['worklohas.com', 'worklohas.dev'];

defineSheetTab(PM_TAB, ['網站', '帳號', '密碼', '時間']);

// 由 sender.url 算出呼叫者所在的網站，格式與 inject/worklohas.com/index.js 的 site 相同
// 不採用網頁送來的 site，避免網頁讀取或改動其他網站的帳密
function getPMSite(sender) {
  if (!sender.tab || sender.frameId !== 0 || !sender.url) return null;
  const { protocol, hostname, pathname } = new URL(sender.url);
  if (protocol !== 'https:') return null;
  if (!PM_HOSTS.some(domain => hostname === domain || hostname.endsWith('.' + domain))) return null;
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
  return hostname + (isAdmin ? '/admin' : '');
}

async function pmReadItems(token, sheetId) {
  const rows = await readRows(token, sheetId, PM_TAB);
  return rows.map(({ row, values }) => ({
    row,
    site:      values[0] || '',
    account:   values[1] || '',
    password:  values[2] || '',
    timestamp: values[3] || ''
  }));
}

// 先確認來源網站，不符合就不取 token、不碰試算表
async function checkPMSite(context) {
  const site = getPMSite(context.sender);
  if (!site) throw new Error('不允許的來源');
  return { ...context, site };
}

// 舊試算表可能沒有 Passwords 分頁或少了「時間」欄，每次都確保一次
async function ensurePMTab(context) {
  await ensureTab(context.token, context.sheetId, PM_TAB);
  return context;
}

const pmHandlers = {
  // 只回傳目前網站的帳密
  async pm_list({ token, sheetId, site }) {
    return { items: (await pmReadItems(token, sheetId)).filter(item => item.site === site) };
  },

  // 帳密是在登入頁暫存、下一頁才送出，兩頁屬於同一網站才寫入；完全相同的帳密不重複寫入
  async pm_add({ token, sheetId, site, data }) {
    if (data.site !== site) throw new Error('網站不符');
    const items = await pmReadItems(token, sheetId);
    if (items.some(item => item.site === site && item.account === data.account && item.password === data.password)) return;
    await appendRow(token, sheetId, PM_TAB, [site, data.account, data.password, new Date().toISOString()]);
  },

  // 只能刪除目前網站的列
  async pm_delete({ token, sheetId, site, data }) {
    const target = (await pmReadItems(token, sheetId)).find(item => item.row === data.row);
    if (target?.site !== site) throw new Error('網站不符');
    await deleteRows(token, sheetId, PM_TAB, [data.row]);
  },
};

// 由外到內執行：檢查來源網站 → 取得 token 與試算表 → 確保分頁 → 處理訊息
onMessages(wrapHandlers(withSheet(wrapHandlers(pmHandlers, ensurePMTab)), checkPMSite));
