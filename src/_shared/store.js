/*=== 使用者資料：存在 chrome.storage.sync，跟著使用者的 Chrome 帳號同步到其他電腦 ===*/
// 每筆資料一個 key（例如 clip:<id>、pm:<id>），避開單一項目 8KB 的上限，改一筆也只寫一筆
// popup、選項頁、content.js 都直接載入這個檔案使用；介面偏好等不需要同步的設定仍放 chrome.storage.local
// 容量限制：總共 100KB、單一項目 8KB、每分鐘最多寫入 120 次（批次寫入用一次 set 完成，只算一次）

const WL_STORE_QUOTA = chrome.storage.sync.QUOTA_BYTES || 102400;
const WL_STORE_ITEM_QUOTA = chrome.storage.sync.QUOTA_BYTES_PER_ITEM || 8192;

// chrome 的英文錯誤訊息轉成使用者看得懂的說明
const WL_STORE_ERRORS = [
  ['QUOTA_BYTES_PER_ITEM', '單筆資料太大（上限 8KB），請縮短內容'],
  ['QUOTA_BYTES', '同步空間已滿（上限 100KB），請刪除不需要的資料'],
  ['MAX_ITEMS', '資料筆數已達上限（512 筆），請刪除不需要的資料'],
  ['MAX_WRITE_OPERATIONS', '短時間內修改太多次，請稍等一分鐘後再試'],
];

class WlSyncStore {
  constructor(prefix) {
    this.prefix = prefix;
  }

  // ── 共用工具 ────────────────────────────────────────────
  static newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // 與 chrome 計算方式相同：key 長度加上 JSON 字串的 UTF-8 位元組數
  static byteSize(key, value) {
    return new TextEncoder().encode(key + JSON.stringify(value)).length;
  }

  static async usage() {
    return { bytes: await chrome.storage.sync.getBytesInUse(null), quota: WL_STORE_QUOTA };
  }

  static friendlyError(error) {
    const message = error?.message || String(error);
    const found = WL_STORE_ERRORS.find(([code]) => message.includes(code));
    return new Error(found ? found[1] : message);
  }

  // ── 讀寫 ────────────────────────────────────────────────
  async list() {
    const all = await chrome.storage.sync.get(null);
    return Object.entries(all).filter(([key]) => key.startsWith(this.prefix)).map(([, item]) => item);
  }

  async get(id) {
    const key = this.prefix + id;
    const result = await chrome.storage.sync.get(key);
    return result[key] || null;
  }

  // 寫入多筆（沒有 id 的會給新 id），一次 set 完成；任何一筆太大就整批不寫
  async save(items) {
    const entries = {};
    items.forEach(item => {
      if (!item.id) item.id = WlSyncStore.newId();
      const key = this.prefix + item.id;
      if (WlSyncStore.byteSize(key, item) > WL_STORE_ITEM_QUOTA) throw new Error(WL_STORE_ERRORS[0][1]);
      entries[key] = item;
    });
    if (!items.length) return items;
    try {
      await chrome.storage.sync.set(entries);
    } catch (error) {
      throw WlSyncStore.friendlyError(error);
    }
    return items;
  }

  async remove(ids) {
    if (!ids.length) return;
    await chrome.storage.sync.remove(ids.map(id => this.prefix + id));
  }

  async clear() {
    await this.remove((await this.list()).map(item => item.id));
  }

  // 資料在其他頁面或其他電腦被修改時通知（同步進來的變更也會觸發）
  onChange(callback) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (Object.keys(changes).some(key => key.startsWith(this.prefix))) callback();
    });
  }
}

// ── 剪貼簿 ────────────────────────────────────────────────
// { id, title, content, group, order, updatedAt }；group 空字串為「一般」
class WlClipStore extends WlSyncStore {
  constructor() {
    super('clip:');
  }

  // 防呆：回傳整理過的資料，不合格就丟出錯誤說明
  static normalize(item) {
    const clean = {
      id: item.id || '',
      title: String(item.title ?? '').trim(),
      content: String(item.content ?? '').trim(),
      group: String(item.group ?? '').trim(),
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : 0,
      updatedAt: item.updatedAt || new Date().toISOString(),
    };
    if (!clean.content) throw new Error('請填寫複製文字');
    if (clean.title.length > 100) throw new Error('標題最多 100 字');
    if (clean.group.length > 30) throw new Error('群組名稱最多 30 字');
    if (!clean.id) delete clean.id;
    return clean;
  }

  // 依群組、排序排好
  async list() {
    const items = await super.list();
    return items.sort((a, b) => a.group.localeCompare(b.group) || a.order - b.order);
  }

  async groups() {
    return [...new Set((await this.list()).map(item => item.group).filter(Boolean))];
  }

  // 新增時排在該群組最後
  async add(fields) {
    const item = WlClipStore.normalize(fields);
    const sameGroup = (await this.list()).filter(other => other.group === item.group);
    item.order = sameGroup.length ? Math.max(...sameGroup.map(other => other.order)) + 1 : 0;
    const [saved] = await this.save([item]);
    return saved;
  }

  // 換到其他群組時排到新群組最後
  async update(id, fields) {
    const current = await this.get(id);
    if (!current) throw new Error('找不到這筆資料，可能已在其他地方刪除');
    const item = WlClipStore.normalize({ ...current, ...fields, id, updatedAt: new Date().toISOString() });
    if (item.group !== current.group) {
      const sameGroup = (await this.list()).filter(other => other.group === item.group);
      item.order = sameGroup.length ? Math.max(...sameGroup.map(other => other.order)) + 1 : 0;
    }
    const [saved] = await this.save([item]);
    return saved;
  }

  // ids：同一群組內的新順序
  async reorder(ids) {
    const items = await this.list();
    const changed = ids.map((id, order) => {
      const item = items.find(other => other.id === id);
      return item && item.order !== order ? { ...item, order } : null;
    }).filter(Boolean);
    await this.save(changed);
  }

  async renameGroup(oldName, newName) {
    const name = String(newName ?? '').trim();
    if (!name) throw new Error('請填寫群組名稱');
    if (name.length > 30) throw new Error('群組名稱最多 30 字');
    if (name === oldName) return;
    if ((await this.groups()).includes(name)) throw new Error('已有同名的群組');
    const items = (await this.list()).filter(item => item.group === oldName);
    await this.save(items.map(item => ({ ...item, group: name })));
  }

  // deleteData：true 連同項目一起刪除，false 把項目移到「一般」
  async deleteGroup(name, deleteData) {
    const items = (await this.list()).filter(item => item.group === name);
    if (deleteData) {
      await this.remove(items.map(item => item.id));
      return;
    }
    const general = (await this.list()).filter(item => item.group === '');
    let order = general.length ? Math.max(...general.map(item => item.order)) + 1 : 0;
    await this.save(items.map(item => ({ ...item, group: '', order: order++ })));
  }
}

// ── 測試站帳密 ──────────────────────────────────────────────
// { id, site, account, password, timestamp }；site 例如 abc-dev.worklohas.com、abc.worklohas.dev，後台加上 /admin
// 只開放 ???-dev.worklohas.com 與 worklohas.dev（含子網域）；content.js 也用這個判斷目前網頁能不能用帳密管理
const WL_PM_SITE_PATTERN = /^([a-z0-9-]+-dev\.worklohas\.com|([a-z0-9-]+\.)*worklohas\.dev)(\/admin)?$/;

class WlPMStore extends WlSyncStore {
  constructor() {
    super('pm:');
  }

  static normalize(item) {
    const clean = {
      id: item.id || '',
      site: String(item.site ?? '').trim().toLowerCase(),
      account: String(item.account ?? '').trim(),
      password: String(item.password ?? ''),
      timestamp: item.timestamp || new Date().toISOString(),
    };
    if (!WL_PM_SITE_PATTERN.test(clean.site)) throw new Error('網站格式錯誤，例如 abc-dev.worklohas.com、abc.worklohas.dev 或 abc.worklohas.dev/admin');
    if (!clean.account) throw new Error('請填寫帳號');
    if (!clean.password) throw new Error('請填寫密碼');
    if (!clean.id) delete clean.id;
    return clean;
  }

  // site 有值時只回傳該網站的帳密，新的在前
  async list(site = null) {
    const items = await super.list();
    return items
      .filter(item => !site || item.site === site)
      .sort((a, b) => a.site.localeCompare(b.site) || b.timestamp.localeCompare(a.timestamp));
  }

  // 同網站、同帳號密碼已存在時只更新時間（標示最後一次登入）
  async add(fields) {
    const item = WlPMStore.normalize(fields);
    const same = (await this.list(item.site)).find(other => other.account === item.account && other.password === item.password);
    const [saved] = await this.save([same ? { ...same, timestamp: new Date().toISOString() } : item]);
    return saved;
  }

  async update(id, fields) {
    const current = await this.get(id);
    if (!current) throw new Error('找不到這筆資料，可能已在其他地方刪除');
    const [saved] = await this.save([WlPMStore.normalize({ ...current, ...fields, id })]);
    return saved;
  }
}

const wlClipStore = new WlClipStore();
const wlPMStore = new WlPMStore();
