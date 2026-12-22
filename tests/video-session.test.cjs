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
let session=null, authEvent, hold, blocker=null, sessionBlock=null, createBlock=null;
const requests=[];
let jobs=[{id:'first-video',prompt:'First user private prompt',status:'failed',aspect_ratio:'9:16'}];
const ctx={document:{getElementById:get,createElement:tag=>new El(tag),createTextNode:s=>s,hidden:false},
 window, location:{hash:'#ai-video-studio'},setTimeout,setInterval:()=>{},console,
 authClient:{auth:{getSession:async()=>{const captured=session,wait=sessionBlock;sessionBlock=null;if(wait)await wait;return {data:{session:captured}};},onAuthStateChange:fn=>authEvent=fn}},
 fetch:async(_url,options)=>{const body=JSON.parse(options.body);requests.push({action:body.action,token:options.headers.Authorization});const payload=body.action==='create'?{message:'OLD render started'}:{jobs:[...jobs]};if(body.action==='create'&&createBlock)await createBlock;if(blocker)await blocker;return{ok:true,json:async()=>payload};}};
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
 get('spvForm').elements={audio:{checked:false}};
 get('spvPrompt').value='A private campaign prompt for second account';
 let releaseSession;sessionBlock=new Promise(r=>releaseSession=r);
 const onSubmit=get('spvForm').handlers.submit[0];
 const oldSubmit=onSubmit({preventDefault(){}});
 jobs=[{id:'third-video',prompt:'Third user project',status:'failed',aspect_ratio:'9:16'}];
 session={user:{id:'third'},access_token:'third-token'};authEvent('SIGNED_IN',session);
 releaseSession();await oldSubmit;await awaitAsync();
 assert.equal(requests.filter(x=>x.action==='create').length,0);
 assert.match(rendered(),/Third user project/);
 assert.equal(get('spvGenerate').disabled,false);
 assert.doesNotMatch(get('spvStatus').textContent,/session changed/i);
 get('spvPrompt').value='A campaign prompt for third account';
 let releaseCreate;createBlock=new Promise(r=>releaseCreate=r);
 const sentSubmit=onSubmit({preventDefault(){}});await awaitAsync();
 assert.equal(requests.filter(x=>x.action==='create').length,1);
 session=null;authEvent('SIGNED_OUT',null);
 releaseCreate();await sentSubmit;await awaitAsync();
 assert.match(get('spvStatus').textContent,/Sign in/);
 assert.doesNotMatch(get('spvStatus').textContent,/OLD render started|session changed/i);
 assert.equal(get('spvGenerate').disabled,false);
 console.log('PASSED: account-switch render prevention and stale render response suppression');
 console.log('PASSED: guest state, project refresh, sign-out erasure, stale response rejection and second-account isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
