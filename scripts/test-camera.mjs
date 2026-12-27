import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const src=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
const wrap=x=>((x+540)%360+360)%360-180;
const V=(x,a,b)=>Math.max(a,Math.min(x,b));
const noop=()=>{};
const widgets={},$=k=>widgets[k]??={setAttribute(a,b){this[a]=b},classList:{toggle:noop},setPointerCapture:noop,addEventListener(k,fn){this["on"+k]=fn},getBoundingClientRect:()=>({left:0,top:0})};
const code=src.split('const Globe=')[0]+src.slice(src.indexOf(' function viewFor'),src.indexOf(' // Project local east'))+
src.slice(src.indexOf(' let interacting='),src.indexOf(' for(let key of [\'past\''))+`
const W=1280,H=600,mode='live',d=Math.PI/180,pi=Math.PI,el=$('world'),finite=Number.isFinite;
function paint(){}
const pad={lat:25.99683,lon:-97.158038,alt:93};const pinSite=pad;
const shown={current:{lat:26,lon:-97,alt:140000}},chase={target:shown.current,t:450};
let zoom=1,follow=true,automatic=true,heading=0,tilt=.65,r=600,focusHeight=140000,dirty=false,sight=null,manualScale=1,lat=26,lon=-97,viewingImpact=false,frameTime=0,orbitDrag=false;
`;
const body=code.slice(code.indexOf('const W=1280'));
const setup=code.slice(0,code.indexOf('const W=1280'));
const {FlightView:F,read,fly,el,moveKeys}=new Function('$','V','wrap',body+setup+`
return {FlightView,fly,el,moveKeys,read:()=>({lat,lon,zoom,manualScale,follow,automatic,tilt,heading,focusHeight})}
`)($,V,wrap);
for(const lat of [-75,0,26,89])for(const tilt of [0,.4,1.1])for(const yaw of [0,1.3,-3.12]){
 const axes=F.frame(lat,178,tilt,yaw);
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)assert(Math.abs(F.dot(axes[i],axes[j])-(i===j?1:0))<1e-9);
 const r=1e8;
 const at=(la,lo)=>{const normal=F.frame(la,lo)[2];return [r*F.dot(axes[0],normal),-r*F.dot(axes[1],normal)]};
 const p=F.pan(lat,178,tilt,yaw,r,54,21);
 const [x,y]=at(lat,178),[xx,yy]=at(p.lat,p.lon);
 assert(Math.abs(x-xx-54)<.03&&Math.abs(y-yy-21)<.03);
}
for(let i=0;i<12;i++)$('zoomIn').onclick();
fly(500);fly(700);assert(read().manualScale>6&&read().zoom>48&&read().follow);
const before=read();
el.onpointerdown({pointerId:1,clientX:0,clientY:0,button:0});
el.onpointermove({pointerId:1,clientX:50,clientY:40});
const free=read();
assert(free.automatic&&!free.follow&&free.tilt>0&&free.focusHeight===0&&free.zoom===before.zoom);
assert(free.lon<before.lon&&free.lat>before.lat);
fly(1000);assert.deepEqual(read(),free);
el.onpointermove({pointerId:1,clientX:160,clientY:100,shiftKey:true});
assert(read().heading>free.heading&&read().tilt<free.tilt&&read().lat===free.lat&&read().lon===free.lon);
el.onpointerup({pointerId:1});
const center=read();
for(let i=0;i<60;i++){
 $(i<30?'zoomOut':'zoomIn').onclick();
 const state=read();
 assert.equal(state.lat,center.lat);assert.equal(state.lon,center.lon);
 const pose=F.viewPose(state.follow,state.tilt,state.focusHeight,state.zoom);
 assert.equal(pose.offset,Math.sin(pose.angle));
}
for(const altitude of [0,35000,264000,400000]){
 for(const z of [.62,1,1.8,2,6,50,100,5000,100000]){
  const v=F.viewPose(false,1.36,altitude,z);
  assert.equal(v.offset,Math.sin(v.angle));
  if(z>=3)assert(v.angle>1.3);
  for(const yaw of [0,1.1,-2.83]){
   const radius=270*z;
   const anchor=F.groundAt(26,-97,yaw,v,radius,48,27);
   const target=F.viewPose(false,1.36,0,z*1.6);
   const shifted=F.anchorCenter(anchor,yaw,target,radius*1.6,129,84);
   const again=F.groundAt(shifted.lat,shifted.lon,yaw,target,radius*1.6,129,84);
   assert(Math.abs(again.lat-anchor.lat)<1e-9&&Math.abs(again.lon-anchor.lon)<1e-9);
  }
 }
}
$('starbaseHome').onclick();
const home=read();
assert(!home.follow&&home.tilt>0&&home.lat===25.99683);
$('autoCam').onclick();assert(!read().follow&&!read().tilt);
$('autoCam').onclick();assert.deepEqual(home,read());
const hit=(x,y)=>{
 const {lat,lon,tilt,zoom,heading}=read();
 return F.groundAt(lat,lon,heading,F.viewPose(false,tilt,0,zoom),600*.448*zoom,x,y);
};
const pin=$('starbasePin');
pin.getBoundingClientRect=()=>({left:634.5,top:294.5,width:11,height:11});
for(let i=0;i<10;i++)pin.onwheel({clientX:639,clientY:300,deltaY:-250,preventDefault:noop});
assert(read().zoom>100000&&Math.abs(read().lon-home.lon)<1e-10&&Math.abs(read().lat-home.lat)<1e-10);
$('starbaseHome').onclick();
const marked=hit(140,54);
for(let i=0;i<44;i++){
 el.onwheel({clientX:780,clientY:354,deltaY:-100,preventDefault:noop});
}
assert(read().zoom>3000000);
const final=hit(140,54);
assert(Math.abs(final.lat-marked.lat)<1e-9&&Math.abs(final.lon-marked.lon)<1e-9);
$('starbaseHome').onclick();
for(let i=0;i<17;i++)$('zoomIn').onclick();
assert(read().zoom>3000000&&read().lon===home.lon&&read().lat===home.lat);
$('starbaseHome').onclick();
el.onpointerdown({pointerId:2,clientX:550,clientY:310,button:0});
el.onpointerdown({pointerId:3,clientX:730,clientY:310,button:0});
const start=hit(0,10);
el.onpointermove({pointerId:3,clientX:850,clientY:350});
const end=hit(60,30);
assert(read().zoom>home.zoom&&Math.abs(start.lon-end.lon)<1e-9&&Math.abs(start.lat-end.lat)<1e-9);
el.onpointerup({pointerId:2});el.onpointerup({pointerId:3});
$('starbaseHome').onclick();
function pairStart(){
 for(const [id,x] of [[1,540],[2,740]])el.onpointerdown({pointerId:id,clientX:x,clientY:300,button:0,pointerType:'touch'});
}
function pairEnd(){for(const pointerId of [1,2])el.onpointerup({pointerId})}
function touch(pointerId,clientX,clientY){el.onpointermove({pointerId,clientX,clientY,pointerType:'touch'})}
pairStart();touch(1,540,245);touch(2,740,245);
assert(read().tilt>home.tilt);
assert.equal(read().heading,0);assert.equal(read().zoom,home.zoom);
assert.equal(read().lat,home.lat);assert.equal(read().lon,home.lon);
pairEnd();$('starbaseHome').onclick();pairStart();
touch(1,640,200);touch(2,640,400);
assert(Math.abs(read().heading+Math.PI/2)<1e-9);
assert(Math.abs(read().lat-home.lat)<1e-9&&Math.abs(read().lon-home.lon)<1e-9);
pairEnd();
console.log('Parallel two-touch tilt and clockwise twist verified.');
console.log('Starbase, 3D toggle, cursor zoom, buttons and two-touch pinch verified.');
let spin={lat:89.99,lon:-120,heading:.346};
for(let j=0;j<450;j++){
 const old=F.frame(spin.lat,spin.lon,0,spin.heading);
 spin=F.rotateEarth(spin.lat,spin.lon,spin.heading,275,13,28);
 const next=F.frame(spin.lat,spin.lon,0,spin.heading);
 assert(Math.abs(F.dot(old[2],next[2])-Math.cos(Math.hypot(13,28)/275))<1e-10);
 assert(F.dot(old[0],next[0])>.99);
}
$('focus').onclick();
assert(read().follow&&read().automatic&&read().lon===-97&&read().manualScale===1);
console.log('Projection, 3D pan, orbit, deep zoom and recenter passed.');
const axes=F.frame(25.75,-96.78,.98,1.05),r=300000;
const aim=F.surfaceCenter(axes,r,0,r*Math.sin(.98)*(1+78000/6371000));
assert(Math.abs(aim.lat-25.75)>.2&&Math.abs(aim.lon+96.78)>.2);
const normal=F.frame(aim.lat,aim.lon)[2];
assert(Math.abs(F.dot(normal,axes[1])-Math.sin(.98)*(1+78000/6371000))<1e-10);
console.log('High altitude free-camera ground intersection verified.');
const groundWindow=new Function('FlightView','V','const pi=Math.PI,d=pi/180;'+src.slice(src.indexOf('function regionWindow'),src.indexOf('function regionalImage'))+
  'return (W,H,lat,lon,tilt,heading,h,r)=>{const X=W*.51,Y=H*.514+r*Math.sin(tilt)*(1+h/6371000),axes=FlightView.frame(lat,lon,tilt,heading),ground=FlightView.surfaceCenter(axes,r,W/2-X,Y-H/2);'+src.slice(src.indexOf('function viewport()'),src.indexOf('async function buildMosaic'))+
  ';return [viewport(),neededRegion()]}')(F,V);
for(const heading of [0,.25,-1,2.4])for(const tilt of [0,.5,1,1.22]){
 for(const [height,radius] of [[35400,36500],[23900,64000],[78000,140000]]){
  const [v,a]=groundWindow(1280,736,26,-97.15,tilt,heading,height,radius);
  assert(v.west*a.n-a.x>=.99&&a.x+a.w-v.east*a.n>=.99);
  assert(v.north*a.n-a.y>=.99&&a.y+a.h-v.south*a.n>=.99);
  assert(a.h<=11&&a.w<=11);
 }
}
console.log('Tile margins checked at all three reported free camera heights.');

$('starbaseHome').onclick();
const startKeys=read();
moveKeys(.05,0,false);assert(read().lon>startKeys.lon&&!read().follow);
moveKeys(0,-.05,false);assert(read().lat>startKeys.lat);
const pivot=read();
moveKeys(.05,-.05,true);
assert(read().heading>pivot.heading&&read().tilt>pivot.tilt);
assert.equal(read().lat,pivot.lat);assert.equal(read().lon,pivot.lon);
console.log('Keyboard camera directions and Shift pivot verified.');

// The Earth disc must clear the attitude and telemetry panels at both
// default zoom and the automatic orbital view. Check real tablet layouts.
for(const [w,h,controls,boxes] of [
 [1180,788,62,[{x:894,y:18,h:229},{x:894,y:259,h:312}]],
 [1024,740,62,[{x:757,y:15,h:192},{x:757,y:219,h:275}]],
 [1536,1025,67,[{x:1175,y:23,h:296},{x:1175,y:331,h:396}]],
 [820,1180,57,[{x:554,y:74,h:215},{x:554,y:708,h:320}]],
 [390,844,94,[{x:210,y:550,h:149},{x:10,y:384,h:330}]],
 [1920,1080,72,[{x:1482,y:28,h:308},{x:1482,y:348,h:412}]],
 [3840,2160,80,[{x:3402,y:28,h:360},{x:3402,y:400,h:510}]]
]){
 const unit=Math.min(w*(w<620?.415:.441),h*(w<620?.384:.448));
 const orbit=h*6371000/(16500000*unit);
 for(const visible of [boxes.slice(0,1),boxes]){
  const fit=F.hudFrame(w,h,visible,controls);
  for(const z of [1,orbit]){
   const {x,y,r}=F.hudProjection(w,h,unit,z,fit);
   assert(x-r>=controls&&y-r>=0&&y+r<=h&&r>0);
   for(const b of visible){
    const dist=Math.hypot(Math.max(0,b.x-x),Math.max(0,b.y-y,y-b.y-b.h));
    assert(dist>=r+15,`${w} × ${h} instrument clearance ${dist-r}`);
   }
  }
  let last=0;
  for(let z=.62;z<7;z+=.02){
   const {r}=F.hudProjection(w,h,unit,z,fit);
   assert(r>last);last=r;
  }
  assert.deepEqual(F.hudProjection(w,h,unit,50,fit),{x:w/2,y:h/2,r:50*unit});
 }
 assert.deepEqual(F.hudProjection(w,h,unit,1,null),{x:w/2,y:h/2,r:unit});
}
console.log('HUD clearance, full-screen surface zoom and unobstructed camera checks passed.');

// With both top instruments and a full-width phone ribbon, Earth
// should fit between them and remain horizontally centered.
for(const [w,h,top,bottom] of [[320,568,180,147],[355,715,170,160],[390,844,192,175],[430,932,212,189]]){
 const fit=F.hudFrame(w,h,[{x:w*.56,y:66,h:top-66},{x:10,y:66,h:top-66},{x:0,y:h-bottom,h:bottom}],0);
 assert.equal(fit.cx,w/2);
 assert(fit.cy-fit.limit>=top+15&&fit.cy+fit.limit<=h-bottom-15);
 assert(fit.limit>w*.3);
}
