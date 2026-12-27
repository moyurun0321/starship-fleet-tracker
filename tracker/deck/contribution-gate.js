// Eligibility is read-only. The caller owns the shared tab and opt-in state.
const ContributionGate=(()=>{
 const validID=n=>Number.isInteger(n)&&n>0&&n<1000;
 const now=()=>performance.now()/1000;
 const grace=5;
 // Synchronizing to GPS may replace either gauge on screen. Read the
 // original pair from this frame before considering any display value.
 function gauges(q){
  const i=q.right||q.dual?2:0,speed=q.fields?.[i],height=q.fields?.[i+1];
  const fused=q.fused?.[q.right&&!q.dual?'A':'S'];
  if(fused?.hs==='Webcast'&&fused.ss==='Webcast')return fused;
  if(speed?.quality>=.78&&height?.quality>=.78&&Number.isFinite(speed.value)&&Number.isFinite(height.value))
   return {h:height.value,s:speed.value,hs:'Webcast',ss:'Webcast'};
  return null;
 }
 // A position rejection invalidates the map fix, not the two HUD readings.
 // Unknown rejection reasons still block sharing.
 const positionRejected=q=>q.skipped==='Globe position';
 function measured(q){
  const i=q.right||q.dual?2:0,f=gauges(q);
  return (!q.skipped||positionRejected(q))&&f?.hs==='Webcast'&&f.ss==='Webcast'&&
   Number.isFinite(f.h)&&Number.isFinite(f.s)&&
   q.fields?.[i]?.quality>=.78&&q.fields?.[i+1]?.quality>=.78;
 }
 function create(onChange){
  let candidate=null,mode=null,flight=0,expiry;
  function change(id,kind){
   if(flight===id&&mode===kind)return;
   flight=id;mode=kind;onChange(id,kind);
  }
  function reset(){
   clearTimeout(expiry);
   candidate?.pending?.abort();
   candidate=null;
   change(0,null);
  }
  function refresh(c,at){
   if(candidate!==c)return;
   clearTimeout(expiry);
   if(at-c.seen>=grace)return reset();
   // Inferred IDs can qualify only for a verified live launch. For archives
   // require fresh raw labels even if the tracker has retained the same ID.
   const historical=c.confirmed&&at-c.rawAt<grace;
   const live=c.running&&at-c.measuredAt<grace;
   // A read-only schedule match can prepare the sender before liftoff.
   // Live status still requires a directly observed, post-countdown frame.
   const matched=c.allowed==='live'||c.allowed==='prelaunch';
   const countdown=c.countdown&&historical||c.allowed==='prelaunch'&&c.progress&&c.t<=0;
   const kind=c.allowed==='archive'&&historical?'archive':
    matched&&live?'live':countdown?'countdown':null;
   const stamp=kind==='archive'||kind==='countdown'&&historical?c.rawAt:kind==='live'?c.measuredAt:c.seen;
   expiry=setTimeout(()=>refresh(c,now()),Math.ceil((stamp+grace-at)*1000));
   change(kind?c.id:0,kind);
  }
  async function check(c,t){
   const request=c.pending=new AbortController();
   const timeout=setTimeout(()=>request.abort(),6500);
   let allowed=null;
   try{
    const r=await fetch('/community?eligibility=1&flight='+c.id+'&t='+t,
     {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:request.signal});
    const data=r.ok?await r.json():null;
    if(data?.flight===c.id&&!request.signal.aborted){
     if(data.mode==='archive')allowed='archive';
     if(data.mode==='prelaunch'&&c.id>=17&&t<0&&Number.isFinite(data.lag)&&data.lag>=-3&&data.lag<=90)
      allowed='prelaunch';
     if(data.mode==='live'&&t>=0&&(data.lag==null||Number.isFinite(data.lag)&&data.lag>=-3&&data.lag<=90))allowed='live';
    }
   }catch{}finally{clearTimeout(timeout)}
   if(candidate!==c||c.pending!==request)return;
   c.pending=null;
   c.allowed=allowed;
   const at=now();
   c.next=at+(allowed?30:6);
   refresh(c,at);
  }
  function observe(q){
   const at=now(),t=q?.seconds,label=q?.labelFlight,observed=q?.observedFlight;
   if(candidate&&at-candidate.seen>=grace)reset();
   if(!q)return;
   if(q.jumped||q.orbitOnly||label!=null&&(!validID(label)||observed&&observed!==label))return reset();
   const id=label??observed;
   if(!validID(id))return;
   if(candidate&&candidate.id!==id)reset();
   if(!Number.isInteger(t)||t< -3600||t>=86400||!(q.clock?.quality>=.78)||
      q.clock.value!=null&&q.clock.value!==t)return;
   if(candidate&&(t<candidate.t||t-candidate.t>10))return reset();
   const c=candidate??={id,t,rawAt:-Infinity,measuredAt:-Infinity,held:0,next:0};
   c.seen=at;
   if(at-c.rawAt>=grace){
    c.confirmed=false;c.rawTime=null;c.held=0;
   }
   const raw=label===id&&((q.flightQuality??q.clock.flightQuality??1)>=.7||
    t<0&&q.clock.small&&q.clock.countdownFlight===id);
   const held=(q.clock.paused||t===-60)&&q.clock.quality>=.89;
   if(raw){
    c.held=held?(c.rawTime===t?c.held+1:1):0;
    if(c.rawTime!=null&&c.rawTime!==t||c.held>=3)c.confirmed=true;
    c.rawTime=t;c.rawAt=at;
   }else c.held=0;
   // Validate elapsed time from the first readable frame, independently
   // of both consent and the gauges. A hold invalidates the interval.
   const moving=!q.clock.paused&&(raw||label==null&&observed===id);
   if(!moving||c.start&&Math.abs(at-c.start.at-(t-c.start.t))>3){
    c.start=null;c.measuredAt=-Infinity;
   }
   if(moving)c.start??={at,t};
   c.progress=!!c.start&&t-c.start.t>=6&&at-c.start.at>=5;
   const eligible=t>=0&&moving&&observed===id&&!q.caught&&!q.diversion&&!q.archive&&q.mission!==15&&
    (id!==16||t>=1576&&t<81129&&!q.right&&!q.dual);
   if(eligible&&measured(q))c.measuredAt=at;
   c.running=eligible&&c.progress&&at-c.measuredAt<grace;
   if(id>=17&&t<0&&raw&&c.confirmed&&!q.archive)c.countdown=true;
   // Refresh near liftoff even when the initial check ran much earlier.
   const inferred=id>=17&&label==null&&observed===id&&c.progress&&!q.archive;
   if((c.countdown||inferred)&&(t>=-15&&c.t< -15||t>=0&&c.t<0&&c.allowed!=='archive'))c.next=0;
   c.t=t;
   refresh(c,at);
   if(candidate===c&&!c.pending&&at>=c.next&&((raw&&c.confirmed)||c.running||inferred&&t<0))return check(c,t);
  }
  function clockStart(id,t){
   const c=candidate;
   if(!c?.progress||c.id!==id||c.t!==t||now()-c.seen>=grace)return null;
   return {now:c.start.at,t:c.start.t};
  }
  return {observe,reset,clockStart,get mode(){return mode},get flight(){return flight},
   get ready(){return !!candidate?.progress&&['prelaunch','archive'].includes(candidate.allowed)}};

 }
 return {create,gauges,positionRejected,measured};
})();
