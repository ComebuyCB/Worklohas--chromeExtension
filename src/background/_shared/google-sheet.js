// ── Google 試算表 ─────────────────────────────────────────
// 所有功能共用使用者 Drive 裡同一份試算表，每個功能各用一個分頁（剪貼簿：ClipBoard、帳密：Passwords）
// 這裡只處理檔案本身與分頁的通用讀寫，各分頁的欄位由功能檔自己定義
const SHEET_TITLE = 'Chrome Extension For Worklohas';
const SHEET_ID_KEY = 'sheetId'; // help/main.js 也會讀這個值，連到使用者的試算表
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

// 各功能用 defineSheetTab 登記分頁與標題列；新建或重新找到試算表時一起建立、補齊
const SHEET_TABS = {};

function defineSheetTab(name, headers) {
  SHEET_TABS[name] = headers;
}

// 分頁最後一欄的欄名，例如 4 欄是 D
function lastColumn(name) {
  return String.fromCharCode(64 + SHEET_TABS[name].length);
}

// ── API 呼叫 ──────────────────────────────────────────────
// path 接在 SHEETS_API 後面；有 body 時預設 POST
function sheetFetch(token, path, body, method = body ? 'POST' : 'GET') {
  return fetch(`${SHEETS_API}${path}`, {
    method,
    headers: authHeaders(token),
    body: body && JSON.stringify(body)
  });
}

async function sheetJson(token, path) {
  const res = await sheetFetch(token, path);
  return res.json();
}

// ── 試算表 ID ─────────────────────────────────────────────
async function getSheetId() {
  const result = await chrome.storage.local.get(SHEET_ID_KEY);
  return result[SHEET_ID_KEY] || null;
}

async function setSheetId(id) {
  await chrome.storage.local.set({ [SHEET_ID_KEY]: id });
}

// 搜尋既有試算表（drive.file 範圍內，只看得到本擴充功能建立的檔案）
async function findExistingSheet(token) {
  const q = encodeURIComponent(`name='${SHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`,
    { headers: authHeaders(token) }
  );
  const data = await res.json();
  return data.files?.[0]?.id || null;
}

// 建立新試算表，已登記的分頁與標題列一起建好
async function createSheet(token) {
  const res = await sheetFetch(token, '', {
    properties: { title: SHEET_TITLE },
    sheets: Object.entries(SHEET_TABS).map(([name, headers]) => ({
      properties: { title: name },
      data: [{
        startRow: 0,
        startColumn: 0,
        rowData: [{ values: headers.map(header => ({ userEnteredValue: { stringValue: header } })) }]
      }]
    }))
  });
  const data = await res.json();
  return data.spreadsheetId;
}

// 重新找到的試算表可能是舊版建立的，補齊所有已登記的分頁與標題列
async function ensureAllTabs(token, sheetId) {
  for (const name of Object.keys(SHEET_TABS)) {
    await ensureTab(token, sheetId, name);
  }
}

// 取得可用的試算表 ID：先用快取，快取的檔案被刪掉時重新搜尋，找不到就新建
async function ensureSheet(token) {
  let id = await getSheetId();

  if (id) {
    const check = await sheetFetch(token, `/${id}?fields=spreadsheetId`);
    if (check.status !== 404) return id;
  }

  const found = await findExistingSheet(token);
  id = found || await createSheet(token);
  await setSheetId(id);
  if (found) await ensureAllTabs(token, id);
  return id;
}

// ── 分頁 ──────────────────────────────────────────────────
async function getTabs(token, sheetId) {
  const data = await sheetJson(token, `/${sheetId}?fields=sheets.properties`);
  return (data.sheets || []).map(sheet => sheet.properties);
}

// 分頁的 gid（batchUpdate 刪除列時要用）
async function getTabId(token, sheetId, name) {
  const tabs = await getTabs(token, sheetId);
  return tabs.find(tab => tab.title === name)?.sheetId;
}

// 分頁不存在就新增，並寫入標題列（舊版分頁可能少了新加的欄位）
async function ensureTab(token, sheetId, name) {
  const tabs = await getTabs(token, sheetId);
  if (!tabs.some(tab => tab.title === name)) {
    await sheetFetch(token, `/${sheetId}:batchUpdate`, { requests: [{ addSheet: { properties: { title: name } } }] });
  }
  await sheetFetch(token, `/${sheetId}/values/${name}!A1:${lastColumn(name)}1?valueInputOption=RAW`, { values: [SHEET_TABS[name]] }, 'PUT');
}

// ── 列的讀寫 ──────────────────────────────────────────────
// 讀取標題列以下的所有列，row 是試算表上的列號（從 2 開始）
async function readRows(token, sheetId, name) {
  const data = await sheetJson(token, `/${sheetId}/values/${name}!A2:${lastColumn(name)}`);
  return (data.values || []).map((values, i) => ({ row: i + 2, values }));
}

async function appendRow(token, sheetId, name, values) {
  const col = lastColumn(name);
  await sheetFetch(token, `/${sheetId}/values/${name}!A:${col}:append?valueInputOption=RAW`, { values: [values] });
}

async function updateRow(token, sheetId, name, row, values) {
  const col = lastColumn(name);
  await sheetFetch(token, `/${sheetId}/values/${name}!A${row}:${col}${row}?valueInputOption=RAW`, { values: [values] }, 'PUT');
}

// 一次更新多個儲存格：cells 是 [{ range: 'ClipBoard!C2', values: [['值']] }]
async function updateCells(token, sheetId, cells) {
  if (!cells.length) return;
  await sheetFetch(token, `/${sheetId}/values:batchUpdate`, { valueInputOption: 'RAW', data: cells });
}

// 刪除多列：由下往上刪，前面的列號才不會因為上方被刪而位移
async function deleteRows(token, sheetId, name, rows) {
  if (!rows.length) return;
  const gid = await getTabId(token, sheetId, name);
  const requests = [...rows].sort((a, b) => b - a).map(row => ({
    deleteDimension: { range: { sheetId: gid, dimension: 'ROWS', startIndex: row - 1, endIndex: row } }
  }));
  await sheetFetch(token, `/${sheetId}:batchUpdate`, { requests });
}

// ── 訊息處理包裝 ──────────────────────────────────────────
// 處理前先取得 Google token 與試算表 ID，放進 context 的 token、sheetId
function withSheet(handlers, { interactive = false } = {}) {
  return wrapHandlers(handlers, async context => {
    const token = await getToken(interactive);
    const sheetId = await ensureSheet(token);
    return { ...context, token, sheetId };
  });
}
