'use strict';

(() => {
  const anchor = document.getElementById('avTikTokConnect')?.closest('details');
  const config = window.SOCIALPILOT_SUPABASE;
  if (!anchor || !config || typeof authClient === 'undefined' || !authClient) return;

  const panel = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = 'Facebook & Instagram';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const connect = document.createElement('button');
  connect.type = 'button';
  connect.className = 'spv-refresh';
  connect.textContent = 'Connect Facebook & Instagram';
  const disconnect = document.createElement('button');
  disconnect.type = 'button';
  disconnect.className = 'spv-refresh';
  disconnect.textContent = 'Disconnect from Ariavora';
  disconnect.hidden = true;
  const check = document.createElement('button');
  check.type = 'button';
  check.className = 'spv-refresh';
  check.textContent = 'Check publishing access';
  check.hidden = true;
  const library = document.createElement('a');
  library.href = '#av-library';
  library.textContent = 'Open Media Library to publish a Reel';

  library.style.marginTop = '12px';
  library.hidden = true;
  panel.append(heading, status, connect, disconnect, check, library);
  anchor.after(panel);

  async function call(session, action, fields = {}) {
    const response = await fetch(new URL('/functions/v1/meta-publishing', config.url), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        apikey: config.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, ...fields }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'The Meta connection is temporarily unavailable.');
    return result;
  }

  function show(result, message) {
    disconnect.hidden = check.hidden = library.hidden = !result.connected;
    connect.textContent = result.connected ? 'Reconnect Facebook & Instagram' : 'Connect Facebook & Instagram';
    const destinations = (result.pages || []).map(page => page.instagram
      ? page.name + ' and @' + page.instagram
      : page.name);
    status.textContent = message || (result.connected
      ? 'Connected to ' + destinations.join(', ') + '.'
      : 'Connect a Facebook Page and its linked professional Instagram account.');
  }

  let active = false;
  let refreshPending = false;
  let owner;
  let revision = 0;
  let returned;
  try {
    const saved = sessionStorage.getItem('ariavora-meta-return');
    sessionStorage.removeItem('ariavora-meta-return');
    if (saved) returned = JSON.parse(saved);
  } catch {
    // A blocked or invalid storage entry cannot complete authorization.
  }
  if (returned) panel.open = true;

  function syncButtons() {
    connect.disabled = disconnect.disabled = check.disabled = active || !owner;
  }

  function refresh() {
    if (!owner) return;
    if (active) {
      refreshPending = true;
      return;
    }
    const callback = returned;
    returned = null;
    if (callback?.code) void run('complete', { code: callback.code, state: callback.state });
    else void run('status', {}, callback?.cancelled ? 'Meta authorization was cancelled.' : undefined);
  }

  async function run(action, fields, message) {
    if (active) {
      if (action === 'status') refreshPending = true;
      return;
    }
    if (!owner) return;
    const requestOwner = owner;
    const requestRevision = revision;
    const isCurrent = () => revision === requestRevision && owner === requestOwner;
    active = true;
    syncButtons();
    status.textContent = 'Checking the Meta connection…';
    try {
      const { data: { session } } = await authClient.auth.getSession();
      if (!isCurrent() || session?.user.id !== requestOwner) return;
      const result = await call(session, action, fields);
      const { data: current } = await authClient.auth.getSession();
      if (!isCurrent() || current.session?.user.id !== requestOwner) return;
      if (action === 'start') {
        sessionStorage.setItem('ariavora-meta-state', result.state);
        location.assign(result.url);
        return;
      }
      const report = result.checks?.map(item => {
        const facebook = item.name + ' Facebook publishing permission ' + (item.facebook ? 'verified' : 'unverified');
        const instagram = item.instagram ? '@' + item.instagram + ' publishing quota access ' +
          (item.instagramPublishing ? 'verified' : 'unverified') : 'No linked Instagram account';
        return facebook + '. ' + instagram + '.';
      }).join(' ');
      show(result, report || message);
    } catch (error) {
      if (isCurrent()) show({}, error.message || 'Could not check the Meta connection.');
    } finally {
      active = false;
      syncButtons();
      if (refreshPending) {
        refreshPending = false;
        refresh();
      }
    }
  }

  connect.addEventListener('click', () => void run('start'));
  disconnect.addEventListener('click', () => void run('disconnect'));
  check.addEventListener('click', () => void run('check'));
  panel.addEventListener('toggle', () => { if (panel.open) refresh(); });

  show({}, 'Checking the Ariavora session…');
  syncButtons();
  authClient.auth.onAuthStateChange((_event, session) => {
    const next = session?.user.id || null;
    if (owner === next) return;
    // An earlier callback belongs to the person who initiated the connection.
    if (owner !== undefined) returned = null;
    owner = next;
    revision++;
    show({}, owner ? 'Checking the Meta connection…' : 'Sign in to Ariavora to connect Facebook and Instagram.');
    syncButtons();
    // Never await an auth operation inside the Supabase auth callback.
    if (owner) setTimeout(refresh, 0);
  });
})();
