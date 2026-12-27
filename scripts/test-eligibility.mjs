import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../tracker/deck/contribution-gate.js',import.meta.url),'utf8');
const gauge={quality:.95},ship={h:12,s:450,hs:'Webcast',ss:'Webcast'};
function hud(id,t,extra={}){
 return {seconds:t,labelFlight:id,observedFlight:id,clock:{quality:.96,value:t},
  flightQuality:.81,fields:[gauge,gauge],fused:{S:ship},...extra};
}
function mock(mode='archive'){
 let time=0;
 const timers=new Map(),calls=[],changes=[];
 const test={
  calls,changes,
  tick(seconds){
   time+=seconds*1000;
   for(const [fn,due] of timers)if(due<=time){timers.delete(fn);fn()}
  },
  response(flight){return {ok:true,json:async()=>({flight,mode,lag:mode==='live'?2:null})}}
 };
 const Gate=runInNewContext(source+'\nContributionGate',{
  performance:{now:()=>time},AbortController,
  setTimeout(fn,ms){timers.set(fn,time+ms);return fn},
  clearTimeout(fn){timers.delete(fn)},
  fetch:async (url,options)=>{
   const u=new URL(url,'https://test.invalid');
   assert.equal(u.pathname,'/community');
   assert.equal(u.searchParams.get('eligibility'),'1');
   assert.equal(options.cache,'no-store');
   assert.equal(options.credentials,'omit');
   assert.equal(options.referrerPolicy,'no-referrer');
   calls.push({url,options});
   return test.response(+u.searchParams.get('flight'));
  }
 });
 test.gate=Gate.create((id,destination)=>changes.push([id,destination]));
 test.frame=(q,dt=1)=>{test.tick(dt);return test.gate.observe(q)};
 return test;
}

// Three high-confidence raw labels at a hold, including an auto-synced GPS flight.
for(const id of [1,14,15,16]){
 const m=mock();
 const held=hud(id,-60,{clock:{paused:true,quality:.96},archive:id===15,fields:[],fused:{}});
 await m.frame(held);await m.frame(held);
 assert.equal(m.calls.length,0);
 await m.frame(held);
 assert.equal(m.calls[0].url,'/community?eligibility=1&flight='+id+'&t=-60');
 assert.equal(m.gate.flight,id);
 await m.frame(held);
 await m.frame(hud(id,-59));
 assert.deepEqual(m.changes,[[id,'archive']]);
 m.gate.reset();m.gate.reset();
 assert.equal(m.gate.flight,0);
 assert.deepEqual(m.changes,[[id,'archive'],[0,null]]);
}
{
 const m=mock();
 for(let i=0;i<4;i++)await m.frame(hud(15,125));
 for(let i=0;i<4;i++)await m.frame(hud(15,125,{clock:{quality:.81,paused:true}}));
 assert.equal(m.calls.length,0,'a duplicate or weak clock cannot identify a hold');
 for(let i=0;i<3;i++)await m.frame(hud(15,125,{clock:{quality:.97,paused:true}}));
 assert.equal(m.gate.mode,'archive');
}
{
 const m=mock();
 for(let i=0;i<8;i++)await m.frame(hud(14,170+i,{labelFlight:null}));
 assert.equal(m.gate.mode,null,'schedule alone cannot identify a replay');
 for(let i=0;i<4;i++)await m.frame(hud(14,178+i,{flightQuality:.51}));
 assert.equal(m.gate.mode,null);
 await m.frame(hud(14,182));
 await m.frame(hud(14,183));
 assert.equal(m.gate.mode,'archive');
 await m.frame(hud(14,184,{labelFlight:null}));
 assert.equal(m.gate.mode,'archive');
 for(let i=0;i<5;i++)await m.frame(hud(14,185+i,{labelFlight:null}));
 assert.equal(m.gate.mode,null,'an inferred ID must not extend the archive grace period');
}
{
 const m=mock();
 for(const t of [-3602,-3601,-3600,-3599])await m.frame(hud(12,t));
 assert.equal(m.calls[0].url,'/community?eligibility=1&flight=12&t=-3599');
 await m.frame(hud(12,-3598,{observedFlight:15}));
 assert.equal(m.gate.mode,null);
 for(const t of [0,1])await m.frame(hud(16,t));
 assert.equal(m.gate.flight,16);
 await m.frame(hud(16,999));
 assert.equal(m.gate.mode,null);
 for(const t of [999,1000])await m.frame(hud(16,t));
 assert.equal(m.gate.mode,'archive');
 await m.frame(hud(16,999));
 assert.equal(m.gate.mode,null);
 for(const t of [1000,1001])await m.frame(hud(16,t));
 await m.frame(hud(16,1002,{jumped:true}));
 assert.equal(m.gate.mode,null);
 for(const t of [1002,1003])await m.frame(hud(16,t,{orbitOnly:true}));
 assert.equal(m.gate.mode,null);
}
for(const extra of [{},{labelFlight:null},
 {fields:[{quality:.95,value:450},{quality:.95,value:12}],fused:{S:{...ship,ss:'API',hs:'API'}}},{dual:true,fields:[null,null,gauge,gauge]},
 {right:true,fields:[null,null,gauge,gauge],fused:{A:ship}}]){
 const m=mock('live');
 for(let i=0;i<6;i++)await m.frame(hud(17,200+i,extra));
 assert.equal(m.gate.mode,null);
 await m.frame(hud(17,206,extra));
 assert.deepEqual(m.changes,[[17,'live']]);
 for(let i=7;i<=30;i++)await m.frame(hud(17,200+i,extra));
 assert.equal(m.calls.length,1,'debounced before the next check');
 m.response=flight=>({ok:true,json:async()=>({flight,mode:null})});
 for(let i=31;i<=36;i++)await m.frame(hud(17,200+i,extra));
 assert.equal(m.calls.length,2);
 assert.equal(m.gate.mode,null);
}
for(const extra of [{clock:{quality:.4}},{archive:true},{fields:[gauge,null]},
 {fused:{S:{...ship,ss:'GPS'}}},{caught:true},{diversion:true},{skipped:true},
 {clock:{quality:.99,paused:true}},{flightQuality:.3}]){
 const m=mock('live');
 for(let i=0;i<10;i++)await m.frame(hud(17,300+i,extra));
 assert.equal(m.gate.mode,null);
}
{
 const m=mock('live');
 for(let i=0;i<15;i++)await m.frame(hud(17,400+i*2));
 assert.equal(m.gate.mode,null,'fast replay does not earn live eligibility');
}
{
 const m=mock();
 const old=m.response;
 let finish;
 m.response=id=>new Promise(resolve=>{finish=()=>resolve(old(id))});
 await m.frame(hud(15,50));
 const pending=m.frame(hud(15,51));
 await m.frame(hud(15,52));
 assert.equal(m.calls.length,1);
 m.response=old;
 await m.frame(hud(16,51));await m.frame(hud(16,52));
 assert.ok(m.calls[0].options.signal.aborted);
 finish();await pending;
 assert.deepEqual(m.changes,[[16,'archive']],'ignore late responses after source switch');
 m.tick(6);
 assert.equal(m.gate.mode,null,'expired capture');
}
{
 const m=mock();
 const good=m.response;
 m.response=()=>good(18);
 for(let i=0;i<5;i++)await m.frame(hud(17,300+i));
 assert.equal(m.calls.length,1);
 assert.equal(m.gate.mode,null);
 m.response=()=>{throw new Error('offline')};
 for(let i=5;i<10;i++)await m.frame(hud(17,300+i));
 assert.equal(m.calls.length,2);
 assert.equal(m.gate.mode,null);
 m.response=good;
 for(let i=10;i<15;i++)await m.frame(hud(17,300+i));
 assert.equal(m.gate.mode,'archive');
}
console.log('Contribution eligibility passed for HUD holds, archival GPS sync, live gauges, expiry and races.');
