import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const [orbit,shell,plan,archive,globe]=await Promise.all(['orbit.js','deck/console.js','deck/forecast.js','data/flight15.json','deck/globe.js'].map(f=>readFile(new URL('../tracker/'+f,import.meta.url),'utf8')));
const O=Function(orbit+';return Orbit')();
const rows=JSON.parse(archive).rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,id:'ship42'}));
const replay=O.revolutions(rows,1590,77757);
assert.equal(replay(1589),null);
assert.deepEqual(replay(1590),{current:1,completed:0,percent:0,estimated:false,ended:false});
assert.equal(replay(77756).current,15);
assert.equal(replay(77757).ended,true);
assert.equal(replay(81154).completed,14);
assert.equal(replay(81154).ended,true);
assert.equal(replay(4468).percent,53);
assert.equal(replay(4468).estimated,false);
// Circular equatorial orbit. Longitude advances more slowly than inertial phase.
const R=6378137+260000,n=Math.sqrt(3.986004418e14/R**3),period=2*Math.PI/n;
const series=Array.from({length:550},(_,i)=>({met:i*30,alt:260000,lat:0,lon:((170+i*30*(n-7.292115e-5)*180/Math.PI+180)%360)-180}));
const read=O.revolutions(series,0,Infinity);
for(const k of [1,2,3]){
 assert.equal(read(period*k-1).current,k);
 assert.equal(read(period*k+1).current,k+1);
}
assert.equal(O.revolutions(series.slice(200),0,Infinity)(6020).estimated,true);
assert.equal(O.revolutions(series.slice(200),0,Infinity)(5000),null);
assert.equal(O.revolutions(series.slice(0,4),0,Infinity)(135),null);
const Plan=Function('launchPad','gpsSec',plan.split('let forecastRows')[0]+';return Plan16')({lat:26,lon:-97,alt:93},0);
const prediction=Plan.build(rows,Plan.nominal);
const attitude=await readFile(new URL('../tracker/deck/attitude.js',import.meta.url),'utf8');
const camera=Function('finite','V',attitude+shell.slice(shell.indexOf('const launchPad='),shell.indexOf('let shipTrail='))+';return followCamera')(Number.isFinite,(x,l,h)=>Math.max(l,Math.min(h,x)));
const view=Function('chase','d','const W=1180,H=788;'+globe.slice(globe.indexOf(' function viewFor'),globe.indexOf(' let instrumentFrame'))+';return viewFor(chase.target,chase.t)');
for(const track of [rows,prediction]){
 let prev=Infinity;
 for(const p of track.filter(p=>p.met>=77720&&p.met<81114)){
  const c=camera(p.met,p,140,0,'');
  const {span}=view(c,Math.PI/180);
  assert(span<=prev*1.01,[p.met,span,prev]);prev=span;
  if(p.alt>55000&&p.alt<58000)assert(span>920000&&span<1100000);
  if(p.alt>80000&&p.alt<87000)assert(span<2400000);
 }
}
const counter=Function('Orbit','recording','forecastRows','finite',shell.slice(shell.indexOf('const orbitTables'),shell.indexOf('function clock()'))+`
 const positionSource=()=>source;
 const fields={},twoDigits=n=>String(n).padStart(2,'0');
 const $=id=>fields[id]??={hidden:true,setAttribute(){},get value(){return source}},Cast={linked:()=>!!source,time:()=>seconds};
 const LiveSky={current:()=>fix},ageFix=()=>0,bridgeSeconds=40,historyFeed={ship43:[]};
 const castPlan=()=>source==='plan'||source==='auto'&&mode==='cast-estimate';
 let seconds,source,mode,fix,chosen;
 return (m,t,s='',h=[])=>{mode=m;seconds=t;source=s;fix=h.at(-1);historyFeed.ship43=h;showOrbit();const result=orbitReading();
 if(result)result.label=$('orbitText').textContent;
 return result}`)(O,rows,prediction,Number.isFinite);
assert.equal(counter('plan',1576),null);
assert.equal(counter('cast-estimate',1576,'auto').current,1);
assert.equal(counter('cast-estimate',77727,'auto').estimated,true);
assert.match(counter('cast-estimate',77727,'auto').label,/≈ 14 orbits complete/);
for(const [mode,src,burn] of [['replay','',77757],['cast','f15',77757],['cast-estimate','auto',77727],['cast','plan',77727]]){
 for(const t of [burn-1,burn,burn+10,burn+1000,80564,81129,burn-1]){
  const v=counter(mode,t,src);
  assert.equal(v.ended,t>=burn);
  assert.match(v.label,t<burn?/Orbit 15 · /:/^(≈ )?14 orbits complete$/);
 }
}
const stream=prediction.filter(p=>p.met<=77727).map(p=>({...p,gps:1e9+p.met}));
assert.equal(counter('cast',77727,'auto',stream).label,'≈ 14 orbits complete');
assert.equal(counter('live',0,'',[...stream,{...stream.at(-1),met:77750,gps:1e9+77750}]).label,'≈ 14 orbits complete');
assert.equal(counter('live',77800),null);
assert.equal(counter('cast',77757,'auto'),null);
const live=series.map(p=>({...p,id:'ship43',gps:1e9+p.met})).slice(0,254);
assert.equal(counter('live',0,'',live).current,2);
assert.equal(counter('live',0,'',live).estimated,true);
assert.equal(counter('cast',1800,'auto',live),null);
console.log('Orbit boundaries, live gaps, replay seeking and entry zoom passed.');

// Flight 15 at T+22:30:11. Check the projected separation between the
// vehicle and the pad, including the height bias and camera tilt.

const sample=Function(attitude.slice(attitude.indexOf('function recordedShip('))+';return recordedShip')();
const F=Function(globe.split('const Globe=')[0]+';return FlightView')();
const pad=F.frame(25.99683,-97.158038)[2];
for(const track of [rows,prediction]){
 let prior=null;
 for(let t=80690;t<81110;t++){
  const p=sample(track,t,0),c=camera(t,p,144,0,'');
  const {span,groundBias,angle}=view(c,Math.PI/180);
  if(prior)assert(span<=prior*1.005,[t,span,prior]);
  prior=span;
  if(p.alt>=6500&&p.alt<=20000){
   const y=.5-p.alt*groundBias*Math.sin(angle)/span;
   const up=F.frame(p.lat,p.lon,angle)[1];
   const starbase=.5+((6371000+p.alt*(1-groundBias))*Math.sin(angle)-6371000*F.dot(up,pad))/span;
   assert(y>.27&&y<.43&&starbase>.55&&starbase<.79,[t,y,starbase]);
   if(t===81011&&track===rows){
    assert(span>40000&&span<49000);
    console.log('T+22:30:11',span,'m vertical span, ship at',y,'pad at',starbase);
   }
  }
 }
}
// Landing auto-follow should leave the whole ship and the tower clear
// of both the top controls and the time ribbon in a sustained close-up.
for(const [W,H] of [[390,844],[1180,788],[1920,1080],[3840,2160]]){
 const frame=Function('chase','d','W','H',globe.slice(globe.indexOf(' function viewFor'),globe.indexOf(' let instrumentFrame'))+';return viewFor(chase.target,chase.t)');
 for(const track of [rows,prediction]){
  for(const p of track.filter(p=>p.met>81000&&p.alt>=100&&p.alt<300)){
   const c=camera(p.met,p,144,0,''),{span,angle,groundBias}=frame(c,Math.PI/180,W,H);
   const up=F.frame(p.lat,p.lon,angle)[1];
   const nose=.5-(p.alt*groundBias+26)*Math.sin(angle)/span;
   const base=.5+((6371000+p.alt*(1-groundBias))*Math.sin(angle)-6371000*F.dot(up,pad))/span;
   assert(nose>.17&&base<.8&&base-nose>.33,[p.met,nose,base]);
  }
 }
}
console.log('Ship and tower fit the landing shot on phones, tablets and desktop.');
