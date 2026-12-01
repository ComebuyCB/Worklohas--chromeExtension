// ── Favicon 代抓（help、popup/toggleInject）───────────────────
// 擴充功能頁面直接用 <img> 載入其他網站的 favicon 會被跨網域 CORP/CORS 擋下，由這裡抓回後轉成 data URL
async function blobToDataUrl(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:${blob.type || 'image/x-icon'};base64,${btoa(binary)}`;
}

onMessages({
  // 抓不到時回傳 dataUrl: null，畫面保留原本的預設圖示
  async favicon_get({ data }) {
    try {
      const res = await fetch(data.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { dataUrl: await blobToDataUrl(await res.blob()) };
    } catch (_) {
      return { dataUrl: null };
    }
  },
});
