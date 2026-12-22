const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname,'../tiktok-publishing.js'),'utf8');
class Element {
  constructor(){this.handlers={}; this.hidden=false;this.open=false;this.disabled=false;this.textContent='';}
  addEventListener(name, fn){(this.handlers[name]??=[]).push(fn);}
  dispatch(name, payload={}){for(const fn of this.handlers[name]||[]) fn(payload);}
  closest(){return panel;}
  close(){this.open=false; this.dispatch('close');}
  removeAttribute(){}
  load(){}
}
const panel = new Element(), elements = new Map(), publish=new Element(), window=new Element();
const getElementById = id => {if(!elements.has(id)) elements.set(id,new Element());return elements.get(id);};
const storage = new Map();
let session=null, callback, calls=[], hold, responseWait=null, connection={linked:true,connected:true};
const context={
  document:{getElementById,querySelectorAll:()=>[publish]}, window, location:{hash:'#ai-video-studio'}, 
  authClient:{auth:{getSession:async()=>({data:{session}}),onAuthStateChange:fn=>callback=fn}},
  fetch:async(_url,params)=>{let action=JSON.parse(params.body).action; calls.push(action); if(responseWait) await responseWait; return {ok:true,json:async()=>({...connection})};},
  sessionStorage:{getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k),setItem:(k,v)=>storage.set(k,v)},
  setTimeout,console
};
window.SOCIALPILOT_SUPABASE={url:'https://example.test',publishableKey:'public'};
const wait=()=>new Promise(resolve=>setTimeout(resolve,25));
(async()=>{
  vm.runInNewContext(src,context);
  callback('INITIAL_SESSION',null); await wait();
  assert.match(getElementById('avTikTokStatus').textContent,/Sign in/);
  assert.equal(publish.hidden,true);
  session={user:{id:'first'},access_token:'fake'};callback('SIGNED_IN',session);await wait();
  assert.match(getElementById('avTikTokStatus').textContent,/connected/);
  assert.equal(publish.hidden,false);
  assert.equal(getElementById('avTikTokDisconnect').hidden,false);
  assert.ok(calls.includes('status'));
  session=null;callback('SIGNED_OUT',null);await wait();
  assert.equal(publish.hidden,true);
  assert.equal(getElementById('avTikTokDisconnect').hidden,true);
  assert.match(getElementById('avTikTokStatus').textContent,/Sign in/);
  // A status response in flight for a prior account must not restore its controls.
  responseWait=new Promise(resolve=>hold=resolve);
  session={user:{id:'first'},access_token:'fake'};callback('SIGNED_IN',session);await wait();
  session=null;callback('SIGNED_OUT',null);
  hold(); responseWait=null; await wait();
  assert.equal(publish.hidden,true);
  assert.match(getElementById('avTikTokStatus').textContent,/Sign in/);
  // A new session must re-check status and show its own connection state.
  connection={linked:false,connected:false};
  session={user:{id:'second'},access_token:'fake'};callback('SIGNED_IN',session);await wait();
  assert.equal(publish.hidden,true);
  assert.equal(getElementById('avTikTokConnect').textContent,'Connect TikTok');
  // Reopening the connection panel can refresh status without a page reload.
  connection={linked:true,connected:true}; panel.open=true;panel.dispatch('toggle');await wait();
  assert.equal(publish.hidden,false);
  assert.match(getElementById('avTikTokStatus').textContent,/connected/);
  console.log('PASSED: guest state, sign-in refresh, sign-out reset, stale response rejection, account switch, panel reopen');
})().catch(e=>{console.error(e);process.exitCode=1});
