// Compare coasts against the next two GPS intervals, before the landing burn.
// Flight 15 also informed the coefficients, so these are regression checks.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [orbit,coast,math,plan,shell,sky,raw,html]=await Promise.all([
 'orbit.js','deck/coast.js','deck/attitude.js','deck/forecast.js','deck/console.js',
 'deck/live-sky.js','data/flight15.json','deck/index.html'
].map(f=>readFile(new URL('../tracker/'+f,import.meta.url),'utf8')));
const el={},$=id=>el[id]??={value:'',classList:{toggle(){}},getAttribute:()=> 'true'};
$('orbits').value='4';
$('dragBeta').value='auto';
const epoch=1480000000,historyFeed={ship43:[]};
const pad={lat:25.99683,lon:-97.158038,alt:93};
const fromConsole=(start,end)=>shell.slice(shell.indexOf(start),shell.indexOf(end,shell.indexOf(start)));
const {Orbit,Cutoff,Plan16,LiveSky,recordedShip,toECEF,liveStep,liveAnimation,setGPS}=
 new Function('$','historyFeed','launchPad',[
  'const gpsSec=315964782,report="",isB=id=>id.startsWith("booster"),finite=Number.isFinite;',
  'const fmt=n=>String(Math.round(n)),met=String,V=(x,l,h)=>Math.max(l,Math.min(h,x)),wrap=x=>(x+540)%360-180;',
  'let gps=0;const ageFix=p=>gps-p.gps;',
  orbit,math,coast,plan.split('let forecastRows')[0],sky,
  fromConsole('function toECEF','function hist('),
  fromConsole('const bridgeSeconds=','function webcastBridge('),
  fromConsole('function liveAnimation(','function bridgeFrame('),
  'return {Orbit,Cutoff,Plan16,LiveSky,recordedShip,toECEF,liveStep,liveAnimation,setGPS:t=>gps=t}'
 ].join('\n;\n'))($,historyFeed,pad);
const rows=JSON.parse(raw).rows.map(([met,alt,lat,lon])=>({met,gps:met,alt,lat,lon,id:'ship42'}));
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const distance=(p,q)=>Math.hypot(...toECEF(p).map((x,i)=>x-toECEF(q)[i]));
function score(route,a,target){
 const dt=target.met-a.met,ps=route.points,j=ps.findIndex(p=>p.dt>=dt-1e-6);
 assert(j>0,'coast ended early');
 const left=ps[j-1],right=ps[j],f=(dt-left.dt)/(right.dt-left.dt);
 const at=k=>left[k]+f*(right[k]-left[k]);
 const point={lat:at('lat'),lon:at('lon'),alt:at('alt')};
 return [distance(point,target),Math.abs(point.alt-target.alt)];
}
const prior=[],updated=[],live=[],gaps=[];
let snapshot;
for(const [i,a] of rows.entries()){
 if(a.met<79500||a.alt<30000)continue;
 const fix={...a,id:'ship43',gps:epoch+a.met};
 historyFeed.ship43.push(fix);
 if(a.alt>70000)continue;
 const replay=recordedShip(rows,a.met,0);
 const target=rows[i+2];
 const forecast=()=>Cutoff.estimate(replay,a.met,replay.velocity,'Flight 15',rows);
 $('dragBeta').value='3000';
 prior.push(score(forecast(),a,target));
 $('dragBeta').value='auto';
 const route=forecast();
 assert(route.lift&&route.banked&&route.impact&&route.impact.alt===0);
 updated.push(score(route,a,target));
 // Live receives only fixes observed so far. No interpolator or archive.
 const prediction=Cutoff.estimate(fix,fix.met,null,'Live',historyFeed.ship43);
 live.push(score(prediction,a,target));
 const next=rows[i+1];
 setGPS(epoch+next.met);
 const gap=liveAnimation(fix);
 assert(gap.estimated&&gap.entryStep&&!gap.expired);
 gaps.push(distance(gap,next));
 if(a.met===80515.8){
  snapshot=fix;
  assert.equal(route.beta,630);
  assert.equal(route.sample.dt,60);
  assert(Math.abs(route.sample.alt-target.alt)<500);
  Cutoff.display(route);
  assert.match($('coastNote').textContent,/GPS turn/);
  assert.match($('dragLabel').textContent,/Lift.*630/);
  const current=LiveSky.predict(fix);
  assert.equal(current.kind,'GPS entry estimate');
  assert.equal(current.route.find(p=>p.t===60).alt,prediction.sample.alt);
  assert(current.route.at(-1).t<=81111-fix.met);
  const fields={h:60.32,s:19600};
  const gauged=liveStep(fix,fix.met+5,false,fields);
  assert.equal(gauged.alt,60320);
  assert.equal(gauged.speed,fields.s/3.6);
  setGPS(fix.gps+41);
  assert(liveAnimation(fix).expired);
 }
}
assert.equal(updated.length,23);
const medians=xs=>[0,1].map(i=>Math.round(median(xs.map(r=>r[i]))));
console.log('Flight 15 median [3D, vertical] errors (m), fixed 3000 / Auto / past GPS only:',
 medians(prior),medians(updated),medians(live),'one-interval live 3D (m)',Math.round(median(gaps)));
assert(medians(updated)[0]<3000&&medians(updated)[1]<600);
assert(medians(live)[0]<3000&&medians(live)[1]<600&&median(gaps)<1500);
assert(updated.every((r,i)=>r[0]<prior[i][0]));

const h=historyFeed.ship43.filter(p=>p.gps<=snapshot.gps).slice(-3);
const entry=Cutoff.entryFor(snapshot,snapshot.met,h);
assert(entry.bank>0&&entry.v);
assert.deepEqual(Cutoff.entryFor(snapshot,snapshot.met,historyFeed.ship43),entry);
// Rotating the same track in longitude cannot change the turn. Reflecting
// it across the equator must reverse the sign of lateral lift.
const reflected=h.map(q=>({...q,lat:-q.lat}));
assert(Math.abs(Cutoff.entryFor(reflected[2],snapshot.met,reflected).bank+entry.bank)<1e-7);
const rotated=h.map(q=>({...q,lon:(q.lon+290+540)%360-180}));
assert(Math.abs(Cutoff.entryFor(rotated[2],snapshot.met,rotated).bank-entry.bank)<1e-7);
const direct=Cutoff.estimate(snapshot,snapshot.met,null,'Live',h);
const step=Cutoff.entryStep(snapshot,20,h);
const shifted=Cutoff.estimate({...step,gps:snapshot.gps+20},step.met,step.velocity,'Live',h);
assert(distance(shifted.points.find(p=>p.dt===40),direct.sample)<1);
assert(Math.abs(shifted.impact.dt+20-direct.impact.dt)<.2);
for(const bad of [{id:'booster23'},{held:true},{estimated:true},{gps:h[1].gps-90},{met:h[1].met-10}]){
 const broken=[h[0],{...h[1],...bad},h[2]];
 assert.equal(Cutoff.entryFor(snapshot,snapshot.met,broken).bank,0);
 assert(!Cutoff.entryStep(snapshot,30,broken));
}
const vel=recordedShip(rows,snapshot.met,0).velocity;
const neutral=Cutoff.estimate(snapshot,snapshot.met,vel,'Live');
assert(neutral.lift&&!neutral.banked);
const high=recordedShip(rows,79100,0);
const deorbit=Cutoff.estimate(high,high.met,high.velocity,'Flight 15',rows);
assert(deorbit.beta===3000&&deorbit.lift&&deorbit.impact);
const low=recordedShip(rows,81036.8,0);
const descent=Cutoff.estimate(low,low.met,low.velocity,'Flight 15',rows);
assert(descent.beta<500&&!descent.lift&&descent.impact);
const vertical=Cutoff.estimate(snapshot,snapshot.met,{vz:-500,horizontal:0},'Live');
assert(vertical.impact&&!vertical.lift);
for(const [t,dual,beta] of [[120,false,60000],[280,false,3000],[350,true,15000],[80500,true,15000]]){
 const result=Cutoff.estimate({...snapshot,dual},t,vel,dual?'Booster':'Live');
 assert(!result.lift&&result.beta===beta);
}
const retimed=Plan16.build(rows,Plan16.nominal),t=Plan16.mapTime(snapshot.met);
const planned=recordedShip(retimed,t,0);
assert(Cutoff.estimate(planned,t,planned.velocity,'Flight 16',retimed).banked);
for(const b of [0,400,630,3000,15000,60000,150000]){
 $('dragBeta').value=String(b);
 assert(html.includes('value="'+b+'"'));
 const result=Cutoff.estimate(snapshot,snapshot.met,vel,'Live',h);
 assert.equal(result.beta,b);
 assert(!result.lift&&!result.banked);
 assert.deepEqual(result.impact,Orbit.coast(snapshot,vel,null,b,4).impact);
 assert(!Cutoff.entryStep(snapshot,30,h));
}
