import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const [plan,attitude,booster,json]=await Promise.all(
 ['deck/forecast.js','deck/attitude.js','deck/booster.js','data/flight15.json']
 .map(file=>readFile(new URL('../tracker/'+file,import.meta.url),'utf8')));
const pad={lat:25.99683,lon:-97.158038,alt:93},gpsSec=315964782;
const {Plan16,Booster,recordedShip}=new Function('launchPad','gpsSec',
 plan.slice(0,plan.indexOf('let forecastRows'))+attitude+booster.split('const StagePair=')[0]+
 ';return {Plan16,Booster,recordedShip}')(pad,gpsSec);
const archive=JSON.parse(json);
const replay=archive.rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon,id:'ship42',gps:archive.liftoffUnix+met-gpsSec}));
assert.deepEqual(Booster.build([],false),[]);
for(const forecast of [false,true]){
 const rows=forecast?Plan16.build(replay,Plan16.nominal):replay;
 const split=forecast?140:144,caught=forecast?389:390;
 const track=Booster.build(rows,forecast),at=t=>track[t-split];
 const ship=recordedShip(rows,split,0);
 assert.equal(track.length,caught+21-split);
 for(const k of ['lat','lon','alt','speed'])assert(Math.abs(track[0][k]-ship[k])<1e-6,k);
 assert.equal(track[0].id,forecast?'booster23':'booster22');
 const peaks=track.filter((x,i)=>i>0&&track[i-1].velocity.vz>0&&x.velocity.vz<=0);
 assert.equal(peaks.length,1);
 assert(peaks[0].alt>89000&&peaks[0].alt<97000);
 for(const [i,p] of track.entries()){
  assert(p.estimated&&p.dual&&p.reference.includes('Illustrative'));
  assert.equal(p.met,split+i);
  assert(Math.abs(p.gps-(rows[0].gps-rows[0].met+p.met))<.001);
  assert(p.alt>=(forecast?pad.alt-.001:0)&&p.speed>=0&&p.speed<2000&&Number.isFinite(p.pose));
  if(i>0)assert(Math.abs(p.pose-track[i-1].pose)<45);
  if(p.met<caught)assert(Number.isFinite(p.fit.path)&&p.velocity.bearing>=0&&p.velocity.bearing<360);
  else{
   if(forecast)assert(Math.hypot(p.lat-pad.lat,p.lon-pad.lon)<1e-8);
   else assert(p.splash&&p.offshore&&p.lon>pad.lon+.04);
   assert.equal(p.alt,forecast?pad.alt:0);
   assert.equal(p.speed,0);
   assert.equal(p.pose,0);
   assert.equal(p.fit.path,null);
  }
 }
 assert(at(182).pose<0&&at(182).velocity.bearing>270);
 if(forecast)assert(at(caught-6).speed<50);
 if(!forecast){
  assert(at(381).alt===600&&at(381).offshore&&!at(381).splash);
  assert(at(381).lon>pad.lon+.04);
  for(const [t,h,s] of [[197,89400,1742],[302,61600,3229]]){
   assert(Math.abs(at(t).alt-h)<.1);
   assert(Math.abs(at(t).speed*3.6-s)<.1);
  }
 }
 console.log(track[0].id,track.length,'points, illustrated split, boostback, descent and endpoint passed');
}
const r15=Booster.build(replay,false),r16=Booster.build(Plan16.build(replay,Plan16.nominal),true);
const at15=t=>r15[t-144],at16=t=>r16[t-140];
const gap=t=>Math.hypot((at15(t).lat-at16(t).lat)*111195,(at15(t).lon-at16(t).lon)*100000);
console.log('Shared approach differences (m)',[197,302,345,364,389].map(gap));
for(const t of [197,302,328,345])assert(gap(t)<150);
assert(gap(389)>4500);
assert(Math.abs(at16(370).velocity.bearing-at16(345).velocity.bearing)>20);
assert.equal(at16(357).leg,'Tower dogleg');
assert.equal(at15(357).leg,'Offshore divert');

// A return should continuously tighten even across the old 15 km switch.
const globe=await readFile(new URL('../tracker/deck/globe.js',import.meta.url),'utf8');
const view=Function('q','W','H','const d=Math.PI/180,chase={range:q.range,returning:q.alt<15000&&q.met>310};'+
 globe.slice(globe.indexOf(' function viewFor'),globe.indexOf(' let instrumentFrame'))+';return viewFor(q,q.met)');
for(const at of [at15,at16]){
 for(const [w,h] of [[1311,652],[1180,820],[390,844],[3840,2160]]){
  let previous=Infinity;
  for(let t=236;t<=365;t++){
   const p=at(t),v=view(p,w,h);
   assert(v.span<previous&&v.span>previous*.88||previous===Infinity,[t,v.span,previous]);
   previous=v.span;
   if(t!==292)continue;
   const ascent=view({...p,dual:false},w,h);
   assert(ascent.span/v.span>(w>h?3.5:2.4));
   assert(p.range<v.span*w/h*.42);
   assert((p.alt*(1-v.groundBias)*Math.sin(v.angle)+p.range*Math.cos(v.angle))/v.span<.31);
   console.log(p.id,w,Math.round(v.span/1000),'km tall', (ascent.span/v.span).toFixed(2),'x closer');
  }
 }
}
