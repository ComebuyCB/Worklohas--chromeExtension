// ── Google 登入權杖 ───────────────────────────────────────
// interactive：true 時會跳出 Google 登入視窗，只有使用者按「登入」時才用
function getToken(interactive = false) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(chrome.runtime.lastError?.message || 'No token');
      } else {
        resolve(token);
      }
    });
  });
}

function authHeaders(token) {
  return {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

// 登出：清掉 Chrome 快取的權杖並撤銷授權；未登入時不做事
async function revokeToken() {
  const token = await getToken(false).catch(() => null);
  if (!token) return;
  await new Promise(resolve => chrome.identity.removeCachedAuthToken({ token }, resolve));
  fetch(`https://accounts.google.com/o/oauth2/revoke?token=${token}`).catch(() => {});
}
