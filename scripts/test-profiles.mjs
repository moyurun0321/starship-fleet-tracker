import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcastMapSource} from './webcast-map.mjs';
const code=await webcastMapSource();
const response={slug:'starship-flight-22',milestones:[
 {seconds:18,label:'Booster ignition'},{seconds:4000,label:'Deorbit burn decision check'},
 {seconds:6000,label:'Ship deorbit burn'}]};
const {P,W}=Function('fetch','finite','wrap',code+';return {P:FlightProfiles,W:WebcastGlobe}')(
 async()=>Response.json(response),Number.isFinite,x=>(x+540)%360-180);
assert.equal(P.scheduled([{slug:'starship-flight-17',kind:'launch',target:5000}],200,205),17);
assert.equal(P.scheduled([{slug:'starship-flight-17',kind:'window',target:5000}],200,205),null);
assert.deepEqual(P.burns(response,18),[]);
assert.deepEqual(P.burns(response,22),[{t:6000,entry:true}]);
P.preload(22);
await new Promise(resolve=>setImmediate(resolve));
const state=P.create();
const phase=(seconds,n=22,alt=270,speed=26500)=>state.phase({seconds,observedFlight:n,alt,speed});
assert.equal(phase(4000).id,'orbit');
assert.equal(phase(6000).id,'powered');
assert.equal(phase(6020).id,'entry');
assert.equal(phase(6000,19).id,'orbit');
assert.equal(phase(6001,19,270,26600).id,'powered');
assert.equal(phase(6001,19,270,26600).id,'powered');
assert.equal(phase(6015,19,270,26600).arc[0],6015);
assert.equal(phase(77729,19).id,'orbit');
assert.equal(phase(77731,19,102,22800).id,'entry');
const reader=W.tracker();
for(let i=0;i<=5;i++){
 const fix={lat:28.5+(i%2)*.4,lon:-80.5,score:.98};
 const q={observedFlight:17,flight:17,adaptive:true,seconds:7500+i,phase:{id:'entry'},fused:{S:{h:20-i*.1,s:1800,dp:1,hs:'Webcast',ss:'Webcast'}}};
 const v=reader.track(fix,q);
 const row=reader.memory.book(17).get(q.seconds);
 assert.equal(row.fix.lat,fix.lat);
 assert(row.descent&&v.lat===row.display.lat);
 assert(Math.abs(v.lat-28.5)*111195<=i*503);
}
assert.equal(reader.memory.book(18).size,0);
console.log('Automatic schedules, burn guards, descent estimates and local fix isolation passed.');
