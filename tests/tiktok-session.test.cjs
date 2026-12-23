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
  removeAttribute(name){delete this[name];}
  load(){}
  reset(){this.resetCount=(this.resetCount||0)+1;}
  showModal(){this.open=true;}
}
const panel = new Element(), elements = new Map(), publish=new Element(), window=new Element();
const getElementById = id => {if(!elements.has(id)) elements.set(id,new Element());return elements.get(id);};
const storage = new Map();
let session=null, callback, calls=[], hold, responseWait=null, connection={linked:true,connected:true};
const pending = new Map(), redirects = [];
function defer(action) {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  pending.set(action,promise);
  return payload => { pending.delete(action); release(payload); };
}
const context={
  document:{getElementById,querySelectorAll:()=>[publish]}, window, location:{hash:'#ai-video-studio',assign:url=>redirects.push(url)}, 
  authClient:{auth:{getSession:async()=>({data:{session}}),onAuthStateChange:fn=>callback=fn}},
  fetch:async(_url,params)=>{
    let action=JSON.parse(params.body).action; calls.push(action);
    const delayed=pending.get(action);
    if(responseWait) await responseWait;
    const result=delayed ? await delayed : action==='creator'
      ? {nickname:'Current',username:'current',maxDuration:60}
      : {...connection};
    return {ok:true,json:async()=>result};
  },
  FormData:class { get(){return 'SELF_ONLY';} has(){return true;} },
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
  const dialog=getElementById('avTikTokDialog'), form=getElementById('avTikTokForm');
  const preview=getElementById('avTikTokPreview'), label=getElementById('avTikTokCreator');
  const status=getElementById('avTikTokPublishStatus'), submit=getElementById('avTikTokSubmit');
  const check=getElementById('avTikTokCheck'), close=getElementById('avTikTokClose');
  const job={id:'sample',video_url:'https://example.test/sample.mp4'};
  // Closing and reopening the same video must invalidate the original creator request.
  const oldCreator=defer('creator');
  window.dispatch('av:tiktok-publish',{detail:job}); await wait();
  dialog.close();
  pending.delete('creator');
  window.dispatch('av:tiktok-publish',{detail:job}); await wait();
  assert.equal(label.textContent,'Current (@current)');
  oldCreator({nickname:'Old',username:'old',maxDuration:60}); await wait();
  assert.equal(label.textContent,'Current (@current)');
  assert.equal(submit.disabled,false);
  // Sign out while publishing; the old response cannot reveal a publication id,
  // alter the next dialog, or leave it busy.
  preview.duration=5;
  const oldPublish=defer('publish');
  form.dispatch('submit',{preventDefault(){}}); await wait();
  assert.equal(close.disabled,true);
  session=null; callback('SIGNED_OUT',null); await wait();
  assert.equal(dialog.open,false);
  assert.equal(preview.src,undefined);
  assert.equal(label.textContent,'');
  assert.equal(status.textContent,'');
  assert.equal(check.hidden,true);
  assert.equal(close.disabled,false);
  session={user:{id:'third'},access_token:'fake'}; callback('SIGNED_IN',session); await wait();
  window.dispatch('av:tiktok-publish',{detail:job}); await wait();
  oldPublish({publishId:'old-private-id',uploaded:true}); await wait();
  assert.equal(dialog.open,true);
  assert.equal(check.hidden,true);
  assert.equal(status.textContent,'');
  assert.equal(close.disabled,false);
  assert.equal(submit.disabled,false);
  dialog.close();
  // Sign out and back to the same user while an OAuth redirect is pending.
  const oldRedirect=defer('start');
  getElementById('avTikTokConnect').dispatch('click'); await wait();
  session=null; callback('SIGNED_OUT',null); await wait();
  session={user:{id:'third'},access_token:'new-fake'}; callback('SIGNED_IN',session); await wait();
  oldRedirect({state:'old-state',url:'https://example.test/old-oauth'}); await wait();
  assert.equal(redirects.length,0);
  assert.equal(storage.has('ariavora-tiktok-state'),false);
  assert.equal(getElementById('avTikTokConnect').disabled,false);
  console.log('PASSED: draft reopen isolation, in-flight publish isolation, stale OAuth redirect rejection');
  console.log('PASSED: guest state, sign-in refresh, sign-out reset, stale response rejection, account switch, panel reopen');
})().catch(e=>{console.error(e);process.exitCode=1});

