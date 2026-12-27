import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const read=f=>readFile(new URL('../tracker/deck/'+f,import.meta.url),'utf8');
const [src,html]=await Promise.all(['console.js','index.html'].map(read));
const css=await read('deck.css');
assert(!/hudDetails[^{]*\{[^}]*(?:--diam|--dial):/.test(css),'Expansion must keep both gauge sizes');
assert(html.indexOf('id="engineReadout"')<html.indexOf('id="hudGauges"'));
const controls=await read('mission-timeline.js')+'\n'+src.slice(src.indexOf('function broadcastTime('),src.indexOf('function installShortcuts()'));
const install=Function('window','document','$','Model','Globe','icon',controls+"let tab='flight',mode='replay',playing=false,seconds=1000,lastTick=0;const met=String,fetch=async()=>({ok:false}),Attitude={catchTime:81147.2},Cast={linked:()=>false},MutationObserver=window.MutationObserver,playback=()=>mode==='replay'||mode==='plan',timeRows=()=>[{met:-60},{met:81129}],render=()=>{},requestAnimationFrame=()=>1,cancelAnimationFrame=()=>{};installGlobeFullscreen();return {broadcastTime,broadcastMarkers,broadcastGauge,scrubTime,read:()=>[seconds,playing],setPlaying:p=>playing=p}");
for(const kind of ['native','denied','unsupported','webkit']){
 const events={},register=(name,fn)=>events[name]=fn,registry={},attrs={};
 const make=()=>{const classes=new Set();return {textContent:'',children:[],replaceChildren(...els){this.children=els},getAttribute(k){return attrs[this.id+k]},
  contains(el){return el===this},clientWidth:500,style:{setProperty(){}},addEventListener(n,fn){this['on'+n]=fn},setPointerCapture(){},hasPointerCapture(){return true},
  hidden:true,isConnected:true,classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k),contains:k=>classes.has(k)},
  focus(){document.activeElement=this},setAttribute(k,v){attrs[this.id+k]=v},
  before(marker){marker.prev=this.parent},replaceWith(el){el.parent=this.prev},append(el){el.parent=this}
 }};
 const $=id=>registry[id]??=(assert(html.includes('id="'+id+'"'),id),Object.assign(make(),{id}));
 const root=make(),outer=make(),docEvents={addEventListener:register};
 const document={...docEvents,documentElement:root,activeElement:$('globeFull'),querySelectorAll:()=>[outer],
  createElement:()=>({style:{}}),createComment:make,querySelector:()=>null};
 let refresh;const window={...docEvents,MutationObserver:class{constructor(cb){refresh=cb}observe(){}disconnect(){}},scrollY:119,scrollTo:(x,y)=>assert.equal(y,119)};
 const view={paint(){}};
 if(kind==='native'){
  root.requestFullscreen=async()=>{document.fullscreenElement=root;events.fullscreenchange()};
  document.exitFullscreen=async()=>{document.fullscreenElement=null};
 }else if(kind==='denied')root.requestFullscreen=async()=>{throw Error('Unsupported')};
 else if(kind==='webkit'){
  root.webkitRequestFullscreen=()=>{document.webkitFullscreenElement=root;events.webkitfullscreenchange()};
  document.webkitExitFullscreen=()=>{document.webkitFullscreenElement=null};
 }
 const originals=['mission','play','rate','stageSwitch','imageCredit'].map(id=>Object.assign($(id),{parent:outer}));
 const {broadcastTime,broadcastMarkers,broadcastGauge,scrubTime,read,setPlaying}=install(window,document,$,view,view,String);
 assert(!html.includes('hudProfile'));
 assert.equal(scrubTime(25,250,500,-60,81129),81129);
 assert.equal(scrubTime(25,-250,500,-60,81129),-60);
 assert.equal(scrubTime(25,-10,500,-60,81129),23);
 assert.equal(broadcastTime('T−00:00:11'),null);
 assert.equal(broadcastTime('T−00:00:10'),-10);
 assert.equal(broadcastTime('T-00:00:01'),-1);
 assert.equal(broadcastTime('Hold · T−00:00:10'),null);
 assert.equal(broadcastTime('Hold · T+00:00:00'),null);
 assert.equal(broadcastTime('T+00:00:00'),0);
 assert.equal(broadcastTime('T+22:32:18'),81138);
 const labels=broadcastMarkers(122,[[0,'Liftoff'],[58,'Max Q'],[141,'Cutoff'],[144,'Sep'],[600,'Coast']]);
 assert.deepEqual(labels.filter(e=>e.show).map(e=>e.name),['Max Q','Cutoff']);
 assert.deepEqual(labels.map(e=>e.name),['Liftoff','Max Q','Cutoff','Sep']);
 assert(labels.every(e=>e.x>=0&&e.x<=100&&e.y>=0&&e.y<=100));
 const field=(label,text,unit)=>({querySelector:k=>({label:{textContent:label},strong:{firstChild:{textContent:text}},em:{textContent:unit}})[k]});
 assert.equal(broadcastGauge(field('Fixes recorded','123',''),'Speed').text,'N/A');
 assert.equal(broadcastGauge(field('Reported speed','15,000','km/h'),'Speed').fill,50);
 assert(Math.abs(broadcastGauge(field('Altitude','100','m'),'Altitude').fill-broadcastGauge(field('Altitude','0.1','km'),'Altitude').fill)<1e-10);
 $('mission').textContent='T−00:01:00';
 $('metrics').children=[field('Altitude','54.2','km'),field('Derived speed','5,793','km/h')];
 for(const leave of ['button','escape','browser']){
  $('globeFull').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert(root.classList.contains('globeFull')&&outer.inert);
  assert.equal($('mission').parent,$('hudTime'));
  assert.equal(document.activeElement,$('world'));
  const tools=$('cameraTools');
  tools.onclick();
  assert.equal(attrs['cameraToolsaria-expanded'],'true');
  events.pointerdown({target:$('cameraRow')});
  assert($('layout').classList.contains('toolsOpen'));
  events.keydown({key:'Escape',preventDefault(){}});
  assert(!$('layout').classList.contains('toolsOpen'));
  assert.equal(document.activeElement,tools);
  assert(root.classList.contains('globeFull'));
  tools.onclick();events.pointerdown({target:$('world')});
  assert.equal(attrs['cameraToolsaria-expanded'],'false');
  assert.equal($('play').parent,$('hudPlayback'));
  assert.equal($('hudTime').parent,$('padClock'));
  $('mission').textContent='T+00:02:14';refresh();
  assert($('layout').classList.contains('airborne'));
  assert.equal($('hudTime').parent,$('hudCenter'));
  assert.equal($('hudAltitudeValue').textContent,'54.2');
  assert.equal($('hudSpeedValue').textContent,'5793');
  assert(!html.includes('hudClockDigits')&&!html.includes('dialDigits'));
  $('location').textContent='675 m · T+00:00:20';refresh();
  assert($('location').classList.contains('hudDuplicate'));
  $('location').textContent='120.7 km · T+00:03:59 · held';refresh();
  assert(!$('location').classList.contains('hudDuplicate'));
  $('location').textContent='25.99° N / 97.17° W';refresh();
  assert(!$('location').classList.contains('hudDuplicate'));
  $('mission').textContent='T+00:06:00';refresh();
  assert.deepEqual($('hudEvents').children.map(el=>el.textContent),['Booster landing burn','SECO']);
  $('mission').textContent='T+00:02:14';refresh();

  const center=$('hudCenter'),e=x=>({pointerId:1,button:0,target:center,clientX:x});
  for(const on of [false,true]){
   setPlaying(on);
   const start=read()[0];
   center.onpointerdown(e(240));center.onpointermove(e(260));
   assert.equal(read()[1],false);
   center.onpointerup({...e(260),type:'pointerup'});
   assert(read()[0]>start);assert.equal(read()[1],on);
   center.onpointerdown(e(240));center.onpointerup({...e(239),type:'pointerup'});
   assert.equal(read()[1],on);
   center.onpointerdown(e(240));center.onpointerup({...e(220),type:'pointerup'});
   assert.deepEqual(read(),[start,on]);
  }
  $('hudGauges').onclick();assert($('layout').classList.contains('hudDetails'));
  assert.equal(attrs['hudGaugesaria-expanded'],'true');
  $('hudGauges').onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});
  assert.equal(attrs['hudGaugesaria-expanded'],'false');
  $('hudGauges').onclick();
  $('mission').textContent='T−00:00:04';refresh();
  assert.equal($('hudTime').parent,$('hudCenter'));
  $('mission').textContent='T−00:00:11';refresh();
  assert.equal($('hudTime').parent,$('padClock'));
  assert(!$('layout').classList.contains('hudDetails'));
  $('hudToggle').onclick();assert($('layout').classList.contains('hudOff'));
  $('hudToggle').onclick();assert.equal(attrs['hudTogglearia-pressed'],'true');
  if(leave==='browser'&&kind==='native'){
   document.fullscreenElement=null;events.fullscreenchange();
  }else if(leave==='escape')events.keydown({key:'Escape',preventDefault(){}});
  else $('globeFull').onclick();
  assert(!root.classList.contains('globeFull')&&!outer.inert);
  assert(originals.every(el=>el.parent===outer));
  assert.equal(document.activeElement,$('globeFull'));
  assert.equal(attrs['globeFullaria-pressed'],'false');
 }
}
console.log('Fullscreen, HUD visibility, focus, playback control restoration and fallback paths passed.');

// Check the threshold and verify an interrupted handoff cannot leave
// motion running on the restored clock, including on reduced-motion devices.
const launch=Function('window','$','playback','Cast','rate',controls+';return launchTransition');
const calls=[];
const el=()=>{const classes=new Set();return {style:{setProperty(){}},
 classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
 getBoundingClientRect:()=>({left:10,top:20,width:170,height:50}),
 animate(frames,options){const a={frames,options,cancel(){this.cancelled=true}};calls.push(a);return a}
}};
const nodes={},get=k=>nodes[k]??=el(),box=el(),mission=el();
let reduced=false;
const transition=launch({matchMedia:()=>({matches:reduced})},get,()=>true,{linked:()=>false},1)(box,mission);
const reveal=transition.prepare(-10);
assert(get('readout').classList.contains('departing'));
mission.getBoundingClientRect=()=>({left:500,top:710,width:205,height:50});
reveal();
assert.equal(calls.length,6);
assert.match(calls[1].frames[0].transform,/translate\(-/);
for(const a of calls)a.onfinish();
assert(!box.classList.contains('launchReveal'));
assert(!get('readout').classList.contains('departing'));
transition.prepare(-8)();transition.clear();
assert(calls.slice(6).every(a=>a.cancelled));
assert.equal(transition.prepare(120),null);
reduced=true;assert.equal(transition.prepare(-10),null);
console.log('Launch animation, clean cancellation and reduced motion passed.');
assert(css.includes('#layout.immersive.airborne:not(.hudOff) #engineReadout:not([hidden])'));
assert(!html.includes('aria-controls="hudAngles hudRates hudSource engineReadout"'));
{
 const host={dataset:{}},hud=await read('hud.js');
 const engines=Function('$',hud.slice(hud.indexOf('const Engines='))+';return Engines')(()=>host);
 engines.draw({shipKnown:31,shipLit:1,shipRing:19,boosterKnown:7,boosterLit:0,boosterRing:0});
 assert.match(host.innerHTML,/Propellant: 19%/);
 assert.match(host.innerHTML,/Propellant: 0%/);
 engines.draw(null);assert(host.hidden&&!host.innerHTML);
}
