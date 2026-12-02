/*=== 選項頁：測試站帳密管理 ===*/
// 資料讀寫都交給 wlPMStore（_shared/store.js），網站格式等防呆也在那裡檢查

// 搜尋欄位：all 為網站與帳號都比對
const PM_SEARCH_FIELDS = {
  all: ['site', 'account'],
  site: ['site'],
  account: ['account'],
};

class PasswordTable {
  constructor(options) {
    const def = {
      el: '#pane-passwords',
      modal: '#modal-pm',
    };

    Object.keys(def).forEach(k => {
      if (options?.[k] !== undefined) def[k] = options[k];
    });

    Object.assign(this, def);

    this.$root = $(this.el);
    this.$field = this.$root.find('.js-pm-field');
    this.$search = this.$root.find('.js-pm-search');
    this.$count = this.$root.find('.js-pm-count');
    this.$eyeAll = this.$root.find('.js-pm-eye-all');
    this.$body = this.$root.find('.js-pm-body');
    this.$empty = this.$root.find('.js-pm-empty');
    this.$modal = $(this.modal);
    this.$form = this.$modal.find('.js-pm-form');

    this.items = [];
    this.visibleIds = new Set(); // 目前顯示明碼的帳密
    this.sort = { key: null, dir: 1 }; // 點欄位標題排序；key 為 null 時依網站、最後登入（新到舊）

    this.init();
  }

  init() {
    this.bindEvents();
    this.reload();
    // 在測試站登入、其他電腦同步進來時更新
    wlPMStore.onChange(() => this.reload());
  }

  bindEvents() {
    this.$field.on('change', () => this._render());
    this.$search.on('input', () => this._render());
    // 同一欄再點一次反向排序
    this.$root.on('click', '.js-pm-sort', e => {
      const key = $(e.currentTarget).data('key');
      this.sort = { key, dir: this.sort.key === key ? -this.sort.dir : 1 };
      this._render();
    });
    this.$root.find('.js-pm-add').on('click', () => this._openEdit());

    this.$body.on('click', '.js-pm-eye', e => {
      const item = this._itemOf(e);
      this.visibleIds.has(item.id) ? this.visibleIds.delete(item.id) : this.visibleIds.add(item.id);
      this._render();
    });
    // 全部顯示／全部隱藏：只要還有隱藏的就全部顯示
    this.$eyeAll.on('click', () => {
      const isAllVisible = this.items.length > 0 && this.items.every(item => this.visibleIds.has(item.id));
      this.visibleIds = new Set(isAllVisible ? [] : this.items.map(item => item.id));
      this._render();
    });
    this.$body.on('click', '.js-pm-copy', async e => {
      const field = $(e.currentTarget).attr('data-field');
      await navigator.clipboard.writeText(this._itemOf(e)[field]);
      showToast(field === 'account' ? '已複製帳號' : '已複製密碼');
    });
    this.$body.on('click', '.js-pm-edit', e => this._openEdit(this._itemOf(e)));
    this.$body.on('click', '.js-pm-delete', e => this._delete(this._itemOf(e)));

    this.$form.on('submit', e => {
      e.preventDefault();
      this._save();
    });
  }

  async reload() {
    this.items = await wlPMStore.list();
    this._renderSiteList();
    this._render();
  }

  // ── internal ───────────────────────────────────────────
  _itemOf(e) {
    const id = $(e.currentTarget).closest('tr').attr('data-id');
    return this.items.find(item => item.id === id);
  }

  // 新增、編輯時網站欄位可從已有的網站挑選
  _renderSiteList() {
    const sites = [...new Set(this.items.map(item => item.site))];
    this.$modal.find('#pm-site-list').html(sites.map(site => `<option value="${escapeHtml(site)}">`).join(''));
  }

  _render() {
    const keyword = this.$search.val().trim().toLowerCase();
    const fields = PM_SEARCH_FIELDS[this.$field.val()] || PM_SEARCH_FIELDS.all;
    const rows = this._sorted(this.items.filter(item => !keyword || fields.some(field => item[field].toLowerCase().includes(keyword))));
    this._renderSortState();
    this.$count.text(keyword ? `${rows.length}／${this.items.length} 筆` : `共 ${this.items.length} 筆`);
    this._renderEyeAll();
    this.$body.html(rows.map(item => {
      const isVisible = this.visibleIds.has(item.id);
      const eyeLabel = isVisible ? '隱藏密碼' : '顯示密碼';
      return `
        <tr data-id="${escapeHtml(item.id)}">
          <td>${escapeHtml(item.site)}</td>
          <td>
            <div class="options_inline">
              <span>${escapeHtml(item.account)}</span>
              <button class="options_icon-btn is_small js-pm-copy" type="button" data-field="account" title="複製帳號" aria-label="複製帳號"><i class="fas fa-copy"></i></button>
            </div>
          </td>
          <td>
            <div class="options_inline">
              <span class="options_pwd">${isVisible ? escapeHtml(item.password) : '••••••••'}</span>
              <button class="options_icon-btn is_small js-pm-eye" type="button" title="${eyeLabel}" aria-label="${eyeLabel}" aria-pressed="${isVisible}"><i class="fas ${isVisible ? 'fa-eye-slash' : 'fa-eye'}"></i></button>
              <button class="options_icon-btn is_small js-pm-copy" type="button" data-field="password" title="複製密碼" aria-label="複製密碼"><i class="fas fa-copy"></i></button>
            </div>
          </td>
          <td><span class="options_time">${formatTime(item.timestamp)}</span></td>
          <td>
            <div class="options_actions">
              <button class="options_icon-btn js-pm-edit" type="button" title="編輯" aria-label="編輯"><i class="fas fa-pen"></i></button>
              <button class="options_icon-btn is_danger js-pm-delete" type="button" title="刪除" aria-label="刪除"><i class="fas fa-trash"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join(''));
    this.$empty.prop('hidden', rows.length > 0).text(keyword ? '沒有符合的帳密' : '尚無帳密。在 worklohas 測試站登入時會自動記錄，也可以按「新增」手動加入。');
  }

  // 工具列的「全部顯示」按鈕跟著目前狀態切換文字
  _renderEyeAll() {
    const isAllVisible = this.items.length > 0 && this.items.every(item => this.visibleIds.has(item.id));
    this.$eyeAll.prop('disabled', !this.items.length).attr('aria-pressed', isAllVisible);
    this.$eyeAll.find('i').attr('class', `fas ${isAllVisible ? 'fa-eye-slash' : 'fa-eye'} me-1`);
    this.$eyeAll.find('.js-pm-eye-all-text').text(isAllVisible ? '隱藏全部密碼' : '顯示全部密碼');
  }

  _sorted(items) {
    const { key, dir } = this.sort;
    if (!key) return items;
    return [...items].sort((a, b) => dir * a[key].localeCompare(b[key], 'zh-Hant', { numeric: true }) || b.timestamp.localeCompare(a.timestamp));
  }

  // 標題上的箭頭與 aria-sort
  _renderSortState() {
    this.$root.find('.js-pm-sort').each((_, button) => {
      const $button = $(button);
      const isActive = $button.data('key') === this.sort.key;
      const icon = isActive ? (this.sort.dir === 1 ? 'fa-sort-up' : 'fa-sort-down') : 'fa-sort';
      $button.toggleClass('is_active', isActive);
      $button.find('.options_sort-icon').attr('class', `fas ${icon} options_sort-icon`);
      $button.closest('th').attr('aria-sort', isActive ? (this.sort.dir === 1 ? 'ascending' : 'descending') : 'none');
    });
  }

  _openEdit(item = {}) {
    const form = this.$form[0];
    form.reset();
    form.elements.id.value = item.id || '';
    form.elements.site.value = item.site || '';
    form.elements.account.value = item.account || '';
    form.elements.password.value = item.password || '';
    this.$modal.find('.modal-title').text(item.id ? '編輯帳密' : '新增帳密');
    setFormError(this.$form);
    this.$modal.one('shown.bs.modal', () => form.elements[item.site ? 'account' : 'site'].focus());
    bootstrap.Modal.getOrCreateInstance(this.$modal[0]).show();
  }

  async _save() {
    const form = this.$form[0];
    const id = form.elements.id.value;
    const fields = { site: form.elements.site.value, account: form.elements.account.value, password: form.elements.password.value };
    try {
      if (id) {
        await wlPMStore.update(id, fields);
      } else {
        await wlPMStore.add(fields);
      }
    } catch (error) {
      setFormError(this.$form, error.message);
      return;
    }
    bootstrap.Modal.getInstance(this.$modal[0]).hide();
    showToast(id ? '已更新' : '已新增');
    this.reload();
  }

  async _delete(item) {
    if (!item || !confirm(`確定刪除 ${item.site} 的帳號「${item.account}」？`)) return;
    await wlPMStore.remove([item.id]);
    showToast('已刪除');
    this.reload();
  }
}

$(function () {
  window.passwordTable = new PasswordTable();
});
