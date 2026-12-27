import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('../tracker/deck/console.js',import.meta.url),'utf8');
const controls=src.slice(src.indexOf('function installShortcuts()'),src.indexOf('function start()'));
function setup(){
 const handlers={},els={},$=id=>els[id]??={hidden:true};
 const events={addEventListener:(name,fn)=>handlers[name]=fn};
 const document={...events,activeElement:{},querySelector:()=>document.dialog};
 const state={now:0,linked:false,frames:new Map(),serial:0,home:0,globe:[],model:[]};
 const api=Function('document','window','$','s',controls+`
 const V=(x,a,b)=>Math.max(a,Math.min(b,x)),finite=Number.isFinite;
 const performance={now:()=>s.now};
 let tab='flight',playing=false,rate=1,seconds=100,lastTick=0;
 const requestAnimationFrame=fn=>{s.frames.set(++s.serial,fn);return s.serial};
 const cancelAnimationFrame=id=>s.frames.delete(id);
 const Model={moveKeys:(...args)=>s.model.push(args)},Globe={moveKeys:(...args)=>s.globe.push(args)};
 const Cast={linked:()=>s.linked},playback=()=>!s.live,timeRows=()=>[{met:-60},{met:82000}];
 const render=()=>{};
 installShortcuts();
 return {select:t=>tab=t,setup:(r,t,play)=>{rate=r;seconds=t;playing=play},read:()=>[seconds,playing]};
 `)(document,events,$,state);
 $('focus').onclick=()=>state.home++;
 function key(key,options={},kind='keydown'){
  let taken=false;
  handlers[kind]({target:document.activeElement,key,preventDefault(){taken=true},...options});
  return taken;
 }
 function frame(ms){
  state.now+=ms;
  const callbacks=[...state.frames.values()];state.frames.clear();
  for(const fn of callbacks)fn(state.now);
 }
 return {key,up:k=>key(k,{},'keyup'),frame,$,handlers,document,...api,...state,state};
}
function distance(fps,keys){
 const a=setup();
 for(const key of keys)assert(a.key(key));
 for(let i=0;i<fps;i++){
  if(i%3===1)a.key(keys[0],{repeat:true});
  a.frame(1000/fps);
 }
 for(const key of keys)a.up(key);
 for(let i=0;i<fps;i++)a.frame(1000/fps);
 assert.equal(a.frames.size,0);
 return a.globe.reduce((n,[x,y])=>n+Math.hypot(x,y),0);
}
const base=distance(60,'w');
assert(base>.9&&base<1.1);
for(const fps of [30,60,90,120,144])for(const keys of ['w','a','s','d','wd','as']){
 assert(Math.abs(base-distance(fps,keys))<.001);
}
const a=setup();
a.key('D',{shiftKey:true});a.frame(16);
assert(a.globe.at(-1)[0]>0&&a.globe.at(-1)[2]);
assert(a.key('Home'));assert.equal(a.state.home,1);assert.equal(a.frames.size,0);
a.key('a');a.up('a');a.frame(16);assert(a.globe.at(-1)[0]<0);
for(const event of ['blur','visibilitychange','pagehide','focusin','pointerdown']){
 a.key('s');a.frame(16);a.handlers[event]();assert.equal(a.frames.size,0);
}
a.select('vehicle');a.key('s');a.frame(16);assert(a.model.at(-1)[1]>0);
a.select('flight');a.frame(16);assert.equal(a.frames.size,0);
for(const speed of [1,10,60,300,1200])for(const play of [false,true]){
 a.setup(speed,7000,play);assert(a.key('ArrowLeft'));assert.deepEqual(a.read(),[7000-5*speed,play]);
 assert(a.key('ArrowRight'));assert.deepEqual(a.read(),[7000,play]);
}
a.setup(10,81980,true);a.key('ArrowRight');assert.deepEqual(a.read(),[82000,false]);
a.setup(60,0,false);a.key('ArrowLeft');assert.deepEqual(a.read(),[-60,false]);
for(const options of [{metaKey:true},{altKey:true},{ctrlKey:true},{isComposing:true},{target:{isContentEditable:true}},{target:{closest:()=>true}}]){
 assert(!a.key('w',options));assert(!a.key('ArrowRight',options));
}
a.document.dialog=true;assert(!a.key('a'));assert(!a.key('ArrowLeft'));a.document.dialog=false;
a.$('watch').hidden=false;assert(!a.key('ArrowRight'));a.$('watch').hidden=true;
a.state.live=true;assert(!a.key('ArrowRight'));
a.state.linked=true;assert(!a.key('ArrowLeft'));
const video=a.$('video');Object.assign(video,{duration:120,currentTime:23,playbackRate:1});
a.$('scrub').hidden=false;assert(a.key('ArrowLeft'));assert.equal(video.currentTime,18);
video.srcObject={};assert(!a.key('ArrowRight'));assert.equal(video.currentTime,18);
console.log('WASD movement, 30–144 Hz, focus protection, time bounds, rate scaling and linked sources passed.');
