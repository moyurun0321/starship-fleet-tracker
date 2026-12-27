import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const db=new DatabaseSync(':memory:');
for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())
 db.exec(read('drizzle/'+name));
const env={DB:{batch:async statements=>statements.map(s=>s.run()),prepare:sql=>({bind:(...values)=>({
 run:()=>db.prepare(sql).run(...values),all:()=>({results:db.prepare(sql).all(...values)})
})})}};
const base=1800000000;
let now=base-100;
const tiles=[17,18,19,20].map(n=>({link:'starship-flight-'+n,title:'Starship Flight '+n,vehicle:'Starship',correlationId:n}));
let times={17:{TZeroLaunchDate:{Seconds:base}},18:{TZeroLaunchDate:{Seconds:base+200}},
 19:{PrimaryLaunchWindow:{Open:{Seconds:base+500},Close:{Seconds:base+1100}}},
 20:{TZeroLaunchDate:{Seconds:base},TZeroPaused:true,TZeroValue:3}};
let upstream=true;
const fetch=async url=>{
 if(!upstream)throw Error('no launch data');
 return Response.json(url.includes('future_missions')?times:tiles);
};
const app=Function('Date','fetch',read('worker/runtime-template.js')
 .replace(/__[A-Z_]+__/g,'null').replace('/* COMMUNITY */',()=>read('tracker/orbit.js')+'\n'+read('worker/community.js'))
 .replace('export default { async fetch(', 'return {Orbit, async fetch('))(class extends Date{static now(){return now*1000}},fetch);
const origin='https://local.test';
async function call(path,data,code=200){
 const body=JSON.stringify(data);
 const res=await app.fetch(new Request(origin+path,body?{method:'POST',headers:{
  origin,'content-type':'application/json','content-length':String(body.length)},body}:{}),env);
 const result=await res.json();
 assert.equal(res.status,code,path+' '+JSON.stringify(result).slice(0,160));
 return result;
}
const post=(p,code)=>call('/community',p,code);
const live=n=>call(n?'/community?flight='+n:'/community');
const archive=(n,s='')=>call('/archive/data?flight='+n+'&'+s);
const replay=(n,step=1)=>archive(n,'replay=1&from=0&to=500&step='+step);
const detailed=(n,from,to,step=1)=>archive(n,'replay=1&detail=1&from='+from+'&to='+to+'&step='+step);
const sample=(flight,t,extra={})=>({flight,t,phase:'launch',session:5555,lane:18,alt:t*70,speed:100,
 lat:null,lon:null,age:null,bearing:null,vz:null,inclination:null,...extra});
await call('/mission-schedule');
upstream=false;
now=base+19;
assert.equal((await live()).sample,null);
assert.equal((await post(sample(17,13))).lag,6);
assert.equal((await live()).sample,null);
now+=4;
await post(sample(17,17));
let view=await live();
assert.equal(view.flight,17);
assert.equal(view.sample.phase,'launch');
assert.equal(view.sample.t,17);
assert(!('session' in view.sample||'lane' in view.sample));
for(const invalid of [{flight:17.1},{flight:'17'},{phase:'other'},{lat:89},{alt:-5},{url:'https://test.invalid'},
 {session:1},{phase:'orbit'},{t:-1},{t:0,phase:'entry'},{t:86400},{map:3,lat:20,lon:42,age:0}]){
 await post(sample(17,17,invalid),422);
}
assert.equal((await post(sample(20,17),422)).reason,'unverified');
assert.equal((await post(sample(21,17),422)).reason,'unverified');
assert.equal((await post(sample(18,17),422)).reason,'clock');
const pos={lat:28,lon:-80,age:0,map:2,raw:[28,-80]};
now=base+35;
await post(sample(17,29,pos));
now+=4;
await post(sample(17,33,pos));
assert.equal((await live()).sample.lat,28);
await post(sample(17,33,{...pos,nose:10,axis:25,pitch:12}));
await post(sample(17,33));
assert.equal((await archive(17,'from=33')).rows[0].sample.nose,10);
const meta17=await archive(17);
assert.equal(meta17.readings,4);
assert.equal(meta17.epoch,base);
assert.equal(meta17.relativeClock,false);
assert.equal(meta17.past,false);
assert.equal((await archive(18)).epoch,null,'No provisional launch time for an unlocked flight');
const details17=await detailed(17,0,1499);
assert.deepEqual(details17.points.map(p=>p.t),[13,17,29,33]);
assert.equal(details17.points[0].lat,null);
assert.deepEqual(details17.points[3],{flight:17,t:33,phase:'launch',alt:2310,speed:100,lat:28,lon:-80,
 bearing:null,vz:null,age:0,inclination:null,map:2,nose:10,axis:25,pitch:12});
assert.deepEqual((await detailed(17,0,500,60)).points,[{...details17.points[3],binStart:13,binEnd:33}],'Best original sample and actual coverage bounds');
await call('/archive/data?flight=17&replay=1&detail=1&from=0&to=1500',undefined,400);
assert.equal((await replay(17,60)).points.length,1);
assert.deepEqual((await replay(17)).points.map(p=>p[0]),[13,17,29,33]);
now+=20;
assert.equal((await live()).sample,null);
now=base+219;
await post(sample(18,13,{alt:1450}));
now+=4;
await post(sample(18,17,{alt:1500}));
assert.equal((await live()).flight,18);
assert.equal((await live()).sample.alt,1500);
assert.equal((await live(17)).sample,null);
assert.equal((await replay(17)).points[1][1],1190);
assert.equal((await replay(18)).points[1][1],1500);
assert.equal((await post(sample(17,17),422)).reason,'clock');
assert.equal((await post(sample(19,17),422)).reason,'unverified');
now=base+658;
assert.equal((await post(sample(19,23))).clock,'webcast');
now+=4;
await post(sample(19,27));
assert.equal((await live()).flight,19);
assert.equal((await live()).sample.t,27);
const meta19=await archive(19);
assert.equal(meta19.readings,2);
assert.equal(meta19.epoch,base+658-23-15);
assert.equal(meta19.relativeClock,true);
assert.equal(meta19.past,false);
assert.deepEqual((await call('/archive/data?flights=1')).flights.map(f=>f.flight),[19,18,17]);
await call('/archive/data?flight=17&replay=1&from=0&to=1500',undefined,400);
await call('/archive/data?flight=17&replay=1&from=0&step=0',undefined,400);
await call('/archive/data?flight=17.5',undefined,400);
await call('/community?flight=wrong',undefined,400);
assert.equal((await archive(16)).readings,0);
assert.equal((await archive(18,'from=13&to=17')).rows.length,2);
console.log('Schedule, held clock, published window, duplicate upgrades, live viewer, per-flight history and playback passed.');
// Two independent donor streams, both after the old fixed deorbit cutoff.
const state={phase:'orbit',speed:7350,alt:265000,lat:0,lon:0,age:0,bearing:57,vz:0,inclination:31,
 span:1500,fixes:50,map:3};
for(const t of [79000,79004]){
 now=base+200+t+7;
 for(const session of [5999,6600])await post(sample(18,t,{...state,session,lat:.033*(t-79000),lon:.052*(t-79000)+(session===5999?.005:0)}));
}
view=await live();
assert.equal(view.activeSessions,2);
assert.equal(view.sample.t,79004);
assert.equal(view.sample.positionAids,1);
const coarse18=(await detailed(18,79000,79020,10)).points;
assert.equal(coarse18.length,1,'Only one donor supplied per bin even when two readings tie');
assert.equal(coarse18[0].t,79004);
assert.equal(coarse18[0].binStart,79000);
assert.equal(coarse18[0].binEnd,79004);
assert.equal(coarse18[0].lon,.052*4+.005,'Stable tie-break in a shared second');
now+=3;
await post(sample(18,79007,{...pos,phase:'entry',speed:1000,alt:30000,session:5999}));
assert.equal((await live()).activeSessions,1);
now+=4;
await post(sample(18,79011,{...pos,phase:'entry',speed:960,alt:29500,session:5999}));
assert.equal((await live()).sample.phase,'entry');
assert.equal((await live()).sample.positionAids,undefined);
console.log('Peer fits after T+79000 and transition to entry passed.');
// Verify a receiver can identify the live mission after the listing disappears.
assert((await call('/mission-schedule')).missions.some(m=>m.slug==='starship-flight-18'&&m.target===(base+200)*1000));
// Boot a fresh flight absent from the prelaunch pass and freeze an actual
// fit of the stored GPS data. Shift its time origin ahead of the old cutoff.
upstream=true;
const startEpoch=base+90000;
tiles.push({link:'starship-flight-22',correlationId:22});
times={22:{TZeroLaunchDate:{Seconds:startEpoch}}};
const obs=JSON.parse(read('tracker/data/flight15.json')).rows.filter(r=>r[0]>=1600&&r[0]<=25200)
 .map(([s,alt,lat,lon])=>({t:Math.round(s)+54000,lat,lon,alt,speed:7334}));
const arc=app.Orbit.fitWebcastArc(obs,{id:'orbit',label:'Orbit',start:55000,end:86400,arc:[55000,86400]});
assert(arc?.arc);
const curve=app.Orbit.arcProjector(arc.arc,79200);
for(const t of [79200,79204]){
 const pos=curve.place(t),v=app.Orbit.curveMotion(curve,t);
 now=startEpoch+t+5;
 await post(sample(22,t,{...state,...pos,age:0,bearing:v.bearing,vz:v.vz,speed:v.speed,span:Math.floor(arc.span),
  fixes:arc.count,period:arc.period,orbitCurve:arc.arc,inclination:Math.asin(Math.hypot(arc.arc[5],arc.arc[8]))*180/Math.PI}));
}
assert((await live()).sample?.orbitCurve);
assert.equal((await archive(22)).forecasts.runs,1);
const replay22=await detailed(22,79200,79230);
assert.deepEqual(replay22.points.map(p=>p.t),[79200,79204]);
assert(replay22.points.every(p=>p.flight===22&&p.phase==='orbit'&&p.map===3&&
 Number.isFinite(p.bearing)&&Number.isFinite(p.vz)&&p.period===arc.period&&
 !('session' in p||'stream' in p||'lane' in p||'orbitCurve' in p||'raw' in p)));
assert.equal((await detailed(18,79200,79230)).points.length,0);
assert.equal((await archive(22,'from=79200&to=79230&type=forecasts')).rows.length,1);
assert.equal((await archive(18,'from=79200&to=79230&type=forecasts')).rows.length,0);
console.log('Late join, automatic timing discovery and independent archived orbital forecasts passed.');

// Only recordings whose entire contribution window has expired are past.
// Ninety seconds of lag are still valid on the final mission second.
const legacy=await archive(16);
assert.equal(legacy.past,false,'An empty archive cannot be synced');
now=legacy.epoch+81128+90;
const landing={t:81128,alt:120,speed:1,lat:null,lon:null,bearing:null,vz:null,age:null,inclination:null};
await post(landing);
assert.equal((await archive(16)).past,false);
now++;
assert.equal((await archive(16)).past,true);
assert.equal((await post(landing,422)).reason,'clock');
now=base+86399+90;
assert.equal((await archive(17)).past,false,'No recent donors does not prove completion');
const final=sample(17,86399,{phase:'entry',alt:120,speed:1});
await post(final);
now++;
assert.equal((await archive(17)).past,true);
assert.equal((await post(final,422)).reason,'clock');
assert.equal((await archive(18)).past,false,'Apply each mission’s own launch time');
now=meta19.epoch+86400+90;
assert.equal((await archive(19)).past,true,'A locked webcast epoch is accepted');
db.prepare('UPDATE webcast_launches SET locked=0 WHERE flight=?').run(19);
assert.equal((await archive(19)).past,false,'A provisional clock is insufficient even with readings');
console.log('Historical archive status follows the locked flight clock and relay limits.');
