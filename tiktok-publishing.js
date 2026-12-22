(() => {
  'use strict';

  const connect = document.getElementById('avTikTokConnect');
  const disconnect = document.getElementById('avTikTokDisconnect');
  const status = document.getElementById('avTikTokStatus');
  if (!connect || !disconnect || !status || typeof authClient === 'undefined' || !authClient) return;

  async function call(action, payload = {}) {
    const config = window.SOCIALPILOT_SUPABASE;
    const { data: { session } } = await authClient.auth.getSession();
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
    if (current.session?.user.id !== owner) throw new Error('Your Ariavora session changed. Please try again.');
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
    connect.disabled = true;
    try {
      const result = await call('start');
      sessionStorage.setItem('ariavora-tiktok-state', result.state);
      location.assign(result.url);
    } catch (error) {
      status.textContent = error.message;
      connect.disabled = false;
    }
  });

  disconnect.addEventListener('click', async () => {
    disconnect.disabled = true;
    try {
      await call('disconnect');
      show({ connected: false, linked: false });
    } catch (error) {
      status.textContent = error.message;
    } finally {
      disconnect.disabled = false;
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
    const activeJob = job;
    try {
      const account = await call('creator');
      if (job !== activeJob || !dialog.open) return;
      creator = account;
      creatorLabel.textContent = account.nickname + ' (@' + account.username + ')';
      publishStatus.textContent = '';
      submit.disabled = false;
    } catch (error) {
      publishStatus.textContent = error.message;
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
    busy = true;
    close.disabled = true;
    submit.disabled = true;
    publishStatus.textContent = 'Sending the video to TikTok…';
    try {
      const result = await call('publish', {
        id: job.id, username: creator.username, caption: fields.get('caption'),
        privacy: fields.get('privacy'), consent: fields.has('consent'),
      });
      publishId = result.publishId;
      checkPost.hidden = false;
      publishStatus.textContent = result.uploaded ? 'Video sent. Check its processing status with TikTok.'
        : 'The transfer could not be confirmed. Check its status before trying again.';
    } catch (error) {
      publishStatus.textContent = error.message;
      submit.disabled = false;
    } finally {
      busy = false;
      close.disabled = false;
    }
  });

  checkPost.addEventListener('click', async () => {
    checkPost.disabled = true;
    try {
      const result = await call('publish-status', { publishId });
      const messages = {
        PUBLISH_COMPLETE: 'TikTok confirmed that your private video was published.',
        FAILED: 'TikTok reported that this post failed.',
        PROCESSING_UPLOAD: 'TikTok is waiting for or processing the upload.',
        PROCESSING_DOWNLOAD: 'TikTok is processing the video.',
      };
      publishStatus.textContent = messages[result.status] || 'TikTok is processing the request.';
    } catch (error) {
      publishStatus.textContent = error.message;
    } finally {
      checkPost.disabled = false;
    }
  });

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    job = null;
    preview.removeAttribute('src');
    preview.load();
  });

  const panel = status.closest('details');
  let refreshing = false;
  let refreshPending = false;
  let sessionOwner;
  let revision = 0;

  // Never leave another account's publishing controls visible after sign-out
  // or an account switch, including while a previous status request is pending.
  function resetConnection(message) {
    show({ connected: false, linked: false });
    status.textContent = message;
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
      if (result && !result.cancelled) await call('complete', result);
      const connection = await call('status');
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
    if (location.hash === '#ai-video-studio' || panel?.open) void initialize();
  }
  panel?.addEventListener('toggle', () => {
    if (panel.open) void initialize();
  });
  window.addEventListener('hashchange', check);
  authClient.auth.onAuthStateChange((_event, session) => {
    const owner = session?.user.id || null;
    if (sessionOwner === owner) return;
    sessionOwner = owner;
    revision += 1;
    resetConnection(owner ? 'Checking TikTok connection…' : 'Sign in to Ariavora to connect TikTok.');
    // Supabase auth callbacks must not await more auth operations.
    if (owner) setTimeout(check, 0);
  });
  check();
})();
