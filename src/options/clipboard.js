/*=== 選項頁：剪貼簿管理 ===*/
// 資料讀寫都交給 wlClipStore（_shared/store.js），這裡只負責畫面與防呆提示

const CLIP_TAB_ALL = '__all__'; // 「全部」分頁；其他分頁的值是群組名稱，一般為空字串

class ClipboardTable {
  constructor(options) {
    const def = {
      el: '#pane-clipboard',
      modal: '#modal-clip',
      groupModal: '#modal-clip-group',
    };

    Object.keys(def).forEach(k => {
      if (options?.[k] !== undefined) def[k] = options[k];
    });

    Object.assign(this, def);

    this.$root = $(this.el);
    this.$tabs = this.$root.find('.js-clip-tabs');
    this.$search = this.$root.find('.js-clip-search');
    this.$count = this.$root.find('.js-clip-count');
    this.$table = this.$root.find('.js-clip-table');
    this.$body = this.$root.find('.js-clip-body');
    this.$empty = this.$root.find('.js-clip-empty');
    this.$modal = $(this.modal);
    this.$form = this.$modal.find('.js-clip-form');
    this.$groupModal = $(this.groupModal);
    this.$groupForm = this.$groupModal.find('.js-clip-group-form');

    this.items = [];
    this.activeTab = CLIP_TAB_ALL;
    this.dragId = null; // 拖曳中的項目

    this.init();
  }

  init() {
    this.bindEvents();
    this.reload();
    // popup 或其他電腦改了資料時同步更新
    wlClipStore.onChange(() => this.reload());
  }

  bindEvents() {
    this.$tabs.on('click', '.js-clip-tab', e => {
      this.activeTab = $(e.currentTarget).attr('data-group');
      this._renderTabs();
      this._render();
    });
    this.$tabs.on('click', '.js-clip-group-edit', () => this._openGroupEdit());
    this.$search.on('input', () => this._render());
    this.$root.find('.js-clip-add').on('click', () => this._openEdit({ group: this._activeGroup() ?? '' }));

    this.$body.on('click', '.js-clip-copy', async e => {
      await navigator.clipboard.writeText(this._itemOf(e).content);
      showToast('已複製內容');
    });
    this.$body.on('click', '.js-clip-edit', e => this._openEdit(this._itemOf(e)));
    this.$body.on('click', '.js-clip-delete', e => this._delete(this._itemOf(e)));
    this._bindDrag();

    this.$form.on('submit', e => {
      e.preventDefault();
      this._save();
    });
    this.$groupForm.on('submit', e => {
      e.preventDefault();
      this._renameGroup();
    });
    this.$groupForm.find('.js-clip-group-delete').on('click', () => this._deleteGroup());
  }

  async reload() {
    this.items = await wlClipStore.list();
    // 目前分頁的群組被刪掉或改名時回到「全部」
    if (this.activeTab !== CLIP_TAB_ALL && this.activeTab !== '' && !this._groups().includes(this.activeTab)) this.activeTab = CLIP_TAB_ALL;
    this._renderTabs();
    this._render();
  }

  // ── internal ───────────────────────────────────────────
  _itemOf(e) {
    const id = $(e.currentTarget).closest('tr').attr('data-id');
    return this.items.find(item => item.id === id);
  }

  // 選到單一群組時回傳群組名稱（一般為空字串），選「全部」時回傳 null
  _activeGroup() {
    return this.activeTab === CLIP_TAB_ALL ? null : this.activeTab;
  }

  _groups() {
    return [...new Set(this.items.map(item => item.group).filter(Boolean))];
  }

  _renderTabs() {
    const count = group => this.items.filter(item => item.group === group).length;
    const tabs = [[CLIP_TAB_ALL, '全部', this.items.length], ['', '一般', count('')], ...this._groups().map(group => [group, group, count(group)])];
    this.$tabs.html(tabs.map(([value, label, total]) => {
      const isActive = value === this.activeTab;
      // 只有選中的自訂群組可以改名、刪除
      const editBtn = isActive && value !== CLIP_TAB_ALL && value !== ''
        ? '<button class="options_icon-btn is_small js-clip-group-edit" type="button" title="編輯群組" aria-label="編輯群組"><i class="fas fa-pen"></i></button>'
        : '';
      return `
        <div class="options_group-item ${isActive ? 'is_active' : ''}">
          <button class="options_group-tab js-clip-tab" type="button" role="tab" aria-selected="${isActive}" data-group="${escapeHtml(value)}">${escapeHtml(label)}<span class="options_group-count">${total}</span></button>
          ${editBtn}
        </div>
      `;
    }).join(''));
    this.$modal.find('#clip-group-list').html(this._groups().map(group => `<option value="${escapeHtml(group)}">`).join(''));
  }

  _render() {
    const keyword = this.$search.val().trim().toLowerCase();
    const group = this._activeGroup();
    const inTab = this.items.filter(item => group === null || item.group === group);
    const rows = inTab.filter(item => !keyword || `${item.title}\n${item.content}`.toLowerCase().includes(keyword));
    this.$table.toggleClass('is_single-group', group !== null);
    this.$count.text(keyword ? `${rows.length}／${inTab.length} 筆` : `共 ${inTab.length} 筆`);

    this.$body.html(rows.map(item => `
      <tr data-id="${escapeHtml(item.id)}" data-group="${escapeHtml(item.group)}">
        <td class="options_col-drag"><span class="options_drag js-clip-drag" title="拖曳排序（同一群組內）"><i class="fas fa-grip-vertical"></i></span></td>
        <td class="options_col-group"><span class="options_group-badge ${item.group ? '' : 'is_general'}">${escapeHtml(item.group || '一般')}</span></td>
        <td><span class="options_cell-text">${escapeHtml(item.title) || '<span class="options_cell-muted">—</span>'}</span></td>
        <td>
          <div class="options_inline">
            <span class="options_cell-text">${escapeHtml(item.content)}</span>
            <button class="options_icon-btn is_small js-clip-copy" type="button" title="複製內容" aria-label="複製內容"><i class="fas fa-copy"></i></button>
          </div>
        </td>
        <td>
          <div class="options_actions">
            <button class="options_icon-btn js-clip-edit" type="button" title="編輯" aria-label="編輯"><i class="fas fa-pen"></i></button>
            <button class="options_icon-btn is_danger js-clip-delete" type="button" title="刪除" aria-label="刪除"><i class="fas fa-trash"></i></button>
          </div>
        </td>
      </tr>
    `).join(''));
    this.$empty.prop('hidden', rows.length > 0).text(keyword ? '沒有符合的項目' : '尚無項目，按「新增」加入');
  }

  // 拖曳排序：只能在同一群組內移動；按住左側把手才能拖，避免選取文字時誤拖
  _bindDrag() {
    const clearMarks = () => this.$body.find('tr').removeClass('is_drop-before is_drop-after');

    this.$body.on('mousedown', '.js-clip-drag', e => { $(e.currentTarget).closest('tr').attr('draggable', 'true'); });
    this.$body.on('mouseup', 'tr', e => { $(e.currentTarget).removeAttr('draggable'); });

    this.$body.on('dragstart', 'tr', e => {
      this.dragId = $(e.currentTarget).attr('data-id');
      $(e.currentTarget).addClass('is_dragging');
      e.originalEvent.dataTransfer.effectAllowed = 'move';
    });

    this.$body.on('dragover', 'tr', e => {
      const $row = $(e.currentTarget);
      const source = this.items.find(item => item.id === this.dragId);
      if (!source || $row.attr('data-id') === this.dragId || $row.attr('data-group') !== source.group) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const isBefore = e.originalEvent.clientY < rect.top + rect.height / 2;
      clearMarks();
      $row.addClass(isBefore ? 'is_drop-before' : 'is_drop-after');
    });

    this.$body.on('drop', 'tr', e => {
      e.preventDefault();
      const $row = $(e.currentTarget);
      this._moveTo(this.dragId, $row.attr('data-id'), $row.hasClass('is_drop-before'));
    });

    this.$body.on('dragend', 'tr', e => {
      $(e.currentTarget).removeClass('is_dragging').removeAttr('draggable');
      clearMarks();
      this.dragId = null;
    });
  }

  // 把 sourceId 移到 targetId 的前面或後面（同一群組），搜尋中只顯示部分項目也能正確排序
  async _moveTo(sourceId, targetId, isBefore) {
    const source = this.items.find(item => item.id === sourceId);
    if (!source || sourceId === targetId) return;
    const ids = this.items.filter(item => item.group === source.group && item.id !== sourceId).map(item => item.id);
    const index = ids.indexOf(targetId);
    if (index === -1) return;
    ids.splice(isBefore ? index : index + 1, 0, sourceId);
    try {
      await wlClipStore.reorder(ids);
    } catch (error) {
      showToast(error.message, true);
    }
    this.reload();
  }

  _openEdit(item = {}) {
    const form = this.$form[0];
    form.reset();
    form.elements.id.value = item.id || '';
    form.elements.content.value = item.content || '';
    form.elements.title.value = item.title || '';
    form.elements.group.value = item.group || '';
    this.$modal.find('.modal-title').text(item.id ? '編輯項目' : '新增項目');
    setFormError(this.$form);
    this.$modal.one('shown.bs.modal', () => form.elements.content.focus());
    bootstrap.Modal.getOrCreateInstance(this.$modal[0]).show();
  }

  async _save() {
    const form = this.$form[0];
    const id = form.elements.id.value;
    const fields = { content: form.elements.content.value, title: form.elements.title.value, group: form.elements.group.value };
    try {
      if (id) {
        await wlClipStore.update(id, fields);
      } else {
        await wlClipStore.add(fields);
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
    if (!item || !confirm(`確定刪除「${item.title || item.content.slice(0, 20)}」？`)) return;
    await wlClipStore.remove([item.id]);
    showToast('已刪除');
    this.reload();
  }

  _openGroupEdit() {
    const group = this._activeGroup();
    if (!group) return;
    this.$groupForm[0].elements.name.value = group;
    this.$groupForm.find('#clip-group-del-data').prop('checked', false);
    setFormError(this.$groupForm);
    bootstrap.Modal.getOrCreateInstance(this.$groupModal[0]).show();
  }

  async _renameGroup() {
    const oldName = this._activeGroup();
    const newName = this.$groupForm[0].elements.name.value;
    try {
      await wlClipStore.renameGroup(oldName, newName);
    } catch (error) {
      setFormError(this.$groupForm, error.message);
      return;
    }
    this.activeTab = newName.trim();
    bootstrap.Modal.getInstance(this.$groupModal[0]).hide();
    showToast('群組已改名');
    this.reload();
  }

  async _deleteGroup() {
    const group = this._activeGroup();
    const deleteData = this.$groupForm.find('#clip-group-del-data').is(':checked');
    const question = deleteData ? `確定刪除群組「${group}」和裡面所有項目？` : `確定刪除群組「${group}」？項目會移到「一般」。`;
    if (!confirm(question)) return;
    await wlClipStore.deleteGroup(group, deleteData);
    this.activeTab = CLIP_TAB_ALL;
    bootstrap.Modal.getInstance(this.$groupModal[0]).hide();
    showToast('群組已刪除');
    this.reload();
  }
}

$(function () {
  window.clipboardTable = new ClipboardTable();
});
