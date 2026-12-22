'use strict';

(() => {
  const form = document.createElement('form');
  const dialog = document.createElement('dialog');
  dialog.className = 'av-instagram-draft';
  dialog.setAttribute('aria-label', 'Publish a Reel');
  const title = document.createElement('h2');
  title.textContent = 'Publish a Reel';
  const preview = document.createElement('video');
  preview.controls = true;
  preview.playsInline = true;
  preview.preload = 'metadata';
  preview.style.cssText = 'display:block;max-width:100%;max-height:35vh;margin:auto';
  const targets = document.createElement('select');
  targets.required = true;
  targets.setAttribute('aria-label', 'Publishing destination');
  const caption = document.createElement('textarea');
  caption.maxLength = 2200;
  caption.placeholder = 'Caption (optional)';
  caption.setAttribute('aria-label', 'Caption');
  const consentLabel = document.createElement('label');
  const consent = document.createElement('input');
  consent.type = 'checkbox';
  consent.required = true;
  consentLabel.append(consent, ' Publish this video publicly on the selected account.');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');

  function button(text, type = 'button') {
    const element = document.createElement('button');
    element.type = type;
    element.className = 'spv-refresh';
    element.textContent = text;
    return element;
  }

  const publish = button('Publish Reel', 'submit');
  const check = button('Check Reel status');
  const close = button('Close');
  form.append(title, preview, targets, caption, consentLabel, status, publish, check, close);
  dialog.append(form);
  document.body.append(dialog);

  let activeVideo;
  let activeUserId;
  let sessionOwner;
  let revision = 0;
  let operation = 0;
  let busy = false;
  let hasDestinations = false;

  function syncControls() {
    publish.disabled = check.disabled = busy || !hasDestinations;
    close.disabled = targets.disabled = busy;
  }
  function clearDraft() {
    operation++;
    activeVideo = activeUserId = null;
    busy = hasDestinations = false;
    preview.removeAttribute('src');
    preview.load();
    form.reset();
    targets.replaceChildren(new Option('Choose a destination', ''));
    status.textContent = '';
    syncControls();
  }

  async function call(action, fields, token, owner) {
    const { data: { session } } = await authClient.auth.getSession();
    if (operation !== token || !session || session.user.id !== owner) throw Error('Sign in to Ariavora again.');
    const config = window.SOCIALPILOT_SUPABASE;
    const response = await fetch(new URL('/functions/v1/meta-publishing', config.url), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        apikey: config.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, ...fields }),
    });
    const result = await response.json().catch(() => null);
    const { data: current } = await authClient.auth.getSession();
    if (operation !== token || current.session?.user.id !== owner) throw Error('Your Ariavora session changed.');
    if (!response.ok || !result) throw Error(result?.error || 'Could not reach Meta. Check the Reel status before trying again.');
    return result;
  }

  async function open(video, cardRevision) {
    if (busy || dialog.open || cardRevision !== revision) return;
    const token = ++operation;
    busy = true;
    syncControls();
    try {
      const { data: { session } } = await authClient.auth.getSession();
      if (token !== operation || cardRevision !== revision) return;
      if (!session) return;
      activeUserId = session.user.id;
      activeVideo = video;
      form.reset();
      preview.src = video.video_url;
      targets.replaceChildren(new Option('Choose a destination', ''));
      hasDestinations = false;
      status.textContent = 'Loading connected accounts…';
      dialog.showModal();
      const result = await call('status', {}, token, activeUserId);
      if (token !== operation || !dialog.open) return;
      for (const page of result.pages || []) {
        targets.add(new Option('Facebook · ' + page.name, 'facebook:' + page.id));
        if (page.instagram) targets.add(new Option('Instagram · @' + page.instagram, 'instagram:' + page.id));
      }
      hasDestinations = Boolean(result.connected && targets.options.length > 1);
      status.textContent = hasDestinations ? 'Choose where to publish this Reel.'
        : 'Connect a Facebook Page or professional Instagram account in AI Video Studio first.';
    } catch (error) {
      if (token === operation) status.textContent = error.message;
    } finally {
      if (token === operation) {
        busy = false;
        syncControls();
      }
    }
  }

  async function send(action) {
    if (busy || !activeVideo || !activeUserId || !dialog.open || !hasDestinations) return;
    if (!targets.value) {
      targets.reportValidity();
      return;
    }
    const [platform, pageId] = targets.value.split(':');
    const fields = { platform, pageId, videoId: activeVideo.id };
    if (action === 'publish-reel') Object.assign(fields, { caption: caption.value, confirm: consent.checked });
    const token = ++operation;
    const owner = activeUserId;
    busy = true;
    syncControls();
    status.textContent = 'Contacting Meta…';
    try {
      const result = await call(action, fields, token, owner);
      if (token !== operation || !dialog.open) return;
      const messages = {
        new: 'This video has not been submitted to this destination.',
        processing: 'Instagram is processing the video. Use Check Reel status to finish the submission when it is ready.',
        sending: 'This submission has already started. Check the destination before trying again.',
        submitted: 'Meta accepted the Reel. Check the destination to confirm it appears.',
        failed: 'Meta reported that this submission failed. Check the destination for details.',
      };
      status.textContent = messages[result.state] || 'Check the destination for the latest status.';
    } catch (error) {
      if (token === operation) status.textContent = error.message;
    } finally {
      if (token === operation) {
        busy = false;
        syncControls();
      }
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!consent.checked) return;
    void send('publish-reel');
  });
  check.addEventListener('click', () => void send('reel-status'));
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) clearDraft();
  });

  authClient.auth.onAuthStateChange((_event, session) => {
    const next = session?.user.id || null;
    if (sessionOwner === next) return;
    sessionOwner = next;
    revision++;
    // Clear private source URLs, captions, targets, and any in-flight result
    // immediately. A late API response cannot reopen or alter this dialog.
    clearDraft();
    if (dialog.open) dialog.close();
  });

  clearDraft();
  window.addEventListener('av:meta-reel-control', ({ detail: { card, video } }) => {
    if (video.aspect_ratio !== '9:16' || !video.id) return;
    const cardRevision = revision;
    const control = button('Publish Reel…');
    control.addEventListener('click', () => void open(video, cardRevision));
    card.append(control);
  });
})();
