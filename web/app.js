(async () => {
  const $ = id => document.getElementById(id)
  let text
  try { text = await (await fetch('/en.json')).json() } catch { return }
  document.querySelectorAll('[data-text]').forEach(el => { el.textContent = text[el.dataset.text] })
  $('cookie-browser-frame').title = text.cookieBrowserTitle
  const state = { page: 'videos', channel: null, offset: 0, total: 0, sequence: 0, previousRefresh: {}, duration: 0, unknownDurations: 0, importPreview: null, cookieCandidate: null, cookiePreview: null, manualPreview: null, cookieEpoch: 0, cookieMode: false, confirmUnsubscribe: true }
  const size = 30
  let policyReviewEpoch = 0
  const localDate = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
  const today = new Date()
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate()-6)
  $('from').value = localDate(first)
  $('through').value = localDate(today)
  $('from').max = $('through').max = localDate(today)
  const savedTheme = localStorage.getItem('bbyen-theme')
  if (savedTheme === 'dark') document.documentElement.dataset.theme = 'dark'
  $('theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('bbyen-theme', next)
  })
  const element = (tag, className, value) => {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (value !== undefined) el.textContent = value
    return el
  }
  const safeImage = url => {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'https:' && /(^|\.)(ytimg\.com|googleusercontent\.com|gstatic\.com)$/.test(parsed.hostname) ? parsed.href : ''
    } catch { return '' }
  }
  const request = async (url, options) => {
    const response = await fetch(url, options)
    if (!response.ok) {
      const error = new Error('request failed')
      try {
        const data = await response.json()
        error.recoveryRequired = data.recoveryRequired === true
        error.browserClosed = data.browserClosed === true
        if (typeof data.reference === 'string' && /^[a-f0-9-]{36}$/.test(data.reference)) {
          $('error-reference').textContent = `${text.errorReference}: ${data.reference}`
          $('error-reference').hidden = false
        }
      } catch { /* Response was not JSON. */ }
      throw error
    }
    return response.json()
  }
  const post = (url, body) => request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const showNotice = message => { $('notice').textContent = message }
  const updateWatchTime = () => {
    const seconds = Math.round(state.duration / Number($('playback-speed').value))
    const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60)
    $('watch-time').textContent = `${text.watchTime}: ${hours}h ${minutes}m ${seconds % 60}s · ${state.unknownDurations} ${text.unknownDurations}`
  }
  const setLayout = layout => {
    $('results').classList.toggle('video-grid', layout === 'grid')
    $('list-layout').setAttribute('aria-pressed', String(layout === 'list'))
    $('grid-layout').setAttribute('aria-pressed', String(layout === 'grid'))
    localStorage.setItem('bbyen-layout', layout)
  }
  const setPage = page => {
    policyReviewEpoch++
    state.cookieEpoch++
    if (state.cookieCandidate) void post('/api/cookies/cancel', { candidateId: state.cookieCandidate }).catch(() => {})
    if (state.browserActive) void post('/api/cookies/browser/cancel', {}).catch(() => {})
    state.browserActive = false; $('cookie-browser-panel').hidden = true; $('cookie-browser-frame').removeAttribute('src')
    state.cookieCandidate = null; state.cookiePreview = null; state.manualPreview = null
    state.combinedPreview = null; $('combined-review').hidden = true
    state.apiSourcePreview = null; $('api-source-review').hidden = true
    state.apiManualPreview = null; $('api-manual-review').hidden = true
    state.manualApiPreview = null; $('manual-api-review').hidden = true
    state.policyReview = null; $('policy-review').hidden = true
    $('cookie-input').value = ''; $('cookie-file').value = ''
    $('cookie-profiles').hidden = true; $('cookie-review').hidden = true; $('manual-review').hidden = true
    state.page = page; state.offset = 0
    $('videos-nav').classList.toggle('active', page === 'videos')
    $('channels-nav').classList.toggle('active', page === 'channels')
    $('activity-nav').classList.toggle('active', page === 'activity')
    $('settings-nav').classList.toggle('active', page === 'settings')
    $('heading').textContent = text[page]
    $('refresh').hidden = page === 'activity' || page === 'settings'
    $('add').disabled = !state.canAdd; $('add').textContent = text.add
    $('add-panel').hidden = true
    $('email-user').value = ''; $('email-password').value = ''
    $('import-file').value = ''; $('import-review').hidden = true; state.importPreview = null
    showNotice('')
    $('toolbar').hidden = page === 'activity' || page === 'settings'
    $('video-options').hidden = page !== 'videos'
    $('search-channels').hidden = true
    $('results').classList.toggle('video-grid', page === 'videos' && localStorage.getItem('bbyen-layout') === 'grid')
    $('settings-panel').hidden = page !== 'settings'
    $('list-heading').hidden = page === 'settings'
    $('results').hidden = page === 'settings'
    $('paging').hidden = true
    $('dates').hidden = page !== 'videos'
    $('daily-counts').hidden = page !== 'videos'
    $('api-action-status').hidden = true
    $('channel-filter-label').hidden = page !== 'channels'
    $('channel-search-label').hidden = page !== 'channels'
    $('filter-label').hidden = page !== 'videos' || !state.channel
    $('cookie-stale').hidden = true
    $('metadata-stale').hidden = true
    load(); poll()
  }
  const makeLink = (label, href) => {
    const link = element('a', '', label); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; return link
  }
  const channelUrl = id => /^UC[\w-]{22}$/.test(id) ? `https://www.youtube.com/channel/${id}` : null
  const displayDate = value => {
    if (!value || !Number.isFinite(Date.parse(value))) return text.unknownDate
    return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  }
  let accountEpoch = 0
  const renderAccount = connection => {
    const name = connection.mode === 'cookie' ? connection.connection?.name : connection.mode === 'youtube' ? connection.apiProfile?.title : connection.mode === 'whitelist' ? text.accountManual : null
    const label = name || (connection.mode === 'youtube' ? text.accountApi : text.accountLoading)
    $('account-name').textContent = label
    $('account-avatar').textContent = [...label.trim()][0]?.toLocaleUpperCase() || '•'
    $('account-control').setAttribute('aria-label', `${text.accountControl}: ${label}`)
  }
  const refreshAccount = async () => {
    const epoch = ++accountEpoch
    try { const connection = await request('/api/cookies/status'); if (epoch === accountEpoch) renderAccount(connection) } catch { if (epoch === accountEpoch) renderAccount({ mode: 'unavailable' }) }
  }
  const renderConnection = connection => {
    accountEpoch++; renderAccount(connection)
    state.connection = { ...connection, browserAvailable: connection.browserAvailable ?? !!state.connection?.browserAvailable }
    $('cookie-browser-start').hidden = !state.connection.browserAvailable
    const active = connection.mode === 'cookie'
    state.combined = active && connection.apiEnrichment
    state.apiConnection = connection.mode === 'youtube'
    $('cookie-keep-api-label').hidden = !state.apiConnection
    $('connection-status').textContent = active ? `${state.combined ? text.connectionCombined : text.connectionCookie}: ${connection.connection?.name || ''}` : connection.mode === 'youtube' ? text.connectionApi : text.connectionManual
    const warnings = []
    if (connection.connection?.stale) warnings.push(text.connectionStale)
    if (connection.cleanupPending) warnings.push(text.cleanupPending)
    if (connection.oauthCleanupPending) warnings.push(text.oauthCleanupPending)
    if (connection.manualTransitionPending) warnings.push(text.manualTransitionPending)
    if (connection.environmentCookie) warnings.push(text.environmentCookie)
    $('connection-warning').textContent = warnings.join(' ')
    $('cookie-connect').hidden = connection.manualTransitionPending || connection.cleanupPending || (state.apiConnection && connection.oauthCleanupPending)
    $('cookie-combined-reconnect').hidden = !state.combined
    $('manual-switch').hidden = !active
    $('desktop-oauth').hidden = connection.oauthCleanupPending
    $('desktop-oauth-command').textContent = `node oauth-helper.cjs ${window.location.origin}`
    $('identity-check').hidden = !active
    $('identity-result').textContent = ''
    $('combined-switch').hidden = !active
    $('api-source-switch').hidden = !active
    $('api-manual-switch').hidden = !state.apiConnection || connection.manualTransitionPending
    $('manual-api-switch').hidden = connection.mode !== 'whitelist' || connection.manualTransitionPending || connection.oauthCleanupPending
    $('combined-preview').textContent = state.combined ? text.combinedDisable : text.combinedEnable
  }
  const postSourceSwitch = async (url, body) => {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await response.json()
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : text.cookieError)
    return data
  }
  $('manual-api-preview').addEventListener('click', async () => {
    const epoch = state.cookieEpoch
    state.manualApiPreview = null; $('manual-api-review').hidden = true; $('manual-api-preview').disabled = true
    try {
      const result = await postSourceSwitch('/api/source/from-manual/preview', {})
      if (epoch !== state.cookieEpoch) return
      state.manualApiPreview = result.previewId
      const emailChanges = `${text.manualApiEmailChanges} (${result.emailChanges.length})\n${result.emailChanges.map(item => `  ${item.title || item.channelId} · ${item.after ? text.manualApiEmailStart : text.manualApiEmailStop}`).join('\n')}`
      $('manual-api-details').textContent = [text.manualApiHelp, `${text.identityApi}: ${result.profile.title} (${result.profile.channelId})`, describeChannels(text.cookieStart, result.start), describeChannels(text.cookieContinue, result.continuing), describeChannels(text.cookieStop, result.stop), emailChanges].join('\n\n')
      $('manual-api-review').hidden = false
    } catch (error) { if (epoch === state.cookieEpoch) showNotice(error.message) }
    finally { $('manual-api-preview').disabled = false }
  })
  $('manual-api-apply').addEventListener('click', async () => {
    if (!state.manualApiPreview) return
    $('manual-api-apply').disabled = true
    try {
      const result = await postSourceSwitch('/api/source/from-manual/apply', { previewId: state.manualApiPreview })
      state.manualApiPreview = null; $('manual-api-review').hidden = true
      renderConnection({ ...state.connection, mode: result.pending ? 'whitelist' : 'youtube', manualTransitionPending: result.pending })
      showNotice(result.pending ? text.manualTransitionPending : text.apiSourceDone)
    } catch (error) { state.manualApiPreview = null; $('manual-api-review').hidden = true; showNotice(error.message) }
    finally { $('manual-api-apply').disabled = false }
  })
  $('api-manual-preview').addEventListener('click', async () => {
    const epoch = state.cookieEpoch
    state.apiManualPreview = null; $('api-manual-review').hidden = true; $('api-manual-preview').disabled = true
    try {
      const result = await postSourceSwitch('/api/source/manual/preview', {})
      if (epoch !== state.cookieEpoch) return
      state.apiManualPreview = result.previewId
      $('api-manual-details').textContent = `${text.apiManualHelp}\n\n${text.cookieContinue} (${result.continuing.length})\n${result.continuing.map(item => `  ${item.title || item.channelId}${item.manualPolicyExcluded ? ` · ${text.apiManualExcluded}` : ''}`).join('\n')}`
      $('api-manual-review').hidden = false
    } catch (error) { if (epoch === state.cookieEpoch) showNotice(error.message) }
    finally { $('api-manual-preview').disabled = false }
  })
  $('api-manual-apply').addEventListener('click', async () => {
    if (!state.apiManualPreview) return
    $('api-manual-apply').disabled = true
    try {
      const result = await postSourceSwitch('/api/source/manual/apply', { previewId: state.apiManualPreview })
      state.apiManualPreview = null; $('api-manual-review').hidden = true
      renderConnection({ ...state.connection, mode: result.pending ? 'youtube' : 'whitelist', manualTransitionPending: result.pending, oauthCleanupPending: result.cleanupPending })
      showNotice(result.pending ? text.manualTransitionPending : result.cleanupPending ? text.oauthCleanupPending : text.manualDone)
    } catch (error) { state.apiManualPreview = null; $('api-manual-review').hidden = true; showNotice(error.message) }
    finally { $('api-manual-apply').disabled = false }
  })
  $('api-source-preview').addEventListener('click', async () => {
    const epoch = state.cookieEpoch
    state.apiSourcePreview = null; $('api-source-review').hidden = true; $('api-source-preview').disabled = true
    try {
      const result = await postSourceSwitch('/api/source/api/preview', {})
      if (epoch !== state.cookieEpoch) return
      state.apiSourcePreview = result.previewId
      $('api-source-details').textContent = [text.apiSourceHelp, result.legacyCookieFile ? text.manualFileDelete : '', result.environmentCookie ? text.manualExternal : '', describeChannels(text.cookieStart, result.start), describeChannels(text.cookieStop, result.stop), describeChannels(text.cookieContinue, result.continuing)].filter(Boolean).join('\n\n')
      $('api-source-review').hidden = false
    } catch (error) { if (epoch === state.cookieEpoch) showNotice(error.message) }
    finally { $('api-source-preview').disabled = false }
  })
  $('api-source-apply').addEventListener('click', async () => {
    if (!state.apiSourcePreview) return
    $('api-source-apply').disabled = true
    try {
      const result = await postSourceSwitch('/api/source/api/apply', { previewId: state.apiSourcePreview })
      state.apiSourcePreview = null; $('api-source-review').hidden = true
      renderConnection({ ...state.connection, mode: 'youtube', apiEnrichment: false, connection: null, cleanupPending: result.cleanupPending })
      showNotice(result.cleanupPending ? text.cleanupPending : text.apiSourceDone)
    } catch (error) { state.apiSourcePreview = null; $('api-source-review').hidden = true; showNotice(error.message) }
    finally { $('api-source-apply').disabled = false }
  })
  $('combined-preview').addEventListener('click', async () => {
    const epoch = state.cookieEpoch
    state.combinedPreview = null; $('combined-preview').disabled = true; $('combined-review').hidden = true
    try {
      const result = await post('/api/combined/preview', { direction: state.combined ? 'disable' : 'enable' })
      if (epoch !== state.cookieEpoch) return
      state.combinedPreview = result.previewId
      $('combined-details').textContent = `${state.combined ? text.combinedDisableHelp : text.combinedEnableHelp}\n\n${describeChannels(text.cookieContinue, result.continuing)}`
      $('combined-review').hidden = false
    } catch { showNotice(text.combinedError) }
    finally { $('combined-preview').disabled = false }
  })
  $('combined-apply').addEventListener('click', async () => {
    if (!state.combinedPreview) return
    $('combined-apply').disabled = true
    try {
      const result = await post('/api/combined/apply', { previewId: state.combinedPreview })
      state.combinedPreview = null; $('combined-review').hidden = true
      renderConnection({ ...state.connection, apiEnrichment: result.apiEnrichment, oauthCleanupPending: result.cleanupPending })
      showNotice(result.cleanupPending ? text.oauthCleanupPending : text.combinedDone)
    } catch { $('combined-review').hidden = true; state.combinedPreview = null; showNotice(text.combinedError) }
    finally { $('combined-apply').disabled = false }
  })
  $('identity-compare').addEventListener('click', async () => {
    $('identity-compare').disabled = true
    try {
      const result = await post('/api/cookies/compare-identity', {})
      $('identity-result').textContent = `${result.matches ? text.identityMatch : text.identityMismatch} ${text.identityApi}: ${result.api.title} (${result.api.channelId}); ${text.identityCookie}: ${result.cookie.name} (${result.cookie.channelId})`
    } catch { $('identity-result').textContent = text.identityError }
    finally { $('identity-compare').disabled = false }
  })
  const describeChannels = (heading, channels) => `${heading} (${channels.length})\n${channels.map(channel => `  ${channel.title || channel.channelId}${channel.unconfirmed ? ` · ${text.cookieUnconfirmed}` : ''}`).join('\n')}`
  const confirmUnsubscribe = () => {
    if (!state.confirmUnsubscribe) return Promise.resolve({ confirmed: true, skip: false })
    const dialog = $('unsubscribe-dialog'); $('unsubscribe-skip').checked = false
    return new Promise(resolve => {
      dialog.addEventListener('close', () => resolve({ confirmed: dialog.returnValue === 'confirm', skip: $('unsubscribe-skip').checked }), { once: true })
      dialog.returnValue = ''; dialog.showModal()
    })
  }
  const reviewSubscription = async channelId => {
    try {
      const data = await post('/api/channels/subscription/review', { channelId })
      if (data.previousTarget !== null && window.confirm(`${text.subscriptionReviewConfirm}\n\n${text.bellCurrent}: ${data.current ? text.subscriptionOn : text.subscriptionOff}\n${text.bellRequested}: ${data.previousTarget ? text.subscriptionOn : text.subscriptionOff}`)) {
        await post('/api/channels/subscription/acknowledge', { channelId, subscribed: data.current }); showNotice(text.bellReviewed)
      }
      load()
    } catch { showNotice(text.subscriptionError) }
  }
  const renderVideo = (video, channels) => {
    const row = element('article', 'result')
    const videoId = /^[a-zA-Z0-9_-]+$/.test(video.videoId) ? video.videoId : ''
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
    const thumb = videoId ? makeLink('', watchUrl) : element('div')
    thumb.className = 'thumbnail'
    const imageUrl = safeImage(video.thumbnailUrl)
    if (imageUrl) { const img = element('img'); img.src = imageUrl; img.alt = ''; img.loading = 'lazy'; thumb.append(img) }
    if (videoId) thumb.setAttribute('aria-label', text.openVideo)
    const body = element('div')
    const title = element('h3')
    const label = video.title || text.unknownTitle
    title.append(videoId ? makeLink(label, watchUrl) : document.createTextNode(label))
    const channel = channels.get(video.channelId)
    const meta = element('div', 'meta')
    const creatorUrl = channelUrl(video.channelId)
    const creatorName = channel?.channelTitle || text.unknownChannel
    meta.append(creatorUrl ? makeLink(creatorName, creatorUrl) : document.createTextNode(creatorName))
    meta.append(document.createTextNode(` · ${displayDate(video.publishedAt)}`))
    if (video.durationSeconds != null) meta.append(document.createTextNode(` · ${Math.floor(video.durationSeconds / 60)}:${String(video.durationSeconds % 60).padStart(2, '0')}`))
    if (text['type_' + video.contentType]) meta.append(document.createTextNode(` · ${text['type_' + video.contentType]}`))
    body.append(title, meta)
    const outcome = element('div', 'outcome', text[video.emailOutcome] || text.unknown)
    if (video.sentAt) outcome.append(element('div', '', displayDate(video.sentAt)))
    row.append(thumb, body, outcome)
    if (videoId) {
      row.classList.add('clickable')
      row.addEventListener('click', event => {
        if (!event.target.closest('a, button')) window.open(watchUrl, '_blank', 'noopener,noreferrer')
      })
    }
    return row
  }
  const renderChannel = (channel, cookieMode, apiMode, manualMode, apiActions) => {
    const row = element('article', 'channel-row')
    const img = element('img', 'avatar'); img.alt = ''; img.loading = 'lazy'
    const source = safeImage(channel.channelThumbnail); if (source) img.src = source
    img.addEventListener('error', () => { img.hidden = true })
    const info = element('div'); const name = element('button', 'channel-name', channel.channelTitle || channel.channelId)
    name.type = 'button'; name.addEventListener('click', () => {
      state.channel = channel; $('search').value = ''; setPage('videos')
    })
    info.append(name)
    info.append(element('div', 'channel-detail', channel.latestPublishedAt ? `${text.latestUpload}: ${displayDate(channel.latestPublishedAt)}` : text.noRetainedUploads))
    if (channel.apiSubscribedAt) info.append(element('div', 'channel-detail', `${text.subscribedAt}: ${displayDate(channel.apiSubscribedAt)}`))
    if (channel.deleted) info.append(element('div', 'channel-detail', channel.deletedReason === 'terminated' ? text.terminatedChannel : text.deleted))
    if (cookieMode && channel.cookieSubscribed && channel.deletedReason !== 'terminated' && text['bell_' + channel.bellState]) info.append(element('div', 'channel-detail', text['bell_' + channel.bellState]))
    row.append(img, info)
    if (cookieMode && channel.undoIncomplete) {
      info.append(element('div', 'channel-detail', text.undoIncomplete))
      if (text['bell_' + channel.undoPriorBell]) info.append(element('div', 'channel-detail', `${text.undoPreviousBell}: ${text['bell_' + channel.undoPriorBell]}`))
      const acknowledge = element('button', 'outline', text.undoAcknowledge)
      acknowledge.type = 'button'; acknowledge.addEventListener('click', async () => {
        if (!window.confirm(text.undoAcknowledgeConfirm)) return
        acknowledge.disabled = true
        try { await post('/api/channels/subscription/undo/acknowledge', { channelId: channel.channelId }); showNotice(text.undoAcknowledged); load() }
        catch { showNotice(text.undoReviewError); load() }
        finally { acknowledge.disabled = false }
      }); row.append(acknowledge)
    }
    if (cookieMode && channel.undoAvailable && !channel.undoIncomplete && !channel.cookieSubscribed && !channel.subscriptionUncertain) {
      const undo = element('button', 'outline', text.undoUnsubscribe)
      undo.type = 'button'; undo.addEventListener('click', async () => {
        undo.disabled = true
        try {
          const result = await post('/api/channels/subscription/undo', { channelId: channel.channelId })
          const complete = result.subscription === 'confirmed' && ['confirmed', 'unchanged'].includes(result.bell)
          showNotice(complete ? text.undoComplete : result.subscription === 'uncertain' ? text.subscriptionUncertain : text.undoPartial); load()
        } catch { showNotice(text.undoError); load() }
        finally { undo.disabled = false }
      }); row.append(undo)
    }
    if ((cookieMode && channel.subscriptionUncertain) || (apiMode && channel.apiUncertain)) {
      const review = element('button', 'outline', text.subscriptionReview)
      review.type = 'button'; review.addEventListener('click', () => reviewSubscription(channel.channelId)); row.append(review)
    } else if (cookieMode && channel.bellUncertain) {
      const review = element('button', 'outline', text.bellReview)
      review.type = 'button'; review.addEventListener('click', async () => {
        review.disabled = true
        try {
          const data = await post('/api/channels/bell/review', { channelId: channel.channelId })
          if (data.previousTarget && window.confirm(`${text.bellReviewConfirm}\n\n${text.bellCurrent}: ${text['bell_' + data.current]}\n${text.bellRequested}: ${text['bell_' + data.previousTarget]}`)) {
            await post('/api/channels/bell/acknowledge', { channelId: channel.channelId, preference: data.current }); showNotice(text.bellReviewed)
          }
          load()
        } catch { showNotice(text.bellError) } finally { review.disabled = false }
      }); row.append(review)
    }
    if (cookieMode && channel.cookieSubscribed && !channel.undoIncomplete && !channel.subscriptionUncertain && !channel.bellUncertain && ['all', 'personalized', 'none'].includes(channel.bellState)) {
      const label = element('label', 'channel-bell')
      label.append(element('span', '', text.bellSelect))
      const select = element('select')
      for (const choice of ['all', 'personalized', 'none']) {
        const option = element('option', '', text['bell_' + choice]); option.value = choice
        select.append(option)
      }
      select.value = channel.bellState; label.append(select); row.append(label)
      const apply = element('button', 'outline', text.bellApply)
      apply.type = 'button'; apply.addEventListener('click', async () => {
        apply.disabled = true; select.disabled = true
        try {
          const result = await post('/api/channels/bell', { channelId: channel.channelId, preference: select.value })
          showNotice(result.outcome === 'uncertain' ? text.bellUncertain : text.bellSaved); load()
        } catch { showNotice(text.bellError); load() }
        finally { apply.disabled = false; select.disabled = false }
      }); row.append(apply)
    }
    if ((cookieMode && channel.cookieSubscribed && !channel.undoIncomplete && !channel.subscriptionUncertain && !channel.bellUncertain) || (apiMode && apiActions.canManage && channel.apiSubscribed && !channel.apiUncertain)) {
      const remove = element('button', 'quiet', text.unsubscribe)
      remove.type = 'button'; remove.addEventListener('click', async () => {
        remove.disabled = true
        try {
          const decision = await confirmUnsubscribe()
          if (!decision.confirmed) return
          if (decision.skip) {
            try { await post('/api/unsubscribe-confirmation', { confirmUnsubscribe: false }); state.confirmUnsubscribe = false }
            catch { showNotice(text.confirmationSaveError); return }
          }
          const result = await post('/api/channels/subscription', { channelId: channel.channelId, subscribed: false })
          showNotice(result.outcome === 'uncertain' ? text.subscriptionUncertain : text.unsubscribed); load()
        } catch { showNotice(text.subscriptionError); load() } finally { remove.disabled = false }
      }); row.append(remove)
    }
    if (apiMode && apiActions.canManage && channel.apiUndoAvailable && !channel.apiSubscribed && !channel.apiUncertain) {
      const undo = element('button', 'outline', text.undoUnsubscribe)
      undo.type = 'button'; undo.addEventListener('click', async () => {
        undo.disabled = true
        try {
          const result = await post('/api/channels/subscription/undo', { channelId: channel.channelId })
          showNotice(result.subscription === 'uncertain' ? text.subscriptionUncertain : text.apiUndoComplete); load()
        } catch { showNotice(text.undoError); load() } finally { undo.disabled = false }
      }); row.append(undo)
    }
    if (typeof channel.notify === 'boolean' && (!channel.deleted || (cookieMode && channel.cookieSubscribed))) {
      const mute = element('button', 'outline channel-mute', channel.notify ? text.mute : text.unmute)
      mute.type = 'button'; mute.addEventListener('click', async () => {
        mute.disabled = true
        try { await post('/api/channels/notify', { channelId: channel.channelId, notify: !channel.notify }); showNotice(text.saved); load() }
        catch { showNotice(text.settingError) } finally { mute.disabled = false }
      }); row.append(mute)
    }
    if ((manualMode && typeof channel.notify === 'boolean' && !channel.deleted) || (apiMode && channel.manualTracked)) {
      const remove = element('button', 'quiet', apiMode ? text.removeManualTracking : text.remove)
      remove.type = 'button'; remove.addEventListener('click', async () => {
        if (!window.confirm(apiMode ? text.removeApiConfirm : text.removeConfirm)) return
        remove.disabled = true
        try { await post('/api/channels/remove', { channelId: channel.channelId }); showNotice(text.removed); load() }
        catch { showNotice(text.removeError) } finally { remove.disabled = false }
      }); row.append(remove)
    }
    if (apiMode) {
      const status = channel.emailStatus === 'excluded' ? (channel.blocklisted ? text.apiExcludedBlock : text.apiExcludedAllow) : channel.emailStatus === 'muted' ? text.apiMuted : text.apiEligible
      info.append(element('div', 'channel-detail', status))
      for (const list of ['allowlist', 'blocklist']) {
        const present = list === 'allowlist' ? channel.allowlisted : channel.blocklisted
        const label = list === 'allowlist' ? (present ? text.removeAllow : text.addAllow) : (present ? text.removeBlock : text.addBlock)
        const toggle = element('button', 'outline', label)
        toggle.type = 'button'; toggle.addEventListener('click', async () => {
          toggle.disabled = true
          try { await post('/api/channels/email-list', { channelId: channel.channelId, list, included: !present }); showNotice(text.saved); load() }
          catch { showNotice(text.settingError); load() }
          finally { toggle.disabled = false }
        }); row.append(toggle)
      }
    }
    const creatorUrl = channelUrl(channel.channelId)
    if (creatorUrl) {
      const link = makeLink(text.openChannel, creatorUrl)
      link.className = 'channel-link'; row.append(link)
    }
    return row
  }
  const load = async () => {
    const sequence = ++state.sequence
    $('results').replaceChildren(element('p', 'empty', text.loading))
    if (state.page === 'videos') {
      $('search-channels').hidden = true
      $('daily-count-list').replaceChildren(element('li', '', text.loading))
    }
    try {
      if (state.page === 'settings') {
        const [data, history, schedule, general, connection, build] = await Promise.all([request('/api/email/settings'), request('/api/email/tests'), request('/api/schedule'), request('/api/settings'), request('/api/cookies/status'), request('/api/health')])
        if (sequence !== state.sequence) return
        $('build-identity').textContent = `${text.version}: ${build.version} · ${text.buildRevision}: ${build.revision || text.unknownBuild}${build.dirty ? ` (${text.dirtyBuild})` : ''}`
        renderConnection(connection)
        state.canAdd = !connection.manualTransitionPending && (connection.mode === 'whitelist' || connection.mode === 'cookie' || (connection.mode === 'youtube' && !!general.settings.emailSelectionPolicy))
        $('add').disabled = !state.canAdd
        const email = data.settings
        $('smtp-host').value = email.host; $('smtp-port').value = email.port
        $('smtp-secure').checked = email.secure
        $('smtp-sender').value = email.sendingContact
        $('smtp-destination').value = email.destination
        $('schedule-channels').value = schedule.intervals.subscriptions
        $('schedule-videos').value = schedule.intervals.videos
        $('default-backlog').value = general.settings.initialBacklog.mode
        $('default-count-label').hidden = general.settings.initialBacklog.mode !== 'newest'
        $('default-count').disabled = general.settings.initialBacklog.mode !== 'newest'
        $('default-count').value = general.settings.initialBacklog.count || 5
        $('api-policy-label').hidden = connection.mode !== 'youtube'
        $('api-policy').value = general.settings.emailSelectionPolicy || ''
        state.apiPolicy = general.settings.emailSelectionPolicy || ''
        $('api-policy').options[0].disabled = !!state.apiPolicy
        $('video-view-days').value = general.settings.videoViewDays
        $('retention-days').value = general.settings.videoRetentionDays ?? ''
        $('activity-retention-days').value = general.settings.activityRetentionDays ?? ''
        $('failure-email').checked = general.settings.emailOnError
        $('failure-reminder').checked = general.settings.notifyFailureReminders
        $('recovery-email').checked = general.settings.notifyRecoveries
        $('title-email').checked = general.settings.notifyTitleChanges
        $('channel-email').checked = general.settings.notifyChannelAdded
        $('confirm-unsubscribe-setting').checked = general.settings.confirmUnsubscribe
        state.confirmUnsubscribe = general.settings.confirmUnsubscribe
        $('email-user').disabled = data.userFromEnvironment
        $('email-password').disabled = data.passFromEnvironment
        $('user-source').textContent = data.userFromEnvironment ? text.environmentOwned : ''
        $('password-source').textContent = data.passFromEnvironment ? text.environmentOwned : ''
        $('save-credentials').disabled = data.userFromEnvironment && data.passFromEnvironment
        const latest = history.tests[0]
        $('test-email-result').textContent = latest ? `${text.testLast}: ${displayDate(latest.startedAt)} · ${latest.outcome === 'sent' ? text.testSent : text.testUncertain}` : ''
        return
      }
      if (state.page === 'activity') {
        const data = await request(`/api/activity?limit=${size}&offset=${state.offset}`)
        if (sequence !== state.sequence) return
        if (state.offset > 0 && state.offset >= data.total) {
          state.offset = Math.max(0, Math.ceil(data.total / size) - 1) * size
          return load()
        }
        const items = data.items
        $('list-label').textContent = `${data.total} ${text.recentActivity}`
        $('paging').hidden = data.total <= size
        $('previous').disabled = state.offset === 0
        $('next').disabled = state.offset + size >= data.total
        $('page-label').textContent = `${state.offset + 1}\u2013${Math.min(state.offset + size, data.total)} / ${data.total}`
        $('results').replaceChildren(...(items.length ? items.map(item => {
          if (item.kind === 'refresh') {
            const run = item.value, row = element('article', 'incident-row')
            const status = run.status === 'completed' ? run.resultStatus : run.status
            const label = text['activityRefresh_' + status] || text.refreshUnavailable
            const detail = run.kind === 'videos' ? text.scheduleVideos : text.scheduleChannels
            row.append(element('h3', '', label), element('p', 'meta', `${detail} · ${displayDate(run.finishedAt || run.startedAt)}`))
            if (Number.isSafeInteger(run.succeeded) && Number.isSafeInteger(run.failed)) row.append(element('p', 'meta', `${run.succeeded} ${text.refreshSucceededCount} · ${run.failed} ${text.refreshFailedCount}`))
            return row
          }
          if (item.kind === 'added') {
            const change = item.value, row = element('article', 'incident-row')
            row.append(element('h3', '', text.channelAddedActivity), element('p', 'meta', `${change.title} · ${displayDate(change.observedAt)} · ${text['titleEmail_' + change.emailState] || ''}`))
            return row
          }
          if (item.kind === 'videoEmail') {
            const sent = item.value, row = element('article', 'incident-row')
            row.append(element('h3', '', text.videoEmailActivity), element('p', 'meta', `${sent.title || sent.videoId} · ${sent.channelTitle || sent.channelId} · ${displayDate(sent.sentAt)}`))
            return row
          }
          if (item.kind === 'import' || item.kind === 'removal') {
            const change = item.value, row = element('article', 'incident-row')
            row.append(element('h3', '', item.kind === 'import' ? text.importActivity : text.removalActivity), element('p', 'meta', `${change.channelTitle ? `${change.channelTitle} · ` : ''}${displayDate(change.observedAt)}`))
            return row
          }
          if (item.kind === 'title') {
            const change = item.value, row = element('article', 'incident-row')
            row.append(element('h3', '', text.titleActivity), element('p', 'meta', `${change.previousTitle} → ${change.currentTitle} · ${displayDate(change.observedAt)}${text['titleEmail_' + change.emailState] ? ` · ${text['titleEmail_' + change.emailState]}` : ''}`))
            return row
          }
          if (item.kind === 'apiSubscription' || item.kind === 'cookieSubscription' || item.kind === 'cookieBell') {
            const change = item.value, row = element('article', 'incident-row')
            const bell = item.kind === 'cookieBell'
            const target = bell ? (text['bell_' + change.target] || text.bell_unknown) : (change.target ? text.subscriptionOn : text.subscriptionOff)
            const label = bell ? text.cookieBellActivity : item.kind === 'cookieSubscription' ? text.cookieSubscriptionActivity : text.apiActivity
            row.append(element('h3', '', label), element('p', 'meta', `${change.channelTitle || change.channelId} · ${target} · ${text['apiAction_' + change.state] || ''} · ${displayDate(change.observedAt)}`))
            return row
          }
          if (item.kind === 'bell') {
            const change = item.value, row = element('article', 'incident-row')
            const title = element('h3', '', change.previousState === null ? text.bellObserved : text.bellActivity)
            const stateName = value => text['bell_' + value] || text.bell_unknown
            const detail = change.previousState === null ? stateName(change.currentState) : `${stateName(change.previousState)} → ${stateName(change.currentState)}`
            row.append(title, element('p', 'meta', `${change.channelTitle || change.channelId} · ${detail} · ${displayDate(change.observedAt)}`))
            return row
          }
          const incident = item.value
          const row = element('article', 'incident-row')
          const title = element('h3', '', text['incident_' + incident.category] || text.incident_other)
          const description = element('p', 'meta', `${text['source_' + incident.source] || text.source_service} · ${displayDate(incident.lastObservedAt)}`)
          const status = element('span', 'incident-state', incident.resolvedAt ? text.resolvedIncident : text.activeIncident)
          row.append(title, description, status)
          if (!incident.resolvedAt) {
            const guidance = incident.source === 'smtp' ? text.help_smtp : incident.source === 'cookie' ? text.help_cookie : text['help_' + incident.category] || text.help_other
            row.append(element('p', 'incident-help', guidance))
          }
          if (incident.emailState === 'failed' || incident.emailState === 'exhausted') row.append(element('p', 'incident-help', incident.emailState === 'failed' ? text.alertEmailRetrying : text.alertEmailExhausted))
          if (incident.reminderState === 'failed' || incident.reminderState === 'exhausted') row.append(element('p', 'incident-help', text.reminderFailed))
          if (incident.recoveryState === 'failed' || incident.recoveryState === 'exhausted') row.append(element('p', 'incident-help', text.recoveryFailed))
          return row
        }) : [element('p', 'empty', text.emptyActivity)]))
        return
      }
      const [all, apiActions] = await Promise.all([request('/api/channels'), state.page === 'channels' ? request('/api/youtube-actions') : Promise.resolve({ available: false, canManage: false, channels: [] })])
      if (sequence !== state.sequence) return
      state.cookieMode = all.cookieMode
      state.apiMode = all.apiMode
      state.canAdd = !!(all.manualMode || all.cookieMode || all.apiMode)
      state.combined = !!all.apiEnrichment
      state.confirmUnsubscribe = all.confirmUnsubscribe
      $('cookie-stale').hidden = !all.cookieMode || !all.cookieStale
      $('add').disabled = !state.canAdd
      $('add').textContent = all.manualMode || all.cookieMode || all.apiMode ? text.add : text.addManualOnly
      $('cookie-add-help').hidden = !all.cookieMode
      $('cookie-add-bell-label').hidden = !all.cookieMode
      $('api-add-help').hidden = !all.apiMode
      $('backlog-label').hidden = $('backlog').hidden = false
      $('backlog-count-label').hidden = $('backlog').value !== 'newest'
      if (state.page === 'channels') {
        const apiStates = new Map(apiActions.channels.map(item => [item.channelId, item]))
        for (const channel of all.channels) {
          const item = apiStates.get(channel.channelId)
          channel.apiSubscribed = !!item?.apiSubscribed
          channel.apiUncertain = !!item?.uncertain
          channel.apiUndoAvailable = !!item?.undoAvailable
        }
        $('api-action-status').hidden = !all.apiMode || (apiActions.available && apiActions.canManage)
        $('api-action-status').textContent = apiActions.available ? text.apiReadOnly : text.apiActionsUnavailable
        const term = $('channel-search').value.toLocaleLowerCase()
        const filter = $('channel-filter').value
        const found = all.channels.filter(c => {
          const matches = (c.channelTitle || c.channelId).toLocaleLowerCase().includes(term)
          if (!matches) return false
          if (filter === 'tracked') return !c.deleted
          if (filter === 'muted') return c.muted
          if (filter === 'notTracked') return c.deleted && c.deletedReason !== 'terminated'
          if (filter === 'terminated') return c.deletedReason === 'terminated'
          return true
        })
        if (sequence !== state.sequence) return
        $('list-label').textContent = `${found.length} ${text.channels}`
        $('results').replaceChildren(...(found.length ? found.map(channel => renderChannel(channel, all.cookieMode, all.apiMode, all.manualMode, apiActions)) : [element('p', 'empty', term || filter !== 'all' ? text.noMatchingChannels : text.emptyChannels)]))
        $('paging').hidden = true; return
      }
      const searchTerm = $('search').value.trim().toLocaleLowerCase()
      const matchingChannels = !state.channel && searchTerm
        ? all.channels.filter(channel => !channel.deleted && (channel.channelTitle || channel.channelId).toLocaleLowerCase().includes(searchTerm)) : []
      $('search-channels').hidden = !matchingChannels.length
      $('search-channel-list').replaceChildren(...matchingChannels.slice(0, 8).map(channel => {
        const button = element('button', 'outline', channel.channelTitle || channel.channelId)
        button.type = 'button'; button.addEventListener('click', () => {
          state.channel = channel; $('search').value = ''; setPage('videos')
        })
        return button
      }))
      if (matchingChannels.length > 8) $('search-channel-list').append(element('p', 'meta', text.moreMatchingChannels))
      const from = $('from').value, through = $('through').value
      if (!from || !through || from > through || through > localDate(new Date())) {
        if (sequence === state.sequence) { $('daily-count-list').replaceChildren(); $('results').replaceChildren(element('p', 'empty', text.invalidDates)); $('paging').hidden = true }
        return
      }
      const start = new Date(`${from}T00:00:00`)
      const end = new Date(`${through}T00:00:00`); end.setDate(end.getDate()+1)
      const params = new URLSearchParams({ from: start.toISOString(), until: end.toISOString(), limit: String(size), offset: String(state.offset) })
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (timeZone) params.set('timeZone', timeZone)
      if (state.channel) params.set('channelId', state.channel.channelId)
      if ($('search').value.trim()) params.set('search', $('search').value.trim())
      if ($('content-type').value) params.set('contentType', $('content-type').value)
      const data = await request(`/api/videos?${params}`)
      if (sequence !== state.sequence) return
      const channels = new Map(all.channels.map(c => [c.channelId, c]))
      state.total = data.total
      state.duration = data.durationSeconds; state.unknownDurations = data.unknownDurationCount; updateWatchTime()
      $('list-label').textContent = `${data.total} ${text.videos}`
      const counts = Object.entries(data.dailyCounts || {}).sort(([a], [b]) => b.localeCompare(a))
      $('daily-count-list').replaceChildren(...(counts.length ? counts.map(([day, count]) => element('li', '', `${day}: ${count}`)) : [element('li', '', timeZone ? text.dailyCountsEmpty : text.dailyCountsUnavailable)]))
      $('results').replaceChildren(...(data.videos.length ? data.videos.map(v => renderVideo(v, channels)) : [element('p', 'empty', text.emptyVideos)]))
      $('paging').hidden = data.total <= size
      $('previous').disabled = state.offset === 0
      $('next').disabled = state.offset + size >= data.total
      $('page-label').textContent = `${state.offset + 1}–${Math.min(state.offset + size, data.total)} / ${data.total}`
      const filter = $('filter-label'); filter.hidden = !state.channel; filter.replaceChildren()
      if (state.channel) {
        filter.append(document.createTextNode(state.channel.channelTitle || state.channel.channelId))
        const clear = element('button', 'quiet', text.showAll); clear.type = 'button'
        clear.addEventListener('click', () => { state.channel = null; state.offset = 0; load() }); filter.append(clear)
      }
    } catch { if (sequence === state.sequence) { if (state.page === 'videos') $('daily-count-list').replaceChildren(element('li', '', text.loadError)); if (state.page === 'settings') showNotice(text.loadError); else $('results').replaceChildren(element('p', 'empty', text.loadError)) } }
  }
  $('videos-nav').addEventListener('click', () => setPage('videos'))
  $('channels-nav').addEventListener('click', () => setPage('channels'))
  $('activity-nav').addEventListener('click', () => setPage('activity'))
  $('alert-delivery-warning').addEventListener('click', () => setPage('activity'))
  $('settings-nav').addEventListener('click', () => setPage('settings'))
  $('top-settings').addEventListener('click', () => setPage('settings'))
  $('account-control').addEventListener('click', () => setPage('settings'))
  $('list-layout').addEventListener('click', () => setLayout('list'))
  $('grid-layout').addEventListener('click', () => setLayout('grid'))
  $('playback-speed').addEventListener('change', updateWatchTime)
  $('content-type').addEventListener('change', () => { state.offset = 0; load() })
  $('channel-filter').addEventListener('change', () => load())
  $('search').addEventListener('input', () => {
    state.offset = 0
    if (state.page !== 'videos' || state.channel) { state.channel = null; setPage('videos') } else load()
  })
  $('channel-search').addEventListener('input', () => load())
  for (const id of ['from','through']) $(id).addEventListener('input', () => { state.offset = 0; load() })
  $('previous').addEventListener('click', () => { state.offset = Math.max(0, state.offset-size); load() })
  $('next').addEventListener('click', () => { state.offset += size; load() })
  let resolveEpoch = 0
  $('add').addEventListener('click', () => { resolveEpoch++; if (state.page === 'settings' || state.page === 'activity') setPage('channels'); $('add-panel').hidden = !$('add-panel').hidden; $('preview').hidden = true; if (!$('add-panel').hidden) $('channel-input').focus() })
  $('resolve-form').addEventListener('submit', async event => {
    event.preventDefault(); const epoch = ++resolveEpoch; $('preview').hidden = true; showNotice(text.loading)
    try { const result = await post('/api/channels/resolve', { input: $('channel-input').value }); if (epoch !== resolveEpoch) return; $('resolved-id').textContent = result.channelId; $('resolved-details').textContent = `${result.title || text.channelNameUnavailable} · ${result.tracked ? text.previewTracked : text.previewNotTracked} · ${result.emailEnabled ? text.previewEmailOn : text.previewEmailOff}`; $('preview').hidden = false; showNotice('') }
    catch { if (epoch === resolveEpoch) showNotice(text.resolveError) }
  })
  $('channel-input').addEventListener('input', () => { resolveEpoch++; $('preview').hidden = true; showNotice('') })
  $('email-settings-form').addEventListener('submit', async event => {
    event.preventDefault()
    const settings = { host: $('smtp-host').value, port: Number($('smtp-port').value), secure: $('smtp-secure').checked, sendingContact: $('smtp-sender').value, destination: $('smtp-destination').value }
    try { await post('/api/email/settings', { settings }); showNotice(text.emailSaved) }
    catch { showNotice(text.emailSaveError) }
  })
  $('credentials-form').addEventListener('submit', async event => {
    event.preventDefault()
    const credentials = {}
    if (!$('email-user').disabled && $('email-user').value) credentials.user = $('email-user').value
    if (!$('email-password').disabled && $('email-password').value) credentials.pass = $('email-password').value
    try { await post('/api/email/credentials', { credentials }); $('email-user').value = ''; $('email-password').value = ''; showNotice(text.credentialsSaved) }
    catch { showNotice(text.credentialsError) }
  })
  $('schedule-form').addEventListener('submit', async event => {
    event.preventDefault()
    const intervals = { subscriptions: $('schedule-channels').value, videos: $('schedule-videos').value }
    try { const saved = await post('/api/schedule', { intervals }); $('schedule-channels').value = saved.intervals.subscriptions; $('schedule-videos').value = saved.intervals.videos; showNotice(text.scheduleSaved) }
    catch { showNotice(text.scheduleError) }
  })
  $('default-backlog').addEventListener('change', () => { $('default-count-label').hidden = $('default-backlog').value !== 'newest'; $('default-count').disabled = $('default-count-label').hidden })
  $('general-form').addEventListener('input', () => { policyReviewEpoch++; state.policyReview = null; $('policy-review').hidden = true })
  $('policy-cancel').addEventListener('click', () => { policyReviewEpoch++; state.policyReview = null; $('policy-review').hidden = true })
  const saveGeneral = async (settings, previewId) => {
    await post('/api/settings', { settings, ...(previewId ? { previewId } : {}) })
    state.confirmUnsubscribe = settings.confirmUnsubscribe
    if (settings.emailSelectionPolicy) { state.apiPolicy = settings.emailSelectionPolicy; $('api-policy').options[0].disabled = true }
    state.policyReview = null; $('policy-review').hidden = true; showNotice(text.generalSaved)
  }
  $('general-form').addEventListener('submit', async event => {
    event.preventDefault()
    const epoch = ++policyReviewEpoch
    const mode = $('default-backlog').value
    const count = Number($('default-count').value)
    if (mode === 'newest' && (!Number.isSafeInteger(count) || count < 1)) { showNotice(text.invalidCount); return }
    const initialBacklog = mode === 'newest' ? { mode, count } : { mode }
    const videoRetentionDays = $('retention-days').value ? Number($('retention-days').value) : null
    const activityRetentionDays = $('activity-retention-days').value === '' ? null : Number($('activity-retention-days').value)
    const settings = { initialBacklog, videoRetentionDays, videoViewDays: Number($('video-view-days').value), activityRetentionDays, emailOnError: $('failure-email').checked, notifyFailureReminders: $('failure-reminder').checked, notifyRecoveries: $('recovery-email').checked, confirmUnsubscribe: $('confirm-unsubscribe-setting').checked, notifyTitleChanges: $('title-email').checked, notifyChannelAdded: $('channel-email').checked }
    if (!$('api-policy-label').hidden && $('api-policy').value) settings.emailSelectionPolicy = $('api-policy').value
    try {
      if (settings.emailSelectionPolicy && settings.emailSelectionPolicy !== state.apiPolicy) {
        const preview = await post('/api/email/policy/preview', { policy: settings.emailSelectionPolicy })
        if (epoch !== policyReviewEpoch) return
        state.policyReview = { settings, previewId: preview.previewId }
        $('policy-review-details').textContent = preview.changes.length ? preview.changes.map(item => `${item.title || item.channelId} · ${text['policy_' + item.before]} → ${text['policy_' + item.after]}`).join('\n') : text.policyNoChanges
        $('policy-review').hidden = false
      } else await saveGeneral(settings)
    }
    catch { showNotice(text.generalError) }
  })
  $('policy-confirm').addEventListener('click', async () => {
    const review = state.policyReview
    if (!review) return
    $('policy-confirm').disabled = true
    try { await saveGeneral(review.settings, review.previewId) }
    catch { state.policyReview = null; $('policy-review').hidden = true; showNotice(text.policyReviewError) }
    finally { $('policy-confirm').disabled = false }
  })
  $('test-email').addEventListener('click', async () => {
    $('test-email').disabled = true; $('test-email-result').textContent = text.testSending
    try { const result = await post('/api/email/test', {}); $('test-email-result').textContent = result.outcome === 'sent' ? text.testSent : text.testUncertain }
    catch { $('test-email-result').textContent = text.testUncertain }
    finally { $('test-email').disabled = false }
  })
  const safeImport = source => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('invalid')
    const result = {}
    if ('formatVersion' in source) result.formatVersion = typeof source.formatVersion === 'number' ? source.formatVersion : 0
    const id = value => typeof value === 'string' && /^UC[\w-]{22}$/.test(value) ? value : null
    for (const key of ['whitelistedChannelIds', 'blacklistedChannelIds', 'manualChannelIds', 'savedChannelSettings']) {
      if (!(key in source)) continue
      const list = source[key]
      if (list === null) { result[key] = null; continue }
      if (!Array.isArray(list)) { result[key] = 0; continue }
      result[key] = list.map(item => {
        if (typeof item === 'string') return id(item)
        if (!item || typeof item !== 'object' || Array.isArray(item)) return null
        const entry = { id: id(item.id) }
        for (const flag of ['notify', 'notifyOnFirstScan']) {
          if (flag in item) entry[flag] = typeof item[flag] === 'boolean' ? item[flag] : null
        }
        if ('initialBacklog' in item) {
          const policy = item.initialBacklog
          if (!policy || typeof policy !== 'object' || Array.isArray(policy) || Object.keys(policy).some(k => k !== 'mode' && k !== 'count')) entry.initialBacklog = null
          else entry.initialBacklog = { mode: ['all', 'none', 'newest'].includes(policy.mode) ? policy.mode : null, ...('count' in policy ? { count: typeof policy.count === 'number' ? policy.count : null } : {}) }
        }
        return entry
      })
    }
    return result
  }
  const importValue = value => value === null ? text.valueDefault : typeof value === 'boolean' ? (value ? text.valueOn : text.valueOff) : JSON.stringify(value)
  $('import-file').addEventListener('change', () => { $('import-review').hidden = true; state.importPreview = null })
  $('import-preview').addEventListener('click', async () => {
    const file = $('import-file').files[0]
    if (!file || file.size > 2 * 1024 * 1024) { showNotice(text.importChooseFile); return }
    $('import-preview').disabled = true; $('import-review').hidden = true; state.importPreview = null
    try {
      const importData = safeImport(JSON.parse(await file.text()))
      const preview = await post('/api/subscriptions/import/preview', { importData })
      state.importPreview = preview
      $('import-summary').textContent = `${preview.added} ${text.importAdded} · ${preview.existing} ${text.importExisting} · ${preview.conflicts.length} ${text.importConflicts} · ${preview.problems.length} ${text.importInvalid}`
      const details = []
      if (preview.createdLists.length) details.push(`${text.importCreates} ${preview.createdLists.map(key => text['list_' + key] || key).join(', ')}`)
      for (const entry of preview.additions) details.push(`${text.importAddition}: ${text['list_' + entry.list] || entry.list} · ${entry.channelId}`)
      const conflictKeys = new Set(preview.conflicts.map(c => `${c.list}|${c.channelId}|${c.field}`))
      for (const change of preview.changes) {
        const isConflict = conflictKeys.has(`${change.list}|${change.channelId}|${change.field}`)
        details.push(`${isConflict ? text.importConflict : text.importChange}: ${text['list_' + change.list] || change.list} · ${change.channelId} · ${text['field_' + change.field] || change.field}: ${importValue(change.existing)} → ${importValue(change.incoming)}`)
      }
      for (const problem of preview.problems) details.push(`${text.importProblem}: ${text['list_' + problem.list] || problem.list} #${problem.index + 1}`)
      $('import-details').textContent = details.join('\n')
      $('partial-label').hidden = !preview.problems.length; $('accept-partial').checked = false
      $('import-review').hidden = false; showNotice('')
    } catch { showNotice(text.importSummaryError) } finally { $('import-preview').disabled = false }
  })
  $('import-apply').addEventListener('click', async () => {
    const preview = state.importPreview
    if (!preview) return
    if (preview.problems.length && !$('accept-partial').checked) { showNotice(text.importNeedsConsent); return }
    $('import-apply').disabled = true
    try {
      await post('/api/subscriptions/import/apply', { previewId: preview.id, conflictChoice: $('import-choice').value, acceptPartial: $('accept-partial').checked })
      $('import-review').hidden = true; $('import-file').value = ''; state.importPreview = null; showNotice(text.importSuccess)
    } catch (error) { $('import-review').hidden = true; state.importPreview = null; showNotice(error.recoveryRequired ? text.importRecovery : text.importApplyError) }
    finally { $('import-apply').disabled = false }
  })
  const showCookieCandidate = (result, epoch) => {
    if (epoch !== state.cookieEpoch || state.page !== 'settings') {
      void post('/api/cookies/cancel', { candidateId: result.candidateId }).catch(() => {}); return
    }
    state.cookieCandidate = result.candidateId
    $('cookie-profile').replaceChildren()
    for (const profile of result.profiles) {
      const option = element('option', '', `${profile.name}${profile.handle ? ` · ${profile.handle}` : ''}`)
      option.value = profile.profileId; option.disabled = !profile.selectable; option.selected = profile.selected && profile.selectable
      $('cookie-profile').append(option)
    }
    $('cookie-profiles').hidden = false; showNotice('')
  }
  $('cookie-browser-start').addEventListener('click', async () => {
    const button = $('cookie-browser-start'), epoch = ++state.cookieEpoch
    button.disabled = true
    try {
      await post('/api/cookies/browser/start', {})
      if (epoch !== state.cookieEpoch || state.page !== 'settings') { await post('/api/cookies/browser/cancel', {}); return }
      state.browserActive = true; $('cookie-browser-panel').hidden = false; button.hidden = true
      $('cookie-browser-frame').src = '/cookie-browser/vnc.html?autoconnect=true&resize=scale&path=cookie-browser%2Fwebsockify'
      showNotice('')
    } catch { showNotice(text.cookieBrowserError) } finally { button.disabled = false }
  })
  $('cookie-browser-cancel').addEventListener('click', async () => {
    try { await post('/api/cookies/browser/cancel', {}) } catch { showNotice(text.cookieBrowserError) }
    state.browserActive = false; $('cookie-browser-panel').hidden = true; $('cookie-browser-frame').removeAttribute('src')
    $('cookie-browser-start').hidden = !state.connection?.browserAvailable
  })
  $('cookie-browser-finish').addEventListener('click', async () => {
    const button = $('cookie-browser-finish'), epoch = ++state.cookieEpoch
    button.disabled = true
    if (state.cookieCandidate) void post('/api/cookies/cancel', { candidateId: state.cookieCandidate }).catch(() => {})
    state.cookieCandidate = null; state.cookiePreview = null; $('cookie-profiles').hidden = true; $('cookie-review').hidden = true
    try {
      const result = await post('/api/cookies/browser/finish', {})
      state.browserActive = false; $('cookie-browser-panel').hidden = true; $('cookie-browser-frame').removeAttribute('src')
      $('cookie-browser-start').hidden = !state.connection?.browserAvailable
      showCookieCandidate(result, epoch)
    } catch (error) {
      if (error.browserClosed) { state.browserActive = false; $('cookie-browser-panel').hidden = true; $('cookie-browser-frame').removeAttribute('src'); $('cookie-browser-start').hidden = !state.connection?.browserAvailable }
      showNotice(text.cookieBrowserError)
    } finally { button.disabled = false }
  })
  $('cookie-inspect').addEventListener('click', async () => {
    const button = $('cookie-inspect'); button.disabled = true
    const epoch = ++state.cookieEpoch
    if (state.browserActive) {
      try { await post('/api/cookies/browser/cancel', {}) } catch { showNotice(text.cookieBrowserError); button.disabled = false; return }
      state.browserActive = false; $('cookie-browser-panel').hidden = true; $('cookie-browser-frame').removeAttribute('src'); $('cookie-browser-start').hidden = !state.connection?.browserAvailable
    }
    if (state.cookieCandidate) void post('/api/cookies/cancel', { candidateId: state.cookieCandidate }).catch(() => {})
    state.cookieCandidate = null; state.cookiePreview = null
    $('cookie-profiles').hidden = true; $('cookie-review').hidden = true
    try {
      const file = $('cookie-file').files[0]
      if (file && file.size > 256 * 1024) throw new Error('file too large')
      const cookie = file ? await file.text() : $('cookie-input').value
      $('cookie-input').value = ''; $('cookie-file').value = ''
      const result = await post('/api/cookies/inspect', { cookie })
      showCookieCandidate(result, epoch)
    } catch { if (epoch === state.cookieEpoch) showNotice(text.cookieError) }
    finally { $('cookie-input').value = ''; $('cookie-file').value = ''; button.disabled = false }
  })
  $('cookie-profile').addEventListener('change', () => { state.cookieEpoch++; state.cookiePreview = null; $('cookie-review').hidden = true })
  $('cookie-keep-api').addEventListener('change', () => { state.cookieEpoch++; state.cookiePreview = null; $('cookie-review').hidden = true })
  $('cookie-compare').addEventListener('click', async () => {
    const candidateId = state.cookieCandidate, profileId = $('cookie-profile').value, epoch = state.cookieEpoch
    const keepApi = state.apiConnection && $('cookie-keep-api').checked
    if (!candidateId || !profileId) return
    $('cookie-compare').disabled = true; $('cookie-review').hidden = true; state.cookiePreview = null
    try {
      const preview = await post('/api/cookies/compare', { candidateId, profileId, keepApi })
      if (epoch !== state.cookieEpoch) return
      state.cookiePreview = preview.previewId
      $('cookie-details').textContent = [state.apiConnection ? (keepApi ? text.cookieCombineHelp : text.cookieFromApi) : '', describeChannels(text.cookieStart, preview.start), describeChannels(text.cookieStop, preview.stop), describeChannels(text.cookieContinue, preview.continuing)].filter(Boolean).join('\n\n')
      $('cookie-review').hidden = false; showNotice('')
    } catch { if (epoch === state.cookieEpoch) showNotice(keepApi ? text.cookieCombinedError : text.cookieError) }
    finally { $('cookie-compare').disabled = false }
  })
  $('cookie-activate').addEventListener('click', async () => {
    if (!state.cookieCandidate || !state.cookiePreview) return
    $('cookie-activate').disabled = true
    try {
      const result = await post('/api/cookies/activate', { candidateId: state.cookieCandidate, previewId: state.cookiePreview })
      state.cookieCandidate = null; state.cookiePreview = null; $('cookie-profiles').hidden = true; $('cookie-review').hidden = true
      renderConnection(result.connection)
      showNotice(text.cookieConnected)
    } catch { $('cookie-review').hidden = true; state.cookiePreview = null; showNotice(text.cookieError) }
    finally { $('cookie-activate').disabled = false }
  })
  $('manual-preview').addEventListener('click', async () => {
    const epoch = state.cookieEpoch
    $('manual-preview').disabled = true; $('manual-review').hidden = true
    try {
      const preview = await post('/api/cookies/manual/preview', {})
      if (epoch !== state.cookieEpoch) return
      state.manualPreview = preview.previewId
      $('manual-details').textContent = [text.manualHelp, preview.combined ? text.manualCombined : '', preview.legacyCookieFile ? text.manualFileDelete : '', text.manualExternal, describeChannels(text.cookieContinue, preview.continuing)].filter(Boolean).join('\n\n')
      $('manual-review').hidden = false; showNotice('')
    } catch { showNotice(text.cookieError) }
    finally { $('manual-preview').disabled = false }
  })
  $('manual-apply').addEventListener('click', async () => {
    if (!state.manualPreview) return
    $('manual-apply').disabled = true
    try {
      const result = await post('/api/cookies/manual/apply', { previewId: state.manualPreview })
      state.manualPreview = null; $('manual-review').hidden = true
      try { renderConnection(await request('/api/cookies/status')) } catch { showNotice(text.loadError); return }
      showNotice(result.cleanupPending ? text.manualPending : text.manualDone)
    } catch { state.manualPreview = null; $('manual-review').hidden = true; showNotice(text.cookieError) }
    finally { $('manual-apply').disabled = false }
  })
  $('backlog').addEventListener('change', () => { $('backlog-count-label').hidden = $('backlog').value !== 'newest' })
  $('confirm-add').addEventListener('click', async () => {
    const body = { channelId: $('resolved-id').textContent }
    const mode = $('backlog').value
    if (mode === 'newest') {
      const count = Number($('backlog-count').value)
      if (!Number.isSafeInteger(count) || count < 1) { showNotice(text.invalidCount); return }
      body.initialBacklog = { mode, count }
    } else if (mode !== 'default') body.initialBacklog = { mode }
    if (state.cookieMode) {
      $('confirm-add').disabled = true; $('review-add-subscription').hidden = true
      try {
        const status = await request('/api/cookies/status')
        if (status.mode !== 'cookie' || !status.connection?.channelId) throw new Error('Connection unavailable')
        const bell = $('cookie-add-bell').checked
        if (!window.confirm(`${text.subscribeConfirm}\n${text.cookieProfile}: ${status.connection.name} (${status.connection.channelId})\n${$('resolved-id').textContent}\n${bell ? text.cookieAddBell : ''}`)) return
        const result = await post('/api/channels/subscription', { ...body, subscribed: true, profileId: status.connection.channelId, ...(bell ? { preference: 'all' } : {}) })
        if (result.outcome === 'uncertain') { $('review-add-subscription').hidden = false; showNotice(text.subscriptionUncertain); return }
        showNotice(bell && result.bell !== 'confirmed' && result.bell !== 'unchanged' ? text.subscriptionPartial : bell ? text.subscriptionAllSaved : text.subscriptionSaved)
        $('add-panel').hidden = true; $('channel-input').value = ''; load()
      } catch { $('review-add-subscription').hidden = false; showNotice(text.subscriptionError) }
      finally { $('confirm-add').disabled = false }
      return
    }
    $('confirm-add').disabled = true
    try { await post('/api/channels', body); $('add-panel').hidden = true; $('channel-input').value = ''; showNotice(text.added) }
    catch { showNotice(text.addError) } finally { $('confirm-add').disabled = false }
  })
  $('review-add-subscription').addEventListener('click', () => reviewSubscription($('resolved-id').textContent))
  $('refresh').addEventListener('click', async () => {
    try { await post('/api/refresh', { kind: state.page === 'videos' ? 'videos' : 'subscriptions' }); showNotice(text.refreshRequested); poll() }
    catch { showNotice(text.refreshError) }
  })
  const poll = async () => {
    try {
      const incidents = await request('/api/incidents')
      $('alert-delivery-warning').hidden = !incidents.failedAlertCount
      $('alert-delivery-warning').textContent = text.alertDeliveryWarning
    } catch { /* Preserve the last known warning while the service is unavailable. */ }
    if (state.page === 'activity' || state.page === 'settings') { $('refresh-state').textContent = ''; return }
    try {
      const data = await request('/api/refresh')
      if (state.page === 'activity' || state.page === 'settings') return
      const kind = state.page === 'videos' ? 'videos' : 'subscriptions'
      const refresh = data[kind]
      const current = refresh.state
      const outcome = refresh.lastRun?.status === 'interrupted' ? 'interrupted' : refresh.lastRun?.result?.status
      const videoResult = data.videos.lastCompletedResult
      const metadataUnavailable = videoResult && videoResult.status !== 'success' && (videoResult.apiChecked === false || ['auth', 'quota'].includes(videoResult.errorCategory))
      $('metadata-stale').hidden = state.page !== 'videos' || !(state.apiMode || state.combined) || !metadataUnavailable
      const parts = [current === 'idle' && outcome ? text['refresh_' + outcome] : (text[current] || '')]
      if (refresh.progress) parts.push(`${refresh.progress.succeeded + refresh.progress.failed}/${refresh.progress.total} ${text.refreshChecked} · ${refresh.progress.failed} ${text.refreshFailedCount}`)
      else if (current === 'idle' && refresh.lastRun?.result) parts.push(`${refresh.lastRun.result.failed} ${text.refreshFailedCount}`)
      if (refresh.lastSuccessfulAt) parts.push(`${text.lastSuccessful}: ${displayDate(refresh.lastSuccessfulAt)}`)
      $('refresh-state').textContent = parts.filter(Boolean).join(' · ')
      if (state.previousRefresh[kind] && state.previousRefresh[kind] !== 'idle' && current === 'idle') load()
      state.previousRefresh[kind] = current
    } catch { $('refresh-state').textContent = text.refreshUnavailable }
  }
  setLayout(localStorage.getItem('bbyen-layout') === 'grid' ? 'grid' : 'list')
  const setupDestination = window.location.hash
  const setupConnection = setupDestination === '#connect-api' || setupDestination === '#connect-cookie'
  setPage(setupConnection ? 'settings' : 'videos'); setInterval(poll, 5000)
  void refreshAccount(); setInterval(refreshAccount, 30_000)
  if (setupConnection) {
    showNotice(setupDestination === '#connect-api' ? text.setupApiNext : text.setupCookieNext)
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }
  const initialSequence = state.sequence
  try {
    const general = await request('/api/settings')
    const days = general.settings.videoViewDays
    if (state.sequence === initialSequence && Number.isSafeInteger(days) && days >= 1 && days <= 3650) {
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1)
      $('from').value = localDate(start)
      load()
    }
  } catch { /* The default seven-day view remains available. */ }
})()
