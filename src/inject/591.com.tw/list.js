
/*=== 591 列表表格化 共用元件（rent.js / sale.js 共用）===*/

/*
 * 資料來源：直接讀 591 自己的 Pinia store（Nuxt 3），不打 API、不解析 DOM。
 * 591 換頁 / 換篩選條件時會自己更新 store，這裡用 $subscribe 監聽，store 一變就重繪表格。
 *
 * columns 欄位定義：
 * - label:    表頭文字
 * - width:    欄寬（px），無值時不設定
 * - numeric:  true 時排序先移除非數字字元再比大小，否則走文字排序
 * - sortable: false 時不可排序（例如圖片欄）
 * - value(item):  排序用的值，同時也是 render 未定義時的顯示文字
 * - render(item): 自訂儲存格 HTML，需自行用 Wl591List.esc 跳脫
 */
class Wl591List {
  constructor(options) {
    const def = {
      el: document.body,
      storeName: '',       // Pinia store id，例如 'rent-list'、'sale-list'
      title: '',           // 表格標題
      btnText: '',         // 左下角開啟按鈕文字
      columns: [],
      getList: () => [],   // (store) => 表格資料陣列
      getTotal: () => 0,   // (store) => 總筆數
      debounce: 300,       // 一次換頁 store 會連續變動 3~4 次，合併成一次重繪
      waitInterval: 300,   // 等待 store 建立的輪詢間隔（ms）
      waitLimit: 100,      // 最多輪詢次數，超過即放棄並記錄
    }

    Object.keys(def).forEach(k => {
      if (def[k]?.constructor === Object) {
        Object.assign(def[k], options?.[k])
      } else if (options?.[k] !== undefined) {
        def[k] = options[k]
      }
    })

    Object.assign(this, def)

    this.$root = $(this.el)
    this.$overlay = $(this._templateOverlay()).appendTo(this.$root)
    this.$openBtn = $(`<button class="wl591List_openBtn js-wl591-open" type="button">${Wl591List.esc(this.btnText)}</button>`).appendTo(this.$root)
    this.$total = this.$overlay.find('.js-wl591-total')
    this.$paginator = this.$overlay.find('.js-wl591-paginator')
    this.$ths = this.$overlay.find('.js-wl591-th')
    this.$tbody = this.$overlay.find('.js-wl591-tbody')

    this.store = null
    this.list = []
    this.sortIndex = -1
    this.sortDir = 'asc'
    this.updateTimer = null

    this.init()
  }

  init() {
    this.bindEvents()
    this._waitStore()
  }

  bindEvents() {
    this.$openBtn.on('click', () => this.open())
    this.$overlay.on('click', '.js-wl591-close', () => this.close())
    this.$overlay.on('click', e => {
      if (e.target === this.$overlay[0]) this.close()
    })
    $(document).on('keydown', e => {
      if (e.key === 'Escape' && this.$overlay.hasClass('is_show')) this.close()
    })

    this.$overlay.on('click', '.js-wl591-th', e => {
      this._sort(this.$ths.index(e.currentTarget))
    })

    // 分頁 clone 內的 <a> 一律取消預設行為，改點原頁面 .paginator-wrapper 同位置的 <a>，讓 591 自己的 router 換頁
    this.$paginator.on('click', 'a', e => {
      e.preventDefault()
      const index = this.$paginator.find('a').index(e.currentTarget)
      $('.paginator-wrapper').find('a').eq(index)[0]?.click()
    })
  }

  open() {
    this._syncPaginator()
    this.$overlay.addClass('is_show')
  }

  close() {
    this.$overlay.removeClass('is_show')
  }

  // 從 store 重新取資料並重繪，資料更新視為未排序
  update() {
    if (!this.store) return

    this.list = this.getList(this.store)
    this.sortIndex = -1
    this.$ths.removeClass('is_asc is_desc')
    this.$total.text(this.getTotal(this.store))
    this._renderRows()
    this._syncPaginator()

    wlLog('✅ 提取了', this.list.length, '筆資料', this.list)
  }

  // 跳脫 HTML，供 columns.render 使用
  static esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  }

  _getStore() {
    const pinia = $('#__nuxt')[0]?.__vue_app__?.config.globalProperties.$pinia
    return pinia?._s.get(this.storeName) || null
  }

  // store 由頁面元件建立，注入當下不一定已存在，短輪詢等到後再掛 $subscribe
  _waitStore() {
    let count = 0
    const tryAttach = () => {
      const store = this._getStore()
      if (!store) return false

      this.store = store
      // detached：讓訂閱不隨 591 元件卸載而失效
      store.$subscribe(() => this._scheduleUpdate(), { detached: true })
      this.update()
      return true
    }

    if (tryAttach()) return

    const timer = setInterval(() => {
      if (tryAttach()) {
        clearInterval(timer)
      } else if (++count >= this.waitLimit) {
        clearInterval(timer)
        wlLog(`❌ 找不到 591 store「${this.storeName}」，591 可能已改版`)
      }
    }, this.waitInterval)
  }

  _scheduleUpdate() {
    clearTimeout(this.updateTimer)
    this.updateTimer = setTimeout(() => this.update(), this.debounce)
  }

  // 分頁元件由 591 的 Vue 重繪，debounce 後再複製可確保拿到的是新頁碼
  _syncPaginator() {
    const $original = $('.paginator-wrapper')
    this.$paginator.html($original.length ? $original.html() : '')
  }

  _sort(index) {
    const column = this.columns[index]
    if (!column || column.sortable === false) return

    this.sortDir = this.sortIndex === index && this.sortDir === 'asc' ? 'desc' : 'asc'
    this.sortIndex = index

    const toNumber = v => parseFloat(String(v ?? '').replace(/[^\d.]/g, '')) || 0
    const sign = this.sortDir === 'asc' ? 1 : -1

    this.list = [...this.list].sort((a, b) => {
      const aVal = column.value(a)
      const bVal = column.value(b)
      if (column.numeric) return (toNumber(aVal) - toNumber(bVal)) * sign
      return String(aVal ?? '').localeCompare(String(bVal ?? '')) * sign
    })

    this.$ths.removeClass('is_asc is_desc')
    this.$ths.eq(index).addClass(this.sortDir === 'asc' ? 'is_asc' : 'is_desc')
    this._renderRows()
  }

  _renderRows() {
    this.$tbody.html(this.list.map(item => `
      <tr>${this.columns.map(column => `<td>${column.render ? column.render(item) : Wl591List.esc(column.value(item))}</td>`).join('')}</tr>
    `).join(''))
  }

  _templateOverlay() {
    const ths = this.columns.map(column => {
      const width = column.width ? ` style="width: ${column.width}px;"` : ''
      const sortable = column.sortable === false ? '' : ' is_sortable'
      return `<th class="js-wl591-th${sortable}"${width}>${Wl591List.esc(column.label)}</th>`
    }).join('')

    return `
      <div class="wl591List">
        <div class="wl591List_dialog">
          <div class="wl591List_dialog--head">
            <div class="wl591List_bar">
              <h2 class="_title">${Wl591List.esc(this.title)} - 共 <span class="js-wl591-total">0</span> 筆</h2>
              <button class="wl591List_close js-wl591-close" type="button" aria-label="關閉">×</button>
            </div>
            <div class="js-wl591-paginator"></div>
          </div>
          <div class="wl591List_dialog--body">
            <table class="wl591List_table">
              <thead><tr>${ths}</tr></thead>
              <tbody class="js-wl591-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `
  }
}
