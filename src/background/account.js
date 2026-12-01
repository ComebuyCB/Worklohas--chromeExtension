// ── Google 帳號（popup 的登入、登出按鈕）────────────────────
onMessages({
  // 未登入時不跳登入視窗，只回報狀態
  async auth_check() {
    const token = await getToken(false).catch(() => null);
    return { authed: Boolean(token) };
  },

  // 登出後清掉試算表 ID，下次登入重新搜尋（可能換了帳號）
  async auth_logout() {
    await revokeToken();
    await setSheetId(null);
  },
});

// 登入：跳出 Google 登入視窗，並先準備好試算表
onMessages(withSheet({
  async auth_login() {},
}, { interactive: true }));
