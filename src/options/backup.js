/*=== 選項頁：同步空間用量、匯出／匯入、清除資料 ===*/
// 三種資料：剪貼簿、測試站帳密（chrome.storage.sync，wlClipStore／wlPMStore），截圖清單（chrome.storage.local，見 screenshots.js）

const BACKUP_APP = 'worklohas-extension';
const BACKUP_VERSION = 2; // 2 起可包含截圖清單；version 1 的備份只有剪貼簿與測試站帳密，仍可匯入
const BACKUP_NAMES = { clipboard: '剪貼簿', passwords: '測試站帳密', screenshots: '截圖清單' };
const BACKUP_UNITS = { clipboard: '筆', passwords: '筆', screenshots: '張' };

// 合併時以內容判斷是否相同，相同就略過（不看 id）
const BACKUP_CONTENT_KEYS = {
  clipboard: item => JSON.stringify([item.group, item.title, item.content]),
  passwords: item => JSON.stringify([item.site, item.account, item.password]),
  screenshots: shot => screenshotContentKey(shot),
};

// 截圖大小：data URL 的字元數約等於位元組數
function formatShotSize(shots) {
  const bytes = shots.reduce((sum, shot) => sum + (shot.image?.length || 0), 0);
  return `約 ${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

class BackupPanel {
  constructor(options) {
    const def = {
      el: '#pane-backup',
    };

    Object.keys(def).forEach(k => {
      if (options?.[k] !== undefined) def[k] = options[k];
    });

    Object.assign(this, def);

    this.$root = $(this.el);
    this.$usageBar = this.$root.find('.js-usage-bar');
    this.$usageText = this.$root.find('.js-usage-text');
    this.$file = this.$root.find('.js-import-file');
    this.$preview = this.$root.find('.js-import-preview');
    this.$summary = this.$root.find('.js-import-summary');
    this.$exportModal = $('#modal-export');
    this.$clearModal = $('#modal-clear');

    this.pending = null; // 已讀取、等待確認的匯入資料 { clipboard, passwords, screenshots }

    this.init();
  }

  init() {
    this.bindEvents();
    this._renderUsage();
    wlClipStore.onChange(() => this._renderUsage());
    wlPMStore.onChange(() => this._renderUsage());
  }

  bindEvents() {
    this.$root.find('.js-export-open').on('click', () => this._openExport());
    this.$exportModal.find('.js-export-confirm').on('click', () => this._export());
    this.$exportModal.on('change', '.js-export-target', () => this._syncButton(this.$exportModal, 'export'));

    this.$file.on('change', () => this._readFile());
    this.$preview.on('change', '.js-import-target', () => this._syncButton(this.$preview, 'import'));
    this.$root.find('.js-import-confirm').on('click', () => this._import());

    this.$root.find('.js-clear-open').on('click', () => this._openClear());
    this.$clearModal.find('.js-clear-confirm').on('click', () => this._clear());
    this.$clearModal.on('change', '.js-clear-target', () => this._syncButton(this.$clearModal, 'clear'));
  }

  // ── internal：共用 ─────────────────────────────────────
  async _renderUsage() {
    const { bytes, quota } = await WlSyncStore.usage();
    const clipCount = (await wlClipStore.list()).length;
    const pmCount = (await wlPMStore.list()).length;
    const percent = Math.min(100, Math.round(bytes / quota * 100));
    this.$usageBar.css('width', `${percent}%`)
      .toggleClass('bg-warning', percent >= 70 && percent < 90)
      .toggleClass('bg-danger', percent >= 90);
    this.$usageText.text(`已使用 ${(bytes / 1024).toFixed(1)} KB／${quota / 1024} KB（${percent}%）・剪貼簿 ${clipCount} 筆・測試站帳密 ${pmCount} 筆`);
  }

  // 勾選中且可勾選的種類
  _targets($scope, prefix) {
    return $scope.find(`.js-${prefix}-target:checked:enabled`).map((_, input) => input.value).get();
  }

  // 沒勾任何種類時停用確認鈕
  _syncButton($scope, prefix) {
    $scope.find(`.js-${prefix}-confirm`).prop('disabled', !this._targets($scope, prefix).length);
  }

  // 各種類後面顯示筆數；counts 沒有的種類（例如舊版備份沒有截圖）停用
  _renderTargets($scope, prefix, counts) {
    $scope.find(`.js-${prefix}-target`).each((_, input) => {
      const hasData = counts[input.value] !== undefined;
      $(input).prop({ checked: hasData && counts[input.value] > 0, disabled: !hasData || counts[input.value] === 0 });
    });
    $scope.find(`.js-${prefix}-count`).each((_, count) => {
      const target = count.dataset.target;
      $(count).text(counts[target] === undefined ? '（備份檔沒有）' : `（${counts[target]} ${BACKUP_UNITS[target]}）`);
    });
  }

  _namesOf(targets) {
    return targets.map(target => BACKUP_NAMES[target]).join('、');
  }

  // ── internal：匯出 ─────────────────────────────────────
  async _openExport() {
    const shots = await readScreenshotsForExport();
    this._renderTargets(this.$exportModal, 'export', {
      clipboard: (await wlClipStore.list()).length,
      passwords: (await wlPMStore.list()).length,
      screenshots: shots.length,
    });
    this.$exportModal.find('.js-export-size').text(shots.length ? formatShotSize(shots) : '');
    this._syncButton(this.$exportModal, 'export');
    bootstrap.Modal.getOrCreateInstance(this.$exportModal[0]).show();
  }

  async _export() {
    const targets = this._targets(this.$exportModal, 'export');
    if (!targets.length) return;
    const data = { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date().toISOString() };
    if (targets.includes('clipboard')) data.clipboard = await wlClipStore.list();
    if (targets.includes('passwords')) data.passwords = await wlPMStore.list();
    if (targets.includes('screenshots')) data.screenshots = await readScreenshotsForExport();

    const today = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    $('<a>').attr({ href: url, download: `worklohas-backup-${today}.json` })[0].click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    bootstrap.Modal.getInstance(this.$exportModal[0]).hide();
    showToast(`已匯出${this._namesOf(targets)}`);
  }

  // ── internal：匯入 ─────────────────────────────────────
  // 讀取檔案並逐筆檢查格式，格式錯誤的略過；檔案內重複的內容只留一筆。勾選、確認後才寫入
  async _readFile() {
    this.pending = null;
    this.$preview.prop('hidden', true);
    const file = this.$file[0].files[0];
    if (!file) return;

    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (_) {
      showToast('不是有效的 JSON 檔', true);
      return;
    }
    const sections = ['clipboard', 'passwords', 'screenshots'].filter(target => Array.isArray(data?.[target]));
    if (data?.app !== BACKUP_APP || !sections.length) {
      showToast('不是本擴充功能匯出的備份檔', true);
      return;
    }

    const normalizers = { clipboard: item => WlClipStore.normalize(item), passwords: item => WlPMStore.normalize(item), screenshots: normalizeImportedShot };
    let skipped = 0;
    this.pending = {};
    sections.forEach(target => {
      const seen = new Set();
      this.pending[target] = [];
      data[target].forEach(item => {
        try {
          const clean = normalizers[target](item);
          const key = BACKUP_CONTENT_KEYS[target](clean);
          if (seen.has(key)) return;
          seen.add(key);
          this.pending[target].push(clean);
        } catch (_) {
          skipped++;
        }
      });
    });

    const counts = Object.fromEntries(sections.map(target => [target, this.pending[target].length]));
    this._renderTargets(this.$preview, 'import', counts);
    this.$preview.find('.js-import-size').text(this.pending.screenshots?.length ? formatShotSize(this.pending.screenshots) : '');
    // 截圖工具開著時不能匯入截圖（工具下次儲存會把清單蓋回去）
    const isEditorOpen = await isScreenshotEditorOpen();
    if (isEditorOpen) this.$preview.find('#import-screenshots').prop({ checked: false, disabled: true });
    this.$preview.find('.js-import-shot-notice').prop('hidden', !isEditorOpen || !this.pending.screenshots?.length);
    this.$summary.text(`備份時間 ${formatTime(data.exportedAt)}${skipped ? `，${skipped} 筆格式錯誤會略過` : ''}`);
    this._syncButton(this.$preview, 'import');
    this.$preview.prop('hidden', false);
  }

  async _import() {
    const targets = this._targets(this.$preview, 'import');
    if (!this.pending || !targets.length) return;
    const isReplace = this.$root.find('[name="import-mode"]:checked').val() === 'replace';
    if (isReplace && !confirm(`確定先清空現有的「${this._namesOf(targets)}」，再匯入備份？`)) return;
    if (targets.includes('screenshots') && await isScreenshotEditorOpen()) {
      showToast('截圖工具開啟中，關閉該分頁的截圖工具後才能匯入截圖', true);
      return;
    }

    // 合併時先過濾掉內容和現有資料相同的
    const existing = {
      clipboard: isReplace ? [] : await wlClipStore.list(),
      passwords: isReplace ? [] : await wlPMStore.list(),
      screenshots: isReplace ? [] : await readScreenshotsForExport(),
    };
    const added = {};
    let duplicated = 0;
    targets.forEach(target => {
      const keys = new Set(existing[target].map(BACKUP_CONTENT_KEYS[target]));
      added[target] = this.pending[target].filter(item => !keys.has(BACKUP_CONTENT_KEYS[target](item)));
      duplicated += this.pending[target].length - added[target].length;
    });

    try {
      await this._writeSynced(targets, added, existing, isReplace);
      if (targets.includes('screenshots')) await writeImportedScreenshots(added.screenshots, isReplace);
    } catch (error) {
      showToast(`匯入失敗：${error.message}`, true);
      return;
    }

    this.pending = null;
    this.$file.val('');
    this.$preview.prop('hidden', true);
    const summary = targets.map(target => `${BACKUP_NAMES[target]} ${added[target].length} ${BACKUP_UNITS[target]}`).join('、');
    showToast(`匯入完成：新增${summary}${duplicated ? `；內容相同略過 ${duplicated} 筆` : ''}`);
  }

  // 剪貼簿、測試站帳密：一律給新 id；合併時剪貼簿排在各群組最後
  // 先算出寫入後的完整同步資料，超過容量就不動任何資料；寫入失敗時還原
  async _writeSynced(targets, added, existing, isReplace) {
    const stores = { clipboard: wlClipStore, passwords: wlPMStore };
    const synced = targets.filter(target => stores[target]);
    if (!synced.length) return;

    if (synced.includes('clipboard') && !isReplace) {
      const nextOrder = {};
      existing.clipboard.forEach(item => { nextOrder[item.group] = Math.max(nextOrder[item.group] ?? 0, item.order + 1); });
      added.clipboard.sort((a, b) => a.order - b.order).forEach(item => {
        item.order = nextOrder[item.group] ?? 0;
        nextOrder[item.group] = item.order + 1;
      });
    }

    const current = await chrome.storage.sync.get(null);
    const next = { ...current };
    if (isReplace) {
      Object.keys(next).filter(key => synced.some(target => key.startsWith(stores[target].prefix))).forEach(key => delete next[key]);
    }
    const entries = {};
    synced.forEach(target => added[target].forEach(item => {
      const id = WlSyncStore.newId();
      entries[stores[target].prefix + id] = { ...item, id };
    }));
    Object.assign(next, entries);

    const totalBytes = Object.entries(next).reduce((sum, [key, value]) => sum + WlSyncStore.byteSize(key, value), 0);
    if (totalBytes > WL_STORE_QUOTA) throw new Error(`會超過同步空間上限（約 ${(totalBytes / 1024).toFixed(1)} KB），請改用取代或先刪除資料`);

    const removedKeys = Object.keys(current).filter(key => !(key in next));
    try {
      await chrome.storage.sync.remove(removedKeys);
      await chrome.storage.sync.set(entries);
    } catch (error) {
      await chrome.storage.sync.set(current).catch(() => {});
      throw WlSyncStore.friendlyError(error);
    }
  }

  // ── internal：清除 ─────────────────────────────────────
  // 預設全部勾選並顯示筆數；截圖工具開著時不能清除截圖清單
  async _openClear() {
    const isEditorOpen = await isScreenshotEditorOpen();
    this._renderTargets(this.$clearModal, 'clear', {
      clipboard: (await wlClipStore.list()).length,
      passwords: (await wlPMStore.list()).length,
      screenshots: await getScreenshotCount(),
    });
    if (isEditorOpen) this.$clearModal.find('#clear-screenshots').prop({ checked: false, disabled: true });
    this.$clearModal.find('.js-clear-shot-notice').prop('hidden', !isEditorOpen);
    this._syncButton(this.$clearModal, 'clear');
    bootstrap.Modal.getOrCreateInstance(this.$clearModal[0]).show();
  }

  // 按下刪除後再確認一次，列出要刪的項目
  async _clear() {
    const targets = this._targets(this.$clearModal, 'clear');
    if (!targets.length) return;
    const hasSynced = targets.includes('clipboard') || targets.includes('passwords');
    if (!confirm(`確定刪除「${this._namesOf(targets)}」？刪除後無法復原${hasSynced ? '，已同步的其他電腦也會一起刪除' : ''}。`)) return;

    if (targets.includes('screenshots') && await isScreenshotEditorOpen()) {
      showToast('截圖工具開啟中，請在該分頁移除截圖', true);
      return;
    }
    if (targets.includes('clipboard')) await wlClipStore.clear();
    if (targets.includes('passwords')) await wlPMStore.clear();
    if (targets.includes('screenshots')) await clearScreenshots();
    bootstrap.Modal.getInstance(this.$clearModal[0]).hide();
    showToast(`已清除${this._namesOf(targets)}`);
  }
}

$(function () {
  window.backupPanel = new BackupPanel();
});
