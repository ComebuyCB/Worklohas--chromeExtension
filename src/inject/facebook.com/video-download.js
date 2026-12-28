/*=== Facebook 圖片 / 影片下載按鈕 ===*/
// 注入腳本跑在頁面環境，無法直接呼叫 chrome.runtime；
// 透過 postMessage → content.js（inject-config.js 的 onMessage）→ background.js 轉送，結果以 RESULT 回傳

wlOnce('facebook.com/video-download', () => {
  wlLog('Facebook 影片下載 已載入')

  const pending = new Map()
  let reqSeq = 0

  // 送訊息給 content.js，等待對應 reqId 的 RESULT
  function request(type, data) {
    const reqId = ++reqSeq
    return new Promise((resolve) => {
      pending.set(reqId, resolve)
      window.postMessage({ from: 'facebook.com/video-download', to: 'content.js', type, data: { ...data, reqId } }, '*')
    })
  }

  wlMessage({
    RESULT(event) {
      const { reqId, result } = event.data.data || {}
      pending.get(reqId)?.(result)
      pending.delete(reqId)
    },
  })

  const ICON_DOWNLOAD = '<svg height="18" width="18" fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path><path d="M4.5 17.5v1.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"></path></svg>'
  const LABEL = '圖片/影片'

  const btn = document.createElement('button')
  btn.id = 'wl-fbdl-btn'
  btn.type = 'button'
  btn.innerHTML = `${ICON_DOWNLOAD}<span class="js-label">${LABEL}</span>`
  document.body.append(btn)
  const label = btn.querySelector('.js-label')

  let busy = false
  let resetTimer = null
  const status = (t, isBusy = false) => {
    clearTimeout(resetTimer)
    label.textContent = t
    busy = isBusy
    btn.classList.toggle('is_busy', isBusy)
    btn.disabled = isBusy
  }
  const reset = () => { resetTimer = setTimeout(() => { status(LABEL); detect() }, 4000) }

  // ── 偵測此頁的影片 / 圖片 ──────────────────────────────
  const getVideoId = url => url.match(/(?:reel\/|videos\/|v=)(\d+)/)?.[1]
  const isPhotoPage = () => /\/photo(?:\.php|s)?[\/?]/.test(location.pathname + location.search) || /[?&]fbid=/.test(location.search)

  // 相片檢視頁：優先取 FB 相片檢視器的主圖，否則取畫面上最大的 fbcdn 圖片
  function getPhoto() {
    if (!isPhotoPage()) return null
    const imgs = [...document.querySelectorAll('img[data-visualcompletion="media-vc-image"], [role="dialog"] img, [role="main"] img')]
      .filter(img => /fbcdn\.net/.test(img.currentSrc || img.src) && img.naturalWidth >= 200 && img.getBoundingClientRect().width > 0)
    const main = imgs.find(img => img.matches('[data-visualcompletion="media-vc-image"]'))
      || imgs.sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight)[0]
    if (!main) return null
    const url = main.currentSrc || main.src
    const id = new URLSearchParams(location.search).get('fbid') || location.pathname.match(/\/(\d{6,})/)?.[1] || Date.now()
    const ext = new URL(url).pathname.match(/\.(jpe?g|png|webp|gif)$/i)?.[1] || 'jpg'
    return { url, name: `fb_${id}.${ext}` }
  }

  // 依目前網址與 DOM 決定按鈕可否點擊（FB 為 SPA，換頁與圖片延遲載入皆靠輪詢更新）
  function detect() {
    if (busy) return
    const videoId = getVideoId(location.href)
    const ok = !!(videoId || getPhoto())
    btn.disabled = !ok
    btn.title = videoId ? '下載此頁影片' : ok ? '下載此頁圖片' : '此頁偵測不到圖片或影片'
  }
  detect()
  setInterval(detect, 1000)

  // 備援：從播放器已發出的請求抓 DASH 分軌（AV1、影音分開，需 ffmpeg 處理）
  function dashTracks(id) {
    const b64 = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); return atob(s + '='.repeat((4 - s.length % 4) % 4)) }
    const reps = new Map()
    for (const e of performance.getEntriesByType('resource')) {
      if (!/fbcdn\.net/.test(e.name) || !/\.mp4/.test(e.name)) continue
      const u = new URL(e.name)
      ;['bytestart', 'byteend'].forEach(k => u.searchParams.delete(k))
      let info = {}
      try { info = JSON.parse(b64(u.searchParams.get('efg') || '')) } catch { }
      reps.set(u.pathname, { url: u.href, tag: info.vencode_tag || '', vid: String(info.video_id ?? '') })
    }
    const all = [...reps.values()]
    const isAudio = r => /audio|aac|opus/i.test(r.tag)
    const pick = f => { const m = all.filter(r => r.vid === id && f(r)); return m.length ? m : all.filter(r => !r.vid && f(r)) }
    const q = r => +(r.tag.match(/_q(\d+)/)?.[1] || r.tag.match(/(\d{3,4})p/)?.[1] || 0)
    const v = pick(r => !isAudio(r)).sort((a, b) => q(b) - q(a))[0]
    const a = pick(isAudio)[0]
    return [v && { url: v.url, name: `fb_${id}_video.mp4` }, a && { url: a.url, name: `fb_${id}_audio.m4a` }].filter(Boolean)
  }

  // 送出下載，失敗時更新按鈕文字並回傳 false
  async function download(items) {
    const r = await request('FB_DOWNLOAD', { items })
    if (r?.status === 'success') return true
    console.warn(`[FBDL] 下載失敗：${r?.error || '沒有回應'}`)
    status('下載失敗')
    reset()
    return false
  }

  async function downloadVideo(id) {
    status('搜尋中…', true)
    const r = await request('FB_FIND', { id })
    wlLog('[FBDL]\n' + (r?.log || []).join('\n'))

    if (r?.url) {
      if (!await download([{ url: r.url, name: `fb_${id}.mp4` }])) return
      wlLog(`[FBDL] 已下載（${r.key}${r.tag ? ' / ' + r.tag : ''}）`)
      status('已開始下載 ✓')
      return reset()
    }

    const items = dashTracks(id)
    if (!items.length) { status('找不到影片，請先播放幾秒再試'); return reset() }
    if (!await download(items)) return
    console.warn(`[FBDL] 只取得 DASH 分軌，需用 ffmpeg 合併轉檔：\nffmpeg -i fb_${id}_video.mp4 -i fb_${id}_audio.m4a -c:v libx264 -crf 20 -c:a aac fb_${id}.mp4`)
    status('已下載分軌（需轉檔）')
    reset()
  }

  async function downloadPhoto(photo) {
    status('下載中…', true)
    if (!await download([photo])) return
    wlLog(`[FBDL] 圖片 ${photo.url}`)
    status('已開始下載 ✓')
    reset()
  }

  btn.addEventListener('click', () => {
    const videoId = getVideoId(location.href)
    if (videoId) return downloadVideo(videoId)
    const photo = getPhoto()
    if (photo) return downloadPhoto(photo)
    detect()
  })
})
