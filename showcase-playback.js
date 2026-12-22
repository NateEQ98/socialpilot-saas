(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const controllers = new Map();
  function attach(card) {
    const video = card.querySelector('video');
    const button = card.querySelector('button');
    if (!video || !button) return;
    const status = document.createElement('span');
    status.className = 'av-preview-status';
    status.setAttribute('role', 'status');
    status.hidden = true;
    button.before(status);
    const sources = [...new Set([video.dataset.avToolSrc, video.dataset.avToolFallback].filter(Boolean))];
    let index = 0, visible = false, wants = false, manual = false, userPaused = false;
    let failed = false, timer = null, attempt = 0;
    const clearTimer = () => { clearTimeout(timer); timer = null; };
    const show = message => { status.textContent = message; status.hidden = !message; };
    function control(active, label) {
      button.textContent = active ? 'Ⅱ' : '▶';
      button.setAttribute('aria-label', label || (active ? 'Pause campaign preview' : 'Play campaign preview'));
      button.title = button.getAttribute('aria-label');
    }
    function stop() {
      wants = false;
      manual = false;
      attempt++;
      clearTimer();
      video.pause();
      if (!failed) { show(''); control(false); }
    }
    function eligible() { return visible && !document.hidden && !reduced.matches && !userPaused; }
    function failure(token) {
      if (token !== attempt || !wants) return;
      clearTimer();
      video.classList.remove('av-ready');
      if (index + 1 < sources.length) {
        index++;
        start(manual, true);
      } else {
        stop();
        failed = true;
        show('Preview unavailable. Tap to retry.');
        control(false, 'Retry campaign preview');
      }
    }
    function start(byUser = false, reload = false) {
      if ((!byUser && !eligible() && !manual) || document.hidden || !sources.length) return;
      const token = ++attempt;
      wants = true;
      manual = byUser;
      failed = false;
      clearTimer();
      video.muted = true;
      video.preload = 'auto';
      show('Loading preview…');
      control(true, 'Cancel loading preview');
      if (reload || video.getAttribute('src') !== sources[index]) {
        video.classList.remove('av-ready');
        video.src = sources[index];
        video.load();
      }
      timer = setTimeout(() => failure(token), 12000);
      Promise.resolve(video.play()).catch(error => {
        if (token !== attempt || !wants) return;
        if (error?.name === 'NotAllowedError') {
          stop();
          show('Tap to play preview');
        } else if (error?.name !== 'AbortError') {
          failure(token);
        }
      });
    }
    video.addEventListener('loadeddata', () => {
      if (video.readyState >= 2) video.classList.add('av-ready');
    });
    video.addEventListener('playing', () => {
      if (!wants) { video.pause(); return; }
      clearTimer();
      video.classList.add('av-ready');
      show('');
      control(true);
    });
    video.addEventListener('pause', () => {
      if (!wants && !failed) control(false);
    });
    video.addEventListener('error', () => {
      if (wants && video.error) failure(attempt);
    });
    video.addEventListener('waiting', () => {
      if (!wants || timer !== null) return;
      const token = attempt;
      show('Buffering preview…');
      timer = setTimeout(() => failure(token), 12000);
    });
    button.addEventListener('click', () => {
      if (wants) {
        userPaused = true;
        stop();
        return;
      }
      userPaused = false;
      if (failed) { index = 0; start(true, true); }
      else start(true);
    });
    return {
      setVisible(next) {
        visible = next;
        if (!next) stop();
        else if (eligible() && !wants && !failed) start();
      },
      sync() {
        if (document.hidden || (reduced.matches && !manual)) stop();
        else if (eligible() && !wants && !failed) start();
      }
    };
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) controllers.get(entry.target)?.setVisible(entry.isIntersecting);
  }, { threshold: 0.15 }) : null;
  document.querySelectorAll('[data-av-tool-cinema]').forEach(card => {
    const controller = attach(card);
    if (controller) {
      const video = card.querySelector('video');
      controllers.set(video, controller);
      io?.observe(video);
    }
  });
  const sync = () => controllers.forEach(controller => controller.sync());
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener?.('change', sync);
})();
