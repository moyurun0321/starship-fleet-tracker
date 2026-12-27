import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.js';

const read=f=>readFileSync(new URL('../tracker/deck/'+f+'.js',import.meta.url),'utf8');
const sample={17:{missionId:'starship-flight-17',postLaunchTimeline:{timelineEntries:[
 {time:'00:00:00',description:'Liftoff'}, {time:'00:01:05',description:'Max Q'},
 {time:'00:02:30',description:'Hot-staging'}, {time:'00:08:30',description:'Starship engine cutoff'},
 {time:'01:00:00',description:'Early Hawaii Return Check'}, {time:'07:05:00',description:'Mid Chile Return Check'},
 {time:'20:00:00',description:'Final Hawaii Return Check'}, {time:'21:00:00',description:'Deorbit burn start'}
]},webcasts:[{videoId:'testStream',streamingVideoType:'x-live-studio'}]}};
const records=process.argv[2]?JSON.parse(readFileSync(process.argv[2],'utf8')):sample;
const plan=read('forecast').split('let forecastRows=')[0];
const shell=read('console');
const clock=shell.slice(shell.indexOf('function upcomingFlight('),shell.indexOf('let scheduleBusy='));
const mod=Function('fetch',plan+read('mission-timeline')+read('launch-pads')+read('mission-plan')+clock+`
 const finite=Number.isFinite,Attitude={catchTime:81147.2},met=t=>String(t),esc=String;
 let schedule=null;
 return {T:MissionTimeline,P:MissionPlan,scheduledClock,scheduleInterval,set:m=>schedule={missions:[m]}};
`)(url=>worker.fetch(new Request('https://local.invalid'+url),{},{}));
const {T,P,scheduledClock,scheduleInterval}=mod;
globalThis.fetch=async url=>Response.json(records[url.split('-').at(-1)]);
for(const key of Object.keys(records)){
 const n=+key,r=T.get(n);
 await r.pending;
 const p=P.get(n);
 assert(r.published);
 assert.equal(P.webcastUrl(p),'https://x.com/i/broadcasts/'+records[n].webcasts[0].videoId);
 if(n===14)assert.equal(r.checks.length,0);
 if(n===15)assert(r.rows.some(x=>x.label.includes('diverted offshore')));
 if(n>=16){
  assert.equal(r.checks.length,3);
  assert.equal(T.aligned(n,p.split),141);assert.equal(T.aligned(n,p.cutoff),489);
  assert.equal(T.aligned(n,p.deorbit),77757);
  assert.equal(T.aligned(n,999999),null);
  assert(P.summary(n,p.split).includes('Equivalent Flight 15 phase'));
 }
 console.log('Flight',n,'events',r.rows.length,'return checks',r.checks,'phase matches',r.anchors.length);
}
assert.equal(P.webcastUrl({webcastId:'abcde/123',webcastType:'x-live-studio'}),null);
assert.equal(P.webcastUrl({webcastId:'abcdef',webcastType:'unknown'}),null);
assert.equal(scheduledClock({target:1000,kind:'window'},1200),'Window open');
assert.equal(scheduledClock({target:1000,kind:'launch'},1200),'Awaiting liftoff');
assert.equal(scheduledClock({paused:true},100),'HOLD');
assert.equal(scheduledClock({holdSeconds:12},100),'Hold · -12');
assert.equal(scheduledClock({stale:true,target:null},100),'Timing stale');
mod.set({target:3000000,kind:'launch'});assert.equal(scheduleInterval(100),5000);
mod.set({target:9000000,kind:'launch'});assert.equal(scheduleInterval(100),30000);
mod.set({target:null,paused:true});assert.equal(scheduleInterval(100),5000);
console.log('Countdown, phase alignment, webcast links and return checkpoints passed.');
