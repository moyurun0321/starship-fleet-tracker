import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const read=f=>readFileSync(new URL('../tracker/deck/'+f+'.js',import.meta.url),'utf8');
function sender(kind,flight,beforeCheck=null){
 let t=0;
 const timers=new Map(),packets=[],els={};
 const $=id=>els[id]??={value:'auto'};
 const api=Function('$','performance','fetch','setTimeout','clearTimeout',
  'const finite=Number.isFinite;'+read('contribution-gate')+read('community')+';return Community;')(
  $,{now:()=>1000*t},async(url,opts)=>{
   if(opts.method==='POST'){
    packets.push(JSON.parse(opts.body));return Response.json({accepted:true});
   }
   const second=Number(new URL(url,'https://test.invalid').searchParams.get('t'));
   if(beforeCheck)await beforeCheck(second);
   return Response.json({flight,mode:kind==='live'&&second<0?'prelaunch':kind,lag:2});
  },(fn,ms)=>{timers.set(fn,t+ms/1000);return fn},fn=>timers.delete(fn));
 const box=$('shareTelemetry'),note=$('shareStatus');
 api.connected(true);
 function tick(dt){
  t+=dt;
  for(const [fn,end] of [...timers])if(end<=t){timers.delete(fn);fn()}
 }
 async function frame(extra={},dt=1,concurrent=false,fix=null){
  tick(dt);
  const seconds=100+t;
  const q={seconds,observedFlight:flight,labelFlight:flight,clock:{quality:.98,value:seconds},
   fields:[{quality:.94,value:360},{quality:.94,value:12}],speed:360,alt:12,...extra};
  const observed=api.observe(q);
  if(!concurrent)await observed;
  await api.contribute(q,fix);
  if(concurrent)await observed;
 }
 async function run(n){for(let i=0;i<n;i++)await frame()}
 return {api,box,note,packets,frame,tick,run,control:$('contributeControl')};
}
for(const [kind,id] of [['archive',15],['archive',16],['live',17]]){
 test('Flight '+id+' preserves '+kind+' consent across missing HUD and interrupted video',async()=>{
  const {box,api,note,packets,control,frame,tick,run}=sender(kind,id);
  await run(8);assert(!box.disabled&&!box.checked);
  box.checked=true;box.onchange();await run(8);assert(packets.length);
  const session=packets[0].session,count=packets.length;
  for(let i=0;i<12;i++)await frame({fields:[],speed:null,alt:null});
  assert(box.checked&&!control.hidden&&!box.disabled);
  assert.match(note.textContent,/paused/);assert.equal(packets.length,count);
  api.pause('Video received. Waiting for readable webcast telemetry.');
  tick(25);assert(box.checked&&!control.hidden);
  assert.match(note.textContent,/telemetry/);
  await frame({labelFlight:null,observedFlight:0,seconds:null,fields:[]});
  assert(box.checked);assert.equal(packets.length,count);
  api.pause('No new frames.');tick(30);
  assert.match(note.textContent,/No new frames/);
  await frame();assert.equal(packets.length,count,'no upload before verification');
  await run(15);
  assert(packets.length>count);assert.equal(packets.at(-1).session,session);
  api.pause('No telemetry');tick(12);box.checked=false;box.onchange();
  const stopped=packets.length;
  await run(20);assert(!box.checked);assert.equal(packets.length,stopped);
  box.checked=true;box.onchange();await run(8);
  tick(10);await frame({labelFlight:id+1,observedFlight:id+1});
  assert(!box.checked);api.connected(false);assert(!box.checked&&control.hidden);
 });
}
test('Flight 17 countdown opt-in survives a hold, missing gauges and T-zero without sending early',async()=>{
 const {api,box,control,note,packets,frame,tick}=sender('live',17);
 const at=(seconds,more={})=>frame({seconds,clock:{value:seconds,quality:.98},...more});
 for(let i=0;i<3;i++)await at(-60,{fields:[],clock:{value:-60,quality:.98,paused:true}});
 assert(!box.disabled&&!control.hidden&&!box.checked);
 box.checked=true;box.onchange();assert.match(note.textContent,/Checking the webcast clock/);
 box.checked=false;box.onchange();assert(!box.disabled&&!control.hidden);
 box.checked=true;box.onchange();
 tick(15);
 assert(box.checked&&!box.disabled);
 for(let t=-12;t<=0;t++)await at(t,{fields:[]});
 assert.equal(packets.length,0);
 for(let t=1;t<=10;t++)await at(t,{fields:[]});
 assert(box.checked);assert.equal(packets.length,0);
 for(let t=11;t<=30;t++)await at(t);
 assert(box.checked&&packets.length>0);
 assert.equal(packets[0].t,11);assert(packets.every(q=>q.flight===17&&q.t>=11));
 api.connected(false);assert(!box.checked&&control.hidden);
});
test('A running T-minus clock permits opt-in without gauges, and switching flights clears it',async()=>{
 const {box,control,packets,frame}=sender(null,17);
 for(const seconds of [-125,-124])await frame({seconds,fields:[],clock:{value:seconds,quality:.94}});
 assert(!control.hidden&&!box.disabled);
 box.checked=true;box.onchange();
 for(let t=0;t<=18;t++)await frame({seconds:t,clock:{value:t,quality:.99}});
 assert.equal(packets.length,0,'Countdown opt-in cannot bypass live clock verification');
 await frame({labelFlight:18,observedFlight:18});
 assert(!box.checked);
});
for(const [kind,id] of [['archive',15],['archive',16],['live',17]]){
 test('Flight '+id+' verifies at connection without gauges and uploads the first T0 frame after late opt-in',async()=>{
  const {box,packets,frame,note}=sender(kind,id);
  const at=(seconds,more={})=>frame({seconds,clock:{value:seconds,quality:.97},...more});
  for(let t=-50;t<-2;t++)await at(t,{fields:[],speed:null,alt:null});
  assert(!box.disabled&&!box.checked);box.checked=true;box.onchange();
  await at(-2);await at(-1);
  assert.match(note.textContent,/Clock verified/);
  assert.equal(packets.length,0);
  await at(0,{phase:{id:'pad'}});
  assert.equal(packets.length,1);
  assert.equal(packets[0].t,0);assert.equal(packets[0].phase,'launch');
  await at(0);assert.equal(packets.length,1);
  await at(1);assert.equal(packets[1].t,1);
 });
}
test('A hold just before launch invalidates earlier clock progress without clearing opt-in',async()=>{
 const {box,packets,frame}=sender('live',17);
 const at=(seconds,paused=false)=>frame({seconds,clock:{value:seconds,quality:.97,paused}});
 for(let t=-16;t<-2;t++)await at(t);
 box.checked=true;box.onchange();await at(-2,true);
 for(let t=-1;t<=4;t++)await at(t);
 assert.equal(packets.length,0);assert(box.checked);
 await at(5);assert.equal(packets[0].t,5);
});
test('Countdown validation at connection and T-15 lets T0 send before the live recheck returns',async()=>{
 let release;
 const checks=[];
 const {box,packets,frame}=sender('live',17,second=>{
  checks.push(second);
  if(second===0)return new Promise(resolve=>{release=resolve});
 });
 const at=seconds=>frame({seconds,clock:{value:seconds,quality:.99},right:true,
  fields:seconds<0?[]:[null,null,{quality:.96,value:0},{quality:.96,value:0}]},1,true);
 for(let t=-25;t<0;t++)await at(t);
 assert.deepEqual(checks,[-24,-15]);
 assert.equal(packets.length,0);
 box.checked=true;box.onchange();
 const pending=at(0);
 assert.equal(checks.at(-1),0);
 assert.equal(packets.length,1);
 assert.deepEqual([packets[0].t,packets[0].speed,packets[0].alt],[0,0,0]);
 release();await pending;
});
test('Flight 16 small countdown at T-32 shows Contribute throughout a clock check',async()=>{
 const {api,control,box,note,frame,packets}=sender('archive',16);
 assert(!control.hidden&&box.disabled);
 api.checkingClock();
 assert(!control.hidden&&box.disabled);assert.match(note.textContent,/Checking clock/);
 const small=seconds=>frame({seconds,fields:[],speed:null,alt:null,flightQuality:.64,
  clock:{value:seconds,small:true,countdownFlight:16,quality:.92}});
 await small(-32);await small(-31);
 assert(!control.hidden&&!box.disabled&&!box.checked);
 assert.match(note.textContent,/Flight 16 archive only/);
 box.checked=true;box.onchange();
 api.checkingClock();assert(box.checked&&!control.hidden);
 await small(-30);await small(-29);
 assert(box.checked);assert.equal(packets.length,0);
 api.connected(false);assert(control.hidden&&!box.checked);
});

for(const [mode,id] of [['archive',16],['live',17]]){
 test('Flight '+id+' shares verified gauges through a rejected globe and resumes positions',async()=>{
  const {frame,box,note,packets}=sender(mode,id);
  const fields=[{value:26371,quality:.94},{value:277,quality:.98}];
  const at=(seconds,extra={})=>frame({seconds,clock:{value:seconds,quality:.97},fields,
   speed:26371,alt:277,phase:{id:'orbit'},globe:{age:2},skipped:'Globe position',heldGlobe:[20,-77],
   acceptedGlobe:{lat:10,lon:20},learning:{count:123,span:1500},inclination:30,
   ...extra},1,false,{met:seconds,age:0,globe:true,flight:id,lat:10,lon:20,planeFit:true,
    velocity:{bearing:60,vz:1}});
  for(let t=1840;t<1848;t++)await at(t);
  assert(!box.disabled);
  box.checked=true;box.onchange();
  for(let t=1848;t<1858;t++)await at(t);
  assert.equal(packets.length,10);
  for(const q of packets){
   assert.deepEqual(q.heldGlobe,[20,-77]);assert.equal(q.alt,277000);assert.equal(q.speed,26371/3.6);
   for(const key of ['lat','lon','age','bearing','vz','inclination'])assert.equal(q[key],null);
   for(const key of ['raw','map','fixes','span','period','orbitCurve'])assert(!(key in q));
  }
  assert.match(note.textContent,/Sharing gauges/);
  await at(1858,{skipped:'Gauge reading'});
  assert.match(note.textContent,/paused/);
  await at(1859,{fields:[fields[0],{value:277,quality:.77}]});
  assert.equal(packets.length,10);assert(box.checked);
  await at(1860,{skipped:null,globe:{age:0}});
  assert.equal(packets.length,11);assert.deepEqual(packets.at(-1).raw,[10,20]);
  assert.doesNotMatch(note.textContent,/paused|rejected/);
 });
}
