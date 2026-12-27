import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const source=readFileSync(new URL('../tracker/deck/webcast-recording.js',import.meta.url),'utf8');
const recording=fetch=>Function('fetch',source+';return WebcastRecording')(fetch);
const epoch=1800000000;
const sample=(t,extra={})=>({t,phase:'orbit',alt:260000,speed:7600,lat:0,lon:t%360-180,
 bearing:90,vz:0,age:0,inclination:0,map:3,axis:30,nose:90,pitch:0,poseMode:2,...extra});
const noFix={lat:null,lon:null,bearing:null,vz:null,age:null,inclination:null,map:undefined};
function mock(points,{flight=17,clock=epoch,relativeClock=false,past,change}={}){
 const calls=[];
 const api=recording(async(url,options)=>{
  assert.equal(url.split('?')[0],'/archive/data');
  assert.equal(options.method??'GET','GET');
  assert(!options.signal.aborted);
  const args=Object.fromEntries(new URL(url,'https://local.test').searchParams);
  assert.equal(+args.flight,flight);
  if(!args.replay)return Response.json({flight,first:points[0]?.t,last:points.at(-1)?.t,
   readings:points.length,epoch:clock,relativeClock,past});
  assert.equal(args.detail,'1');
  const from=Number(args.from),to=Number(args.to),step=Number(args.step);
  assert(from>=0&&to<86400&&from<=to&&step>0&&to-from<step*1500);
  calls.push({from,to,step});
  const bins=new Map();
  for(const row of points){
   if(row.t<from||row.t>to)continue;
   const i=Math.floor((row.t-from)/step),p={flight,...row};
   if(step>1){p.binStart=bins.get(i)?.binStart??row.t;p.binEnd=row.t}
   bins.set(i,p);
  }
  const result={flight,points:[...bins.values()]};
  return change?.(result,{from,to,step,signal:options.signal})??Response.json(result);
 });
 return {open:options=>api.open(flight,options),calls};
}
const small=[
 sample(100,noFix),sample(101,{lon:179.95,bearing:359,axis:179,nose:359}),
 sample(102,{lon:-179.95,bearing:1,axis:-179,nose:1,alt:260010,speed:7620}),
 sample(104,{lon:-179.81}),sample(105,noFix),sample(106),sample(206,{vz:100,bearing:10}),sample(207)
];
{
 const db=mock(small,{flight:16}),r=await db.open();
 assert.equal(r.first,100);
 assert.equal(r.firstPosition,101);
 assert.equal(r.nextPosition(100),101);
 assert.equal(r.nextPosition(101),102);
 assert.equal(r.nextPosition(101.5),102);
 assert.equal(r.nextPosition(102),104); // No invented point at the interpolated second.
 assert.equal(r.nextPosition(104),106); // Skip gauges without coordinates.
 assert.equal(r.nextPosition(106),206);
 assert.equal(r.nextPosition(207),null);
 assert.equal(r.last,207);
 assert.equal(r.at(99),null);
 assert.equal(r.at(208),null);
 assert.equal(r.at(100).lat,null);
 assert.equal(r.at(100).velocity,null);
 assert.equal(r.at(100.5).lon,null);
 const p=r.at(101.5);
 assert.equal(p.flight,16);
 assert(!p.adaptive&&p.interpolated&&!p.coarse);
 assert(Math.abs(p.lon)>179.99);
 assert(Math.abs(p.axis)>179.99);
 assert.equal(p.nose,0);
 assert.equal(p.velocity.bearing,0);
 assert.equal(p.velocity.horizontal,7610);
 assert.equal(p.alt,260005);
 assert.equal(p.utc,epoch+101.5);
 assert.equal(p.gps,epoch+101.5-315964782);
 assert.equal(r.at(103).interpolated,true);
 assert.equal(r.at(106).interpolated,false);
 assert.equal(r.at(130),null);
 assert(!r.loading&&!r.detailError);
 assert(r.rows.find(q=>q.met===206).gap);
 assert(r.at(206).velocity.path>0);
 const trail=r.trail(206.5);
 assert.equal(trail.at(-1).met,206.5);
 assert(trail.every(q=>Number.isFinite(q.lat)&&q.met<=206.5));
 assert(trail.find(q=>q.met===106).gap); // A missed globe reading breaks the spatial trail.
 assert(trail.find(q=>q.met===206).gap);
 assert(r.trail(106,2).every(q=>q.met>=104));
 assert.equal(db.calls.length,1);
 r.dispose();assert.equal(r.nextPosition(100),null);assert.equal(r.at(100),null);assert.deepEqual(r.trail(206),[]);
}
{
 const r=await mock([sample(0,noFix)],{clock:null}).open();
 assert.equal(r.nextPosition(-1),null);assert.equal(r.firstPosition,null);assert.equal(r.at(0).utc,null);assert.equal(r.at(0).gps,null);
 assert.equal(r.at(0).met,0);assert.deepEqual(r.trail(0),[]);r.dispose();
 const q=await mock([sample(15)],{relativeClock:true}).open();
 assert(q.relativeClock&&q.at(15).relativeClock);q.dispose();
}
for(const past of [undefined,false,1,'true']){
 const db=mock(small,{past});
 await assert.rejects(db.open({pastOnly:true}),/not yet available/);
 assert.equal(db.calls.length,0,'A locked recording must not request samples');
 const r=await db.open();
 assert.equal(r.first,100);r.dispose();
}
{
 const db=mock(small,{past:true}),r=await db.open({pastOnly:true});
 assert.equal(r.first,100);r.dispose();
}
await assert.rejects(mock([]).open(),/No recorded/);
await assert.rejects(mock([sample(10,{flight:19})]).open(),/Invalid recorded/);
await assert.rejects(mock([sample(10,{lat:100})]).open(),/Invalid recorded/);
await assert.rejects(mock([sample(10)],{change:r=>Response.json({...r,flight:19})}).open(),/does not match/);
await assert.rejects(recording(()=>assert.fail()).open('17&flight=18'),/Invalid flight/);
await assert.rejects(recording(()=>assert.fail()).open(17,{signal:AbortSignal.abort()}),{name:'AbortError'});
// Simulate a dense archive, an intra-bin gap and a long interruption.
// The end is intentionally only a few seconds past the last page boundary.
const long=Array.from({length:12007},(_,i)=>sample(1500+i,{lon:(i*.06)%360-180}))
 .filter(p=>!(p.t>=4120&&p.t<=4130)&&!(p.t>=6250&&p.t<6650));
{
 let updates=0;
 const db=mock(long),r=await db.open({onChange:()=>updates++});
 assert.equal(r.first,1500);assert.equal(r.last,13506);
 assert.equal(r.rows[0].met,r.first);assert.equal(r.rows.at(-1).met,r.last);
 assert(r.rows.length<1500);
 assert(r.rows.some(p=>p.met>13300&&p.met<13470));
 assert.equal(r.at(r.first).met,r.first);assert.equal(r.at(r.last).met,r.last);
 assert(db.calls.some(q=>q.step>1));
 assert.equal(r.at(6400,1200),null);
 const fast=r.at(5500.5,1200);
 assert(fast.coarse&&fast.interpolated&&!r.loading);
 assert.equal(fast.axis,null);
 assert.equal(db.calls.length,3);
 for(const t of [2800,4600,7800,8500,9900,12200,5500])r.at(t,0);
 assert(r.loading);
 assert.equal(r.at(5500.5,0),null,'Paused replay waits for exact detail');
 await wait(140);
 assert(!r.loading&&!r.detailError);
 assert.equal(db.calls.length,4);
 assert.equal(updates,1);
 assert.equal(r.at(5500,0).interpolated,false);
 assert.equal(r.nextPosition(5500.5),5501);
 assert.equal(r.at(5500.5,0).coarse,false);
 assert.equal(r.nextPosition(5098),5099,'Include the neighboring page overlap');
 assert.equal(r.at(5099,1).coarse,false);
 assert.equal(r.at(4123,1),null);
 assert(r.loading);
 r.at(4123,1);await wait(20);assert.equal(r.at(4123,1),null);
 assert.equal(r.at(4120,1),null);
 assert.equal(r.nextPosition(4122),4131);
 assert(r.trail(4132).find(p=>p.met===4131).gap);
 const tip=r.trail(4131.5);
 assert.equal(tip.at(-1).met,4131.5);
 assert(tip.every((q,i)=>!i||q.met>tip[i-1].met));
 assert.equal(r.at(5099.5,10).coarse,false); // Overlapped edge with next block.
 for(let t=3000;t<=13000;t+=1200){r.at(t,1);await wait(12)}
 const count=db.calls.length;
 r.at(1501,1);await wait(20);
 assert.equal(db.calls.length,count+1,'Old detail blocks must be evicted');
 r.dispose();
}
{
 let changed=0;
 const db=mock(long,{change:(r,q)=>q.from>1500&&q.from<10000?new Response('',{status:503}):null});
 const r=await db.open({onChange:()=>changed++});
 r.at(3600.1);await wait(20);
 assert(r.detailError&&!r.loading&&r.at(3600.1).coarse);
 for(let k=0;k<25;k++)r.at(3601+k);
 await wait(20);
 assert.equal(db.calls.length,4);
 assert.equal(changed,1);
 r.dispose();
}
{
 let updated=0,cancelled=0;
 const stop=new AbortController();
 const db=mock(long,{change:(r,q)=>q.from>1500&&q.from<10000?
  new Promise((_,reject)=>q.signal.addEventListener('abort',()=>{cancelled++;reject(q.signal.reason)})):null});
 const r=await db.open({signal:stop.signal,onChange:()=>updated++});
 r.at(3600);await wait(12);stop.abort();await wait(12);
 assert.equal(cancelled,1);assert.equal(updated,0);
 assert.equal(r.at(3600),null);
}
// If each bin chooses its earliest reading, a non-aligned head can
// appear to have a break. If it chooses its latest, the tail can too.
const dense=Array.from({length:18221},(_,i)=>sample(389+i));
for(const earliest of [true,false]){
 const db=mock(dense,{change:(data,q)=>{
  if(earliest&&q.step>1){
   for(const row of data.points)row.t=row.binStart;
  }
  return Response.json(data);
 }});
 const r=await db.open();
 assert(!r.rows.some(q=>q.gap),'No invented break on either overview join');
 assert(!r.trail(r.last,Infinity).some(q=>q.gap),'No invented break around first and last windows');
 const target=r.first+4028;
 assert.equal(r.at(target+.5,1),null);
 assert(r.loading);
 await wait(25);
 assert.equal(r.at(target+.5,1).coarse,false);
 assert.equal(r.nextPosition(target),target+1);
 assert(!r.trail(r.last,Infinity).some(q=>q.gap),'No invented break at a cached interior page');
 r.dispose();
}
console.log('Console webcast playback, clock isolation, gauge-only samples, wrapped angles, gaps, seek debounce, cancellation and bounded history passed.');
