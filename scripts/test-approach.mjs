import fs from 'node:fs';
import assert from 'node:assert/strict';

// Reproduce the landing comparison from numeric archive data, including
// the one second immediately before the left edge of the plot.
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const deck=path=>read('../tracker/deck/'+path);
const native=JSON.parse(read('../tracker/data/flight15.json'));
const {gps,track}=JSON.parse(read('../tracker/data/landing.json'));
const inputs=JSON.parse(read('fixtures/f16-approach.json'));
assert.deepEqual(gps,native.rows.filter(([t])=>t>=80500&&t<=81167));
assert.equal(track.length,532);
assert.equal(track.length+1,inputs.length);
const shell=deck('console.js');
const load=shell.slice(shell.indexOf('async function loadRecording('),shell.indexOf("async function replayStart()"));
const {Fusion,recording}=await Function('native',`
 const V=(x,a,b)=>Math.min(b,Math.max(x,a)),finite=Number.isFinite,wrap=x=>(x+540)%360-180;
 const archiveDelay=t=>3*Math.max(0,Math.min(1,(81100-t)/40)),gpsSec=315964800;
 const fetch=async()=>({json:()=>native});
 let recording=[],replay;
 ${deck('attitude.js')}
 ${deck('forecast.js').split('let forecastRows')[0]}
 ${deck('fusion.js')}
 ${load}
 return (async()=>{await loadRecording();return {Fusion,recording}})()
`)(native);
const km=(a,b)=>111.195*Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos((a.lat+b.lat)*Math.PI/360));
let prev=null,old=null,checks=0,globeEnd,peak=[0,0],violations=[0,0];
const equal=(p,q)=>assert(km(p,q)<1e-5,'positions differ at '+p.met);
for(const [i,[t,alt,speed,lat,lon]] of inputs.entries()){
 const point=lat==null?null:{met:t,lat,lon,alt,speed,globe:true,estimated:true,id:'webcast-ship'};
 if(point)globeEnd=t;
 const q={seconds:t,stage:'S',observedFlight:16,fields:[{quality:1},{quality:1}],
  fused:{S:{s:speed*3.6,h:alt/1000,dp:1,ss:'Webcast',hs:'Webcast'}}};
 const assisted=(!point||Fusion.approachCue(q,point))&&Fusion.starbaseReturn(q,recording,prev,point);
 const p=assisted||point;
 assert(p);
 if(assisted){
  equal(p,Fusion.returnSample(recording,p.returnModel,t));
  equal(p,Fusion.starbaseReturn(q,recording,p,point));
  if(t===80950){
   const outlier={...point,lat:point.lat+5};
   const bridged=Fusion.starbaseReturn(q,recording,prev,outlier);
   equal(bridged,Fusion.starbaseReturn(q,recording,prev));
   assert.equal(bridged.returnModel.bias.t,t-1);
   assert.equal(Fusion.starbaseReturn({...q,seconds:t+3},recording,bridged,outlier),null);
   assert.equal(Fusion.starbaseReturn({...q,diversion:true},recording,prev,point),null);
  }
 }
 if(!i){prev=old=p;continue}
 const [met,h,v,oldLat,oldLon,newLat,newLon,map]=track[i-1];
 assert.deepEqual([met,h,v,map],[t,alt,+speed.toFixed(2),Number(!!point)]);
 equal(p,{lat:newLat,lon:newLon});
 const baseline={lat:oldLat,lon:oldLon};
 if(t-prev.met===1){
  checks++;
  const travel=(speed+prev.speed)/2000;
  [km(baseline,old),km(p,prev)].forEach((d,j)=>{
   if(d>1.25*travel)violations[j]++;
   peak[j]=Math.max(peak[j],d/travel);
  });
 }
 old=baseline;prev=p;
}
assert.equal(globeEnd,80974);
assert.equal(prev.met,81036);
assert.equal(prev.alt,4100);
assert.equal(checks,528);
assert.deepEqual(violations,[107,0]);
assert(peak[1]<1.12);
console.log({checks,violations,peak});
