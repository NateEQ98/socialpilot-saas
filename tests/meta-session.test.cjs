const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag='div'){this.tag=tag;this.children=[];this.handlers={};this.textContent='';this.hidden=false;this.disabled=false;this.open=false;this.value='';this.checked=false;}
  addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
  emit(name,event={}){for(const fn of this.handlers[name]||[])fn(event);}
  setAttribute(){}
  append(...children){this.children.push(...children);}
  after(node){this.next=node;}
  closest(){return this;}
  replaceChildren(...children){this.children=children;this.value='';}
  add(child){this.children.push(child);}
  get options(){return this.children;}
  showModal(){this.open=true;}
  close(){this.open=false;this.emit('close');}
  removeAttribute(name){delete this[name];}
  load(){}
  reset(){for(const c of this.children){if(c.tag==='textarea'||c.tag==='select')c.value='';if(c.tag==='label')for(const item of c.children)if(item.tag==='input')item.checked=false;}}
  reportValidity(){}
}
function harness(file){
  let session=null;const callbacks=[],calls=[],storage=new Map();
  let handler=async()=>({connected:false});
  const window=new Element(),body=new Element(),anchor=new Element('details');
  window.SOCIALPILOT_SUPABASE={url:'https://example.test',publishableKey:'public'};
  const location={assign(url){location.url=url;}};
  const document={createElement:tag=>Object.assign(new Element(tag),{style:{}}),getElementById:()=>anchor,body};
  const context={window,document,URL,Option:function(text,value){this.textContent=text;this.value=value;},location,setTimeout,
    sessionStorage:{getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k),setItem:(k,v)=>storage.set(k,v)},
    authClient:{auth:{getSession:async()=>({data:{session}}),onAuthStateChange:fn=>callbacks.push(fn)}},
    fetch:async(_url,params)=>{const fields=JSON.parse(params.body);calls.push(fields);const data=await handler(fields,params);return {ok:true,json:async()=>data};}
  };
  const source=readFileSync(path.join(__dirname,'../'+file),'utf8');
  return {window,body,anchor,calls,location,storage,init:()=>vm.runInNewContext(source,context),
    change:(id,event=id?'SIGNED_IN':'SIGNED_OUT')=>{session=id?{user:{id},access_token:id}:null;callbacks.forEach(fn=>fn(event,session));},
    respond:fn=>{handler=fn;}
  };
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,20));
const firstConnection={connected:true,pages:[{id:'one',name:'First page',instagram:'first'}]};
const secondConnection={connected:true,pages:[{id:'two',name:'Second page',instagram:'second'}]};

test('Meta connection panel clears on sign-out, queues an account switch and ignores a stale response',async()=>{
  const h=harness('meta-publishing.js');h.init();
  const panel=h.anchor.next,[heading,status,connect,disconnect,check,library]=panel.children;
  h.change(null,'INITIAL_SESSION');await flush();
  assert.match(status.textContent,/Sign in/);assert.equal(connect.disabled,true);assert.equal(disconnect.hidden,true);
  h.respond(async()=>firstConnection);h.change('first');await flush();
  assert.match(status.textContent,/First page/);assert.equal(disconnect.hidden,false);
  let finish;h.respond(async()=>new Promise(resolve=>finish=resolve));
  panel.open=true;panel.emit('toggle');await flush();
  h.change(null);assert.match(status.textContent,/Sign in/);assert.equal(disconnect.hidden,true);
  h.change('second');assert.equal(disconnect.hidden,true);await flush();
  h.respond(async()=>secondConnection);finish(firstConnection);await flush();
  assert.match(status.textContent,/Second page/);assert.equal(disconnect.hidden,false);
  h.change(null);assert.equal(library.hidden,true);assert.equal(check.hidden,true);assert.equal(connect.disabled,true);
});
test('Meta callback completes once and panel reopens for a fresh connection check',async()=>{
  const h=harness('meta-publishing.js');h.storage.set('ariavora-meta-return',JSON.stringify({code:'test',state:'state'}));h.respond(async()=>firstConnection);h.init();
  h.change('first','INITIAL_SESSION');await flush();
  assert.equal(h.calls.filter(c=>c.action==='complete').length,1);
  h.change('first','TOKEN_REFRESHED');await flush();
  assert.equal(h.calls.filter(c=>c.action==='complete').length,1);
  h.anchor.next.open=true;h.anchor.next.emit('toggle');await flush();
  assert.ok(h.calls.some(c=>c.action==='status'));
});
function reel(h,id='video'){
  const card=new Element('article');h.window.emit('av:meta-reel-control',{detail:{card,video:{id,aspect_ratio:'9:16',video_url:id+'.mp4'}}});return card.children[0];
}
test('Reel dialog does not retain private media, caption, or stale destinations on account switch',async()=>{
  const h=harness('meta-reels.js');h.init();h.change('first','INITIAL_SESSION');
  const dialog=h.body.children[0], form=dialog.children[0], [title,preview,targets,caption,label,status,publish,check,close]=form.children;
  let resolveOld;h.respond(async()=>new Promise(resolve=>resolveOld=resolve));
  const old=reel(h);old.emit('click');await flush();
  assert.equal(dialog.open,true);assert.equal(preview.src,'video.mp4');
  caption.value='private draft';label.children[0].checked=true;
  h.change('second');assert.equal(dialog.open,false);assert.equal(preview.src,undefined);assert.equal(caption.value,'');assert.equal(label.children[0].checked,false);
  resolveOld(firstConnection);await flush();assert.equal(targets.options.length,1);assert.equal(publish.disabled,true);
  old.emit('click');await flush();assert.equal(dialog.open,false);
  h.respond(async()=>secondConnection);reel(h,'new').emit('click');await flush();
  assert.equal(dialog.open,true);assert.equal(preview.src,'new.mp4');assert.ok(targets.options.some(o=>o.textContent==='Facebook · Second page'));
  assert.equal(publish.disabled,false);assert.equal(check.disabled,false);
});
test('Reel status response cannot repopulate a closed dialog after sign-out',async()=>{
  const h=harness('meta-reels.js');h.init();h.change('first','INITIAL_SESSION');h.respond(async()=>firstConnection);
  const [dialog]=h.body.children,[form]=dialog.children,[title,preview,targets,caption,label,status,publish,check,close]=form.children;
  reel(h).emit('click');await flush();
  targets.value='facebook:one';let resolveOld;h.respond(async()=>new Promise(resolve=>resolveOld=resolve));
  check.emit('click');await flush();assert.equal(check.disabled,true);
  h.change(null);resolveOld({state:'submitted'});await flush();
  assert.equal(dialog.open,false);assert.equal(status.textContent,'');assert.equal(preview.src,undefined);assert.equal(check.disabled,true);
});
