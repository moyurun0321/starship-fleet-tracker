import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../tracker/deck/'+name,import.meta.url),'utf8');
const requests=[];
const fetch=async url=>{
 const slug=url.split('=')[1];
 requests.push(slug);
 if(slug==='starship-flight-16')return new Response(null,{status:502});
 const flight=slug.endsWith('-19')?'starship-flight-20':slug;
 return Response.json({slug:flight,milestones:[null,{seconds:null,label:'invalid'},
   {seconds:400,label:'Booster catch attempt'},{seconds:258,label:'Landing burn'},
   {seconds:147,label:'Stage separation'},{seconds:147,label:'Stage separation'},{seconds:75,label:'Max Q'}]});
};
const src=read('console.js');
const app=Function('fetch',read('forecast.js').split('let forecastRows=')[0]+read('mission-timeline.js')+
 src.slice(src.indexOf('function shortMilestone('),src.indexOf('function broadcastGauge('))+
 `let mode='cast',flight=16,vehicle='',schedule=null,chosen=null;
 const $=()=>({textContent:'Flight 16 · Webcast'}),Cast={linked:()=>mode==='cast',flight:()=>flight},
  Attitude={catchTime:81147.2},WebcastReplay={get record(){return {flight}}},Community={latest:()=>({flight})};
 return {group:hudMilestones,short:shortMilestone,T:MissionTimeline,marks:broadcastMarkers,change(m,n){mode=m;flight=n;vehicle=m==='live'?'community-ship':''}}`)(fetch);
const {T}=app;
const burns=[[140,'Stage separation'],[146,'Super Heavy boostback burn startup'],[180,'Boostback ends'],
 [370,'Super Heavy landing burn ignition'],[395,'Planned booster catch · diverted offshore'],[489,'Ship engine cutoff'],
 [1556,'Orbital insertion'],[1576,'Insertion shutdown'],[77727,'Deorbit burn start'],[77737,'Deorbit burn shutdown']];
const grouped=app.group(burns);
assert.deepEqual(grouped.map(p=>p[0]),[140,146,370,395,489,1556,77727]);
assert.equal(grouped.at(-1)[1],'Deorbit burn');
assert.equal(burns.length,10);
for(const w of [180,350,520,840]){
 const at6=app.marks(360,grouped,w).filter(p=>p.show);
 assert.equal(at6[0].label,'Booster landing burn');
 assert(!at6.find(p=>p.at===395));
 assert.deepEqual(app.marks(77737,grouped,w).filter(p=>p.show).map(p=>p.at),[77727]);
}
assert.equal(T.current(),16);
assert.equal(app.short('Super Heavy landing burn shutdown and catch'),'Booster catch');
assert.equal(app.short('Super Heavy MECO (most engines cut off)'),'MECO');
assert.equal(app.short('Hot-staging (Starship Raptor ignition and stage separation)'),'Stage sep');
const row=T.get(16);
await row.pending;
assert.equal(row.published,false);
const at129=app.marks(129,T.labels(16),850);
assert(at129.some(p=>p.at===140&&p.show&&p.name==='Stage separation'));
assert(at129.some(p=>p.at===138)&&at129.some(p=>p.at===145));
assert(app.marks(382,T.labels(16),850).some(e=>e.at===389));
let updates=0;
T.subscribe(n=>{if(n===T.current())updates++});
app.change('cast',17);
const pending=T.get(T.current());
assert.equal(T.get(17),pending);
await pending.pending;
assert.equal(updates,1);assert.equal(T.separation(17),147);
assert.deepEqual(T.labels(17).map(p=>p[0]),[75,147,258,400]);
assert(app.marks(220,T.labels(17)).some(p=>p.at===258));
assert.equal(requests.filter(s=>s==='starship-flight-17').length,1);
for(const m of ['webcastReplay','live','cast']){
 app.change(m,17);assert.equal(T.current(),17);assert.equal(T.get(T.current()),pending);
}
app.change('cast',18);
const late=T.get(18);
app.change('cast',19);
await late.pending;
await T.get(19).pending;
assert.equal(updates,1);
assert.deepEqual(T.labels(19),[]);
assert.equal(T.separation(19),null);
app.change('cast',0);assert.equal(T.current(),null);assert.equal(T.get(0),null);
app.change('replay',0);assert.equal(T.current(),15);
console.log('Linked, GPS, community, future flights, same-second refresh, F16 fallback and stale rejection passed.');
