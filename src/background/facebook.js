// ── Facebook 圖片 / 影片下載（inject/facebook.com/video-download.js）────────
// inject 腳本經 content.js（inject-config.js 的 onMessage）轉送過來
const FB_MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const FB_VIDEO_KEYS = ['hd_src', 'playable_url_quality_hd', 'browser_native_hd_url', 'sd_src', 'playable_url', 'browser_native_sd_url'];
const FB_UA_RULE_ID = 1;

// 只改「擴充自己發出」的請求的 User-Agent（tabId -1），不影響正在看的 FB 分頁
async function setFbMobileUA(isOn) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [FB_UA_RULE_ID],
    addRules: isOn ? [{
      id: FB_UA_RULE_ID,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'user-agent', operation: 'set', value: FB_MOBILE_UA }] },
      condition: { urlFilter: '||facebook.com/', tabIds: [-1], resourceTypes: ['xmlhttprequest', 'other'] }
    }] : []
  });
}

// 影片網址的 efg 參數是 base64 JSON，vencode_tag 記錄編碼方式（dash_ 開頭為影音分軌）
function getFbEncodeTag(url) {
  try {
    const efg = new URL(url).searchParams.get('efg').replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(efg)).vencode_tag || '';
  } catch (_) {
    return '';
  }
}

// 從 HTML 找「影音合一」的 MP4，排除 DASH 分軌；畫質高的排前面
function extractFbVideos(rawHtml, id) {
  const html = rawHtml.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const idPositions = [...html.matchAll(new RegExp(id, 'g'))].map(m => m.index);
  const videos = [];
  const add = (url, key, index) => {
    const tag = getFbEncodeTag(url);
    if (!/\.mp4/.test(url) || /bytestart/.test(url) || /^dash/i.test(tag)) return;
    const keyRank = FB_VIDEO_KEYS.indexOf(key);
    videos.push({ url, key, tag, index, rank: keyRank >= 0 ? keyRank : (/hd|720|1080/i.test(tag) ? 10 : 11) });
  };
  for (const m of html.matchAll(/"([a-z_]+)":"(https:\\?\/\\?\/[^"]+)"/g)) {
    try { add(JSON.parse(`"${m[2]}"`), m[1], m.index); } catch (_) { /* 不是合法字串就略過 */ }
  }
  for (const m of html.matchAll(/video_redirect\/\?src=([^"&]+)/g)) {
    try { add(decodeURIComponent(m[1]), 'video_redirect', m.index); } catch (_) { /* 解碼失敗就略過 */ }
  }
  // 優先取影片 id 附近的網址，排除同頁的推薦影片
  const nearby = videos.filter(video => idPositions.some(pos => Math.abs(pos - video.index) < 50000));
  return (nearby.length ? nearby : videos).sort((a, b) => a.rank - b.rank);
}

async function findFbVideo(id) {
  const watchUrl = encodeURIComponent(`https://www.facebook.com/watch/?v=${id}`);
  const sources = [
    { src: `https://www.facebook.com/plugins/video.php?href=${watchUrl}&show_text=0`, isMobile: false },
    { src: `https://m.facebook.com/watch/?v=${id}`, isMobile: true },
    { src: `https://m.facebook.com/reel/${id}`, isMobile: true },
    { src: `https://www.facebook.com/reel/${id}`, isMobile: true },
  ];
  const log = [];
  try {
    for (const { src, isMobile } of sources) {
      try {
        await setFbMobileUA(isMobile);
        const res = await fetch(src, { credentials: 'include' });
        const videos = extractFbVideos(await res.text(), id);
        log.push(`${src} → HTTP ${res.status}，${videos.length ? videos.map(v => v.key).join(', ') : '無'}`);
        if (videos.length) return { ...videos[0], src, log };
      } catch (error) {
        log.push(`${src} → 失敗 ${errorText(error)}`);
      }
    }
  } finally {
    await setFbMobileUA(false);
  }
  return { log };
}

// 訊息源自網頁環境，網頁本身也能送出同樣的訊息，所以只放行 Facebook 圖片 / 影片主機與固定格式的檔名
function assertFbDownload({ url, name }) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !hostname.endsWith('.fbcdn.net')) throw new Error('不允許的下載網址');
  if (!/^fb_\d+(_video|_audio)?\.(mp4|m4a|jpe?g|png|webp|gif)$/i.test(name)) throw new Error('不允許的檔名');
}

onMessages({
  async facebook_findVideo({ data }) {
    if (!/^\d+$/.test(data.id)) throw new Error('影片 id 格式不符');
    return findFbVideo(data.id);
  },
  async facebook_download({ data }) {
    data.items.forEach(assertFbDownload);
    await Promise.all(data.items.map(({ url, name }) => chrome.downloads.download({ url, filename: name })));
  },
});
