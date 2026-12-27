// Exercise the map drawing code without a GPU. Count path submissions and
// measure CPU preparation separately from rasterization or monitor FPS.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const read=name=>readFile(new URL('../tracker/'+name,import.meta.url),'utf8');
const [src,orbit,math,plan,raw]=await Promise.all(['deck/globe.js','orbit.js','deck/attitude.js','deck/forecast.js','data/flight15.json'].map(read));
const {Orbit,recordedShip,Plan16}=Function('launchPad','gpsSec',orbit+math+plan.split('let forecastRows')[0]+';return {Orbit,recordedShip,Plan16}')({lat:25.99683,lon:-97.158038,alt:93},315964782);
const rows=Plan16.build(JSON.parse(raw).rows.map(([met,alt,lat,lon])=>({met,lat,lon,alt})),Plan16.nominal);
const aim=recordedShip(rows,4328,0);
const route=Orbit.coast(aim,aim.velocity,null,3000,4);
assert(route.points.length>1000);
const noop=()=>{};
const fields={},$=key=>fields[key]??={classList:{contains:()=>false},style:{setProperty:noop},setAttribute:noop,getAttribute:()=>null};
let calls=0,distance=0,px,py,labels=0;
const ctx={measureText:s=>({width:7*s.length}),beginPath:noop,setLineDash:noop,save:noop,restore:noop,stroke:noop,fill:noop,arc:noop,translate:noop,
 fillText(){labels++},moveTo(x,y){px=x;py=y},lineTo(x,y){calls++;distance+=Math.hypot(x-px,y-py);px=x;py=y}};
function make(code){
 const modern=code.includes('function clipSegment(');
 const start=modern?' function clipSegment(':' function path(arr';
 const lib=code.split('const Globe=')[0]+code.slice(code.indexOf(' function project(q,'),code.indexOf('// Keep a global base'))+
 code.slice(code.indexOf(start),code.indexOf(' function marker(v,main)'));
 return Function('$','c','route','aim',lib+`
 const W=1280,H=616,X=640,Y=308,pi=Math.PI,d=pi/180,dot=FlightView.dot;
 const paint=()=>{},observingSite=null,Cutoff={duration:String},pad={lat:25.99683,lon:-97.158038,alt:93};const pinSite=pad;
 let axes,r,interacting=false;
 return (zoom,lat,lon,moving,forecast=route,ship=aim)=>{
  axes=FlightView.frame(lat,lon);r=275*zoom;interacting=moving;drawForecast(forecast,ship);
  return ${modern?'badgeAt.slice()':'[]'};
 }`)($,ctx,route,aim);
}
function check(code,modern){
 const draw=make(code);
 calls=distance=labels=0;
 const first=draw(1,12,-175,false);
 assert(labels>0);
 if(modern){
  for(let i=0;i<60;i++){
   const indices=draw(1,12+i*.25,-175+i*.5,true);
   assert.deepEqual(indices,first);
  }
 }
 calls=distance=labels=0;
 draw(5000,aim.lat,aim.lon,false);
 console.log('Deep zoom drawn segments',calls,'length in pixels',Math.round(distance));
 if(modern){assert(calls>0&&calls<20);assert(distance<=4000)}
 for(const z of [1,5000]){
  const start=performance.now();
  for(let i=0;i<125;i++)draw(z,aim.lat+i*.02/z,aim.lon+i*.03/z,true);
  console.log(z,'zoom, forecast preparation time (ms/frame)',((performance.now()-start)/125).toFixed(3));
 }
}
if(process.argv[2])check(await readFile(process.argv[2],'utf8'),false);
check(src,true);
const clip=Function(src.slice(src.indexOf(' function clipSegment'),src.indexOf(' function trace('))+';return clipSegment')();
assert.deepEqual(clip(-1000,30,1000,30,250,100),[0,30,250,30]);
assert.deepEqual(clip(15,500,15,-500,250,100),[15,100,15,0]);
assert.equal(clip(20,500,260,500,250,100),null);
// Hold the map over the Gulf like the Flight 15 screenshot at T+15:04:44.
// Refresh every four mission seconds (roughly 60x at 15 updates/second).
const coastCode=await read('deck/coast.js');
const archive=JSON.parse(raw).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,gps:met}));
const C=Function('Orbit','finite','$','recordedShip',coastCode+';return Cutoff')(Orbit,Number.isFinite,
 k=>({value:k==='orbits'?'4':'auto'}),recordedShip);
const capture=make(src);
let locations={},x0,y0;
ctx.translate=(x,y)=>{x0=x;y0=y};
ctx.fillText=id=>{locations[id]=[x0,y0]};
function snapshot(t,lon=-90,zoom=1.68,moving=false){
 const ship=recordedShip(archive,t,0);
 const forecast=C.estimate(ship,t,ship.velocity,'Flight 15',archive);
 locations={};
 const anchors=capture(zoom,23,lon,moving,forecast,ship);
 return {locations,anchors};
}
const t0=15*3600+4*60+44;
const initial=snapshot(t0);
assert.deepEqual(Object.keys(initial.locations),['1','2','3','4']);
for(let elapsed=4;elapsed<=600;elapsed+=4){
 const updated=snapshot(t0+elapsed);
 assert.deepEqual(updated.locations,initial.locations,'Label drift at +'+elapsed+' s');
}

fields.orbit3.onclick();
assert.deepEqual(snapshot(t0+600).locations,{'3':initial.locations[3]});
fields.orbit3.onclick();
assert.deepEqual(snapshot(t0+600).locations,initial.locations);
const pan=snapshot(t0+600,85,1.68,true);
assert.deepEqual(pan.anchors,initial.anchors);
const settled=snapshot(t0+600,85);
assert.notDeepEqual(settled.anchors,initial.anchors);
assert(Object.keys(settled.locations).length>0);
for(const [x,y] of Object.values(settled.locations)){
 assert(x>=18&&x<=1280-76&&y>=28&&y<=616-80);
}
console.log('Flight 15 at T+15:04:44, 150 forecast updates, highlighting and camera pan verified.');
