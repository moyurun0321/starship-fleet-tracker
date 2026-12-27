import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const deck=f=>read('../tracker/deck/'+f+'.js');
const native=JSON.parse(read('../tracker/data/flight15.json'));
const approach=JSON.parse(read('fixtures/f16-approach.json'));
const shell=deck('console');
const section=(a,b)=>shell.slice(shell.indexOf(a),shell.indexOf(b,shell.indexOf(a)));
const api=Function('native','getRows',`
 const V=(x,a,b)=>Math.min(b,Math.max(x,a)),finite=Number.isFinite,wrap=x=>(x+540)%360-180;
 const gpsSec=315964782;
 const fetch=async url=>({ok:true,json:()=>url==='/flight15-replay.json'?native:getRows(url)});
 let recording=[],replay;
 ${section('const launchPad=','// For display only')}
 ${section('function arcPoint(','function liveStep(')}
 ${section('async function loadRecording(','async function replayStart(')}
 ${deck('attitude')}
 ${deck('forecast').split('let forecastRows')[0]}
 ${deck('fusion')}
 ${deck('replay-fit')}
 ${deck('webcast-recording')}
 return WebcastRecording;
`);
async function open(points,auto={launch:true,arrival:true}){
 const reader=api(native,url=>{
  const flight=16,first=points[0].t,last=points.at(-1).t;
  if(url.includes('trajectory=1'))return {flight,positions:[]};
  if(url.includes('replay=1'))return {flight,points:structuredClone(points)};
  return {flight,first,last,readings:points.length,epoch:1797887636};
 });
 const record=await reader.open(16,{auto});
 assert.equal(record.fitUnavailable,false);
 return record;
}
test('Auto launch uses the Ship 42 reference while preserving webcast data and original trail',async()=>{
 const rows=[20,21,22,23].map((t,i)=>({flight:16,t,lat:26,lon:-97,alt:675+i*84,speed:82+i*4,axis:1,boosterRing:89,map:i===3?2:1}));
 const r=await open(rows);
 const p=r.at(20);
 assert.equal(p.autoReference,'ascent');
 assert(Math.abs(p.lon+97.158)<.01);
 assert.equal(p.alt,675);assert.equal(p.speed,82);assert.equal(p.boosterRing,89);assert.equal(p.axis,1);
 assert.equal(r.at(23).lon,-97);
 assert.equal(r.at(20.5).autoReference,'ascent');
 assert.equal(r.trail(22).at(-1).lon,r.at(22).lon);
 assert.equal(r.trail(22,300,true)[0].lon,-97);
 assert.equal((await open(rows,null)).at(20).lon,-97);
});
test('Auto return matches the recorded approach, bridges missing inset positions and survives seeking',async()=>{
 const rows=approach.map(([t,alt,speed,lat,lon])=>({flight:16,t,alt,speed,lat,lon,map:1}));
 rows.push({flight:16,t:81129,lat:null,lon:null,alt:100,speed:0,caught:1,arms:3});
 const r=await open(rows);
 const p=r.at(81036);
 assert.equal(p.autoReference,'return');
 assert.equal(p.alt,4100);
 assert(Math.abs(p.lon+97.158)<.2);
 assert.equal(r.at(81129).caught,1);
 assert(Math.abs(r.at(81129).lon+97.158)<.001);
 assert.equal(r.at(80499).lon,rows[0].lon);
 assert.equal(r.at(81036).lon,p.lon);
 assert(r.trail(81036,300,true).at(-1).met<81036);
 assert.equal((await open(rows,{arrival:false,launch:true})).at(81036).lat,null);
});
test('Rounded ascent and descent use vertical speed within each gauge band, independent of seeking',async()=>{
 for(const sign of [1,-1]){
  const samples=Array.from({length:10},(_,i)=>({flight:16,t:100+i,alt:1000+sign*Math.round(i/5)*100,
   speed:500,vz:20*sign,bearing:110,lat:26,lon:-96}));
  const r=await open(samples,null);
  const initial=r.at(105).integratedAlt;
  for(let i=1;i<9;i++){
   const p=r.at(100+i),a=r.at(99+i);
   assert.equal(p.alt,samples[i].alt);
   assert(Math.abs(p.integratedAlt-p.alt)<=50);
   assert(Math.abs(p.integratedAlt-a.integratedAlt-sign*20)<.001);
   assert.equal(r.at(99.5+i).integratedAlt,(p.integratedAlt+a.integratedAlt)/2);
  }
  assert.equal(r.at(105).integratedAlt,initial);
  samples[4].vz=null;
  const missing=await open(samples,null);
  assert.equal(missing.at(104).integratedAlt,undefined);
  assert.equal(missing.at(104.5).integratedAlt,undefined);
 }
});
test('Flight 16 Auto keeps an ascent through a recording gap, without synthetic observations',async()=>{
 const rows=[135,400,489].map(t=>({flight:16,t,alt:60000,speed:1300,lat:26,lon:-96,map:2,shipRing:60}));
 const r=await open(rows);
 for(const t of [218,305,220.25,139,140,218]){
  const p=r.at(t);
  assert.equal(p.met,t);
  assert.ok(p.modelOnly&&p.autoReference==='ascent'&&p.velocity?.horizontal>0);
  assert.equal(p.utc,1797887636+t);
  assert.equal(p.shipRing,undefined);
  assert.equal(r.trail(t).at(-1).met,t);
  assert.deepEqual(r.trail(t,600,true).map(x=>x.met),[135]);
 }
 assert.equal(r.at(400).shipRing,60);
 assert.equal(r.at(488),null);
 assert.equal(r.rows.length,3);
 assert.equal((await open(rows,{launch:false,arrival:true})).at(218),null);
});
