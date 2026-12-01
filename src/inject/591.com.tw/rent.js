
/*=== 591 租屋網列表頁面注入腳本 ===*/

wlOnce('rent.591.com.tw/list', () => {
  wlLog('591 Rent List Script Loaded')

  const esc = Wl591List.esc
  let list = null

  wlMessage({
    INIT() {
      list = new Wl591List({
        storeName: 'rent-list',
        title: '租房資料表格',
        btnText: '查看租房資料',
        getList: store => store.dataList || [],
        getTotal: store => store.total || 0,
        columns: [
          {
            label: '圖片', width: 116, sortable: false,
            value: item => item.photoList?.[0] || item.cover || '',
            render: item => {
              const src = item.photoList?.[0] || item.cover
              return src ? `<img src="${esc(src)}" width="100" alt="" loading="lazy">` : ''
            }
          },
          {
            label: '標題',
            value: item => item.title,
            render: item => `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`
          },
          { label: '周邊資訊', value: item => item.surrounding ? `${item.surrounding.desc}${item.surrounding.distance}` : '' },
          { label: '距離(公尺)', width: 102, numeric: true, value: item => item.surrounding?.distance ?? '' },
          { label: '房型', width: 90, value: item => item.kind_name },
          { label: '坪數', width: 80, numeric: true, value: item => item.area_name },
          { label: '樓層', width: 90, value: item => item.floor_name },
          { label: '屋主', width: 108, value: item => item.role_name },
          { label: '更新時間', width: 108, value: item => item.refresh_time },
          { label: '價格', width: 120, numeric: true, value: item => item.price, render: item => `${esc(item.price)} ${esc(item.price_unit)}` },
        ]
      })
    },
    UPDATE() { list?.update() }
  })
})
