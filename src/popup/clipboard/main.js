// 資料存在 chrome.storage.sync（_shared/store.js 的 wlClipStore），跟著 Chrome 帳號同步

// ── 全域狀態 ──────────────────────────────────────────────
let allItems   = [];   // 所有資料
let activeGroup = '';  // '' = 一般

// 使用者輸入的文字放進 HTML 前先跳脫
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

// ── Toast ─────────────────────────────────────────────────
function showToast(msg = '已複製！', bg = 'bg-success') {
  const $toast = $('#toast').removeClass('bg-success bg-danger bg-primary').addClass(bg).show();
  $('#toast-msg').text(msg);
  // 用同一個 instance 而非每次 new，避免連續觸發時前一個的 autohide timer 把畫面提早關掉
  bootstrap.Toast.getOrCreateInstance($toast[0], { delay: 1500 }).show();
}

// ── 畫面切換 ──────────────────────────────────────────────
function showMain() {
  bootstrap.Modal.getInstance('#modal-edit-item')?.hide();
}

function showEdit({ id = '', title = '', content = '', group = '' } = {}) {
  $('#edit-id').val(id);
  $('#edit-title').val(title);
  $('#edit-content').val(content);
  $('#edit-group').val(group);
  $('#edit-mode-label').text(id ? '編輯項目' : '新增項目');
  id ? $('#btn-delete').show() : $('#btn-delete').hide();

  // 更新 datalist
  const groups = [...new Set(allItems.map(i => i.group).filter(Boolean))];
  $('#group-list').empty();
  groups.forEach(g => $('#group-list').append(`<option value="${escapeHtml(g)}">`));

  const modal = new bootstrap.Modal('#modal-edit-item');
  $('#modal-edit-item').one('shown.bs.modal', () => $('#edit-title').focus());
  modal.show();
}

// ── Tab 渲染 ──────────────────────────────────────────────
function renderTabs() {
  const groups = [...new Set(allItems.map(i => i.group).filter(Boolean))];
  const $tabs = $('#group-tabs').empty();

  const makeTab = (label, groupVal) => {
    const isGeneral = groupVal === '';
    const delBtn = isGeneral ? '' : '<button class="wl-tab-del" type="button" title="管理群組"><i class="fas fa-pen"></i></button>';
    const $li = $(`<li class="nav-item${isGeneral ? '' : ' wl-tab-item'}"><a class="nav-link${groupVal === activeGroup ? ' active' : ''}" href="#">${escapeHtml(label)}</a>${delBtn}</li>`);

    $li.find('a').on('click', function (e) {
      e.preventDefault();
      activeGroup = groupVal;
      renderTabs();
      renderList();
    });

    if (!isGeneral) {
      $li.find('.wl-tab-del').on('click', function (e) {
        e.stopPropagation();
        $('#edit-group-original').val(groupVal);
        $('#edit-group-name').val(groupVal);
        $('#chk-del-data').prop('checked', false);
        new bootstrap.Modal('#modal-edit-group').show();
      });
    }

    return $li;
  };

  $tabs.append(makeTab('一般', ''));
  groups.forEach(g => $tabs.append(makeTab(g, g)));
}

// ── 清單渲染 ──────────────────────────────────────────────
function renderList() {
  const $ul = $('#wl-list').empty();
  const $empty = $('.wl-empty');

  const items = allItems
    .filter(i => i.group === activeGroup)
    .sort((a, b) => a.order - b.order);

  if (!items.length) {
    $empty.show();
    return;
  }

  $empty.hide();

  items.forEach((item) => {
    const hasTitle = !!item.title;
    const displayText = hasTitle ? item.title : item.content;
    const iconHtml = hasTitle ? '<button class="wl-item-icon" title="複製標題"><i class="fa-regular fa-clipboard"></i></button>' : '';

    const $li = $(`
      <li class="list-group-item" data-id="${item.id}">
        <span class="wl-drag-handle" title="拖曳排序">
          <i class="fas fa-grip-vertical"></i>
        </span>
        <div class="wl-item-main">
          ${iconHtml}
          <button class="wl-item-btn" title="複製內容">
            ${escapeHtml(displayText)}
          </button>
        </div>
        <button class="btn btn-sm wl-btn-edit" title="編輯">
          <i class="fas fa-pen fa-xs"></i>
        </button>
      </li>
    `);

    if (hasTitle) {
      $li.find('.wl-item-icon').on('click', async function () {
        await navigator.clipboard.writeText(item.title);
        showToast('已複製標題 !', 'bg-primary');
      });
    }

    $li.find('.wl-item-btn').on('click', async function () {
      await navigator.clipboard.writeText(item.content);
      showToast('已複製內容 !');
    });

    $li.find('.wl-btn-edit').on('click', function () {
      showEdit(item);
    });

    $ul.append($li);
  });

  initDrag($ul);
}

// ── 拖曳排序 ──────────────────────────────────────────────
function initDrag($ul) {
  let dragSrc     = null;
  let dropBefore  = true;

  const clearLines = () => $ul.find('li').removeClass('drag-over-top drag-over-bottom');

  $ul.find('li').each(function () {
    const el = this;
    const handle = el.querySelector('.wl-drag-handle');

    handle.addEventListener('mousedown', () => { el.draggable = true; });
    el.addEventListener('mouseup', () => { el.draggable = false; });

    el.addEventListener('dragstart', function (e) {
      dragSrc = this;
      $(this).addClass('dragging');
      const rect = this.getBoundingClientRect();
      e.dataTransfer.setDragImage(this, e.clientX - rect.left, e.clientY - rect.top);
    });

    el.addEventListener('dragend', function () {
      this.draggable = false;
      $(this).removeClass('dragging');
      clearLines();
      saveDragOrder($ul);
    });

    el.addEventListener('dragover', function (e) {
      e.preventDefault();
      if (this === dragSrc) return;
      clearLines();
      const rect = this.getBoundingClientRect();
      dropBefore = e.clientY < rect.top + rect.height / 2;
      $(this).addClass(dropBefore ? 'drag-over-top' : 'drag-over-bottom');
    });

    el.addEventListener('drop', function (e) {
      e.preventDefault();
      if (this === dragSrc) return;
      const $src = $(dragSrc);
      dropBefore ? $(this).before($src) : $(this).after($src);
    });
  });
}

async function saveDragOrder($ul) {
  const ids = $ul.find('li').map(function () { return String($(this).data('id')); }).get();
  ids.forEach((id, order) => {
    const item = allItems.find(i => i.id === id);
    if (item) item.order = order;
  });
  try {
    await wlClipStore.reorder(ids);
  } catch (error) {
    alert('排序儲存失敗：' + error.message);
  }
}

// ── 載入清單 ──────────────────────────────────────────────
// 本機讀取很快，不顯示載入中；目前群組已不存在時回到「一般」
async function loadList() {
  allItems = await wlClipStore.list();
  if (activeGroup && !allItems.some(i => i.group === activeGroup)) activeGroup = '';
  renderTabs();
  renderList();
}

// 執行儲存類動作：期間停用按鈕，失敗時顯示原因
async function runAction($btn, action, failText) {
  $btn.prop('disabled', true);
  try {
    await action();
    return true;
  } catch (error) {
    alert(`${failText}：${error.message}`);
    return false;
  } finally {
    $btn.prop('disabled', false);
  }
}

// ── 初始化 ────────────────────────────────────────────────
$(function () {

  loadList();
  // 選項頁或其他電腦改了資料時同步更新
  wlClipStore.onChange(loadList);

  $('#btn-add').on('click', function () {
    showEdit({ group: activeGroup });
  });

  $('#btn-save').on('click', async function () {
    const id     = $('#edit-id').val();
    const fields = {
      title:   $('#edit-title').val(),
      content: $('#edit-content').val(),
      group:   $('#edit-group').val(),
    };
    const isDone = await runAction($(this), () => id ? wlClipStore.update(id, fields) : wlClipStore.add(fields), '儲存失敗');
    if (!isDone) return;
    activeGroup = fields.group.trim();
    showMain();
    loadList();
  });

  $('#btn-delete').on('click', async function () {
    if (!confirm('確定刪除這個項目？')) return;
    const id = $('#edit-id').val();
    const isDone = await runAction($(this), () => wlClipStore.remove([id]), '刪除失敗');
    if (!isDone) return;
    showMain();
    loadList();
  });

  $('#btn-rename-group').on('click', async function () {
    const oldName = $('#edit-group-original').val();
    const newName = $('#edit-group-name').val().trim();
    if (newName === oldName) return;
    const isDone = await runAction($(this), () => wlClipStore.renameGroup(oldName, newName), '重新命名失敗');
    if (!isDone) return;
    bootstrap.Modal.getInstance('#modal-edit-group').hide();
    if (activeGroup === oldName) activeGroup = newName;
    loadList();
  });

  $('#btn-del-group-confirm').on('click', async function () {
    const deleteData = $('#chk-del-data').is(':checked');
    const groupName  = $('#edit-group-original').val();
    const question   = deleteData ? `確定刪除群組「${groupName}」和裡面所有項目？` : `確定刪除群組「${groupName}」？項目會移到「一般」。`;
    if (!confirm(question)) return;
    const isDone = await runAction($(this), () => wlClipStore.deleteGroup(groupName, deleteData), '刪除失敗');
    if (!isDone) return;
    bootstrap.Modal.getInstance('#modal-edit-group').hide();
    if (activeGroup === groupName) activeGroup = '';
    loadList();
  });

});
