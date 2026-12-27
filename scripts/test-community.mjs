// Two independent clients and the actual SQL run in an isolated SQLite DB.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const db=new DatabaseSync(':memory:');
db.exec(read('drizzle/0000_webcast.sql'));
db.exec(read('drizzle/0001_webcast_orbits.sql'));
db.exec(read('drizzle/0002_flight16_history.sql'));
const env={DB:{batch:async statements=>statements.map(stmt=>stmt.run()),prepare:sql=>({bind:(...values)=>({
 run:()=>db.prepare(sql).run(...values),all:()=>({results:db.prepare(sql).all(...values)})
})})}};
const epoch=Date.parse('2026-12-21T21:13:56Z')/1000;
let seconds=4500,wallTime;
const backend=Function('Date',read('tracker/orbit.js')+'\n'+read('worker/community.js')+';return communityFeed')(class extends Date{static now(){return wallTime??1000*(epoch+seconds+6)}});
const origin='https://test.invalid';
const fetch=async(_,options={})=>{
 const headers={...options.headers,origin,'Content-Length':String(options.body?.length||0)};
 return backend(new Request(origin+'/community',{...options,headers}),env);
};
const post=p=>fetch(null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});
const get=async()=> (await (await fetch()).json()).sample;
const elements={},$=key=>elements[key]??={};
let linked=true,posts=0;
const deck=read('tracker/deck/console.js');
const geo=deck.slice(deck.indexOf('function advanceTrack('),deck.indexOf('function liveStep('));
const clientFetch=(url,options)=>{
 if(options.method==='POST')posts++;
 return fetch(url,options);
};
const app=Function('$','fetch','performance','Cast','Observer','render','mode','finite','gpsSec',
 'const wrap=a=>((a+540)%360+360)%360-180;'+geo+(read('tracker/deck/contribution-gate.js')+';'+read('tracker/deck/community.js'))+';return Community')($,clientFetch,{now:()=>seconds*1000},{linked:()=>linked},{update(){}},()=>{},'live',Number.isFinite,315964782);
const step=async t=>{
 seconds=t;
 const a=(t-4500)*.063;
 await app.contribute({observedFlight:16,seconds:t,inclination:30.5,fused:{S:{hs:'Webcast',ss:'Webcast',h:270,s:26460}}},
  {met:t,globe:true,age:0,planeFit:true,lat:a*.53,lon:a*.85,velocity:{bearing:57,vz:0}});
};
app.connected(true);app.mission(16);
await step(4500);await step(4506);
assert.equal(await get(),null);
$('shareTelemetry').checked=true;$('shareTelemetry').onchange();
await step(4510);await step(4516);assert.equal(await get(),null);
for(let t=4517;t<=4520;t++){
 await step(t);await step(t);
 if(t>=4519)assert.equal((await get()).t,t);
}
await step(4521);
assert.equal(posts,6);
assert.equal(db.prepare('SELECT count(*) AS n FROM webcast_samples').get().n,6);
const p=await get();assert.equal(p.t,4521);
assert.equal(Object.keys(p).length,10);
assert.equal((await post({...p,t:2000})).status,422);
const {received,...raw}=p;
assert.equal((await post({...raw,t:2000})).status,422);
assert.equal((await post({...raw,t:5000})).status,422);
assert.equal((await post({...raw,speed:4000})).status,422);
assert.equal((await post({...raw,lat:60})).status,422);
await app.poll();assert.equal(app.latest(),null);
app.connected(false);linked=false;await app.poll();assert.equal(app.latest().met,4521);
assert.equal(app.latest().velocity.bearing,57);
const fix=app.latest();
seconds+=.5;
const mid=app.frame(fix);
assert.equal(mid.met,4521.5);
assert.ok(mid.lat>fix.lat&&mid.lon>fix.lon);
await app.poll();
assert.deepEqual(app.frame(fix),mid);
assert.equal(app.latest().met,4521);
seconds=4522;
const before=app.frame(fix);
await post({...raw,lane:1+Math.floor((db.prepare('SELECT slot FROM webcast_samples LIMIT 1').get().slot-128)/32),t:4522,lat:raw.lat+.04,lon:raw.lon+.05});
await app.poll();
assert.equal(app.latest().met,4522);
const next=app.frame(app.latest());
assert.ok(Math.abs(before.lon-next.lon)<1e-9&&Math.abs(before.lat-next.lat)<1e-9);
seconds+=5;
assert.equal(app.frame(app.latest()).moving,true);
seconds+=2;
assert.equal(app.frame(app.latest()).moving,false);
assert.equal(app.frame(app.latest()).met,4528);
assert.equal(app.latest().met,4522);
assert.equal((await get()).t,4522);
linked=true;assert.equal(app.latest(),null);
console.log('Six consecutive seconds, duplicate suppression, smooth handover and bounded extrapolation passed.');
linked=false;seconds+=19;assert.equal(await get(),null);assert.equal(app.latest(),null);
console.log('Opt-in, two-frame motion checks, freshness, source priority and SQLite passed.');

// Independently dated observation from the broadcast. Do not derive the
// wall clock from the relay epoch, as that would mask a one-minute offset.
wallTime=Date.parse('2026-12-22T12:15:11+09:00');
const live={...raw,t:6*3600+60};
assert.deepEqual(await (await post(live)).json(),{accepted:true,lag:15});
wallTime+=5000;
assert.equal((await post({...live,t:live.t+5,lat:live.lat+.17,lon:live.lon+.26})).status,200);
assert.equal((await get()).t,live.t+5);
for(const lag of [-4,-3,0,90,91]){
 const response=await post({...live,t:live.t+20-lag});
 assert.equal(response.status,lag< -3||lag>90?422:200);
 if(response.status===422)assert.deepEqual(await response.json(),{reason:'clock',lag});
}
assert.deepEqual(await (await post({...live,speed:4000})).json(),{reason:'motion'});
console.log('T+06:01:00 at 12:15:11 JST accepted at 15 s delay. Clock and motion errors distinguished.');

// Exercise the real sender, database, shared readout, fullscreen HUD and
// orbit counter with a joining viewer that has no local GPS or history.
const ui=Function('$','fetch','performance','Cast','Observer','render','mode','finite','gpsSec',[
 read('tracker/orbit.js'),read('tracker/deck/coast.js'),read('tracker/deck/attitude.js'),geo,
 deck.slice(deck.indexOf('function followCamera('),deck.indexOf('let shipTrail=')),
 deck.split('\n').filter(line=>/^const (fmt|esc|metric|met|rows)=/.test(line)).join('\n'),
 deck.slice(deck.indexOf('function hudMotion('),deck.indexOf('function installBroadcast(')),
 deck.slice(deck.indexOf('const orbitTables'),deck.indexOf('function clock()')),
 read('tracker/deck/forecast.js').split('let forecastRows=')[0],read('tracker/deck/mission-timeline.js'),
 (read('tracker/deck/contribution-gate.js')+';'+read('tracker/deck/community.js')),
 `let chosen,vehicle,modelChoice,aligned,camera,drawn,plotted,tab='vehicle';
 const launchPad={lat:26,lon:-97};
 const wrap=a=>((a+540)%360+360)%360-180,noop=()=>{},twoDigits=n=>String(n).padStart(2,'0');
 const Model={choose:noop,split:noop,reference:noop,align:(...args)=>{aligned=args}},Globe={update:(...args)=>{drawn=args[1];camera=args[6]}};
 const Option=class{},chart=points=>{plotted=points},clock=showOrbit,coastControl=noop,flag=noop;
 return {Community,hudMotion,Orbit,Attitude,pose:()=>aligned,camera:()=>camera,drawn:()=>drawn,plotted:()=>plotted};`
].join('\n;'))($,clientFetch,{now:()=>seconds*1000},{linked:()=>linked},{update(){}},()=>{},'live',Number.isFinite,315964782);
$('poseInfo').classList={toggle(){}};
$('watch').hidden=true;$('vehicle').replaceChildren=()=>{};$('vehicle').dataset={};
$('dragBeta').value='auto';$('orbits').value='4';
$('orbitCount').setAttribute=$('orbitProgress').setAttribute=()=>{};
const client=ui.Community;
wallTime=undefined;linked=true;client.connected(true);client.mission(16);$('shareTelemetry').checked=true;
for(const t of [23200,23206,23210]){
 seconds=t;
 if(t===24110){
  await client.contribute({stage:'S',observedFlight:16,seconds:t,inclination:30.5,
   fused:{S:{hs:'Webcast',ss:'Webcast',h:269,s:26460}}},
   {met:t,globe:true,planeFit:true,age:0,lat:.33,lon:.52,velocity:{bearing:57,vz:-12}});
  assert.equal((await get()).nose,undefined);
 }
 await client.contribute({stage:'S',observedFlight:16,seconds:t,inclination:30.5,globe:{phaseFit:true},
  learning:{count:5200,span:8500,period:5400},result:{pose:{angle:-55,space:{bearing:92,pitch:-3}}},
  fused:{S:{hs:'Webcast',ss:'Webcast',h:269,s:26460}}},
  {met:t,globe:true,phaseFit:true,age:0,planeFit:true,lat:(t-23200)*.033,lon:(t-23200)*.052,velocity:{bearing:57,vz:-12}});
}
linked=false;client.connected(false);await client.poll();
const sample=client.latest();
assert.equal(sample.met,23210);assert.equal(sample.period,5400);
client.display(sample,true);
assert.equal($('orbitText').textContent,'≈ Orbit 05 · 0%');
assert.equal($('orbitCount').hidden,false);
assert.equal(ui.pose()[2].bearing,92);
assert.match($('technical').innerHTML,/Coordinates/);
assert.match($('technical').innerHTML,/5,200 fixes/);
assert.match($('technical').innerHTML,/Nose bearing/);
const metrics=[...$('metrics').innerHTML.matchAll(/<label>(.*?)<\/label><strong>(.*?)<\/strong>/g)].map(([,label,value])=>({
 querySelector:k=>({textContent:k==='label'?label:value.replace(/<\/?em>/g,'')})
}));
const tech=[...$('technical').innerHTML.matchAll(/<div>(.*?)<span>(.*?)<\/span>/g)].map(([,label,value])=>({
 firstChild:{textContent:label},querySelector:()=>({textContent:value})
}));
assert.deepEqual(ui.hudMotion(metrics,tech),['≈ 57.0°','-0.09°','7,350.0 m/s','-12.0 m/s','Horizontal speed']);
assert.equal(ui.Orbit.webcastProgress(sample,23210,null).current,5);
assert.equal(ui.Orbit.webcastProgress(sample,1575,5400),null);
assert.equal(ui.Orbit.webcastProgress(sample,77800,5400).completed,14);
const {received:stamp,...body}=await get();
for(const invalid of [{axis:999},{nose:-5},{period:500},{span:99},{fixes:'text'},{html:'x'}]){
 assert.equal((await post({...body,...invalid})).status,422);
}
client.display({...sample,velocity:null,lat:null,lon:null,axis:null,nose:null,pitch:null,map:null},true);
assert.match($('technical').innerHTML,/Gauges only/);
assert.match($('technical').innerHTML,/Heading<span>N\/A/);
assert.equal(ui.pose()[0],null);
console.log('Shared telemetry, viewer HUD, model, late orbit join, invalid extensions and missing data passed.');

// Earlier senders supplied a signed icon angle only. A -96° axis on
// the orbital compass is not a -6° nose pitch.
for(const axis of [-96,-93,83]){
 const p={...sample,axis,nose:undefined,pitch:undefined};
 client.display(p,false);
 const space=ui.pose()[2];
 assert.equal(space.pitch,0);
 assert.deepEqual(space,ui.Attitude.compassPose(axis));
 assert.equal(ui.camera().title,'Ship 43');
 assert.equal(ui.camera().target,p);
 assert.equal(ui.camera().webcastPose,true);
 assert.equal(ui.camera().split,140);
 assert.match($('technical').innerHTML,/Unknown · level assumed/);
}
client.display({...sample,axis:undefined,nose:undefined,pitch:undefined},false);
assert.equal(ui.pose()[2],null);assert.equal(ui.camera().noAttitude,true);
client.display({...sample,met:79000,axis:-96,pitch:-6},false);
assert.equal(ui.pose()[2].pitch,-6);
client.display({...sample,met:79000,axis:-96,nose:undefined,pitch:undefined},false);
assert.equal(ui.pose()[2],null);
for(const invalid of [{poseMode:1,pitch:-6},{poseMode:9},{face:800},{heldPose:2}]){
 assert.equal((await post({...body,...invalid})).status,422);
}
linked=true;client.connected(true);client.mission(16);$('shareTelemetry').checked=true;
const axis=-96,space=ui.Attitude.compassPose(axis);
for(const t of [24100,24106,24110]){
 seconds=t;
 if(t===24110){
  await client.contribute({stage:'S',observedFlight:16,seconds:t,inclination:30.5,
   fused:{S:{hs:'Webcast',ss:'Webcast',h:269,s:26460}}},
   {met:t,globe:true,planeFit:true,age:0,lat:.33,lon:.52,velocity:{bearing:57,vz:-12}});
  assert.equal((await get()).nose,undefined);
 }
 await client.contribute({stage:'S',observedFlight:16,seconds:t,inclination:30.5,globe:{phaseFit:true},
  learning:{count:11000,span:21000,period:5379.68},result:{pose:{angle:axis,measured:true,face:13,space}},
  fused:{S:{hs:'Webcast',ss:'Webcast',h:269,s:26460}}},
  {met:t,globe:true,phaseFit:true,age:0,planeFit:true,lat:(t-24100)*.033,lon:(t-24100)*.052,velocity:{bearing:57,vz:-12}});
}
linked=false;client.connected(false);await client.poll();
const shared=client.latest();assert.equal(shared.met,24110);assert.equal(shared.poseMode,1);
client.display(shared,false);
assert.equal(ui.pose()[2].level,true);assert.equal(ui.pose()[2].pitch,0);
assert.ok(Math.abs(ui.pose()[2].bearing-space.bearing)<1e-10);
assert.equal(ui.pose()[3],13);
assert.equal(ui.camera().webcastPose,true);
assert.equal($('scopeLabel').textContent,'Ship 43');
console.log('Flight 16 compass, legacy axis, current sender, ship camera, absent pose and entry passed.');

// Feed an isolated mock webcast orbit through the same fitter and relay as
// a live connection. The receiver has no observation book of its own.
const {webcastMapSource}=await import('./webcast-map.mjs');
const {reader,Cutoff,LiveSky}=Function('$','finite',[
 read('tracker/orbit.js'),read('tracker/deck/coast.js'),read('tracker/deck/live-sky.js'),
 geo,await webcastMapSource(),
 'const wrap=a=>(a+540)%360-180,bridgeSeconds=40;return {reader:WebcastGlobe.tracker(),Cutoff,LiveSky}'
].join('\n;'))($,Number.isFinite);
$('dragBeta').value='auto';$('orbits').value='4';
const fixture=JSON.parse(read('tracker/data/flight15.json')).rows.filter(([s])=>s>=1600&&s<=25200)
 .map(([s,alt,lat,lon])=>({t:Math.round(s),alt,speed:7334,dp:0,fix:{lat,lon,large:true,score:.99}}));
for(const r of fixture)reader.memory.put(16,r.t,r);
const initial=ui.Orbit.fitWebcastArc(fixture.map(r=>({...r,...r.fix})),Cutoff.phase(25200));
const orbitModel=ui.Orbit.arcProjector(initial.arc,25200);
assert(orbitModel);
function mock(t){
 const point=orbitModel.place(t),q={seconds:t,flight:16,observedFlight:16,stage:'S',
  phase:Cutoff.phase(t),fused:{S:{s:26402,h:Math.round(point.alt/1000),hs:'Webcast',ss:'Webcast',dp:0}},
  fields:[{},{}],globe:{phaseFit:true}};
 const v=reader.track({...point,large:true,score:.99},q,null,null);
 assert(v?.phaseFit&&v.orbitCurve?.length===20&&v.planeFit);
 assert.equal(typeof v.arc,'number');
 return {q,v:{...v,flight:16,globe:true,met:t}};
}
linked=true;client.connected(true);client.mission(16);$('shareTelemetry').checked=true;
let lastFit;
for(const t of [25200,25260,25800,30000,30540,30594,30596,30600]){
 seconds=t;
 const {q,v}=lastFit=mock(t);
 await client.contribute(q,v);
}
const local=lastFit.v;
assert.ok([0,2,4].every(i=>local.checks[i]>0));
const coastLocal=Cutoff.estimate(local,seconds,local.velocity,'Webcast globe');
assert(coastLocal?.arcFit);
linked=false;client.connected(false);await client.poll();
const remote=client.latest();
assert.equal(remote?.met,30600);
assert.deepEqual(remote.orbitCurve,local.orbitCurve);
assert.deepEqual(remote.checks,local.checks);
client.display(remote,false);
assert.match($('technical').innerHTML,/Mean period/);
assert.doesNotMatch($('technical').innerHTML,/vs globe|Δ vs G31-3 plan/);
const coastRemote=Cutoff.estimate(remote,seconds,remote.velocity,'Community webcast');
assert(coastRemote.arcFit);
assert.deepEqual(coastRemote.points,coastLocal.points);
const sky=LiveSky.predict(remote);
assert(sky.arcFit&&sky.throughEntry&&sky.planned);
assert(sky.route.every((p,i,r)=>!i||p.t>r[i-1].t&&p.t-r[i-1].t<=(p.alt>120000?15.01:16.01)));
assert.equal(sky.route.at(-1).t,79801-remote.met);
assert.equal(sky.route.find(p=>p.t===5400).lon,coastRemote.points.find(p=>p.dt===5400).lon);
assert(!ui.Orbit.arcForecast(remote,77727));
assert(!ui.Orbit.arcForecast({...remote,diverted:true},seconds));
assert(!ui.Orbit.arcForecast({...remote,lon:remote.lon+5},seconds));
assert(!ui.Orbit.arcForecast({...remote,orbitCurve:null},seconds));
$('dragBeta').value='0';
assert(!Cutoff.estimate(remote,seconds,remote.velocity,'Community webcast').arcFit);
const {received:receivedAt,...packet}=await get();
for(const bad of [{orbitCurve:[1,2]},{orbitCurve:Array(20).fill(0)},{checks:[1,'bad',1,2,1,3]},
 {checks:[121,1,2,1,2,1]},{map:1},{orbitCurve:undefined}]){
 assert.equal((await post({...packet,...bad})).status,422);
}
console.log('Full orbit forecast, three independent lead times, community round trip, sky, fallback and validation passed.');

// Swapping the inertial orientation by 180° reverses the sign of the
// vertical side vector. It does not reverse the direction of flight.
const flipped=fixture.map(r=>({...r,...r.fix,lon:r.fix.lon>0?r.fix.lon-180:r.fix.lon+180}));
const opposite=ui.Orbit.fitWebcastArc(flipped,Cutoff.phase(25200));
assert(opposite.arc&&opposite.arc[8]*initial.arc[8]<0);
const reversed=opposite.arc.slice();
for(let i=6;i<=8;i++)reversed[i]*=-1;
assert.equal(ui.Orbit.arcProjector(reversed,25200),null);
for(const correlated of [false,true]){
 const points=[];
 for(let t=1800;t<25100;t+=4){
  const p=orbitModel.place(t);
  const offset=(Math.floor(t/(correlated?60:4))%2?1:-1)*.33;
  points.push({...p,lat:p.lat+offset,t,speed:7334});
 }
 const model=ui.Orbit.fitWebcastArc(points,Cutoff.phase(25200));
 assert(model.rms>30000&&model.rms<50000);
 assert.equal(model.arcStatus,0);
 assert(model.arc);
}
assert.equal((await post({...packet,arcStatus:2})).status,422);
const {orbitCurve,checks,changeKm,...without}=packet;packet.lane=without.lane=1;
assert.equal((await post({...without,arcStatus:2})).status,200);
assert.deepEqual((await get()).orbitCurve,orbitCurve);
for(const arcStatus of [0,1.5,'2',5])assert.equal((await post({...without,arcStatus})).status,422);
assert.match($('technical').innerHTML,/Full orbit fit/);
client.display({...remote,orbitCurve:null,checks:null,arcStatus:2},false);
assert.match($('technical').innerHTML,/Globe scatter too high/);
console.log('Both plane orientations, persistent vs random scatter, same-second fit priority and diagnostics passed.');

// Brief gaps on a mixed-version feed may use only the previous real
// curve, and only if the new reading passes the same projection checks.
$('dragBeta').value='auto';
async function missing(dt,extra={}){
 seconds=30600+dt;
 const pt=ui.Orbit.arcProjector(orbitCurve,seconds).place(seconds);
 assert.equal((await post({...without,t:seconds,...pt,...extra})).status,200);
 await client.poll();
 assert.equal(client.latest()?.met,seconds);
 return client.latest();
}
const held=await missing(3);
assert.deepEqual(held.orbitCurve,orbitCurve);
assert.equal(held.curveTime,30600);
client.display(held,false);
assert.match($('technical').innerHTML,/Prior fit · 3 s old/);
assert.equal((await missing(10)).curveTime,30600);
assert.equal((await missing(16)).orbitCurve,undefined);
async function restoreCurve(dt){
 seconds=30600+dt;
 const pt=ui.Orbit.arcProjector(orbitCurve,seconds).place(seconds);
 assert.equal((await post({...packet,t:seconds,...pt})).status,200);
 await client.poll();
 assert.deepEqual(client.latest().orbitCurve,orbitCurve);
}
await restoreCurve(17);
assert.equal((await missing(18,{arcStatus:2})).orbitCurve,undefined);
await restoreCurve(19);
assert.equal((await missing(20,{period:packet.period+3})).orbitCurve,undefined);
console.log('Bounded curve reuse, explicit quality refusal and incompatible period passed.');

// Several opted-in sessions can post at the same second. Their phase
// constants refer to different tracks. Compare at common mission times.
const shifted=offset=>orbitCurve.map((v,i)=>i===9?v+offset:v);
async function sendModel(lane,time,curve,changeKm=2,lag=0){
 seconds=time+lag;
 const model=ui.Orbit.arcProjector(curve,time);
 const place=model.place(time),motion=ui.Orbit.curveMotion(model,time);
 const message={...packet,...place,lane,t:time,bearing:motion.bearing,vz:motion.vz,
  speed:motion.speed,changeKm,orbitCurve:curve};
 const response=await post(message);
 assert.equal(response.status,200,JSON.stringify(await response.json()));
}
const clean=shifted(0),near=shifted(.002),far=shifted(.035);
for(const t of [30700,30704]){
 await sendModel(3,t,clean);
 await sendModel(5,t,far,31);
}
const split=await get();
assert.equal(split.excluded,1);
assert.deepEqual(split.orbitCurve,clean);
assert(!split.models);
for(const t of [30700,30704]){
 await sendModel(4,t-2,near,18,2);
 await sendModel(6,t,clean);
}
assert.equal((await (await fetch()).json()).activeSessions,4);
const combined=await get();
assert.equal(combined.t,30704);
assert.equal(combined.models.length,2);
assert.equal(combined.excluded,1);
assert(!('lane' in combined)&&!combined.checks);
assert(Math.abs(combined.models.reduce((s,m)=>s+m[0],0)-1)<1e-9);
const a=ui.Orbit.arcProjector(clean,30704).place(30704);
const b=ui.Orbit.arcProjector(near,30704).place(30704);
assert(ui.Orbit.separationKm(combined,a)>1);
assert(ui.Orbit.separationKm(combined,a)<ui.Orbit.separationKm(combined,b));
assert(combined.spreadKm>5&&combined.spreadKm<14);
await client.poll();
const merged=client.latest();
assert.deepEqual(merged.models,combined.models);
client.display(merged,false);
assert.match($('technical').innerHTML,/2 fits combined/);
assert.match($('technical').innerHTML,/Sharing sessions<span>4/);
const fused=Cutoff.estimate(merged,merged.met,merged.velocity,'Community webcast');
assert(fused.arcFit);
const fusedSky=LiveSky.predict(merged);
assert(fusedSky.arcFit);
assert.equal(fusedSky.route.find(p=>p.t===5400).lon,fused.points.find(p=>p.dt===5400).lon);
const sharedModel=ui.Orbit.combinedModel(merged.models,merged.met);
assert(ui.Orbit.separationKm(sharedModel.place(merged.met+12000),fused.points.find(p=>p.dt===12000))<.001);
for(const extra of [{lane:-1},{lane:0},{lane:513},{lane:.8},{models:[]},{changeKm:-5},{changeKm:81}]){
 assert.equal((await post({...packet,t:seconds,...extra})).status,422);
}
await sendModel(5,30705,far,31);
assert.equal((await get()).models.length,2);
await sendModel(7,30705,near,4); // a single frame must not count
assert.equal((await get()).t,30704);
for(const t of [30720,30724])await sendModel(3,t,clean);
assert(!(await get()).models);
assert(!ui.Orbit.combinedModel([[0,clean],[1,near]],30724));
const anti=shifted(.001);
let seam=30724;
while(seam<36100&&Math.abs(ui.Orbit.arcProjector(clean,30724).place(seam).lon)<179.96)seam++;
assert(seam<36100);
const across=ui.Orbit.combinedModel([[.5,clean],[.5,anti]],30724).place(seam);
assert(Math.abs(across.lon)>179.8);
console.log('Asynchronous contributors, weight, duplicates, disagreement, consensus, forecast parity, expiry and antimeridian passed.');

// A long, stable recording with correlated >50 km raw errors previously
// failed before curve packing. Replay through the actual donor and SQL.
const noisyReader=Function('$','finite',[
 read('tracker/orbit.js'),read('tracker/deck/coast.js'),geo,await webcastMapSource(),
 'const wrap=a=>(a+540)%360-180,bridgeSeconds=40;return WebcastGlobe.tracker()'
].join('\n;'))($,Number.isFinite);
for(let t=1800;t<31700;t+=5){
 const p=orbitModel.place(t);
 noisyReader.memory.put(16,t,{t,alt:p.alt,speed:7334,dp:0,
  fix:{lat:p.lat+.49*(Math.floor(t/60)%2?1:-1),lon:p.lon,large:true,score:.99}});
}
linked=true;client.connected(true);client.mission(16);$('shareTelemetry').checked=true;$('shareTelemetry').onchange();
let lastNoisy;
for(const t of [31700,31706,31710]){
 seconds=t;
 const p=orbitModel.place(t),motion=ui.Orbit.curveMotion(orbitModel,t);
 const q={seconds:t,flight:16,observedFlight:16,stage:'S',
  phase:Cutoff.phase(t),fused:{S:{s:Math.round(motion.speed*3.6),h:Math.round(p.alt/1000),hs:'Webcast',ss:'Webcast',dp:0}},
  fields:[{},{}],globe:{phaseFit:true}};
 const v=noisyReader.track({...p,large:true,score:.99},q,null,null);
 assert(v.orbitCurve&&Number.isFinite(v.changeKm)&&v.changeKm<80);
 lastNoisy={...v,flight:16,globe:true,met:t};
 await client.contribute(q,lastNoisy);
}
linked=false;client.connected(false);await client.poll();
const noisyReceived=client.latest();
assert.equal(noisyReceived.met,31710);
assert.equal(noisyReceived.changeKm,+lastNoisy.changeKm.toFixed(2));
assert.deepEqual(noisyReceived.orbitCurve,lastNoisy.orbitCurve);
assert.deepEqual(ui.Orbit.arcForecast(noisyReceived,31710).points,ui.Orbit.arcForecast(lastNoisy,31710).points);
console.log('Stable fit shared despite correlated globe errors. Forecast revision in km',noisyReceived.changeKm);

// Stop the donor. Local ticking continues when the GET request itself
// fails. Later a new tab joins with no local record or prior animation.
const beforeGap=seconds,postsBeforeGap=posts;
seconds+=6;
client.tick();
assert(client.latest().projection);
seconds=beforeGap+93;
client.tick();
const predicted=client.latest();
assert(predicted.projection&&predicted.age>=93&&predicted.gap===93);
const expected=ui.Orbit.arcForecast(noisyReceived,beforeGap,93).points.at(-1);
assert.equal(predicted.lat,expected.lat);
assert.equal(predicted.lon,expected.lon);
assert.equal(predicted.met,beforeGap+93);
assert.equal(predicted.reading,beforeGap);
assert(!('axis' in predicted)&&!('nose' in predicted)&&!('arms' in predicted));
const gapReply=await (await fetch()).json();
assert.equal(gapReply.sample,null);
assert.deepEqual(gapReply.projection.orbitCurve,lastNoisy.orbitCurve);
assert(!('axis' in gapReply.projection));
const visitor=Function('$','fetch','performance','Cast','Observer','render','mode','finite','gpsSec','Orbit',
 'const wrap=a=>((a+540)%360+360)%360-180;'+geo+(read('tracker/deck/contribution-gate.js')+';'+read('tracker/deck/community.js'))+';return Community')(
 $,clientFetch,{now:()=>seconds*1000},{linked:()=>linked},{update(){}},()=>{},'live',Number.isFinite,315964782,ui.Orbit);
await visitor.poll();
assert.deepEqual(visitor.latest(),predicted);
client.display(predicted,false);
assert.match($('mapTitle').textContent,/PREDICTION/);
assert.match($('metrics').innerHTML,/Predicted/);
assert.doesNotMatch($('metrics').innerHTML,/Webcast/);
assert.match($('feedNote').textContent,/since update/);
assert.equal(ui.camera().webcastPose,false);
assert.equal(ui.camera().noAttitude,true);
assert.equal(posts,postsBeforeGap);
// A cold viewer can draw a full orbit from a v1.0.58 packet. Reconstructed
// positions belong only to the map and must not become altitude samples.
const cold={...noisyReceived};
delete cold.activeSessions;
const chartSize=ui.plotted().length;
for(const state of [cold,merged,predicted]){
 for(const option of ['1','2','4','all']){
  $('communityTrail').value=option;
  client.display(state,false);
  const line=ui.drawn(),last=line.at(-1);
  assert.equal(last.met,state.met);
  assert.equal(last.lat,state.lat);
  assert.equal(last.lon,state.lon);
  assert.equal(last.alt,state.alt);
  assert.equal($('past').disabled,false);
  assert(!line.some(p=>p.gap||p.met<1576||p.met>state.met));
  const curves=state.models||[[1,state.orbitCurve]];
  const from=Math.max(...curves.map(([,curve])=>curve[0]-curve[1]/2));
  assert.equal(line[0].met,option==='all'?from:Math.max(from,state.met-state.period*Number(option)));
  assert(line.length>=350);
  for(let i=1;i<line.length;i++){
   const dt=line[i].met-line[i-1].met;
   assert(dt>0&&dt<=15.001);
   assert(ui.Orbit.separationKm(line[i],line[i-1])<130);
  }
  if(state.projection)for(const pos of state.projectedPath)
   assert.equal(line.find(p=>p.met===state.reading+pos.dt)?.lat,pos.lat);
  assert.equal(ui.plotted().length,chartSize);
  assert.notEqual(line,ui.plotted());
 }
}
assert(Cutoff.fittedTrail(lastNoisy,'1').length>350);
$('communityTrail').value='received';
client.display(cold,false);
assert.equal(ui.drawn(),ui.plotted());
for(const bad of [{flight:15},{map:1},{orbitCurve:null},{orbitCurve:[0]},{met:77727},
 {lat:cold.lat+15},{diverted:true},{models:[[1,[]]]}]){
 assert.equal(Cutoff.fittedTrail({...cold,...bad},'1'),null);
}
console.log('v1.0.58 trails, selectable history, fused and projected segments, date line and chart isolation passed.');
$('communityTrail').value='1';
linked=true;assert.equal(visitor.latest(),null);linked=false;
seconds++;
await visitor.poll();
assert.equal(visitor.latest().gap,94);
for(const t of [31810,31814])await sendModel(15,t,lastNoisy.orbitCurve);
await visitor.poll();
assert.equal(visitor.latest().met,31814);
assert(!visitor.latest().projection);
seconds=lastNoisy.orbitCurve[2]+5400;
visitor.tick();
assert.equal(visitor.latest(),null);
await visitor.poll();
assert.equal(visitor.latest(),null);
console.log('Offline projection, fresh viewer after 93 s, labels, reconnect, expiry and no recirculation passed.');

// Shift a valid synthetic orbit to shortly before the planned burn.
const preBurn=lastNoisy.orbitCurve.slice();
preBurn[0]+=45900;preBurn[2]+=45900;
for(const t of [77620,77624])await sendModel(16,t,preBurn);
seconds=77690;
await visitor.poll();
assert(visitor.latest()?.projection);
seconds=77727-6; // test server has a 6-second playback delay
visitor.tick();
assert.equal(visitor.latest(),null);
assert.equal((await (await fetch()).json()).projection,undefined);
console.log('No community extrapolation across the scheduled deorbit burn.');

// A newer contributor leads the full-curve donor by eight webcast seconds.
// A handoff must not change the long prediction or erase the previous orbit.
db.exec('DELETE FROM webcast_samples; DELETE FROM webcast_orbits');
const {support,aidLevel}=Function('Orbit',read('worker/community.js')+';return {support,aidLevel}')(ui.Orbit);
function partial(t,offset=.001){
 const model=ui.Orbit.arcProjector(shifted(offset),t);
 const point=model.place(t),v=ui.Orbit.curveMotion(model,t);
 return {...point,t,lane:4,bearing:v.bearing,speed:v.speed,vz:v.vz,age:0,
  inclination:packet.inclination,map:3,span:1560,fixes:100};
}
const reference=partial(30704,0),helper=partial(30704);
const assist=q=>support(reference,[{top:q,valid:[q]}]);
for(const [span,expected] of [[299,0],[300,1],[1199,1],[1200,2]]){
 const q={...helper,span};
 assert.equal(aidLevel(q),expected);
 assert.equal(assist(q).positionAids??0,Number(expected>0));
 assert.equal(assist(q).coastAids??0,Number(expected===2));
}
assert.equal(assist({...helper,map:undefined,lat:null,lon:null,bearing:null}).gaugeChecks,1);
assert.equal(assist({...helper,lat:helper.lat+1}).positionAids,undefined);
assert.equal(assist({...helper,arcStatus:4}).positionAids,undefined);
assert.equal(assist(partial(30701)).coastAids,1);
assert.equal((await post({...helper,longState:[0,0,0]})).status,422);
for(const t of [30700,30704])await sendModel(3,t,clean,2,8);
async function sendPartial(t){
 seconds=t;
 const response=await post(partial(t));
 assert.equal(response.status,200,JSON.stringify(await response.json()));
}
for(let t=30700;t<=30712;t++)await sendPartial(t);
await client.poll();
const joint=client.latest();
assert.equal(joint.activeSessions,2);
assert.equal(joint.met,30704);
assert.equal(joint.coastAids,1);
assert.equal(joint.gaugeChecks,1);
assert.deepEqual(joint.orbitCurve,clean);
assert.notEqual(joint.lon,reference.lon);
const solo={...joint,...reference,longState:undefined,velocity:{...joint.velocity,bearing:reference.bearing}};
const ahead=v=>ui.Orbit.arcForecast(v,30704,5400).points;
assert.deepEqual(ahead(joint).slice(40),ahead(solo).slice(40));
for(const t of [30734,30738,30740])await sendPartial(t);
await client.poll();
const takeover=client.latest();
assert.equal(takeover.met,30740);
assert.equal(takeover.activeSessions,1);
assert(!takeover.orbitCurve);
client.display(takeover,false);
assert(ui.drawn().length>350);
assert.notEqual(ui.drawn(),ui.plotted());
seconds++;
client.tick();
assert.equal(client.latest(),takeover);
assert((await (await fetch()).json()).projection.orbitCurve);
await visitor.poll();
assert.equal(visitor.latest().met,30740);
visitor.tick();
assert(!visitor.latest().projection);
const threeHours=[];
for(let t=1800;t<=12600;t+=30)threeHours.push({...orbitModel.place(t),t,speed:7334});
assert(!ui.Orbit.fitWebcastArc(threeHours.slice(0,-1),Cutoff.phase(12600)).arc);
assert(ui.Orbit.fitWebcastArc(threeHours,Cutoff.phase(12600)).arc);
console.log('Staged contributors, long-range isolation, 8 s clock offset, trail handoff and three-hour export passed.');

// Simulate a running legacy donor. The durable checkpoint must survive
// two complete ring rotations, then a total outage and a new page load.
const wipe=()=>db.exec('DELETE FROM webcast_samples; DELETE FROM webcast_orbits');
const coldClient=()=>Function('$','fetch','performance','Cast','Observer','render','mode','finite','gpsSec','Orbit',
 'let vehicle;const wrap=a=>((a+540)%360+360)%360-180;'+geo+(read('tracker/deck/contribution-gate.js')+';'+read('tracker/deck/community.js'))+';return Community')(
 $,clientFetch,{now:()=>seconds*1000},{linked:()=>false},{update(){}},()=>{},'live',Number.isFinite,315964782,ui.Orbit);
const archived=()=>db.prepare('SELECT * FROM webcast_orbits WHERE kind=1').all();
wipe();
await sendModel(3,30700,clean);
assert.equal(archived().length,0);
await sendModel(3,30704,clean);
assert.equal(archived().length,1);
const stored=archived()[0];
assert.equal(stored.received,epoch+30710);
assert(!('axis' in JSON.parse(stored.payload)));
for(let t=30705;t<=30775;t++){
 seconds=t;
 const q=partial(t,0);
 assert.equal((await post({...q,lane:3,span:packet.span,fixes:packet.fixes,period:packet.period,arcStatus:3})).status,200);
}
assert.equal(db.prepare('SELECT count(*) n FROM webcast_samples').get().n,32);
assert(!db.prepare('SELECT payload FROM webcast_samples').all().some(r=>JSON.parse(r.payload).orbitCurve));
assert.deepEqual(archived()[0],stored);
assert.equal((await get()).t,seconds);
seconds+=42;
const empty=await (await fetch()).json();
assert.equal(empty.sample,null);
assert.equal(empty.activeSessions,0);
assert.deepEqual(empty.projection.orbitCurve,clean);
const fresh=coldClient();
await fresh.poll();
assert(fresh.latest().projection&&!fresh.latest().coastOnly);
assert.equal(fresh.latest().reading,30704);
assert.equal(fresh.latest().gap,seconds-30704);
await client.poll();
assert.deepEqual(client.latest(),fresh.latest());
client.display(client.latest(),false);
assert(ui.drawn().length>350);
assert.match($('mapTitle').textContent,/PREDICTION/);
seconds+=120;
fresh.tick();
assert.equal(fresh.latest().gap,seconds-30704);
await fresh.poll();
assert.equal(fresh.latest().reading,30704);
assert.deepEqual(archived()[0],stored);
seconds=clean[2]+5400-6;
await fresh.poll();
assert.equal(fresh.latest(),null);
assert.equal((await (await fetch()).json()).projection,undefined);
console.log('Two complete ring rotations, total outage, new viewer, map trail, offline ticks and original fit expiry passed.');
wipe();
for(const t of [30720,30724])await sendPartial(t);
seconds+=23;
const shortVisitor=coldClient();
await shortVisitor.poll();
const drift=shortVisitor.latest();
assert(drift.projection&&drift.coastOnly&&!drift.orbitCurve);
assert.equal(drift.gap,23);
assert.equal(drift.reading,30724);
await client.poll();
assert.deepEqual(client.latest(),drift);
client.display(client.latest(),false);
assert.match($('technical').innerHTML,/Last fitted position and velocity/);
assert(!('axis' in drift));
seconds=30724+600-6;
shortVisitor.tick();
await shortVisitor.poll();
assert.equal(shortVisitor.latest(),null);
wipe();
for(const t of [30700,30704])await sendModel(3,t,clean);
for(const t of [30708,30712]){
 seconds=t;
 assert.equal((await post({...partial(t,0),lane:3,span:packet.span,fixes:packet.fixes,period:packet.period,arcStatus:4})).status,200);
}
assert.equal(archived()[0].payload,null);
seconds+=33;
await shortVisitor.poll();
assert.equal(shortVisitor.latest(),null);
assert.equal((await (await fetch()).json()).projection,undefined);
console.log('Coast-only fallback, ten-minute cutoff and persistent invalidation passed.');

// Archive survives old and new lane reuse, and keeps frozen predictions
// separate from later pose upgrades and corrected measurements.
const historyAPI=Function(read('tracker/orbit.js')+'\n'+read('worker/community.js')+';return flightHistory')();
const archiveGet=async query=>{
 const r=await historyAPI(new Request(origin+'/archive/data?'+query),env);
 assert.equal(r.status,200);
 return r.json();
};
wallTime=undefined;
seconds=packet.t;
const testFrame={...packet,session:13579246,lane:38,raw:[packet.lat+.01,packet.lon]};
assert.equal((await post(testFrame)).status,200);
let found=(await archiveGet('from='+seconds)).rows.find(r=>r.stream===testFrame.session);
assert.deepEqual(found.raw,testFrame.raw);
assert.equal(found.sample.lat,packet.lat);
assert.equal(found.sample.session,undefined);
const frozen=async()=> (await archiveGet('type=forecasts&from='+seconds)).rows.find(r=>r.stream===testFrame.session);
const snap=await frozen();
assert(snap);
assert.deepEqual(snap.forecast.map(x=>x.t-seconds),[60,600,5400,10800,18000]);
assert.deepEqual(snap.source.orbitCurve,packet.orbitCurve);
assert.equal((await post({...testFrame,axis:20,lat:packet.lat+.005})).status,200);
assert.deepEqual(await frozen(),snap);
for(const bad of [{raw:[0,0,0]},{raw:[91,20]},{raw:[null,0]},{raw:[0,'text']},{age:1},{session:1},{session:'id'}]){
 assert.equal((await post({...testFrame,...bad})).status,422);
}
const startArchive=seconds;
for(let i=0;i<340;i++){
 seconds=startArchive+i;
 assert.equal((await post({...raw,t:seconds,lane:38})).status,200);
}
const firstPage=await archiveGet('from='+startArchive+'&to='+seconds);
assert.equal(firstPage.rows.length,300);
const rest=await archiveGet('from='+startArchive+'&to='+seconds+'&after='+firstPage.next);
assert.equal(rest.next,null);
const joined=firstPage.rows.concat(rest.rows);
assert.equal(new Set(joined.filter(x=>x.stream===38).map(x=>x.sample.t)).size,340);
assert.deepEqual(joined.find(x=>x.stream===testFrame.session).raw,testFrame.raw);
const meta16=await archiveGet('');
assert(meta16.forecasts.runs>=1);
assert.equal(meta16.epoch,epoch);
assert.equal(meta16.relativeClock,false);
const replay16=await archiveGet('replay=1&detail=1&from='+startArchive+'&to='+seconds);
assert.equal(replay16.flight,16);
assert.equal(replay16.points.length,340);
assert(replay16.points.every((p,i)=>p.t===i+startArchive&&p.flight===16&&p.phase==='orbit'&&
 !('session' in p||'stream' in p||'lane' in p||'orbitCurve' in p||'raw' in p)));
assert.equal((await archiveGet('from=36000')).rows.filter(x=>x.sample.t!==36000).length,0);
assert.equal((await historyAPI(new Request(origin+'/archive/data?from=-1'),env)).status,400);
console.log('Archive pagination, raw and fitted separation, validation, five frozen horizons and 340 seconds retained.');
