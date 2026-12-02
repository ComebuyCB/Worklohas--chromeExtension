/*=== 選項與說明頁：分頁切換、共用工具、功能說明的網站圖示與開關 ===*/
// 剪貼簿、測試站帳密、備份分別在 clipboard.js、passwords.js、backup.js

// ── 共用工具 ──────────────────────────────────────────────
// 使用者輸入的文字放進 HTML 前先跳脫
function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function showToast(text, isError = false) {
  const $toast = $('.js-toast');
  $toast.toggleClass('text-bg-success', !isError).toggleClass('text-bg-danger', isError);
  $('.js-toast-text').text(text);
  bootstrap.Toast.getOrCreateInstance($toast[0], { delay: 2000 }).show();
}

function formatTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 表單錯誤訊息：顯示在 modal 底部；message 為空時隱藏
function setFormError($form, message = '') {
  $form.find('.js-form-error').text(message).prop('hidden', !message);
}

// 標題與 popup 相同：manifest 名稱與版本
function renderTitle() {
  const manifest = chrome.runtime.getManifest();
  const title = `${manifest.name} ${manifest.version}`;
  $('.js-app-title').text(title);
  document.title = `選項與說明 - ${title}`;
}

// 側欄收合狀態記在 localStorage，載入時直接套用，避免畫面先展開再收合
const SIDEBAR_COLLAPSED_KEY = 'optionsSidebarCollapsed';

function initSidebar() {
  const $layout = $('.options_layout');
  const $toggle = $('.js-sidebar-toggle');
  const apply = isCollapsed => {
    const label = isCollapsed ? '展開側欄' : '收合側欄';
    $layout.toggleClass('is_collapsed', isCollapsed);
    $toggle.attr({ 'aria-expanded': !isCollapsed, title: label, 'aria-label': label });
  };
  apply(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
  // 套用初始狀態後才開啟收合動畫
  requestAnimationFrame(() => $layout.addClass('is_ready'));
  $toggle.on('click', () => {
    const isCollapsed = !$layout.hasClass('is_collapsed');
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, isCollapsed ? '1' : '0');
    apply(isCollapsed);
  });
}

// 依 data-hash 切換分頁，並把目前分頁寫回網址，重新整理後停在同一頁
function initTabs() {
  const $tabs = $('.options_tabs [data-hash]');
  const open = hash => {
    const $tab = $tabs.filter(`[data-hash="${hash}"]`);
    if ($tab.length) bootstrap.Tab.getOrCreateInstance($tab[0]).show();
  };
  open(location.hash.slice(1));
  $tabs.on('shown.bs.tab', e => history.replaceState(null, '', `#${$(e.currentTarget).data('hash')}`));
  $(window).on('hashchange', () => open(location.hash.slice(1)));
}

// ── 功能說明：網站圖示 ────────────────────────────────────
// 與 popup 相同：優先用設定的 favicon，沒有則抓主網域的 favicon.ico
function getFaviconUrl(siteKey) {
  const site = inject_sites[siteKey];
  const primaryHost = site.paths[0].url.split('/')[0].replace(/^\*[^.]*\./, '');
  return site.info.favicon || `https://${primaryHost}/favicon.ico`;
}

// 由 background.js 代抓並轉成 base64；失敗時保留原本的地球圖示
async function loadSiteIcon($icon) {
  const res = await chrome.runtime.sendMessage({ from: 'options/main.js', to: 'background.js', type: 'favicon_get', data: { url: getFaviconUrl($icon.data('siteKey')) } });
  if (!res?.data?.dataUrl) return;
  $icon.replaceWith(`<img src="${res.data.dataUrl}" alt="">`);
}

// ── 功能說明：網站功能開關 ────────────────────────────────
// 與 popup 的「網站功能開關」共用 chrome.storage.local 的 siteToggles，沒記錄的視為開啟
const SITE_TOGGLES_KEY = 'siteToggles';

function getToggleKey(siteKey) {
  return inject_sites[siteKey].toggleKey || siteKey;
}

// 只在「功能」區塊的網站功能右側加上開關（「資料存在哪裡」不加）；圖示稍後會被換成 img，所以先記下 siteKey
async function initSiteToggles() {
  const { [SITE_TOGGLES_KEY]: toggles = {} } = await chrome.storage.local.get(SITE_TOGGLES_KEY);
  $('.js-site-toggles .js-site-icon').each(function () {
    const siteKey = $(this).data('siteKey');
    const toggleKey = getToggleKey(siteKey);
    const title = escapeHtml(inject_sites[siteKey].info.title);
    $(this).closest('.help_feature').append(`
      <div class="form-check form-switch help_feature-switch">
        <input class="form-check-input js-site-toggle" type="checkbox" role="switch" data-toggle-key="${toggleKey}" aria-label="啟用 ${title}" title="啟用 / 停用" ${toggles[toggleKey] !== false ? 'checked' : ''}>
      </div>
    `);
  });

  // 存之前重新讀一次，避免蓋掉 popup 在這段期間改的其他網站
  $(document).on('change', '.js-site-toggle', async e => {
    const $input = $(e.currentTarget);
    const { [SITE_TOGGLES_KEY]: latest = {} } = await chrome.storage.local.get(SITE_TOGGLES_KEY);
    latest[$input.data('toggleKey')] = $input.prop('checked');
    await chrome.storage.local.set({ [SITE_TOGGLES_KEY]: latest });
    showToast('網站開關已更新');
  });

  // popup 改了開關時，這頁同步更新
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[SITE_TOGGLES_KEY]) return;
    const next = changes[SITE_TOGGLES_KEY].newValue || {};
    $('.js-site-toggle').each(function () {
      $(this).prop('checked', next[$(this).data('toggleKey')] !== false);
    });
  });
}

$(function () {
  renderTitle();
  initSidebar();
  initTabs();
  initSiteToggles();
  $('.js-site-icon').each(function () {
    loadSiteIcon($(this));
  });
});
