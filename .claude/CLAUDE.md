# Worklohas 擴充功能：專案注意事項

## 防毒誤判：截圖擷取與 Google 登入不可寫在同一個檔案

`chrome.tabs.captureVisibleTab` 和 `chrome.identity.getAuthToken` 不可出現在同一個 `.js` 檔案。
放在一起時，Emsisoft 會把該檔判定為 `Generic.JS.SpyVPN.A`（截畫面再上傳的間諜程式特徵），攔截商店自動更新、擴充功能損壞。

- 目前位置：擷取畫面在 `src/background/screenshot.js`；`src/background.js` 只用 `importScripts` 載入各檔。
- 2026-12-01 起剪貼簿、測試帳密改存 `chrome.storage.sync`（`src/_shared/store.js`），已移除 Google 登入與試算表；之後若要再加回 Google 登入，務必放在擷取畫面以外的檔案。
- 防毒是逐檔比對，用 `importScripts` 分檔就不會觸發。
- 新增或搬移程式時，不要把截圖 API 放進取得 Google token 的檔案，反之亦然。
- 不確定時：推測試分支到 GitHub（命名 `test/<月日>/<序號>`），請同事下載 zip 看會不會被防毒擋。

### 2026-11-30 ～ 12-01 的分支測試結果

1.1104.1 沒有截圖工具，正常；1.1127.1、1.1130.1（拆檔前）被擋。以 `background.js` 為對象逐一拿掉程式：

| 分支 | 內容 | 結果 |
|---|---|---|
| test/1130/1 | 拿掉全部截圖程式 | 通過 |
| test/1130/2 | 只拿掉 `tabs.onUpdated` | 被擋 |
| test/1130/3 | 只拿掉 `scripting.executeScript` | 被擋 |
| test/1130/4 | 只拿掉 `captureVisibleTab` | 通過 |
| test/1130/5 | `captureVisibleTab` 搬到獨立檔 | 通過 |
| test/1130/6 | test/1130/5 再加上 `chrome.debugger` 整頁截圖（與擷取同檔） | 通過 |
| test/1201/1 | background 依主題拆檔，擷取獨立一檔 | 通過 |
| test/1201/2 | 擷取與 `fetch`、`executeScript`、`tabs.onUpdated` 同檔，token 在另一檔 | 通過 |

分支都保留在 GitHub 上，可下載比對。

結論：觸發條件是 `captureVisibleTab` 與 Google token 程式同檔；擷取畫面搭配 `fetch`、`executeScript`、`chrome.debugger` 都沒問題。
