// Mission-specific behavior is opt-in. A new flight needs no launch site,
// vehicle serial, deorbit time, reference route or predefined public sharing channel.
const FlightProfiles=(()=>{
 const known=new Map([
  [15,{number:15,phase:t=>Cutoff.phase(t,true),vehicle:'Ship 42',site:'Starbase',reference:15}],
  [16,{number:16,phase:t=>Cutoff.phase(t,false),vehicle:'Ship 43',site:'Starbase',reference:15}]
 ]);
 const named=n=>Number.isInteger(n)&&n>0&&n<1000;
 const adaptive=n=>!known.has(n);
 const supportsOrbit=q=>!q.dual&&!q.right&&!q.arms&&q.seconds>0&&q.alt>=120&&q.alt<=450&&
  q.speed>=23400&&q.speed<=29880&&!q.fields?.some(r=>r?.quality<.78);
 const schedules=new Map();
 // Use exact mission slugs only. A schedule helps identify burns but
 // cannot confirm a landing destination or an actual engine ignition.
 function scheduled(missions,t,now){
  if(!Number.isFinite(t))return null;
  const matches=[];
  for(const m of missions||[]){
   const n=Number(/^starship-flight-(\d+)$/.exec(m.slug)?.[1]);
   if(named(n)&&n>16&&m.kind==='launch'&&!m.paused&&!m.stale&&m.holdSeconds==null&&Number.isFinite(m.target)&&
      Math.abs(now-m.target/1000-t)<180)matches.push(n);
  }
  return matches.length===1?matches[0]:null;
 }
 function burns(data,n){
  if(data?.slug!=='starship-flight-'+n||!Array.isArray(data.milestones))return [];
  return data.milestones.flatMap(p=>{
   if(!(Number.isInteger(p.seconds)&&p.seconds>0)||typeof p.label!=='string'||
      /booster|super heavy|check|opportunity|decision/i.test(p.label))return [];
   if(!/de[ -]?orbit burn|insertion burn|raptor relight|ship engine relight/i.test(p.label))return [];
   return [{t:p.seconds,entry:/de[ -]?orbit/i.test(p.label)}];
  }).sort((a,b)=>a.t-b.t);
 }
 function preload(n){
  if(!named(n)||known.has(n)||schedules.has(n)||typeof fetch!=='function')return;
  schedules.set(n,[]);
  if(typeof MissionTimeline!=='undefined'){
   const timeline=MissionTimeline.get(n);
   const update=()=>schedules.set(n,burns({slug:'starship-flight-'+n,milestones:timeline.rows},n));
   if(timeline.pending)timeline.pending.then(update);else update();
   return;
  }
  fetch('/flight-milestones?flight=starship-flight-'+n).then(r=>r.ok?r.json():null)
   .then(data=>schedules.set(n,burns(data,n))).catch(()=>{});
 }
 function create(){
  let heldBurn=null,burnAt=-1,candidate=null,stamp=null,confirmed=null,latest=null,start=null,previous=null,descending=false,coast=false;
  function reset(){
   heldBurn=null;burnAt=-1;candidate=stamp=confirmed=latest=start=previous=null;descending=coast=false;
  }
  // Two distinct clock readings before saving a new numbered mission.
  // A missing label does not end the current one. An ambiguous switch
  // temporarily suspends the previous flight's route and contributions.
  function identify(q,prior){
   const n=q.flight;
   if(!named(n))return candidate!=null?0:(confirmed??prior);
   if(n===confirmed||n===prior&&named(prior)||known.has(n)&&(!named(confirmed)||known.has(confirmed))){
    candidate=stamp=null;return confirmed=n;
   }
   if(candidate!==n){candidate=n;stamp=q.seconds;return 0}
   if(!Number.isInteger(stamp)){stamp=q.seconds;return 0}
   if(!Number.isInteger(q.seconds)||q.seconds===stamp)return 0;
   candidate=stamp=null;
   return confirmed=n;
  }
  function phase(q,book){
   const t=q.seconds,id=q.observedFlight;
   if(!Number.isInteger(t))return null;
   if(!q.independent&&known.has(id))return known.get(id).phase(t);
   if(t<=0)return {id:'pad',label:'Countdown'};
   if(latest!==id||t<previous?.t){
    latest=id;heldBurn=null;burnAt=-1;previous=null;start=null;coast=descending=false;
    // Rebuild from the latest saved segment at or before the clock.
    let prior=-1;
    for(const [s,r] of book||[])if(s<=t&&s>prior&&r.segment!=null){
     prior=s;start=r.segment;
    }
   }
   if(q.clock?.paused)return null;
   if(typeof MissionTimeline!=='undefined'&&named(id)){
    const row=MissionTimeline.get(id);
    if(row?.published&&schedules.get(id)?.revision!==row.revision){
     const fresh=burns({slug:'starship-flight-'+id,milestones:row.rows},id);
     fresh.revision=row.revision;schedules.set(id,fresh);
    }
   }
   const timeline=typeof MissionTimeline!=='undefined'&&MissionTimeline.details?.(id);
   if(timeline?.published&&timeline.burnRevision!==timeline.revision){
    schedules.set(id,burns({slug:'starship-flight-'+id,milestones:timeline.rows},id));
    timeline.burnRevision=timeline.revision;
   }
   const burn=!q.webcastOnly&&schedules.get(id)?.findLast(b=>b.t<=t);
   if(burn&&burn.t>burnAt){
    burnAt=burn.t;
    if(start==null||start<burnAt+15)start=null;
    coast=false;
   }
   if(burn&&t<burn.t+15)return {id:'powered',label:'Planned burn',burn:'Planned burn'};
   const measured=Number.isFinite(q.alt)&&Number.isFinite(q.speed);
   const dt=t-previous?.t,near=dt>0&&dt<=10;
   const trend=near&&measured?(q.alt-previous.h)/dt:0;
   if(near&&measured&&Math.abs(q.speed-previous.s)>9*dt+5)heldBurn=t;
   const accelerated=heldBurn!=null&&t-heldBurn<10;
   if(accelerated)start=null;
   if(measured&&(!previous||dt>0))previous={t,h:q.alt,s:q.speed};
   if(q.right||q.dual){coast=descending=false;start=null;return {id:'launch',label:'Ascent'}}
   if(supportsOrbit(q)&&!accelerated&&!burn?.entry){
    start??=t;coast=true;descending=false;
    return {id:'orbit',label:'Orbit',start,end:86400,arc:[start,86400],inferred:true};
   }
   if(!measured&&!q.arms)return null;
   if(burn?.entry||coast&&q.alt<120||q.arms||trend<-.005)descending=true;
   if(accelerated||q.alt<120||q.speed<23400||q.arms){
    start=null;coast=false;
   }
   if(burn?.entry||descending&&q.alt<120||q.arms)return {id:'entry',label:q.alt<5?'Final descent':'Descent'};
   if(accelerated&&q.alt>=120)return {id:'powered',label:'Speed changing'};
   return {id:'track',label:trend>0?'Climb':'Webcast'};
  }
  return {identify,phase,reset};
 }
 return {create,known,adaptive,named,supportsOrbit,scheduled,burns,preload};
})();
