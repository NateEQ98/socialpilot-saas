const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require('node:path').join(__dirname, '../showcase-playback.js'), 'utf8');
function harness({ reduce = false, block = false } = {}) {
  function element() {
    const attributes = {}, events = {};
    return { dataset: {}, classList: new Set(), textContent: '', hidden: false,
      setAttribute(k,v) { attributes[k]=v; }, getAttribute(k) { return attributes[k] ?? null; },
      addEventListener(k,cb) { events[k]=cb; }, emit(k) { events[k]?.(); } };
  }
  const video = element(), button = element(), status = element(), document = element(), reduced = element();
  video.dataset = { avToolSrc: 'primary.mp4', avToolFallback: 'fallback.mp4' };
  video.classList.remove = video.classList.delete.bind(video.classList);
  Object.defineProperty(video, 'src', { get() {return video.getAttribute('src');}, set(v) {video.setAttribute('src',v);} });
  video.load = () => { video.error = null; video.readyState = 0; };
  video.play = () => { video.playCount = (video.playCount || 0) + 1; return block ? Promise.reject({name:'NotAllowedError'}) : Promise.resolve(); };
  video.pause = () => { video.emit('pause'); };
  button.before = () => {};
  document.hidden = false;
  document.createElement = () => status;
  document.querySelectorAll = () => [{querySelector: s => s === 'video' ? video : button}];
  reduced.matches = reduce;
  const timers = new Map();
  let observer, nextTimer = 0;
  vm.runInNewContext(source, { document, matchMedia: () => reduced,
    window: {IntersectionObserver: true},
    IntersectionObserver: function(cb) { observer = cb; this.observe = () => {}; },
    setTimeout: cb => {const id=++nextTimer;timers.set(id,cb);return id;}, clearTimeout: id => timers.delete(id) });
  return { video, button, status, document, reduced, timers,
    show: visible => observer([{target:video,isIntersecting:visible}]),
    expire: () => [...timers.values()][0]?.() };
}
test('visible previews play; pause suppresses later autoplay', () => {
  const h=harness(); h.show(true);
  assert.equal(h.video.src,'primary.mp4'); assert.equal(h.timers.size,1);
  h.video.readyState=2; h.video.emit('loadeddata'); h.video.emit('playing');
  assert.ok(h.video.classList.has('av-ready')); assert.equal(h.status.hidden,true);
  h.button.emit('click'); h.show(false); h.show(true);
  assert.equal(h.video.playCount,1); assert.equal(h.timers.size,0);
});
test('stalled source falls back, then exposes retry', () => {
  const h=harness(); h.show(true); h.expire();
  assert.equal(h.video.src,'fallback.mp4');
  h.expire(); assert.match(h.status.textContent,/unavailable/);
  assert.equal(h.button.getAttribute('aria-label'),'Retry campaign preview');
  h.button.emit('click'); assert.equal(h.video.src,'primary.mp4');
  h.video.emit('playing'); assert.equal(h.status.hidden,true);
});
test('media error falls back and hiding cancels pending recovery', () => {
  const h=harness(); h.show(true);h.video.error={code:4};h.video.emit('error');
  assert.equal(h.video.src,'fallback.mp4');h.show(false);
  assert.equal(h.timers.size,0);
});
test('reduced motion permits manual playback only', () => {
  const h=harness({reduce:true});h.show(true);assert.equal(h.video.playCount,undefined);
  h.button.emit('click');assert.equal(h.video.playCount,1);
  h.document.hidden=true;h.document.emit('visibilitychange');assert.equal(h.timers.size,0);
});
test('blocked autoplay offers manual play, without cycling sources', async () => {
  const h=harness({block:true});h.show(true);await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.video.src,'primary.mp4');assert.match(h.status.textContent,/Tap to play/);
  assert.equal(h.timers.size,0);
});
