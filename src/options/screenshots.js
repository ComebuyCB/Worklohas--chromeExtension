/*=== 選項頁：截圖清單（唯讀）===*/
// 資料是截圖工具（inject/_screenshot/screenshot.js）存在 chrome.storage.local 的草稿：
//   wl_report_draft：截圖清單（網址、裁切範圍、標註），wl_report_image_<id>：每張的原圖
// 這裡只能瀏覽、複製、下載、刪除，不能編輯標註

const SHOT_DRAFT_KEY = 'wl_report_draft';
const SHOT_IMAGE_KEY_PREFIX = 'wl_report_image_';
const SHOT_EDITOR_TAB_KEY = 'wl_report_tab'; // 截圖工具開著的分頁（background/screenshot.js 存在 session）
const SHOT_COLS_KEY = 'optionsShotCols'; // 一排一張或多張，記在 localStorage
const SHOT_THUMB_MAX = 800; // 清單縮圖的最大寬度，整頁截圖很大，縮小後再畫才不會吃太多記憶體

// 截圖工具開著時，清單在該分頁的記憶體裡，從這裡刪除會在它下次儲存時被蓋回去，所以這時不允許刪除
async function isScreenshotEditorOpen() {
  const tabId = (await chrome.storage.session.get(SHOT_EDITOR_TAB_KEY))[SHOT_EDITOR_TAB_KEY];
  return Boolean(tabId) && await chrome.tabs.get(tabId).then(() => true, () => false);
}

async function getScreenshotCount() {
  const draft = (await chrome.storage.local.get(SHOT_DRAFT_KEY))[SHOT_DRAFT_KEY];
  return draft?.shots?.length || 0;
}

// 清空截圖清單：草稿只清掉截圖（保留清單寬度等設定），並刪除所有圖片
async function clearScreenshots() {
  const stored = await chrome.storage.local.get(null);
  const imageKeys = Object.keys(stored).filter(key => key.startsWith(SHOT_IMAGE_KEY_PREFIX));
  if (stored[SHOT_DRAFT_KEY]) await chrome.storage.local.set({ [SHOT_DRAFT_KEY]: { ...stored[SHOT_DRAFT_KEY], shots: [] } });
  await chrome.storage.local.remove(imageKeys);
}

// ── 匯出、匯入（backup.js 使用）──────────────────────────
// 匯出：每張截圖的資料加上 image（原圖 data URL）
async function readScreenshotsForExport() {
  const stored = await chrome.storage.local.get(null);
  return (stored[SHOT_DRAFT_KEY]?.shots || [])
    .map(shot => ({ ...shot, image: stored[SHOT_IMAGE_KEY_PREFIX + shot.id] }))
    .filter(shot => typeof shot.image === 'string');
}

// 匯入前檢查一張截圖，格式不對就丟錯（略過這張）
function normalizeImportedShot(shot) {
  const crop = shot?.crop || { x: 0, y: 0, w: 1, h: 1 };
  const isNumber = value => typeof value === 'number' && Number.isFinite(value);
  if (typeof shot?.image !== 'string' || !shot.image.startsWith('data:image/')) throw new Error('缺少圖片');
  if (typeof shot.url !== 'string') throw new Error('缺少網址');
  if (!['x', 'y', 'w', 'h'].every(key => isNumber(crop[key]))) throw new Error('裁切範圍錯誤');
  if (!isNumber(shot.scale) || shot.scale <= 0) throw new Error('縮放比例錯誤');
  return { ...shot, crop, items: Array.isArray(shot.items) ? shot.items : [], isFullPage: Boolean(shot.isFullPage) };
}

// 判斷內容是否相同：網址、裁切範圍、標註、原圖都一樣
function screenshotContentKey(shot) {
  return JSON.stringify([shot.url, shot.crop, shot.items, shot.image]);
}

// 寫入匯入的截圖（都給新 id，接在現有截圖後面）；replace 時先清空現有截圖
async function writeImportedScreenshots(shots, isReplace) {
  if (isReplace) await clearScreenshots();
  if (!shots.length) return;
  const draft = (await chrome.storage.local.get(SHOT_DRAFT_KEY))[SHOT_DRAFT_KEY] || {};
  const entries = {};
  const added = shots.map(({ image, ...shot }, index) => {
    const id = `${Date.now()}-import-${index}`;
    entries[SHOT_IMAGE_KEY_PREFIX + id] = image;
    return { ...shot, id };
  });
  await chrome.storage.local.set(entries);
  await chrome.storage.local.set({ [SHOT_DRAFT_KEY]: { ...draft, shots: [...(draft.shots || []), ...added] } });
}

// ── 畫出截圖與標註 ────────────────────────────────────────
// 與 screenshot.js 的 _renderShot、_paintItems 相同（只取輸出圖片的部分），修改時兩邊要一起改
const SHOT_PAINT = {
  colorMark: '#e11d2e',
  lineWidth: 3,
  arrowSizeRatio: 4,
  arrowMinSize: 12,
  arrowAngle: Math.PI / 7,
  textSize: 16,
  textLineRatio: 1.375,
  textPadding: 4,
  fontFamily: 'system-ui, "Microsoft JhengHei", "PingFang TC", sans-serif',
};

// maxWidth：縮圖時限制寬度；不給就是原尺寸（複製、下載、畫廊）
function renderShotCanvas(shot, bitmap, maxWidth = Infinity) {
  const { width, height } = bitmap;
  const { crop } = shot;
  const cropWidth = Math.max(1, Math.round(crop.w * width));
  const cropHeight = Math.max(1, Math.round(crop.h * height));
  const ratio = Math.min(1, maxWidth / cropWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cropWidth * ratio));
  canvas.height = Math.max(1, Math.round(cropHeight * ratio));
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.translate(-crop.x * width, -crop.y * height);
  ctx.drawImage(bitmap, 0, 0);
  ctx.scale(shot.scale, shot.scale);
  paintShotItems(ctx, shot.items || []);
  return canvas;
}

function paintShotItems(ctx, items) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  items.forEach(item => {
    ctx.strokeStyle = item.color ?? SHOT_PAINT.colorMark;
    ctx.fillStyle = item.color ?? SHOT_PAINT.colorMark;
    ctx.lineWidth = item.width ?? SHOT_PAINT.lineWidth;
    if (item.type === 'pen') {
      const [first, ...rest] = item.points;
      ctx.beginPath();
      ctx.moveTo(first[0], first[1]);
      ctx.lineTo(first[0], first[1]);
      rest.forEach(point => ctx.lineTo(point[0], point[1]));
      ctx.stroke();
    } else if (item.type === 'arrow') {
      paintShotArrow(ctx, item);
    } else if (item.type === 'line') {
      ctx.beginPath();
      ctx.moveTo(item.x1, item.y1);
      ctx.lineTo(item.x2, item.y2);
      ctx.stroke();
    } else if (item.type === 'rect') {
      ctx.strokeRect(item.x, item.y, item.w, item.h);
    } else if (item.type === 'text') {
      paintShotText(ctx, item);
    }
  });
}

function paintShotArrow(ctx, item) {
  const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
  const size = Math.max(SHOT_PAINT.arrowMinSize, (item.width ?? SHOT_PAINT.lineWidth) * SHOT_PAINT.arrowSizeRatio);
  const back = size * Math.cos(SHOT_PAINT.arrowAngle);
  ctx.beginPath();
  ctx.moveTo(item.x1, item.y1);
  ctx.lineTo(item.x2 - back * Math.cos(angle), item.y2 - back * Math.sin(angle));
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(item.x2, item.y2);
  ctx.lineTo(item.x2 - size * Math.cos(angle - SHOT_PAINT.arrowAngle), item.y2 - size * Math.sin(angle - SHOT_PAINT.arrowAngle));
  ctx.lineTo(item.x2 - size * Math.cos(angle + SHOT_PAINT.arrowAngle), item.y2 - size * Math.sin(angle + SHOT_PAINT.arrowAngle));
  ctx.closePath();
  ctx.fill();
}

// 超出文字框的部分裁掉；逐字換行，中文和長網址沒有空白可斷
function paintShotText(ctx, item) {
  const size = item.size ?? SHOT_PAINT.textSize;
  const lineHeight = Math.round(size * SHOT_PAINT.textLineRatio);
  const maxWidth = item.w - SHOT_PAINT.textPadding * 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(item.x, item.y, item.w, item.h);
  ctx.clip();
  ctx.font = `700 ${size}px ${SHOT_PAINT.fontFamily}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const lines = (item.text || '').split('\n').flatMap(text => {
    const wrapped = [];
    let line = '';
    for (const char of text) {
      if (line && ctx.measureText(line + char).width > maxWidth) {
        wrapped.push(line);
        line = char;
      } else {
        line += char;
      }
    }
    wrapped.push(line);
    return wrapped;
  });
  lines.forEach((line, index) => {
    ctx.fillText(line, item.x + SHOT_PAINT.textPadding, item.y + SHOT_PAINT.textPadding + lineHeight * (index + .5));
  });
  ctx.restore();
}

// ── 清單 ──────────────────────────────────────────────────
class ScreenshotList {
  constructor(options) {
    const def = {
      el: '#pane-screenshots',
      gallery: '#modal-gallery',
    };

    Object.keys(def).forEach(k => {
      if (options?.[k] !== undefined) def[k] = options[k];
    });

    Object.assign(this, def);

    this.$root = $(this.el);
    this.$tabs = this.$root.find('.js-shot-tab');
    this.$cols = this.$root.find('.js-shot-cols');
    this.$list = this.$root.find('.js-shot-list');
    this.$empty = this.$root.find('.js-shot-empty');
    this.$notice = this.$root.find('.js-shot-notice');
    this.$gallery = $(this.gallery);

    this.shots = []; // 草稿裡的截圖，載入後多一個 bitmap
    this.tab = 'block';
    this.isSingle = localStorage.getItem(SHOT_COLS_KEY) === '1';
    this.isEditorOpen = false;
    this.galleryIndex = -1;
    this.isLoaded = false;

    this.init();
  }

  init() {
    this.bindEvents();
    this._renderCols();
    // 切到這個分頁才載入圖片，平常開選項頁不用解碼一堆大圖
    $('#tab-screenshots').on('shown.bs.tab', () => this.reload());
    if ($('#tab-screenshots').hasClass('active')) this.reload();
    // 截圖工具新增、刪除截圖時同步更新
    chrome.storage.onChanged.addListener((changes, area) => {
      if (this.isLoaded && area === 'local' && changes[SHOT_DRAFT_KEY]) this.reload();
      if (this.isLoaded && area === 'session' && changes[SHOT_EDITOR_TAB_KEY]) this._checkEditor().then(() => this._render());
    });
  }

  bindEvents() {
    this.$tabs.on('click', e => {
      this.tab = e.currentTarget.dataset.tab;
      this._render();
    });
    this.$cols.on('click', () => {
      this.isSingle = !this.isSingle;
      localStorage.setItem(SHOT_COLS_KEY, this.isSingle ? '1' : '0');
      this._renderCols();
    });

    this.$list.on('click', '.js-shot-zoom', e => this._openGallery(this._shotOf(e)));
    this.$list.on('click', '.js-shot-copy', e => this._copyImage(this._shotOf(e)));
    this.$list.on('click', '.js-shot-download', e => this._download(this._shotOf(e)));
    this.$list.on('click', '.js-shot-copy-url', e => this._copyUrl(this._shotOf(e)));
    this.$list.on('click', '.js-shot-delete', e => this._delete(this._shotOf(e)));

    this.$gallery.find('.js-gallery-prev').on('click', () => this._moveGallery(-1));
    this.$gallery.find('.js-gallery-next').on('click', () => this._moveGallery(1));
    this.$gallery.on('keydown', e => {
      if (e.key === 'ArrowLeft') this._moveGallery(-1);
      if (e.key === 'ArrowRight') this._moveGallery(1);
    });
    this.$gallery.on('hidden.bs.modal', () => {
      this.galleryIndex = -1;
      this.$gallery.find('.js-gallery-body').empty();
    });
  }

  async reload() {
    const draft = (await chrome.storage.local.get(SHOT_DRAFT_KEY))[SHOT_DRAFT_KEY];
    const shots = (draft?.shots || []).map(shot => ({ ...shot, crop: shot.crop || { x: 0, y: 0, w: 1, h: 1 }, items: shot.items || [] }));
    // 已解碼過的圖沿用，不用重新讀取
    const loaded = new Map(this.shots.map(shot => [shot.id, shot.bitmap]));
    this.shots.filter(shot => !shots.some(next => next.id === shot.id)).forEach(shot => shot.bitmap?.close());
    for (const shot of shots) {
      shot.bitmap = loaded.get(shot.id) || await this._decode(shot);
    }
    this.shots = shots.filter(shot => shot.bitmap);
    this.isLoaded = true;
    await this._checkEditor();
    this._render();
  }

  // ── internal ───────────────────────────────────────────
  async _decode(shot) {
    try {
      const key = SHOT_IMAGE_KEY_PREFIX + shot.id;
      const dataUrl = (await chrome.storage.local.get(key))[key];
      if (!dataUrl) return null;
      return await createImageBitmap(await (await fetch(dataUrl)).blob());
    } catch (_) {
      return null;
    }
  }

  async _checkEditor() {
    this.isEditorOpen = await isScreenshotEditorOpen();
  }

  _shotOf(e) {
    const id = $(e.currentTarget).closest('[data-id]').attr('data-id');
    return this.shots.find(shot => shot.id === id);
  }

  _groupShots(tab = this.tab) {
    return this.shots.filter(shot => (shot.isFullPage ? 'page' : 'block') === tab);
  }

  _renderCols() {
    const label = this.isSingle ? '一排一張' : '一排多張';
    this.$cols.html(`<i class="fas ${this.isSingle ? 'fa-square' : 'fa-table-cells-large'} me-1"></i>${label}`).attr('title', `按一下改成${this.isSingle ? '一排多張' : '一排一張'}`);
    this.$list.toggleClass('is_single', this.isSingle);
  }

  _render() {
    this.$tabs.each((_, tab) => {
      const isActive = tab.dataset.tab === this.tab;
      $(tab).toggleClass('is_active', isActive).attr('aria-selected', isActive);
    });
    this.$root.find('.js-shot-count').each((_, count) => $(count).text(this._groupShots(count.dataset.tab).length));
    this.$notice.prop('hidden', !this.isEditorOpen);

    const shots = this._groupShots();
    this.$list.empty();
    shots.forEach((shot, index) => this.$list.append(this._card(shot, index + 1)));
    this.$empty.prop('hidden', shots.length > 0).text(this.tab === 'page' ? '還沒有整頁截圖' : '還沒有截圖，在網頁上開啟截圖工具後框選範圍');
  }

  _card(shot, number) {
    const deleteTitle = this.isEditorOpen ? '截圖工具開啟中，請在該分頁刪除' : '刪除此圖';
    const $card = $(`
      <figure class="options_shot" data-id="${escapeHtml(shot.id)}">
        <figcaption class="options_shot-head">
          <span class="options_shot-index">${number}</span>
          <a class="options_shot-url" href="${escapeHtml(shot.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(shot.url)}">${escapeHtml(this._displayUrl(shot.url))}</a>
          <button class="options_icon-btn is_small js-shot-copy-url" type="button" title="複製網址" aria-label="複製網址"><i class="fas fa-link"></i></button>
          <button class="options_shot-delete js-shot-delete" type="button" title="${deleteTitle}" aria-label="刪除此圖" ${this.isEditorOpen ? 'disabled' : ''}><i class="fas fa-trash"></i></button>
        </figcaption>
        <div class="options_shot-frame">
          <div class="options_shot-tools">
            <button class="options_shot-tool js-shot-copy" type="button" title="複製圖片" aria-label="複製圖片"><i class="fas fa-copy"></i></button>
            <button class="options_shot-tool js-shot-download" type="button" title="下載圖片" aria-label="下載圖片"><i class="fas fa-download"></i></button>
          </div>
        </div>
      </figure>
    `);
    const canvas = renderShotCanvas(shot, shot.bitmap, SHOT_THUMB_MAX);
    canvas.className = 'options_shot-image js-shot-zoom';
    canvas.title = '放大檢視';
    $card.find('.options_shot-frame').prepend(canvas);
    return $card;
  }

  // 只顯示網域和路徑，完整網址放在 title
  _displayUrl(url) {
    try {
      const { host, pathname, search, hash } = new URL(url);
      return `${host}${pathname === '/' ? '' : pathname}${search}${hash}`;
    } catch (_) {
      return url;
    }
  }

  _canvasToBlob(canvas) {
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  async _copyImage(shot) {
    try {
      const blob = await this._canvasToBlob(renderShotCanvas(shot, shot.bitmap));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('已複製圖片');
    } catch (_) {
      showToast('複製失敗', true);
    }
  }

  async _copyUrl(shot) {
    await navigator.clipboard.writeText(shot.url);
    showToast('已複製網址');
  }

  async _download(shot) {
    const blob = await this._canvasToBlob(renderShotCanvas(shot, shot.bitmap));
    const url = URL.createObjectURL(blob);
    const pad = value => String(value).padStart(2, '0');
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const number = this._groupShots(shot.isFullPage ? 'page' : 'block').indexOf(shot) + 1;
    $('<a>').attr({ href: url, download: `screenshot_${stamp}_${number}.png` })[0].click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已下載圖片');
  }

  // 從草稿移除這張並刪掉圖片；截圖工具開著時不允許（見 _checkEditor）
  async _delete(shot) {
    await this._checkEditor();
    if (this.isEditorOpen) {
      this._render();
      showToast('截圖工具開啟中，請在該分頁刪除', true);
      return;
    }
    if (!confirm('確定刪除這張截圖？')) return;
    const draft = (await chrome.storage.local.get(SHOT_DRAFT_KEY))[SHOT_DRAFT_KEY];
    if (draft) {
      await chrome.storage.local.set({ [SHOT_DRAFT_KEY]: { ...draft, shots: (draft.shots || []).filter(other => other.id !== shot.id) } });
    }
    await chrome.storage.local.remove(SHOT_IMAGE_KEY_PREFIX + shot.id);
    showToast('已刪除');
    this.reload();
  }

  // ── 簡易畫廊：只能瀏覽，←→ 切換同一種類的截圖 ─────────────
  _openGallery(shot) {
    this.galleryIndex = this._groupShots().indexOf(shot);
    this._showGalleryShot();
    bootstrap.Modal.getOrCreateInstance(this.$gallery[0]).show();
  }

  _moveGallery(step) {
    const shots = this._groupShots();
    if (this.galleryIndex < 0 || !shots.length) return;
    this.galleryIndex = (this.galleryIndex + step + shots.length) % shots.length;
    this._showGalleryShot();
  }

  _showGalleryShot() {
    const shots = this._groupShots();
    const shot = shots[this.galleryIndex];
    if (!shot) return;
    const canvas = renderShotCanvas(shot, shot.bitmap);
    canvas.className = 'options_gallery-image';
    this.$gallery.find('.js-gallery-body').empty().append(canvas).scrollTop(0);
    this.$gallery.find('.js-gallery-index').text(`${this.galleryIndex + 1} / ${shots.length}`);
    this.$gallery.find('.js-gallery-url').attr({ href: shot.url, title: shot.url }).text(this._displayUrl(shot.url));
    this.$gallery.find('.js-gallery-prev, .js-gallery-next').prop('hidden', shots.length < 2);
  }
}

$(function () {
  window.screenshotList = new ScreenshotList();
});
