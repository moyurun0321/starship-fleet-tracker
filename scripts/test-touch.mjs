import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const load=f=>readFile(new URL('../tracker/deck/'+f,import.meta.url),'utf8');
const [model,globe]=await Promise.all([load('model.js'),load('globe.js')]);
const cn={setPointerCapture(){}};
const read=new Function('cn',`
let zoom=1,az=0,el=0;
const clamp=(x,l,h)=>Math.max(l,Math.min(x,h)),paint=()=>{};
${model.slice(model.indexOf('const contacts='),model.indexOf("cn.addEventListener('wheel'"))}
return ()=>[zoom,az,el,contacts.size]`)(cn);
const pointer=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY,button:0});
cn.onpointerdown(pointer(1,30,20));
cn.onpointerdown(pointer(2,80,20));
cn.onpointermove(pointer(2,130,20));
assert.deepEqual(read(),[2,0,0,2]);
cn.onpointerup(pointer(1));
cn.onpointermove(pointer(2,140,20));
assert.deepEqual(read(),[2,-.12,0,1]);
cn.onpointercancel(pointer(2));
assert.equal(read()[3],0);
const ui={},$=k=>ui[k]??={style:{},classList:{toggle(){}}};
const pins=new Function('$',`
let launchStandby,sight=null,lat,lon,heading,zoom,tilt,dirty,visible=true;
const paint=()=>{},detach=()=>{},turnMode=()=>{},W=420,H=390,project=()=>[200,210,visible];
${globe.slice(globe.indexOf('let observingSite='),globe.indexOf('function drawSight()'))}
return {setObserver,draw:(sky,front,idle=false)=>{launchStandby=idle?{mission:null}:undefined;sight=sky;visible=front;observerPin()},center:()=>[lat,lon]}`)($);
pins.setObserver({lat:0,lon:0});
pins.draw(true,true);assert($('observerPin').hidden);
pins.draw(null,true,true);assert($('observerPin').hidden);
pins.draw(null,true);assert(!$('observerPin').hidden);
pins.draw(null,false);assert($('observerPin').hidden);
$('observerHome').onclick();assert.deepEqual(pins.center(),[0,0]);
pins.setObserver(null);pins.draw(null,true);
assert($('observerPin').hidden&&$('observerHome').hidden);
console.log('Touch zoom, orbit handoff, marker visibility, recentering and removal passed.');
