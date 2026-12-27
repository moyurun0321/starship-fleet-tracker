import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const [shell,plan,replay]=await Promise.all(['deck/console.js','deck/forecast.js','data/flight15.json'].map(f=>readFile(new URL('../tracker/'+f,import.meta.url),'utf8')));
const original=process.env.TZ;
for(const [tz,first,second] of [['Asia/Tokyo','2026-12-22 06:00:00','2026-12-23 04:32:09'],['America/Chicago','2026-12-21 15:00:00','2026-12-22 13:32:09'],['Australia/Adelaide','2026-12-22 07:30:00','2026-12-23 06:02:09']]){
 process.env.TZ=tz;
 const {localStamp,planEvents,reschedule}=Function(
 shell.slice(shell.indexOf('const V='),shell.indexOf('const isB='))+
 'const recording=[];let schedule=null;'+
 plan.split("$('eventData').addEventListener")[0]+
 `return {localStamp,planEvents:()=>milestoneList('Reference',Plan16.events.map(([seconds,label])=>({seconds,label})),forecastEpoch*1000),
 reschedule(target){schedule={missions:[{slug:'starship-flight-16',target}]};updatePlan()}}`)();
 const text=planEvents();
 for(const dt of [first,second]){
  assert(text.includes(dt.slice(0,10)));assert(text.includes(dt.slice(11)));
 }
 assert(text.includes('T+00:02:20'));assert(text.includes(tz));
 reschedule(Date.parse('2026-12-21T22:15:00Z'));assert(planEvents().includes(localStamp(Date.parse('2026-12-21T22:15:00Z')).slice(11)));
 if(tz==='Asia/Tokyo')assert.equal(localStamp((JSON.parse(replay).liftoffUnix+80891)*1000),'2026-11-15 06:15:47');
 if(tz==='America/Chicago')assert.equal(localStamp(Date.parse('2026-07-01T00:00:00Z')),'2026-06-30 19:00:00');
 console.log(tz,first,second);
}
if(original===undefined)delete process.env.TZ;else process.env.TZ=original;
