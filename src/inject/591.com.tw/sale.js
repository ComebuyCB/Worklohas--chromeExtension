
/*=== 591 售屋網列表頁面注入腳本 ===*/

wlOnce('sale.591.com.tw/', () => {
  wlLog('591 Sale List Script Loaded')

  const esc = Wl591List.esc
  let list = null

  wlMessage({
    INIT() {
      list = new Wl591List({
        storeName: 'sale-list',
        title: '買屋資料表格',
        btnText: '查看買屋資料',
        // 排除埋在列表中的新案廣告（is_newhouse 為 1，type 非 "2"）
        getList: store => (store.wareList || []).filter(item => !item.is_newhouse && String(item.type) === '2'),
        getTotal: store => store.wareTotal || 0,
        columns: [
          {
            label: '圖片', width: 116, sortable: false,
            value: item => item.photo_url || '',
            render: item => item.photo_url ? `<img src="${esc(item.photo_url)}" width="100" alt="" loading="lazy">` : ''
          },
          {
            label: '標題',
            value: item => item.title,
            render: item => `<a href="https://sale.591.com.tw/home/house/detail/2/${esc(item.houseid)}.html" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`
          },
          {
            label: '社區/地址',
            value: item => item.community_name || item.address,
            render: item => {
              const community = item.community_link
                ? `<a href="${esc(item.community_link)}" target="_blank" rel="noopener noreferrer">${esc(item.community_name)}</a>`
                : esc(item.community_name)
              const section = item.section_name ? `${esc(item.section_name)}-` : ''
              return `${community}<br>${section}${esc(item.address)}`
            }
          },
          // store 內的物件不含距離欄位（API 才有），沒有就留空
          { label: '距離資訊', value: item => item.distance_name ? `距${item.distance_name}` : '' },
          { label: '距離(公尺)', width: 102, numeric: true, value: item => item.distance ?? '' },
          { label: '型態/格局', width: 90, value: item => item.shape_name, render: item => `${esc(item.shape_name)}<br>${esc(item.room)}` },
          { label: '樓層/車位', width: 80, value: item => item.floor, render: item => `${esc(item.floor)}${item.has_carport ? '<br>含車位' : ''}` },
          { label: '權狀坪', width: 80, numeric: true, value: item => item.area != null ? `${item.area}坪` : '' },
          { label: '主建坪', width: 80, numeric: true, value: item => item.mainarea != null ? `${item.mainarea}坪` : '' },
          { label: '屋齡', width: 70, numeric: true, value: item => item.showhouseage },
          { label: '屋主', width: 108, value: item => item.nick_name },
          { label: '更新時間', width: 108, value: item => item.refreshtime },
          {
            label: '總價(萬)', width: 90, numeric: true,
            value: item => item.showprice,
            render: item => `${esc(item.showprice)}${item.price_has_carport ? '<br>( 含車位價 )' : ''}`
          },
          { label: '單價', width: 108, numeric: true, value: item => item.unit_price },
        ]
      })
    },
    UPDATE() { list?.update() }
  })
})
