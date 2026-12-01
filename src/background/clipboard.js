// ── 剪貼簿雲端同步（popup/clipboard）────────────────────────
// 存在試算表的 ClipBoard 分頁，A:標題 B:內容 C:群組 D:排序
const CLIP_TAB = 'ClipBoard';

defineSheetTab(CLIP_TAB, ['標題', '內容', '群組', '排序']);

async function clipReadItems(token, sheetId) {
  const rows = await readRows(token, sheetId, CLIP_TAB);
  return rows.map(({ row, values }) => ({
    row,
    title:   values[0] || '',
    content: values[1] || '',
    group:   values[2] || '',
    order:   parseInt(values[3]) || 0
  }));
}

// 把某個群組的所有項目改成另一個群組名稱（空字串就是移出群組）
async function clipSetGroup(token, sheetId, items, groupName) {
  await updateCells(token, sheetId, items.map(({ row }) => ({ range: `${CLIP_TAB}!C${row}`, values: [[groupName]] })));
}

onMessages(withSheet({
  async clip_list({ token, sheetId }) {
    return { items: await clipReadItems(token, sheetId) };
  },

  async clip_add({ token, sheetId, data }) {
    const { title, content, group, order } = data;
    await appendRow(token, sheetId, CLIP_TAB, [title, content, group || '', order || 0]);
  },

  async clip_update({ token, sheetId, data }) {
    const { row, title, content, group, order } = data;
    await updateRow(token, sheetId, CLIP_TAB, row, [title, content, group || '', order ?? 0]);
  },

  async clip_delete({ token, sheetId, data }) {
    await deleteRows(token, sheetId, CLIP_TAB, [data.row]);
  },

  // orders：[{ row, order }]，只更新 D 欄排序
  async clip_reorder({ token, sheetId, data }) {
    await updateCells(token, sheetId, data.orders.map(({ row, order }) => ({ range: `${CLIP_TAB}!D${row}`, values: [[order]] })));
  },

  async clip_renameGroup({ token, sheetId, data }) {
    const items = (await clipReadItems(token, sheetId)).filter(item => item.group === data.oldName);
    await clipSetGroup(token, sheetId, items, data.newName);
  },

  // deleteData：true 連同群組內的項目一起刪除，false 只把項目移出群組
  async clip_deleteGroup({ token, sheetId, data }) {
    const items = (await clipReadItems(token, sheetId)).filter(item => item.group === data.groupName);
    if (data.deleteData) {
      await deleteRows(token, sheetId, CLIP_TAB, items.map(item => item.row));
    } else {
      await clipSetGroup(token, sheetId, items, '');
    }
  },
}));
