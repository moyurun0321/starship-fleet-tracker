import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [orbit,math,coast,plan,json]=await Promise.all(['orbit.js','deck/attitude.js','deck/coast.js','deck/forecast.js','data/flight15.json'].map(f=>readFile(new URL('../tracker/'+f,import.meta.url),'utf8')));
const pad={lat:25.99683,lon:-97.158038,alt:93};
const html=await readFile(new URL('../tracker/deck/index.html',import.meta.url),'utf8');
let span=Number(html.match(/id="orbits"[^>]*>.*?<option value="(\d+)" selected>/)?.[1]);
assert.equal(span,4);
const {Orbit,Plan16,Cutoff,recordedShip}=new Function('$','finite','launchPad','gpsSec',
 orbit+math+coast+plan.split('let forecastRows')[0]+';return {Orbit,Plan16,Cutoff,recordedShip}')(k=>({value:k==='orbits'?span:'auto'}),Number.isFinite,pad,315964782);
const data=JSON.parse(json).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,gps:met}));
const rows=Plan16.build(data,Plan16.nominal);
function predict(t,archive=false){
 const track=archive?data:rows;
 const v=recordedShip(track,t,0);
 return Cutoff.estimate(v,t,v?.velocity,archive?'Flight 15':'Flight 16',track);
}
for(const t of [1,25,58,138,139,141,205,380,487,488,489,550,600,1100,1555,1556,1576,1640,12461,14036,56296.2028,77727,77737,79801,81000,81111,81126]){
 const path=predict(t);
 assert(path,'Missing '+t);
 assert(path.points.every((p,i)=>p.alt>=0&&(!i||p.dt>path.points[i-1].dt)));
 if(t>=1576&&t<77727)assert(!path.impact,'False orbital impact at '+t);
 if(t<1556||t>=77737){
  assert.equal(path.impact?.alt,0,'Crossing at '+t);
  assert.equal(path.points.at(-1),path.impact);
 }
}
for(const a of [false,true]){
 const coast=predict(600,a);
 assert(coast.fit);assert(coast.impact.lon>60&&coast.impact.lon<105&&coast.impact.lat<0);
 assert(coast.impact.dt>1800);
}
assert(predict(81129).impact);assert(predict(81166.8,true).impact);
for(const alt of [150,105.1,100.01,100,99,0]){
 const v={...pad,alt,spd:0};
 const projected=Cutoff.estimate(v,81180,null,'Live');
 assert.equal(!!projected?.impact,alt>100,'Cutoff at '+alt);
}
assert(Cutoff.estimate({...pad,alt:97},1,{horizontal:0,vz:5},'Live').impact);
assert(!predict(82206.8,true));
// Synthetic grazing orbit. Drag accumulates over several perigee passes.
const q={lat:0,lon:0,alt:250000},east={horizontal:7231.5,bearing:90,vz:0};
const late=Cutoff.estimate(q,6500,east,'Live');
assert(late.impact.dt>3*late.period&&late.impact.dt<4*late.period);
assert.equal(late.points.at(-1),late.impact);
assert(late.points.slice(0,-1).every(p=>p.alt>0));
assert.equal(Orbit.coast(q,east,null,3000).impact.dt,late.impact.dt);
for(span of [1,2,3]){
 const short=Cutoff.estimate(q,6500,east,'Live');
 assert.equal(short.impact,null);assert.equal(short.groundCrossing.dt,late.impact.dt);
 assert.equal(short.points.at(-1).dt,span*short.period);
}
span=9;
assert.equal(Cutoff.span(),4);
const capped=Orbit.coast(q,{...east,horizontal:7250},86400,3000,9);
assert.equal(capped.points.at(-1).dt,4*capped.period);
span=4;const four=predict(6500);
assert(!four.impact);assert.equal(four.groundCrossing,null);assert(Math.abs(four.points.at(-1).dt/four.period-4)<1e-6);
const v={...pad,alt:500},drop=Orbit.coast(v,{horizontal:0,vz:-10},null,0);
assert(drop.impact.dt>8&&drop.impact.dt<10);
assert(!Orbit.coast({...v,held:true},{horizontal:0,vz:-10},null,0));
console.log('Launch, staging, coast, no-insertion, orbital, deorbit, entry, catch and horizon tested.');
const globe=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
const splitForecast=Function(globe.slice(globe.indexOf(' function splitForecast'),globe.indexOf(' function drawForecast'))+';return splitForecast')();
for(const [route,n] of [[late,4],[four,4],[drop,1],[predict(600),1]]){
 const arcs=splitForecast(route);
 assert.equal(arcs.length,n);
 assert.equal(arcs.at(-1).at(-1),route.points.at(-1));
 for(let i=1;i<n;i++)assert.equal(arcs[i-1].at(-1),arcs[i][0]);
 assert.deepEqual(arcs.flatMap((a,i)=>i?a.slice(1):a),route.points);
}
console.log('Numbered orbital arcs stay continuous and terminate at the first crossing.');

// Exercise both ground paths, the vertical guide and the footprint with the same canvas state.
const alphas=[],noop=()=>{},ink=()=>alphas.push(ctx.globalAlpha);
let saved,pressed=true;
const ctx={globalAlpha:1,save(){saved=this.globalAlpha},restore(){this.globalAlpha=saved},
 beginPath:noop,moveTo:noop,lineTo:noop,arc:noop,stroke:ink,fill:ink};
const control={hidden:true,getAttribute:()=>String(pressed)};
const drawGround=new Function('c','$','trace',
 'const pi=Math.PI,W=600,H=450,project=()=>[50,50,true],clipSegment=()=>[50,20,50,50];'+
 globe.slice(globe.indexOf(' function drawGround('),globe.indexOf(' let cachedRoute='))+
 'return drawGround;')(ctx,()=>control,ink);
const crossing={groundCrossing:{},points:[{alt:0}]};
for(const [alt,opacity] of [[150,1],[50000,1],[62500,.75],[75000,.5],[87500,.25],[100000,0],[207900,0],[75000,.5],[49000,1],[null,0]]){
 alphas.length=0;
 drawGround({alt},crossing,[{alt:2000}]);
 assert.equal(control.hidden,!opacity);
 assert.deepEqual(alphas,opacity?Array(8).fill(opacity):[]);
 assert.equal(ctx.globalAlpha,1);
}
alphas.length=0;
drawGround({alt:45000},four,[]);
assert(control.hidden);
pressed=false;
drawGround({alt:45000},crossing,[]);
assert(!control.hidden);
assert.equal(alphas.length,0);
const atScreenshot=recordedShip(rows,748,0);
assert(atScreenshot.alt>100000);
pressed=true;
drawGround(atScreenshot,predict(748),[]);
assert(control.hidden&&alphas.length===0);
console.log('Ground fade and Flight 16 T+12:28 checked at',atScreenshot.alt/1000,'km.');
