import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import test from 'node:test';
import {notice,xml} from './notice-fixture.mjs';

test('Permanent replay across worker restarts, clock verification and upstream changes',async t=>{
 const db=new DatabaseSync(':memory:');
 const migrations=new URL('../drizzle/',import.meta.url);
 for(const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(new URL(file,migrations),'utf8'));
 const env={DB:{batch:async statements=>statements.map(s=>s.run()),prepare:sql=>({bind:(...params)=>({
  run:()=>({meta:db.prepare(sql).run(...params)}),all:()=>({results:db.prepare(sql).all(...params)})
 })})}};
 const epoch=1900000000;
 let ms=(epoch-60)*1000;
 t.mock.method(Date,'now',()=>ms);
 let worker=(await import('../worker/index.js?first')).default;
 const slug=n=>'starship-flight-'+n;
 const tile=(n,launchSite)=>({link:slug(n),correlationId:'f'+n,vehicle:'Starship',title:'Starship Flight '+n,launchSite,
  missionStatus:'upcoming'});
 let tiles=[tile(17,'Pad 2 at Starbase'),tile(18,'Starbase Pad 1')];
 const page={missionId:slug(17),correlationId:'f17',title:'Starship Flight 17',
  paragraphs:[{content:'Ship 44 flies with Booster 24. Launch azimuth: 86 degrees. Orbital inclination of 31°. Super Heavy will return to the launch site. Starship will land at Pad 2, Starbase.'}],
  postLaunchTimeline:{timelineEntries:[{time:'00:00:00',description:'Liftoff'},{time:'00:02:23',description:'Stage separation'}]}};
 const replies=new Map([[slug(17),page]]);
 let online=true,requests=0,feed=xml(notice);
 t.mock.method(globalThis,'fetch',async url=>{
  requests++;
  if(!online)throw Error('SpaceX offline');
  if(url==='https://public.govdelivery.com/topics/USDHSCG_422/feed.rss'){
   if(!feed)throw Error('District offline');
   return new Response(feed);
  }
  if(url.endsWith('/upcoming'))return Response.json(tiles);
  if(url.includes('future_missions'))return Response.json({f17:{TZeroLaunchDate:{Seconds:epoch}}});
  const data=replies.get(url.split('/').at(-1));
  return data?Response.json(data):new Response('',{status:503});
 });
 const origin='https://local.test';
 async function call(path,data,status=200){
  const body=JSON.stringify(data);
  const res=await worker.fetch(new Request(origin+path,body?{method:'POST',headers:{
   origin,'content-type':'application/json','content-length':String(body.length)},body}:{}),env,{});
  assert.equal(res.status,status,path);
  return res.json();
 }
 const timeline=(n,status)=>call('/flight-milestones?flight='+slug(n),undefined,status);
 const schedule=()=>call('/mission-schedule');
 const row=n=>db.prepare('SELECT * FROM mission_archive WHERE flight=?').get(n);
 await schedule();
 const draft=row(17);
 assert.equal(JSON.parse(draft.payload).details.launch.id,'starbase-2');
 await schedule();
 assert.equal(row(17).revision,draft.revision);
 tiles=[tile(17,'LC-39A, Florida')];
 const first=(await schedule()).missions[0].details;
 assert.equal(first.launch.id,'lc-39a');
 assert.equal(first.corridor?.bearing,65);
 assert.equal(first.heading,null);
 feed=null;
 worker=(await import('../worker/index.js?offline-feed')).default;
 assert.deepEqual((await schedule()).missions[0].details.corridor,first.corridor);
 feed=xml(notice+'<item><title>CANCELLATION CGD-SE BNM 9011-30</title></item>');
 worker=(await import('../worker/index.js?scrub')).default;
 assert.equal((await schedule()).missions[0].details.corridor,null);
 feed=xml(notice.replace('9011-30','9012-30'));
 worker=(await import('../worker/index.js?reissued')).default;
 assert.equal((await schedule()).missions[0].details.corridor.bulletin,'9012-30');
 worker=(await import('../worker/index.js?restart')).default;
 const initial=await timeline(17);
 assert.equal(initial.details.boosterTarget?.id,'lc-39a');
 assert.equal(initial.details.shipTarget?.id,'starbase-2');
 assert.equal(initial.details.shipId,'S44');
 assert.equal(initial.details.boosterId,'B24');
 assert.equal(initial.details.heading,86);
 assert.equal(initial.details.inclination,31);
 assert.equal(initial.milestones[1].seconds,143);
 ms=(epoch+12)*1000;
 const sample={flight:17,t:10,phase:'launch',session:5555,lane:18,alt:700,speed:100,
  lat:null,lon:null,age:null,bearing:null,vz:null,inclination:null};
 assert.equal((await call('/community',sample)).accepted,true);
 tiles=[];
 const active=(await schedule()).missions[0];
 assert.equal(active.archivedClock,true);
 assert.equal(active.details.corridor.bulletin,'9012-30');
 tiles=[tile(17,'Starbase Pad 1')];
 assert.equal((await schedule()).missions[0].details.launch.id,'lc-39a');
 replies.set(slug(17),{...page,launchSite:'Starbase Pad 1',launchHeading:22,postLaunchTimeline:null});
 const during=await timeline(17);
 assert.equal(during.details.launch.id,'lc-39a');
 assert.equal(during.details.launchUtc,epoch);
 assert.equal(during.details.heading,86);
 assert.deepEqual(during.milestones,initial.milestones);
 ms+=90*86400000;
 worker=(await import('../worker/index.js?months-later')).default;
 online=false;
 const before=requests;
 const after=await timeline(17);
 assert.equal(requests,before,'complete replay needs no SpaceX call');
 assert.equal(after.archived,true);
 assert.deepEqual(after.details.launch,initial.details.launch);
 assert.equal(after.details.launchUtc,epoch);
 assert.equal(after.details.corridor.bulletin,'9012-30');
 assert.equal(after.details.heading,86);
 assert.deepEqual(after.milestones,initial.milestones);
 assert.equal((await timeline(18)).details.launch.id,'starbase-1');
 assert.ok(!(await timeline(19,502)).details);
 online=true;
 tiles=[tile(20,'LC-39A, Florida')];
 await schedule();
 replies.set(slug(20),{missionId:slug(20),correlationId:'wrong',launchSite:'Starbase Pad 2'});
 assert.equal((await timeline(20)).details.launch.id,'lc-39a');
 tiles=[tile(20,'SLC-37, Florida')];
 assert.equal((await schedule()).missions[0].details.launch,null);
 online=false;
 assert.equal((await timeline(20)).details.launch,null);
 online=true;
 replies.set('launches-page-tiles',[{...tile(45,'Starbase Pad 2'),missionStatus:'final'},
  {...tile(46,'LC-39A, Florida'),missionStatus:'final'}]);
 replies.set(slug(46),{...page,missionId:slug(46),title:'Flight 46',correlationId:'f46'});
 const late=await timeline(46);
 assert.equal(late.details.launch.id,'lc-39a');
 assert.equal(row(46).finalized,1);
 online=false;
 assert.equal((await timeline(46)).details.launch.id,'lc-39a');
 db.close();
});
