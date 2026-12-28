class CustomWorklohasPortal {
	constructor() {
		this.observedNode = null
		this.debounceTimer = null
		this.settings = {}
		this.zpsDetailView = { minWidth: 480, maxWidth: 1920 }
		this.tabHeadersPanel = { minWidth: 100, maxWidth: 800 }

		this.init()
	}

	init() {
		this._bindEvents()
	}

	_bindEvents() {
		setInterval(() => this._poll(), 500)

		wlMessage({
			INIT: event => {
				this.settings = event.data.data.wl_portal_settings || {}
			}
		})
	}

	_savePortalSetting(key, value) {
		this.settings[key] = value
		window.postMessage({
			from: 'projects.worklohas.com/portal/worklohas',
			to: 'content.js',
			type: 'SAVE_PORTAL_SETTINGS',
			data: { wl_portal_settings: this.settings }
		}, '*')
	}

	_poll() {
		const frame = document.querySelector('#detail-rhs')
		if (frame) {
			this._buildScrollBottomButton(frame)
			this._syncDetailMainHeaderHeight(frame)
			this._syncCommentOrder()
		}

		const detailView = document.querySelector('#zpsDetailView')
		if (detailView) {
			this._buildResizeHandle(detailView, { handleId: 'wl-resize-handle', side: 'left', minWidth: this.zpsDetailView.minWidth, maxWidth: this.zpsDetailView.maxWidth, storageKey: 'zpsDetailViewWidth' })
			this._watchDetailView(detailView)
		}

		const tabHeadersPanel = document.querySelector('#tabheaders_panel')
		if (tabHeadersPanel) {
			this._buildResizeHandle(tabHeadersPanel, { handleId: 'wl-resize-handle-tabheaders', side: 'right', minWidth: this.tabHeadersPanel.minWidth, maxWidth: this.tabHeadersPanel.maxWidth, widthProperty: '--LHSWidth', widthPropertyEl: document.documentElement, storageKey: 'tabHeadersPanelWidth' })
		}
	}

	_syncDetailMainHeaderHeight(frame) {
		const mainHeader = frame.querySelector('.detail-main-header')
		if (!mainHeader) return

		document.documentElement.style.setProperty('--calc-detailMainHeaderHeight', `${mainHeader.getBoundingClientRect().height}px`)
	}

	// #cmnt_sort 的 data-order="false" 時留言為倒序，樓層改由留言總數往下數
	_syncCommentOrder() {
		const commentsRow = document.querySelector('#taskcommentsrow')
		if (!commentsRow) return

		const isDesc = document.querySelector('#cmnt_sort')?.dataset.order === 'false'
		commentsRow.classList.toggle('is_desc', isDesc)
		if (!isDesc) return

		// CSS counter 不計入 display: none 的元素，總數也要排除
		const comments = [...commentsRow.querySelectorAll('.comments-particulars')].filter(el => el.getClientRects().length)
		commentsRow.style.setProperty('--wl-commentCounterStart', comments.length + 1)
	}

	_scrollToTarget(frame, el) {
		const headerHeight = frame.querySelector('.detail-main-header')?.getBoundingClientRect().height || 0
		const previousPosition = el.style.position

		el.style.position = 'static'
		const naturalTop = el.getBoundingClientRect().top - frame.getBoundingClientRect().top + frame.scrollTop
		el.style.position = previousPosition

		frame.scrollTo({ top: naturalTop - headerHeight, behavior: 'smooth' })
	}

	_watchDetailView(detailView) {
		if (detailView === this.observedNode) return

		this.observedNode = detailView
		new MutationObserver(() => {
			if (detailView.querySelector('#mainExtContainer')) this._onDetailViewChange()
		}).observe(detailView, { childList: true, subtree: true })
	}

	_onDetailViewChange() {
		clearTimeout(this.debounceTimer)
		this.debounceTimer = setTimeout(() => this._buildDetailQuickLinks(), 100)
	}

	_buildResizeHandle(target, { handleId, side, minWidth, maxWidth, widthProperty = 'max-width', widthPropertyEl = target, storageKey }) {
		if (document.getElementById(handleId)) return

		const storedWidth = storageKey && this.settings[storageKey]
		if (storedWidth) widthPropertyEl.style.setProperty(widthProperty, `${storedWidth}px`)

		const insertPosition = side === 'left' ? 'afterbegin' : 'beforeend'
		target.insertAdjacentHTML(insertPosition, `<div class="wl-resizeHandle wl-resizeHandle--${side}" id="${handleId}"></div>`)

		const handle = document.getElementById(handleId)

		handle.addEventListener('mousedown', event => {
			event.preventDefault()
			document.body.classList.add('is_resizing')

			let currentWidth = null

			const onMouseMove = moveEvent => {
				const width = side === 'left'
					? window.innerWidth - moveEvent.clientX
					: moveEvent.clientX - target.getBoundingClientRect().left
				currentWidth = Math.min(Math.max(width, minWidth), maxWidth)
				widthPropertyEl.style.setProperty(widthProperty, `${currentWidth}px`)
			}

			const onMouseUp = () => {
				document.body.classList.remove('is_resizing')
				document.removeEventListener('mousemove', onMouseMove)
				document.removeEventListener('mouseup', onMouseUp)

				if (storageKey && currentWidth !== null) this._savePortalSetting(storageKey, currentWidth)
			}

			document.addEventListener('mousemove', onMouseMove)
			document.addEventListener('mouseup', onMouseUp)
		})
	}

	_getDetailsGreyBarRight() {
		const wrapId = 'wl-detailsGreyBar-right'
		let wrap = document.getElementById(wrapId)
		if (!wrap) {
			wrap = document.createElement('div')
			wrap.id = wrapId
			wrap.className = 'wl-detailsGreyBar-right'
			document.querySelector('#detailsGreyBar').appendChild(wrap)
		}
		return wrap
	}

	_buildScrollBottomButton(frame) {
		const btnId = 'wl-btn-bottom'
		if (document.getElementById(btnId)) return

		this._getDetailsGreyBarRight().insertAdjacentHTML('beforeend', `
			<div class="wl-scrollBtn" id="${btnId}">
				<span>至底</span>
				<span class="_icon">↓</span>
			</div>
		`)

		document.getElementById(btnId).addEventListener('click', () => frame.scrollTo({ top: frame.scrollHeight }))
	}

	_buildDetailQuickLinks() {
		const frame = document.querySelector('#detail-rhs')
		if (!frame) return

		const titles = document.querySelectorAll('#zpsDetailView .module-content-area > .module-content-title')
		const links = []

		titles.forEach(title => {
			if (!title.id) return
			links.push({ id: title.id, text: title.textContent.trim() })
		})

		links.push({ id: 'detailTabMenu', text: '內容選單' })

		const navId = 'wl-quicklinks'
		const signature = links.map(item => item.id).join(',')
		const existingNav = document.getElementById(navId)

		if (existingNav && existingNav.dataset.signature === signature) return
		existingNav?.remove()
		if (!links.length) return

		const nav = document.createElement('nav')
		nav.id = navId
		nav.dataset.signature = signature

		links.forEach(item => {
			const btn = document.createElement('button')
			btn.type = 'button'
			btn.dataset.targetId = item.id
			btn.textContent = item.text
			nav.appendChild(btn)
		})

		nav.addEventListener('click', event => {
			const btn = event.target.closest('button')
			if (!btn) return
			const el = document.getElementById(btn.dataset.targetId)
			if (el) this._scrollToTarget(frame, el)
		})

		const updateActiveLink = () => {
			const mainHeader = frame.querySelector('.detail-main-header')
			const frameTop = mainHeader ? mainHeader.getBoundingClientRect().bottom : frame.getBoundingClientRect().top
			// 尚未捲到第一個區塊時，預設標示第一個
			let activeId = links[0].id

			links.forEach(item => {
				const el = document.getElementById(item.id)
				if (el && el.getBoundingClientRect().top - frameTop <= 8) activeId = item.id
			})

			nav.querySelectorAll('button').forEach(btn => {
				btn.classList.toggle('is_current', btn.dataset.targetId === activeId)
			})
		}

		if (frame._wlQuickLinksScrollHandler) frame.removeEventListener('scroll', frame._wlQuickLinksScrollHandler)
		frame.addEventListener('scroll', updateActiveLink)
		frame._wlQuickLinksScrollHandler = updateActiveLink

		updateActiveLink()

		this._getDetailsGreyBarRight().prepend(nav)
	}
}

new CustomWorklohasPortal()
