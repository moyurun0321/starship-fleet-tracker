// One cache for the curved HUD, the clock dialog and per-flight phase cues.
// Never fall back to the newest published flight when a number is missing.
const MissionTimeline=(()=>{
 const entries=new Map(),listeners=new Set();
 const valid=n=>Number.isInteger(n)&&n>0&&n<1000;
 function fallback(n){
  const pairs=n===15?[
   [0,'Liftoff'],[58,'Max Q'],[144,'Stage separation · replay'],[146,'Boostback begins'],[182,'Boostback ends'],
   [370,'Booster landing burn'],[381,'Offshore divert · webcast sample'],[489,'Ship engine cutoff'],[1570,'Insertion burn'],
   [77757,'Deorbit burn'],[79846,'Atmospheric entry'],[81130,'Landing burn · webcast'],[81131,'Landing flip · webcast'],
   [81146,'Arms closed · webcast'],[Attitude.catchTime,'Ship catch · webcast']
  ]:n===16?Plan16.events:[];
  return pairs.map(([seconds,label])=>({seconds,label}));
 }
 function normalize(n,data){
  if(data?.slug!=='starship-flight-'+n||!Array.isArray(data.milestones))return [];
  const seen=new Set(),rows=[];
  for(const p of data.milestones){
   if(!Number.isFinite(p?.seconds)||typeof p.label!=='string'||!p.label.trim())continue;
   let {seconds,label}=p;
   label=label.trim();
   // Retain known observed replay events when the published plan differs.
   if(n===15){
    if(seconds>300&&seconds<440&&/catch/i.test(label))label='Planned booster catch · diverted offshore';
    else if(seconds>81000&&/catch/i.test(label)){seconds=Attitude.catchTime;label='Ship catch · webcast'}
    else if(seconds>81000&&/landing burn.*(start|ignition)|landing burn$/i.test(label)){seconds=81130;label='Landing burn · webcast'}
    else if(seconds>81000&&/flip/i.test(label)){seconds=81131;label='Landing flip · webcast'}
   }
   const key=seconds+'|'+label;
   if(!seen.has(key)){rows.push({seconds,label});seen.add(key)}
  }
  if(n===15&&rows.length&&!rows.some(p=>p.seconds===81146&&/arms/i.test(p.label)))
   rows.push({seconds:81146,label:'Arms closed · webcast'});
  return rows.sort((a,b)=>a.seconds-b.seconds);
 }
 // Align equivalent phases only. A return check is a decision point, never a position fix.
 const phases=[
  ['liftoff',0,/lift[ -]?off/i],['maxQ',58,/max(?:imum)?[ -]?q\b/i],
  ['meco',139,/\bmeco\b|booster engine cutoff/i],['separation',141,/stage sep|hot[ -]?stag/i],
  ['seco',489,/ship engine cut[ -]?off|\bseco\b/i],
  ['insert',1570,/insertion(?: burn)?(?: start)?$/i],['insertEnd',1590,/insertion.*(?:shutdown|end|cutoff)/i],
  ['deploy',2101,/payload deploy.*(?:start|begin)/i],['deployEnd',4660,/payload deploy.*(?:complete|end)/i],
  ['deorbit',77757,/de[ -]?orbit burn(?: start)?$/i],['deorbitEnd',77767,/de[ -]?orbit.*(?:shutdown|end|cutoff)/i],
  ['entry',79846,/^(?:atmospheric|starship) entry/i],['transonic',80974,/transonic/i],['subsonic',81013,/subsonic/i],
  ['landing',81130,/^(?:starship )?landing burn(?: start)?$/i],['flip',81131,/landing flip/i],
  ['catch',81147.2,/^(?:starship|ship) .*catch/i]
 ];
 function analyze(rows){
  const checks=[],anchors=[];
  for(const {label,seconds} of rows){
   if(seconds<=0||!/\breturn[ -]check\b/i.test(label))continue;
   const place=label.replace(/\breturn[ -]check\b/i,'').replace(/^[ ·:–-]+|[ ·:–-]+$/g,'');
   checks.push([seconds,place||'Return']);
  }
  for(const [key,base,pattern] of phases){
   const hits=rows.filter(r=>r.seconds>=0&&pattern.test(r.label)&&!/check|opportunity|decision/i.test(r.label));
   if(hits.length!==1||hits[0].seconds<=(anchors.at(-1)?.seconds??-1))continue;
   anchors.push({key,base,seconds:hits[0].seconds});
  }
  return {checks,anchors};
 }
 function aligned(n,t){
  const anchors=entries.get(n)?.anchors;
  if(!anchors||!Number.isFinite(t)||t<0)return null;
  const i=anchors.findIndex(p=>p.seconds>=t);
  if(i<0)return null;
  const b=anchors[i],a=anchors[i-1];
  if(t===b.seconds)return b.base;
  if(!a)return null;
  return a.base+(b.base-a.base)*(t-a.seconds)/(b.seconds-a.seconds);
 }
 function details(n){return entries.get(n)}
 function get(n){
  if(!valid(n))return null;
  if(!entries.has(n)){
   const rows=fallback(n);
   entries.set(n,{flight:n,rows,...analyze(rows),published:false,revision:0,retry:0});
  }
  const entry=entries.get(n);
  if(!entry.pending&&Date.now()>=entry.retry){
   const slug='starship-flight-'+n;
   entry.pending=(async()=>{
    try{
     const r=await fetch('/flight-milestones?flight='+slug,{signal:AbortSignal.timeout(9000)});
     const data=r.ok?await r.json():null;
     const scheduled=typeof schedule!=='undefined'&&schedule?.missions?.find(m=>m.slug===slug);
     if(scheduled?.id&&data?.correlationId&&scheduled.id!==data.correlationId)return;
     const rows=normalize(n,data);
     if(data?.slug===slug&&data.details){
      entry.details=data.details;
      if(!rows.length){entry.revision++;for(const fn of listeners)fn(n)}
     }
     if(!rows.length)return;
     entry.rows=rows;entry.published=true;entry.revision++;Object.assign(entry,analyze(rows));
     for(const fn of listeners)fn(n);
    }catch{/* Keep the exact flight's own fallback, if available. */}
   })().finally(()=>{
    entry.pending=null;entry.retry=Date.now()+(entry.published?(n<=16?600000:120000):60000);
   });
  }
  return entry;
 }
 function separation(n){
  const entry=entries.get(n);
  return entry?.rows.find(p=>p.seconds>0&&/stage sep|hot[ -]?stag|(?:ship|starship|booster) separat/i.test(p.label))?.seconds??
   (n===15?144:n===16?140:null);
 }
 function current(){
  if(Cast.linked()){
   const n=Cast.flight?.();
   return valid(n)?n:null;
  }
  if(mode==='webcastReplay')return WebcastReplay.record?.flight??null;
  if(mode==='replay')return 15;
  if(mode!=='live')return null;
  const relay=vehicle==='community-ship'?Community.latest():null;
  if(valid(relay?.flight))return relay.flight;
  const title=$('missionName').textContent;
  const byName=Number(/\bFlight\s+(\d+)\b/i.exec(title)?.[1]);
  if(valid(byName))return byName;
  if(title==='Booster 23 · Gauges')return 16;
  const time=chosen&&Number.isFinite(chosen.met)&&Number.isFinite(chosen.gps)?when(chosen)-chosen.met*1000:null;
  const matches=(schedule?.missions||[]).filter(m=>m.slug&&
   (time!=null?!m.paused&&!m.stale&&m.kind==='launch'&&Number.isFinite(m.target)&&Math.abs(m.target-time)<180000:m.title===title));
  if(matches.length===1){
   const id=Number(/^starship-flight-(\d+)$/.exec(matches[0].slug)?.[1]);
   if(valid(id))return id;
  }
  return null;
 }
 function launch(n){
  if(!n)return null;
  if(mode==='webcastReplay'&&WebcastReplay.record?.flight===n){
   const epoch=WebcastReplay.record.epoch;
   return Number.isFinite(epoch)?epoch*1000:null;
  }
  if(Cast.linked()&&Number.isFinite(Cast.syncedRecord?.()?.epoch))return Cast.syncedRecord().epoch*1000;
  if(n===15&&Number.isFinite(replay?.liftoffUnix))return replay.liftoffUnix*1000;
  if(mode==='live'&&vehicle==='community-ship'){
   const p=Community.latest();
   if(p?.flight===n&&Number.isFinite(p.utc))return (p.utc-p.met)*1000;
  }
  if(mode==='live'&&chosen&&Number.isFinite(chosen.met)&&Number.isFinite(chosen.gps))return when(chosen)-chosen.met*1000;
  const target=schedule?.missions?.find(m=>m.slug==='starship-flight-'+n&&m.kind==='launch'&&!m.paused&&!m.stale&&m.holdSeconds==null)?.target;
  return Number.isFinite(target)?target:null;
 }
 function labels(n){
  const row=get(n);
  return row?.rows.map(p=>[p.seconds,p.label])??[];
 }
 return {get,current,launch,separation,labels,details,aligned,analyze,subscribe:fn=>listeners.add(fn),unsubscribe:fn=>listeners.delete(fn)};
})();
