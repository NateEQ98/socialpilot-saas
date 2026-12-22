const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require('node:path').join(__dirname,'../ai-video-studio.js'),'utf8');
class El {
 constructor(tag='div'){this.tag=tag;this.handlers={};this.children=[];this.value='';this.hidden=false;this.textContent='';this.classList={toggle(){},add(){},remove(){}};}
 addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 querySelectorAll(){return [];}
 setAttribute(){}
 pause(){}
 removeAttribute(attr){delete this[attr];}
 load(){}
}
const elements=new Map();
const get=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id);};
const window=new El();window.SOCIALPILOT_SUPABASE={url:'https://example.test',publishableKey:'public'};window.dispatchEvent=()=>{};
let session=null, authEvent, hold, blocker=null;
let jobs=[{id:'first-video',prompt:'First user private prompt',status:'failed',aspect_ratio:'9:16'}];
const ctx={document:{getElementById:get,createElement:tag=>new El(tag),createTextNode:s=>s,hidden:false},
 window, location:{hash:'#ai-video-studio'},setTimeout,setInterval:()=>{},console,
 authClient:{auth:{getSession:async()=>({data:{session}}),onAuthStateChange:fn=>authEvent=fn}},
 fetch:async()=>{const payload={jobs:[...jobs]};if(blocker)await blocker;return{ok:true,json:async()=>payload};}};
const awaitAsync=()=>new Promise(r=>setTimeout(r,25));
const rendered=()=>JSON.stringify(get('spvJobs').children);
(async()=>{
 vm.runInNewContext(src,ctx);
 authEvent('INITIAL_SESSION',null);await awaitAsync();
 assert.match(rendered(),/Sign in to see your videos/);
 session={user:{id:'first'},access_token:'fake'};authEvent('SIGNED_IN',session);await awaitAsync();
 assert.match(rendered(),/First user private prompt/);
 get('spvPlayer').src='https://example.test/private.mp4';
 get('spvPrompt').value='private draft for first account';
 session=null;authEvent('SIGNED_OUT',null);await awaitAsync();
 assert.doesNotMatch(rendered(),/First user private prompt/);
 assert.match(rendered(),/Sign in to see your videos/);
 assert.equal(get('spvPlayer').src,undefined);
 assert.equal(get('spvPrompt').value,'');
 assert.equal(get('spvPlaceholder').hidden,false);
 blocker=new Promise(r=>hold=r);
 session={user:{id:'first'},access_token:'fake'};authEvent('SIGNED_IN',session);await awaitAsync();
 session=null;authEvent('SIGNED_OUT',null);hold();blocker=null;await awaitAsync();
 assert.doesNotMatch(rendered(),/First user private prompt/);
 jobs=[{id:'second-video',prompt:'Second user project',status:'failed',aspect_ratio:'16:9'}];
 session={user:{id:'second'},access_token:'fake'};authEvent('SIGNED_IN',session);await awaitAsync();
 assert.match(rendered(),/Second user project/);
 assert.doesNotMatch(rendered(),/First user private prompt/);
 console.log('PASSED: guest state, project refresh, sign-out erasure, stale response rejection and second-account isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
