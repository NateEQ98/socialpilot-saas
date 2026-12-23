(() => {
  'use strict';

  const connect = document.getElementById('avTikTokConnect');
  const disconnect = document.getElementById('avTikTokDisconnect');
  const status = document.getElementById('avTikTokStatus');
  if (!connect || !disconnect || !status || typeof authClient === 'undefined' || !authClient) return;

  let sessionOwner;
  let revision = 0;
  let draftRevision = 0;

  async function call(action, payload = {}, expectedRevision = revision) {
    const config = window.SOCIALPILOT_SUPABASE;
    const { data: { session } } = await authClient.auth.getSession();
    if (expectedRevision !== revision || (sessionOwner !== undefined && (session?.user.id || null) !== sessionOwner)) {
      throw new Error('Your Ariavora session changed. Please try again.');
    }
    if (!session) throw new Error('Sign in to Ariavora to connect TikTok.');
    const owner = session.user.id;
    const response = await fetch(config.url + '/functions/v1/tiktok-publishing', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.publishableKey,
        Authorization: 'Bearer ' + session.access_token,
      },
      body: JSON.stringify({ action, ...payload }),
    });
    const result = await response.json().catch(() => ({}));
    const { data: current } = await authClient.auth.getSession();
    if (expectedRevision !== revision || current.session?.user.id !== owner) throw new Error('Your Ariavora session changed. Please try again.');
    if (!response.ok) throw new Error(result.error || 'TikTok is temporarily unavailable.');
    return result;
  }

  let connected = false;
  function show(result) {
    connected = Boolean(result.connected);
    document.querySelectorAll('[data-tiktok-publish]').forEach(button => { button.hidden = !connected; });
    connect.hidden = false;
    disconnect.hidden = !result.linked;
    connect.textContent = result.linked ? 'Reconnect TikTok' : 'Connect TikTok';
    status.textContent = result.connected ? 'TikTok connected for sandbox testing.'
      : result.linked ? 'TikTok authorization expired. Reconnect to continue.'
      : 'Connect an approved TikTok sandbox tester.';
  }

  connect.addEventListener('click', async () => {
    const requestRevision = revision;
    connect.disabled = true;
    try {
      const result = await call('start', {}, requestRevision);
      if (requestRevision !== revision) return;
      sessionStorage.setItem('ariavora-tiktok-state', result.state);
      location.assign(result.url);
    } catch (error) {
      if (requestRevision !== revision) return;
      status.textContent = error.message;
      connect.disabled = false;
    }
  });

  disconnect.addEventListener('click', async () => {
    const requestRevision = revision;
    disconnect.disabled = true;
    try {
      await call('disconnect', {}, requestRevision);
      if (requestRevision !== revision) return;
      show({ connected: false, linked: false });
    } catch (error) {
      if (requestRevision === revision) status.textContent = error.message;
    } finally {
      if (requestRevision === revision) disconnect.disabled = false;
    }
  });

  const dialog = document.getElementById('avTikTokDialog');
  const form = document.getElementById('avTikTokForm');
  const preview = document.getElementById('avTikTokPreview');
  const submit = document.getElementById('avTikTokSubmit');
  const close = document.getElementById('avTikTokClose');
  const checkPost = document.getElementById('avTikTokCheck');
  const publishStatus = document.getElementById('avTikTokPublishStatus');
  const creatorLabel = document.getElementById('avTikTokCreator');
  let job, creator, publishId, busy = false;

  window.addEventListener('av:tiktok-controls', event => { event.detail.hidden = !connected; });
  window.addEventListener('av:tiktok-publish', async event => {
    if (!connected || dialog.open) return;
    const requestRevision = revision, draft = ++draftRevision;
    job = event.detail;
    creator = null;
    publishId = null;
    form.reset();
    checkPost.hidden = true;
    submit.disabled = true;
    creatorLabel.textContent = '';
    publishStatus.textContent = 'Checking your TikTok account…';
    preview.src = job.video_url;
    dialog.showModal();
    try {
      const account = await call('creator', {}, requestRevision);
      if (!isDraftCurrent(requestRevision, draft)) return;
      creator = account;
      creatorLabel.textContent = account.nickname + ' (@' + account.username + ')';
      publishStatus.textContent = '';
      submit.disabled = false;
    } catch (error) {
      if (isDraftCurrent(requestRevision, draft)) publishStatus.textContent = error.message;
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!creator || busy || publishId) return;
    if (!Number.isFinite(preview.duration) || preview.duration > creator.maxDuration) {
      publishStatus.textContent = 'Wait for the preview to load. TikTok allows up to ' + creator.maxDuration + ' seconds for this account.';
      return;
    }
    const fields = new FormData(form);
    const requestRevision = revision, draft = draftRevision;
    busy = true;
    close.disabled = true;
    submit.disabled = true;
    publishStatus.textContent = 'Sending the video to TikTok…';
    try {
      const result = await call('publish', {
        id: job.id, username: creator.username, caption: fields.get('caption'),
        privacy: fields.get('privacy'), consent: fields.has('consent'),
      }, requestRevision);
      if (!isDraftCurrent(requestRevision, draft)) return;
      publishId = result.publishId;
      checkPost.hidden = false;
      publishStatus.textContent = result.uploaded ? 'Video sent. Check its processing status with TikTok.'
        : 'The transfer could not be confirmed. Check its status before trying again.';
    } catch (error) {
      if (!isDraftCurrent(requestRevision, draft)) return;
      publishStatus.textContent = error.message;
      submit.disabled = false;
    } finally {
      if (isDraftCurrent(requestRevision, draft)) {
        busy = false;
        close.disabled = false;
      }
    }
  });

  checkPost.addEventListener('click', async () => {
    if (!publishId || checkPost.disabled) return;
    const requestRevision = revision, draft = draftRevision;
    checkPost.disabled = true;
    try {
      const result = await call('publish-status', { publishId }, requestRevision);
      if (!isDraftCurrent(requestRevision, draft)) return;
      const messages = {
        PUBLISH_COMPLETE: 'TikTok confirmed that your private video was published.',
        FAILED: 'TikTok reported that this post failed.',
        PROCESSING_UPLOAD: 'TikTok is waiting for or processing the upload.',
        PROCESSING_DOWNLOAD: 'TikTok is processing the video.',
      };
      publishStatus.textContent = messages[result.status] || 'TikTok is processing the request.';
    } catch (error) {
      if (isDraftCurrent(requestRevision, draft)) publishStatus.textContent = error.message;
    } finally {
      if (isDraftCurrent(requestRevision, draft)) checkPost.disabled = false;
    }
  });

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  function isDraftCurrent(requestRevision, draft) {
    return requestRevision === revision && draft === draftRevision && dialog.open;
  }

  function clearDraft() {
    draftRevision++;
    job = creator = publishId = null;
    busy = false;
    form.reset();
    preview.removeAttribute('src');
    preview.load();
    creatorLabel.textContent = publishStatus.textContent = '';
    checkPost.hidden = submit.disabled = true;
    close.disabled = checkPost.disabled = false;
  }

  dialog.addEventListener('close', () => { if (!dialog.open) clearDraft(); });

  const panel = status.closest('details');
  let refreshing = false;
  let refreshPending = false;
  // Never leave another account's publishing controls visible after sign-out
  // or an account switch, including while a previous status request is pending.
  function resetConnection(message) {
    show({ connected: false, linked: false });
    status.textContent = message;
    connect.disabled = disconnect.disabled = false;
    clearDraft();
    if (dialog.open) dialog.close();
  }

  async function initialize() {
    if (refreshing) {
      refreshPending = true;
      return;
    }
    refreshing = true;
    const thisRevision = revision;
    try {
      const { data: { session } } = await authClient.auth.getSession();
      if (thisRevision !== revision) return;
      if (!session) {
        resetConnection('Sign in to Ariavora to connect TikTok.');
        return;
      }
      const saved = sessionStorage.getItem('ariavora-tiktok-return');
      sessionStorage.removeItem('ariavora-tiktok-return');
      let result = null;
      if (saved) {
        try { result = JSON.parse(saved); } catch { /* Ignore malformed callback data. */ }
      }
      if (result && panel) panel.open = true;
      if (result && !result.cancelled) await call('complete', result, thisRevision);
      if (thisRevision !== revision) return;
      const connection = await call('status', {}, thisRevision);
      if (thisRevision !== revision) return;
      show(connection);
      if (result?.cancelled) status.textContent = 'TikTok authorization was cancelled or expired.';
    } catch (error) {
      if (thisRevision === revision) {
        resetConnection(error.message || 'Could not check TikTok connection.');
      }
    } finally {
      refreshing = false;
      if (refreshPending) {
        refreshPending = false;
        void initialize();
      }
    }
  }

  function check() {
    if (!sessionOwner) return;
    if (location.hash === '#ai-video-studio' || panel?.open) void initialize();
  }
  panel?.addEventListener('toggle', () => {
    if (sessionOwner && panel.open) void initialize();
  });
  window.addEventListener('hashchange', check);
  authClient.auth.onAuthStateChange((_event, session) => {
    const owner = session?.user.id || null;
    if (sessionOwner === owner) return;
    // An OAuth callback in local storage must not carry over to a different
    // signed-in user. Preserve it only during initial session hydration.
    if (sessionOwner !== undefined) {
      try {
        sessionStorage.removeItem('ariavora-tiktok-return');
        sessionStorage.removeItem('ariavora-tiktok-state');
      } catch {}
    }
    sessionOwner = owner;
    revision += 1;
    resetConnection(owner ? 'Checking TikTok connection…' : 'Sign in to Ariavora to connect TikTok.');
    // Supabase auth callbacks must not await more auth operations.
    if (owner) setTimeout(check, 0);
  });
  check();
})();

