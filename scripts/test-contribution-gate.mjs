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
const launch16=Date.parse('2026-12-21T21:13:56Z')/1000;
let now=launch16+1800;
let upcoming=[],past=[],timings={},offline=false;
const fetch=async url=>{
 if(offline)throw Error('No schedule');
 return Response.json(url.includes('future_missions')?timings:url.endsWith('/upcoming')?upcoming:past);
};
const app=Function('Date','fetch',read('worker/runtime-template.js')
 .replace('__REPLAY__',JSON.stringify(JSON.stringify({liftoffUnix:1794610056}))).replace(/__[A-Z_]+__/g,'null')
 .replace('/* COMMUNITY */',()=>read('tracker/orbit.js')+'\n'+read('worker/community.js'))
 .replace('export default { async fetch(', 'return { async fetch('))(class extends Date{static now(){return now*1000}},fetch);
const origin='https://local.test';
async function call(path,data,code=200,requestOrigin=origin){
 const body=JSON.stringify(data);
 const res=await app.fetch(new Request(origin+path,body?{method:'POST',headers:{
  origin:requestOrigin,'content-type':'application/json','content-length':Buffer.byteLength(body).toString()},body}:{}),env);
 const result=await res.json();
 assert.equal(res.status,code,path+' '+JSON.stringify(result).slice(0,160));
 return result;
}
const gate=(n,t)=>call('/community?eligibility=1&flight='+n+'&t='+t);
const archive=(n,t,extra={},code=200)=>call('/community?archive=1',sample(n,t,extra),code);
const sample=(flight,t,extra={})=>({flight,t,phase:'launch',session:18482,lane:22,alt:1200,speed:120,
 lat:null,lon:null,age:null,bearing:null,vz:null,inclination:null,...extra});
const metadata=n=>call('/archive/data?flight='+n);
const rows=n=>call('/archive/data?flight='+n+'&replay=1&detail=1&from=0&to=100');
const table=name=>db.prepare('SELECT * FROM '+name).all();
const tile=n=>({link:'starship-flight-'+n,title:'Starship Flight '+n,correlationId:n,vehicle:'Starship'});
const changes=()=>db.prepare('SELECT total_changes() AS n').get().n;
const exact=Seconds=>({TZeroLaunchDate:{Seconds}});
const before=changes();
assert.deepEqual(await gate(16,1790),{flight:16,mode:'live',now,epoch:launch16,lag:10});
assert.equal((await gate(16,1709)).mode,null);
assert.equal((await gate(15,5)).mode,null);
assert.equal(changes(),before,'Eligibility GET must not write');
await archive(15,5,{},422);
now=launch16+81218;
assert.equal((await gate(15,-60)).mode,null);
now++;
for(const n of [1,12,13,14,15,16])for(const t of [-3600,-60,0,10]){
 const g=await gate(n,t);
 assert.equal(g.mode,'archive');
 assert.equal(g.epoch,n===16?launch16:n===15?1794610056:null);
}
for(const query of ['t=10','flight=15','flight=0&t=1','flight=16&t=1&t=2','flight=16&flight=17&t=30',
 'flight=13&t=-3601','flight=13&t=86400','flight=12&t=1.5','flight=16&t=NaN','flight=12&t=']){
 await call('/community?eligibility=1&'+query,undefined,400);
}
assert.equal((await gate(17,10)).mode,null);
assert.equal(changes(),before,'No eligibility check mutates the database');
for(const data of [{t:0,phase:'entry'},{t:-1},{t:86400},{phase:'x'},{phase:'orbit'},{phase:undefined},{session:0},{lat:92},
 {lane:0},{raw:[0,0]},{video:'https://test.invalid/'},{speed:-100},{t:'15'},{flight:0},{flight:12.5}])
 await archive(14,13,data,422);
await call('/community?archive=1',sample(15,40),403,'https://other.invalid');
await call('/community?archive=0',sample(15,40),400);
assert.equal(changes(),before);
const fix={lat:25,lon:-98,map:2,age:0,raw:[25,-98],axis:35,nose:32,pitch:50};
assert.deepEqual(await archive(14,12),{accepted:true,flight:14,mode:'archive'});
await archive(14,12,fix);
await archive(14,12,{session:18483});
await archive(15,12,fix);
await archive(16,12,fix);
for(const n of [14,15,16]){
 const m=await metadata(n),r=await rows(n);
 assert.equal(m.readings,1);
 assert.equal(m.past,true);
 assert.equal(m.epoch,n===16?launch16:n===15?1794610056:null);
 for(const k of ['lat','lon','map','axis','nose','pitch'])assert.equal(r.points[0][k],fix[k]);
 assert.equal(r.points[0].phase,'launch');
}
for(const name of ['webcast_samples','webcast_orbits','webcast_launches','webcast_forecasts','f16_forecasts'])assert.equal(table(name).length,0);
for(const name of ['f16_readings','webcast_readings']){
 for(const row of table(name)){
  assert(row.stream<0);
  const packet=JSON.parse(row.payload);
  assert(!('session' in packet||'lane' in packet||'raw' in packet));
 }
}
assert.equal((await call('/community')).sample,null);
assert.equal((await call('/community?flight=14')).sample,null);
assert.equal((await call('/archive/data?flight=14&from=1&to=20')).rows.length,0);
console.log('Archive-only admission, countdown, validation, pose fields, historical source and stream isolation passed.');

await archive(16,12,{...fix,lat:24,shipKnown:63,shipLit:31});
const merged=(await rows(16)).points[0];
assert.equal(merged.lat,25);
assert.equal(merged.shipLit,31);
const dual={alt:null,shipKnown:63,shipLit:63,shipRing:97,boosterKnown:2**33-1,boosterLit:8589926399,boosterRing:8};
await archive(15,159,dual);
await archive(15,160,{...dual,shipLit:64},422);
await archive(15,160,{...dual,boosterRing:101},422);
await archive(15,81147,{phase:'entry',alt:100,speed:null,arms:0,caught:1});
const detail15=async t=>(await call('/archive/data?flight=15&replay=1&detail=1&from='+t+'&to='+t)).points[0];
const sep=await detail15(159);
for(const k in dual)assert.equal(sep[k],dual[k],k);
const caught=await detail15(81147);
assert.equal(caught.caught,1);
assert.equal(caught.speed,null);
assert.equal(caught.arms,0);
assert.deepEqual((await call('/archive/data?flight=16&trajectory=1&from=0&to=99')).positions,
 [[12,25,-98,1200,120,0,'launch',25,-98]]);
await call('/archive/data?flight=16&trajectory=1&from=0&to=3600',undefined,400);

// A verified mission can become live without waiting for an archive row.
// The eligibility check cannot establish a launch clock, even in a window.
now+=100;
const launch17=now-50;
upcoming=[tile(17)];
timings={17:exact(launch17)};
const beforeLive=changes();
assert.deepEqual(await gate(17,44),{flight:17,mode:'live',now,lag:6,epoch:launch17});
assert.equal((await gate(17,53)).mode,'live');
assert.equal((await gate(17,54)).mode,null);
assert.equal((await gate(17,0)).mode,'live');
for(const id of [15,16])assert.equal((await gate(id,12)).mode,'archive');
await archive(17,44,{},422);
await archive(14,13,{},422);
assert.equal(changes(),beforeLive);
for(const id of [15,16])await archive(id,44,{shipLit:63,shipKnown:63});
assert.equal((await call('/community?flight=17')).sample,null);
await call('/community',sample(17,44));
const original=table('webcast_readings').find(r=>r.flight===17);
assert.equal(original.stream,18482);
now+=100;
assert.equal((await gate(17,60)).mode,'live');
assert.equal((await gate(17,59)).mode,null);
upcoming=[];timings={};
now=launch17+86489;
assert.equal((await gate(14,12)).mode,null,'No fresh donor does not prove end of flight');
now++;
assert.equal((await gate(17,44)).mode,'archive');
await archive(17,44,fix);
assert.deepEqual(table('webcast_readings').filter(r=>r.flight===17),[original],'Original live samples take precedence');
await archive(17,45,fix);
assert.equal((await rows(17)).points[1].lat,25);
assert.equal((await call('/community?flight=17')).sample,null);
now+=200;
upcoming=[tile(18)];
timings={18:{PrimaryLaunchWindow:{Open:{Seconds:now-100},Close:{Seconds:now+200}}}};
const beforeWindow=changes();
assert.equal((await gate(18,40)).mode,'live');
assert.equal((await gate(18,200)).mode,null);
assert.equal((await gate(16,25)).mode,'archive');
assert.equal(changes(),beforeWindow);
await call('/community',sample(18,40));
assert.equal(table('webcast_launches').find(r=>r.flight===18).source,'webcast');
now+=86491;
upcoming=[tile(19)];
timings={19:{...exact(now-30),TZeroPaused:true,TZeroValue:30}};
assert.equal((await gate(19,25)).mode,null);
assert.equal((await gate(15,25)).mode,'archive');
await archive(15,25);
console.log('Live lag boundaries, launch holds, pre-lock clocks, historical backfill and original data retention passed.');

now+=86491;
upcoming=[];timings={};
past=[{...tile(21),missionStatus:'final',launchDate:new Date((now-220000)*1000).toISOString().slice(0,10)}];
assert.equal((await gate(21,99)).mode,'archive');
await archive(21,99,fix);
assert.equal((await metadata(21)).past,true);
assert.equal((await metadata(21)).epoch,null);
assert.equal(table('webcast_launches').find(r=>r.flight===21),undefined);
now+=31;
past=[{...tile(22),missionStatus:'final',launchDate:new Date((now-90000)*1000).toISOString()}];
assert.equal((await gate(22,35)).mode,'archive');
db.prepare("INSERT INTO webcast_launches(flight,epoch,checked,source,locked) VALUES(23,?,?, 'schedule',1)").run(now-60,now);
await archive(22,35,fix,422);
assert.equal(table('webcast_readings').find(r=>r.flight===22),undefined,'Fresh lock blocks uploads despite cached schedules');
now+=86491;
offline=true;
assert.equal((await gate(16,50)).mode,'archive');
await archive(16,50);
await archive(15,50);
now+=31;
offline=false;upcoming=[tile(24)];timings={};
assert.equal((await gate(14,50)).mode,null);
await archive(14,50,{},422);
console.log('Verified historical flight without an epoch and unconfirmed schedule handling passed.');

now+=86491;
const zero=now+120;
upcoming=[tile(25)];timings={25:exact(zero)};
const beforeCountdown=changes();
assert.equal((await gate(25,-120)).mode,'prelaunch');
assert.equal((await gate(25,-15)).mode,null);
assert.equal((await gate(26,-120)).mode,null);
await call('/community',sample(25,-120),422);
assert.equal(changes(),beforeCountdown);
now=zero-15;
assert.equal((await gate(25,-15)).mode,'prelaunch');
assert.equal(changes(),beforeCountdown);
now=zero;
await call('/community',sample(25,0,{alt:0,speed:0}));
assert.equal((await metadata(25)).first,0);
assert.equal((await rows(25)).points[0].t,0);
for(const n of [15,16]){
 await archive(n,0,{alt:0,speed:0});
 assert.equal((await metadata(n)).first,0);
 assert.equal((await rows(n)).points[0].t,0);
}
console.log('Read-only countdown validation and actual T0 storage in live and archived flights passed.');

// Held coordinates are a separate, numerical archive field. Neither the
// detailed playback API nor the live feed treats them as a position.
const heldPacket={phase:'orbit',speed:7300,alt:268000,heldGlobe:[20,-77]};
now=launch17+100000;
for(const heldGlobe of [[91,0],[0,-181],[1],[1,'2'],null,[0,1,2]])
 await archive(16,3200,{...heldPacket,heldGlobe},422);
await archive(16,3200,{...heldPacket,...fix},422);
await archive(16,3200,{...heldPacket,phase:'entry'},422);
await archive(16,3200,{...heldPacket,shipKnown:63,shipLit:7});
const segment=(n,t)=>call('/archive/data?flight='+n+'&trajectory=1&from='+t+'&to='+t);
const onlyHeld=async(n,t)=>{
 const p=(await segment(n,t)).positions;
 assert.deepEqual(p,[[t,null,null,268000,7300,null,'orbit',null,null,[20,-77]]]);
 const row=(await call('/archive/data?flight='+n+'&replay=1&detail=1&from='+t+'&to='+t)).points[0];
 assert.equal(row.lat,null);assert(!('heldGlobe' in row));
};
await onlyHeld(16,3200);
await archive(16,3200,heldPacket);
await onlyHeld(16,3200);
await archive(16,3200,{...fix,phase:'orbit',alt:268000,speed:7300});
assert((await segment(16,3200)).positions.some(p=>p[1]===25));
now=launch17+3200;
for(let t=3192;t<=3200;t++){now=launch17+t;await call('/community',sample(17,t,heldPacket))}
await onlyHeld(17,3200);
const liveHeld=(await call('/community?flight=17')).sample;
assert(liveHeld&&liveHeld.lat===null&&!('heldGlobe' in liveHeld));
console.log('Validated archive-only held coordinates, clock-gated live collection and separation from the live solution.');
