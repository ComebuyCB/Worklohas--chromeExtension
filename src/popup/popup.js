// 各區塊的顯示狀態存在 chrome.storage.local；沒有記錄時用 defaultVisible
// key 沿用舊版的 popupClipboardVisible，升級後剪貼簿的設定不會跑掉
const SECTIONS = {
  screenshot: { key: 'popupScreenshotVisible', defaultVisible: true },
  toggle: { key: 'popupToggleVisible', defaultVisible: true },
  clipboard: { key: 'popupClipboardVisible', defaultVisible: false },
};

$(function () {

  // 標題顯示 manifest 的名稱與版本
  const manifest = chrome.runtime.getManifest();
  $('#app-title').text(`${manifest.name} ${manifest.version}`);

  // 初始化：還原各區塊顯示狀態
  const keys = Object.values(SECTIONS).map(section => section.key);
  chrome.storage.local.get(keys, result => {
    Object.entries(SECTIONS).forEach(([name, section]) => {
      const isVisible = result[section.key] ?? section.defaultVisible;
      $(`#chk-${name}`).prop('checked', isVisible);
      setSectionVisible(name, isVisible);
    });
  });

  // 切換區塊顯示
  $('.js-section-toggle').on('change', function () {
    const name = $(this).data('section');
    const isVisible = $(this).prop('checked');
    setSectionVisible(name, isVisible);
    chrome.storage.local.set({ [SECTIONS[name].key]: isVisible });
  });

  // 點選項文字時不關閉選單，與點勾選框的行為一致
  $('.wl-dropdown-check').on('click', e => e.stopPropagation());

});

function setSectionVisible(name, isVisible) {
  $(`#${name}-wrap`).prop('hidden', !isVisible);
}
