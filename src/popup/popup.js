const CLIPBOARD_VISIBLE_KEY = 'popupClipboardVisible';

$(function () {

  // 標題顯示 manifest 的名稱與版本
  const manifest = chrome.runtime.getManifest();
  $('#app-title').text(`${manifest.name} ${manifest.version}`);

  // 初始化：還原剪貼簿顯示狀態
  const $chkClipboard = $('#chk-clipboard');
  chrome.storage.local.get([CLIPBOARD_VISIBLE_KEY], result => {
    const isVisible = result[CLIPBOARD_VISIBLE_KEY] === true;
    $chkClipboard.prop('checked', isVisible);
    setClipboardVisible(isVisible);
  });

  // 切換剪貼簿顯示
  $chkClipboard.on('change', function () {
    const isVisible = $(this).prop('checked');
    setClipboardVisible(isVisible);
    chrome.storage.local.set({ [CLIPBOARD_VISIBLE_KEY]: isVisible });
  });

  // 點選項文字時不關閉選單，與點勾選框的行為一致
  $('#label-clipboard').on('click', e => e.stopPropagation());

});

function setClipboardVisible(isVisible) {
  $('#clipboard-wrap').prop('hidden', !isVisible);
}
