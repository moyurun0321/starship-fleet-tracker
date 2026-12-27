// Public numerical fallback by confirmed flight. Never import a received point
// into the observation book, the GPS feed or another contribution.
const Community=(()=>{
 const box=$('shareTelemetry'),note=$('shareStatus');
 let session=0,lane=0,anchor=null,sent=-Infinity,sentPose=false,sentRaw=false,sentCurve=false,reported=-Infinity,active=false,current=null,expires=0,motion=null;
 const history=[],gauges=[],pending=new Set();
 const fitStatus=['Curve unavailable','Collecting orbit data','Globe scatter too high','Fit outside time window','Unstable orbit fit'];
 // The active tab and the flight identity are independent conditions.
 // Nothing in the observation history or a replay can enable upload.
 const selectedSource=()=>typeof positionSource==='function'?positionSource():$('gpsSource').value;
 const named=n=>Number.isInteger(n)&&n>=16&&n<1000;
 const phases={launch:'Ascent',track:'Webcast',orbit:'Orbit',powered:'Powered flight',entry:'Descent'};
 const phaseKey=value=>Object.hasOwn(phases,value)?value:'track';
 const flightName=n=>n===16?'Ship 43':'Starship';
 const isOrbit=p=>p.flight===16?p.met>=1576&&p.met<77727:p.phase==='orbit';
 let sending=null,watching=null,watchEpoch=null,sourceChange=0;
 let destination=null;
 // Consent belongs to this tab, flight and destination. Eligibility can
 // expire several times during the same webcast without changing consent.
 let verified=false,waiting='';
 const gate=ContributionGate.create((id,kind)=>{
  if(id||!box.checked||!sending)return mission(id,kind);
  verified=false;anchor=null;
  cancelPending();
  pause(waiting||'Rechecking the flight and clock.');
 });
 function cancelPending(){
  for(const c of pending)c.abort();
  pending.clear();
 }
 function pause(message){
  if(!active||!box.checked||!sending)return;
  waiting=message;
  const status='Flight '+sending+' · Sharing paused. '+message;
  if(note.textContent!==status)note.textContent=status;
 }
 function visibility(eligible){
  $('contributeControl').hidden=note.hidden=!active;
  $('shareDetails').hidden=!eligible;
  box.disabled=!eligible;
 }
 function waitingStatus(){
  if(!active)return '';
  return ['orbit','plan'].includes(selectedSource())?'Choose a webcast source to contribute.':
   'Waiting for a readable flight number and mission clock.';
 }
 function checkingClock(){
  if(!active)return;
  // Never carry approval of the previous clock through a rewind.
  gate.reset();
  if(box.disabled)note.textContent='Checking clock · waiting for it to advance.';
 }
 function connected(on){
  ++sourceChange;
  clearView();
  active=on;
  resetEligibility();
 }
 function resetEligibility(){
  gate.reset();
  verified=false;sending=destination=null;visibility(false);box.checked=false;reset();
 }
 function observe(q){
  if(!active)return;
  if(q.orbitOnly||['orbit','plan'].includes(selectedSource())){resetEligibility();return}
  if(sending&&(q.labelFlight>0&&q.labelFlight!==sending||q.observedFlight>0&&q.observedFlight!==sending))
   resetEligibility();
  if(box.disabled)note.textContent=waitingStatus();
  return gate.observe(q);
 }
 function mission(id,kind='live'){
  if(!active)return;
  const countdown=kind==='countdown';
  if(countdown)kind='live';
  const archive=kind==='archive';
  const supported=archive?Number.isInteger(id)&&id>0&&id<1000:kind==='live'&&named(id);
  const excluded=archive?['plan','orbit']:['plan','orbit','f15','past'];
  const next=supported&&!excluded.includes(selectedSource())?id:0;
  if(next&&sending===next&&destination===kind){
   verified=!countdown;
   if(countdown){anchor=null;cancelPending();return}
   if(box.checked&&waiting)note.textContent='Checking webcast readings…';
   return;
  }
  verified=!!next&&!countdown;
  // Consent is scoped to one source, one flight and one destination.
  sending=next;destination=next?kind:null;
  visibility(!!next);box.checked=false;reset();
 }
 function countdownStatus(){
  return 'Flight '+sending+(gate.ready?' · Clock verified. Waiting for liftoff.':' · Checking the webcast clock…');
 }
 function reset(){
  // Temporary collision slot, regenerated on opt-in. No account or device ID.
  lane=active&&box.checked?1+Math.floor(Math.random()*512):0;
  session=lane?513+Math.floor(Math.random()*(4294967296-513)):0;
  waiting='';anchor=null;sent=reported=-Infinity;cancelPending();
  note.textContent=!sending?waitingStatus():box.checked&&gate.mode==='countdown'?countdownStatus():
   box.checked?'Checking webcast readings…':
   'Public · Flight '+sending+(destination==='archive'?' archive only':' live feed and archive');
 }
 box.onchange=()=>{
  if(!box.checked&&!verified&&gate.mode!=='countdown')mission(0);
  else reset();
 };
 async function contribute(q,p){
  if(!active||!sending||box.disabled||!box.checked||pending.size>=3)return;
  const flight=q.observedFlight,t=q.seconds,now=performance.now()/1000;
  const archive=destination==='archive',legacy=flight===16&&!archive;
  if(flight>0&&flight!==sending||q.orbitOnly||q.labelFlight!=null&&q.labelFlight!==sending||
    !archive&&(q.archive||q.mission===15||['f15','plan','orbit','past'].includes(selectedSource()))){
   resetEligibility();return;
  }
  if(!Number.isInteger(t))return pause('Waiting for the webcast clock.');
  if(t<0){
   anchor=null;
   const status=countdownStatus();
   if(note.textContent!==status)note.textContent=status;
   return;
  }
  if(!verified||flight!==sending)return pause('Rechecking the flight and clock.');
  if(q.clock?.paused||q.jumped||q.diversion||q.caught&&!archive||
     (legacy?t<1576||t>=81129||q.dual||q.right:t>=86400)){
   anchor=null;return pause('Waiting for running webcast telemetry.');
  }
  const phase=t===0?'launch':phaseKey(q.phase?.id),orbit=legacy?t<77727:phase==='orbit';
  const fields=legacy?q.fields:q.fields?.slice(q.right||q.dual?2:0,q.right||q.dual?4:2);
  let f=ContributionGate.gauges(q);
  const speedOnly=archive&&q.dual&&q.engines?.shipKnown&&q.engines?.boosterKnown&&
   fields?.[0]?.quality>=.78&&!fields?.[1]&&finite(q.rs)&&t<600;
  const catchOnly=archive&&q.arms?.quality>=.65&&!q.right&&!q.dual&&!fields?.[0]&&
   fields?.[1]?.quality>=.78&&finite(q.alt)&&q.alt<=5&&t>600&&finite(q.armAngle);
  if(archive){
   // Always read the video gauges directly. A synchronized recording,
   // interpolated GPS or fallback model can never donate its own data.
   if(!catchOnly&&!speedOnly&&(fields?.length!==2||!fields.every(field=>field?.quality>=.78)))
    return pause('Waiting for readable webcast gauges.');
   f={h:q.dual?q.rh:q.alt,s:q.dual?q.rs:q.speed,hs:'Webcast',ss:'Webcast'};
   if(q.archive||catchOnly||speedOnly)p=null;
  }
  const rejectedFix=ContributionGate.positionRejected(q);
  if(rejectedFix){
   // Only direct, high-confidence gauges can survive a rejected position.
   // Never attach the fallback trajectory or its motion to this sample.
   if(!ContributionGate.measured(q))return pause('Waiting for readable webcast gauges.');
   p=null;
  }else if(q.skipped)return pause('Gauge reading rejected. Checking the next frame.');
  if(f?.hs!=='Webcast'||f.ss!=='Webcast'||!speedOnly&&!finite(f.h)||
     !catchOnly&&(!finite(f.s)||fields?.some(v=>v?.quality<.78))||
     !archive&&q.fields&&(!fields?.[0]||!fields[1]))
   return pause('Waiting for readable webcast gauges.');
  if(waiting){waiting='';note.textContent='Checking webcast readings…'}
  // Reuse the interval observed since connection, including T-minus.
  // No earlier readings are uploaded when the viewer opts in late.
  const start=gate.clockStart(flight,t);
  if(start&&!anchor)anchor=start;
  if(!anchor||t<anchor.t||Math.abs((now-anchor.now)-(t-anchor.t))>3){
   if(t<sent)sent=reported=-Infinity;
   anchor={now,t};note.textContent=archive?'Checking replay clock…':'Checking the live clock…';return;
  }
  if(t-anchor.t<6||t<sent||t===sent&&sentPose&&sentCurve&&sentRaw)return;
  const fix=p?.globe&&!p.modelCourse&&!p.proxy&&!p.returnModel&&!p.projection&&
   (p.flight==null||p.flight===flight)&&p.met===t&&p.age<=(orbit?300:15)?p:null;
  const velocity=fix?.velocity&&(!orbit||fix.planeFit&&finite(q.inclination))?fix.velocity:null;
  const sample={t,alt:speedOnly?null:Math.round(f.h*1000),speed:catchOnly?null:f.s/3.6,lat:fix?.lat??null,lon:fix?.lon??null,
   bearing:velocity?.bearing??null,vz:velocity?.vz??null,age:fix?.age??null,
   inclination:velocity&&orbit?q.inclination:null};
  if(!legacy){sample.flight=flight;sample.phase=catchOnly?'entry':speedOnly?'launch':phase}
  // Only the current, opted-in tab can submit a held observation. It has
  // no live position or derived motion, even if the local filter coasted.
  if(rejectedFix&&orbit&&q.heldGlobe)sample.heldGlobe=q.heldGlobe;
  if(q.engines)Object.assign(sample,q.engines);
  if(archive&&finite(q.webcastAxis)){
   sample.axis=wrap(q.webcastAxis);
   if(finite(q.face))sample.face=+wrap(q.face).toFixed(2);
  }
  // The local Starbase overlay never changes the contributed globe fix.
  if(fix&&(q.globe||q.approachReading))sample.map=fix.phaseFit&&orbit?3:fix.large?2:1;
  if(!rejectedFix&&orbit&&q.learning?.count){
   sample.fixes=q.learning.count;
   sample.span=Math.round(q.learning.span||0);
   if(velocity&&sample.span>=5400&&t>=(legacy?6976:5400)&&q.learning.period>=5100&&q.learning.period<=5700)
    sample.period=+q.learning.period.toFixed(2);
  }
  sample.lane=lane||1;
  if(session)sample.session=session;
  const raw=q.acceptedGlobe;
  if(fix?.age===0&&raw&&!raw.recovered&&finite(raw.lat)&&finite(raw.lon))sample.raw=[raw.lat,raw.lon];
  if(sample.period&&sample.map===3&&fix.orbitCurve&&fix.orbitCurve[2]>=t-600&&sample.span>=10800&&orbit){
   sample.orbitCurve=fix.orbitCurve;
   if(finite(fix.changeKm))sample.changeKm=+fix.changeKm.toFixed(2);
   if(fix.checks?.length===6)sample.checks=fix.checks;
  }else if(sample.period&&sample.map===3&&orbit){
   sample.arcStatus=fix.orbitCurve||fix.arcStatus===0?3:fix.arcStatus||1;
  }
  const pose=!(archive&&q.archive)&&q.stage==='S'&&q.result?.pose?.source!=='Path estimate'?q.result?.pose:null;
  const held=q.result?.held;
  const recent=!held||finite(pose?.t)&&t>=pose.t&&t-pose.t<=2;
  if(pose&&recent&&!pose.assumed&&pose.source!=='Marked axis'&&finite(pose.angle)){
   sample.axis=wrap(pose.angle);
   if(held)sample.heldPose=1;
   if(finite(pose.face))sample.face=+wrap(pose.face).toFixed(2);
   if(finite(pose.space?.bearing)&&finite(pose.space.pitch)){
    sample.nose=(pose.space.bearing+360)%360;
    sample.pitch=pose.space.pitch;
    if(pose.space.levelFit)sample.poseMode=2;
    else if(pose.space.level)sample.poseMode=1;
    else if(pose.space.landing)sample.poseMode=3;
    if(pose.space.levelFit&&!pose.space.endsKnown)sample.ambiguous=1;
   }
  }
  if(q.arms&&finite(q.armAngle)&&q.armAngle>=0&&q.armAngle<=180)sample.arms=+q.armAngle.toFixed(1);
  if(q.arms?.circle&&finite(sample.arms))sample.caught=1;
  // Allow a later frame to upgrade either motion or attitude once.
  const resolved=finite(sample.nose)&&!sample.heldPose;
  if(t===sent){
   if((sentRaw||!sample.raw)&&(sentPose||!resolved)&&(sentCurve||!sample.orbitCurve))return;
   if(sentCurve&&!sample.orbitCurve&&(sentRaw||!sample.raw))return;
  }else sentRaw=sentPose=sentCurve=false;
  sent=t;sentRaw||=!!sample.raw;sentPose||=resolved;sentCurve||=!!sample.orbitCurve;
  const controller=new AbortController();pending.add(controller);
  const timer=setTimeout(()=>controller.abort(),6500);
  try{
   const r=await fetch(archive?'/community?archive=1':'/community',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify(sample),signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
   const {reason,lag,clock}=await r.json().catch(()=>({}));
   if(waiting||!pending.has(controller)||reported>t||reported===t&&!sample.orbitCurve||!anchor)return;
   reported=t;
   const offset=Number.isInteger(lag)?Math.abs(lag)+' s '+(lag<0?'ahead of':'behind')+' the mission clock':'';
   if(r.ok&&rejectedFix){
    note.textContent='Flight '+flight+' · Sharing gauges'+(archive?' with public archive':'')+(sample.heldGlobe?' · Position saved for review':' · Globe position rejected');
   }else if(archive){
    if(!r.ok&&reason==='unverified'){resetEligibility();return}
    note.textContent=r.ok?'Flight '+flight+' · Contributing to public archive only':'Archived reading skipped. Checking the next sample.';
   }else if(r.ok)note.textContent='Flight '+flight+' · '+(velocity?'Sharing gauges and fitted motion':'Sharing webcast readings')+
    (sample.orbitCurve?' · full orbit fit':sample.arcStatus>=2?' · '+fitStatus[sample.arcStatus]:
     sample.map===3&&velocity&&orbit?(sample.span>=1200?' · physics coast':' · position and plane'):'')+
    (clock==='webcast'?' · estimated launch time':lag&&offset?' · '+offset:'');
   else if(reason==='clock')note.textContent='Sharing paused. Webcast is '+offset+'. Check the player’s live edge.';
   else if(reason==='motion')note.textContent='Skipped an inconsistent position or gauge reading. Retrying…';
   else if(reason==='phase')note.textContent='Waiting for an eligible live reading.';
   else if(reason==='unverified')note.textContent='Sharing paused. Flight '+flight+' launch time is unconfirmed.';
   else note.textContent='Sharing unavailable';
  }catch{if(!waiting&&pending.has(controller)&&reported<t&&anchor){reported=t;note.textContent='Sharing unavailable'}}
  finally{clearTimeout(timer);pending.delete(controller)}
 }
 function latest(){
  if(Cast.linked()||performance.now()>=expires)return null;
  return current;
 }
 // Render between integer webcast timestamps. Never feed these frames
 // back into the observations, the orbital fit or the shared readings.
 function frame(p,now=performance.now()){
  if(!p||!motion||p!==latest()||!finite(p.lat))return null;
  const {start,limit,offset}=motion,elapsed=Math.max(0,(now-start)/1000);
  const dt=Math.min(limit,elapsed),v=p.velocity;
  const alt=dt?Math.max(0,p.alt+dt*v.vz):p.alt;
  const xy=dt?advanceTrack(p,dt,alt,v.horizontal,v.bearing):p;
  const weight=offset?Math.max(0,1-elapsed/.9):0;
  return {...p,lat:xy.lat+(weight?weight*offset.lat:0),
   lon:wrap(xy.lon+(weight?weight*offset.lon:0)),alt:alt+(weight?weight*offset.alt:0),
   met:p.met+dt,moving:elapsed<limit||weight>0};
 }
 function beginMotion(p,before,start){
  const boundary=p.flight===16?[77727,77737,81111,81129].find(t=>t>p.met):86400;
  const limit=p.velocity&&finite(p.lat)?Math.min(6,boundary-p.met):0;
  const offset=before&&finite(p.lat)&&Math.abs(before.met-p.met)<7?
   {lat:before.lat-p.lat,lon:wrap(before.lon-p.lon),alt:before.alt-p.alt}:null;
  motion={start,limit,offset:offset&&Math.hypot(offset.lat,offset.lon)<.5?offset:null};
 }
 // Continue a verified trajectory through relay gaps on the webcast
 // timeline. Neither a refresh nor an animation tick resets its age.
 let saved=null,trailSeed=null;
 function clearView(){
  history.length=gauges.length=0;current=motion=saved=trailSeed=watching=watchEpoch=null;expires=0;
 }
 // A temporary change of contributor need not erase the visible past.
 // This cache is for drawing only. A short fit never inherits long-term
 // forecast privileges or updates the saved curve's observation time.
 function previousTrail(p){
  if(!trailSeed||p.orbitCurve||p.projection||!isOrbit(p)||p.met<trailSeed.t||
     p.arcStatus===4||!finite(p.lat)||!finite(p.lon)||!finite(p.alt))return null;
  const {models,orbitCurve,period}=trailSeed;
  const parts=models||[[1,orbitCurve]];
  if(parts.some(([,a])=>p.met-a[2]>=5400))return null;
  return Cutoff.fittedTrail({...p,map:3,models,orbitCurve,period,priorTrail:true});
 }
 function remember(p,epoch,now,start){
  if(!(p?.orbitCurve||p?.coastOnly)||!finite(epoch)||!finite(now)||
     (watching===16?p.t>=77727:p.phase!=='orbit')){saved=null;return}
  saved={p,epoch,now,start,flight:watching};
 }
 function project(start){
  if(!saved)return false;
  const {p,epoch,flight}=saved,adaptive=flight!==16,now=saved.now+Math.floor((start-saved.start)/1000);
  const gap=now-p.received,t=p.t+gap;
  const right=p.coastOnly?p.t-p.age:p.models?Math.min(...p.models.map(pair=>pair[1][2])):p.orbitCurve[2];
  // Only the historical mission has a known deorbit gate. Bridge a
  // short loss in an inferred coast without claiming a longer fit.
  const remaining=adaptive?Math.min(40-gap,86400-t,130-(now-epoch-p.t)):
   Math.min(77727,(p.coastOnly?600:5400)+right)-Math.max(t,now-epoch);
  if(!(gap>0&&remaining>0&&t>=(adaptive?1:1576)&&p.t>=right&&p.t-right<=600))return false;
  if(current?.projection&&start<expires&&current.met===t&&current.reading===p.t&&
    String(current.orbitCurve)===String(p.orbitCurve)&&String(current.models)===String(p.models))return true;
  const v={speed:p.speed,bearing:p.bearing,vz:p.vz,horizontal:Math.sqrt(p.speed**2-p.vz**2)};
  const forecast=p.coastOnly?Orbit.coast(p,v,gap,3000,1):Orbit.arcForecast({...p,velocity:v,flight,adaptive},p.t,gap);
  if(!forecast||forecast.impact||!p.coastOnly&&!forecast.arcFit)return false;
  const end=forecast.points.at(-1),velocity=forecast.endVelocity;
  if(!end||end.dt!==gap||!velocity||!(end.alt>120000&&end.alt<450000))return false;
  // Whitelist derived quantities. Don't replay an old HUD, nose pose
  // or catch-arm state, or turn extrapolations into history samples.
  current={projection:true,coastOnly:!!p.coastOnly,reading:p.t,gap,age:t-right,met:t,t,utc:epoch+t,gps:epoch+t-gpsSec,
   id:'community-ship',name:flightName(flight),flight,adaptive,phase:'orbit',estimated:true,skyKind:'Community orbit prediction',
   projectedPath:forecast.points,
   lat:end.lat,lon:end.lon,alt:end.alt,speed:velocity.speed,velocity,map:3,
   period:p.period,inclination:p.inclination,span:p.span,fixes:p.fixes,orbitCurve:p.orbitCurve,models:p.models};
  beginMotion(current,null,start);
  expires=start+1000*Math.min(remaining,2);
  return true;
 }
 // Keep the display advancing even when the relay request itself times out.
 function tick(){
  if(!saved||Cast.linked()||mode!=='live'&&!Observer.watching16())return;
  const start=performance.now(),last=current;
  // A previous donor's archived curve must never replace a live short
  // solution on the animation tick between two successful polls.
  if(!last?.projection&&start<expires&&(!last?.orbitCurve||last.met!==saved.p.t||
     saved.now+(start-saved.start)/1000-saved.p.received<6))return;
  if(!project(start)){saved=current=motion=null;expires=0}
  if(last!==current){
   if(mode==='live')render();
   Observer.update();
  }
 }
 let loading=false;
 async function poll(){
  if(loading||Cast.linked()||mode!=='live'&&!Observer.watching16())return;
  loading=true;
  const previous=current,generation=sourceChange;
  try{
   const r=await fetch('/community',{cache:'no-store',signal:AbortSignal.timeout(4000)});
   if(!r.ok)return;
   const {sample:p,epoch,now,flight=16,projection,coast,activeSessions,clock,phase:incoming}=await r.json();
   if(Cast.linked()||generation!==sourceChange)return;
   if(!named(flight)||!finite(epoch)||!finite(now)||p?.flight!=null&&p.flight!==flight){
    clearView();return;
   }
   if(flight!==watching||epoch!==watchEpoch){
    clearView();watching=flight;watchEpoch=epoch;
   }
   const adaptive=flight!==16,phase=phaseKey(p?.phase);
   let last=current;
   if(adaptive){
    if(!p){
     if(incoming&&incoming!=='orbit')saved=trailSeed=null;
     if(!project(performance.now())){saved=current=motion=null;expires=0}
     return;
    }
    if(last?.phase!==phase){
     current=last=saved=motion=trailSeed=null;
    }
   }
   const fallback=!adaptive&&(projection||(coast&&{...coast,coastOnly:true}));
   if((adaptive?phase!=='orbit':now-epoch>=77727||p?.t>=77727)||p?.arcStatus===4)trailSeed=null;
   else if(p?.orbitCurve)trailSeed=p;
   else if(!adaptive&&projection?.orbitCurve&&(!trailSeed||projection.t>=trailSeed.t))trailSeed=projection;
   if(trailSeed&&!p?.orbitCurve&&finite(p?.lat)){
    const parts=trailSeed.models||[[1,trailSeed.orbitCurve]];
    const point=Orbit.combinedModel(parts,p.t)?.place(p.t);
    if(!point||Orbit.separationKm(point,p)>=45||parts.some(([,a])=>now-epoch-a[2]>=5400))trailSeed=null;
   }
   if(!p||p.orbitCurve&&now-p.received>=6||p.lat===null&&fallback&&now>fallback.received){
    const start=performance.now();
    remember(p?.orbitCurve?p:fallback,epoch,now,start);
    if(!project(start)){saved=current=motion=null;expires=0}
    return;
   }
   if(latest()&&p.t===current.met&&p.received===current.received&&activeSessions===current.activeSessions&&
     String(p.models)===String(current.models)&&p.excluded===current.excluded&&
     p.arcStatus===current.arcStatus&&String(p.orbitCurve)===String(current.curveTime?undefined:current.orbitCurve)&&
     p.gaugeChecks===current.gaugeChecks&&p.positionAids===current.positionAids&&p.coastAids===current.coastAids&&
     p.age===current.age&&p.bearing===current.bearing&&p.lat===current.lat&&p.lon===current.lon&&
     p.axis===current.axis&&p.nose===current.nose&&p.pitch===current.pitch&&p.poseMode===current.poseMode)return;
   const start=performance.now(),before=current?frame(current,start):null;
   const horizontal=Math.sqrt(Math.max(0,p.speed**2-p.vz**2));
   const velocity=p.bearing===null?null:{speed:p.speed,bearing:p.bearing,vz:p.vz,horizontal,
    path:p.speed>.5?Math.atan2(p.vz,horizontal)*180/Math.PI:null};
   current={...p,activeSessions,relativeClock:clock==='webcast',velocity,met:p.t,utc:epoch+p.t,name:flightName(flight),id:'community-ship',flight,adaptive,phase,
    skyKind:'Community webcast estimate',estimated:true,gps:epoch+p.t-gpsSec};
   // A second contributor may win the next second without sending a
   // curve. Bridge at most one refit cadence. Never extend the deadline
   // on reuse or bypass a sender's explicit quality rejection.
   const from=last?.curveTime??last?.met;
   if(!p.orbitCurve&&!p.arcStatus&&p.map===3&&p.period&&p.span>=10800&&
      last?.orbitCurve&&!last.projection&&start<expires&&p.t>=last.met&&p.t-from<=15&&p.t-last.orbitCurve[2]<=600&&
      Math.abs(p.period-last.period)<1&&Math.abs(p.inclination-last.inclination)<.1&&
      Orbit.arcForecast({...current,orbitCurve:last.orbitCurve,models:last.models},p.t,60)){
    current.orbitCurve=last.orbitCurve;current.models=last.models;current.curveTime=from;
   }
   const seed=adaptive?(phase==='orbit'&&velocity&&p.map===3&&p.age<=15&&p.arcStatus!==4?{...p,phase,coastOnly:!p.orbitCurve}:null):
    p.orbitCurve?p:coast?fallback:trailSeed;
   remember(seed,epoch,now,start);
   beginMotion(current,before,start);
   expires=start+1000*Math.max(0,Math.min(18-now+p.received,90-now+epoch+p.t));
   // A stack or split HUD can have valid gauges before the first
   // globe reading. Keep those samples out of the geographic trail.
   if(adaptive){
    const g={met:p.t,alt:p.alt,gps:current.gps,speed:p.speed,vz:p.vz,lat:p.lat,lon:p.lon,age:p.age,map:p.map,bearing:p.bearing};
    if(gauges.at(-1)?.met===p.t)gauges[gauges.length-1]=g;
    else if(!gauges.length||p.t>gauges.at(-1).met)gauges.push(g);
    if(gauges.length>3600)gauges.shift();
   }
   if(current.lat!==null&&history.at(-1)?.met===p.t){
    history[history.length-1]={...current,gap:history.at(-1).gap};
   }else if(current.lat!==null&&(!history.length||p.t>history.at(-1).met)){
    history.push({...current,gap:history.length>0&&p.t-history.at(-1).met>30});
    // Keep at least one complete turn at the maximum sample cadence.
    if(history.length>5701)history.shift();
   }
  }catch{}finally{
   loading=false;
   if(current!==previous||current&&!latest()){
    if(!Cast.linked()&&mode==='live'&&(current||vehicle==='community-ship'))render();
    Observer.update();
   }
  }
 }
 function sharedPose(p){
  if(!finite(p.axis))return null;
  // Earlier contributors sent only a clockwise screen angle. Use the
  // identical compass projection during orbital coast, never on entry.
  if(!finite(p.nose))return isOrbit(p)&&p.alt>=120000?
   Attitude.compassPose(p.axis):null;
  if(p.poseMode===3)return {...Attitude.landingPose(p.axis),time:p.met};
  const levelFit=p.poseMode===2||!!p.ambiguous;
  return {bearing:p.nose,pitch:p.pitch,level:p.poseMode===1||levelFit,
   levelFit,endsKnown:!p.ambiguous};
 }
 // Playback reuses the live readout, globe, vehicle, and forecast. Its data
 // comes entirely from the selected recording, never from a live donor.
 let modelLoad=null,retryModel=0;
 function overlay(p,record,located,split){
  if(!p.adaptive||p.flight===15||p.projection||p.coarse||p.interpolated||p.diverted||p.met<=0||
     typeof MissionPlan==='undefined'||typeof recording==='undefined'||Cast.linked()||selectedSource()!=='auto')return null;
  const model=MissionPlan.get(p.flight);
  if(!model||!(p.met<=650&&model.launch||p.met>900&&p.alt<=65000&&model.shipTarget))return null;
  if(!recording.length){
   if(!modelLoad&&Date.now()>=retryModel)modelLoad=loadRecording().then(()=>{
    if(!Cast.linked()&&(record?mode==='webcastReplay'&&WebcastReplay.record===record:mode==='live'))render();
   }).catch(()=>{retryModel=Date.now()+30000}).finally(()=>{modelLoad=null});
   return null;
  }
  const origin=record?'replay':'shared';
  const ship=MissionPlan.estimate(p.flight,p.met,'S',located?p:null,p.alt/1000,p.speed*3.6,p.phase,false,origin,split);
  const booster=finite(split)&&p.met>=split&&p.met<=(model.boosterLanding??split+249)?
    MissionPlan.estimate(p.flight,p.met,'B',null,null,null,p.phase,false,origin,split):null;
  return {ship,booster};
 }
 function showBooster(pair,route,p,ship,trail,focus,record){
  const b=pair.point,v=b.velocity||b.fit,low=b.alt<1000;
  $('mapName').textContent='Super Heavy';
  $('mapTitle').textContent='BOOSTER · MODELED POSITION';
  $('location').textContent='≈ '+fmt(b.lat,2)+'°, '+fmt(b.lon,2)+'° · '+met(p.met);
  $('dataTitle').textContent='SUPER HEAVY · ESTIMATE';
  const selector=$('vehicle');
  if(selector.dataset.list!=='booster-model'){
   selector.replaceChildren(new Option('Super Heavy · estimate',vehicle));
   selector.dataset.list='booster-model';
  }
  $('metrics').innerHTML=metric('Altitude',low?fmt(b.alt):fmt(b.alt/1000,2),low?'m':'km','Estimated')+
   metric('Speed',fmt(b.speed*3.6),'km/h','Estimated')+
   metric('Vertical rate',fmt(v?.vz,1),'m/s')+metric('Horizontal speed',fmt(v?.horizontal,1),'m/s');
  $('technical').innerHTML=rows({Heading:v?.horizontal>=3?'≈ '+fmt(v.bearing,1)+'°':'Vertical',
   'Flight path angle':finite(b.fit?.path)?fmt(b.fit.path,1)+'°':'N/A',
   ...(route?{'Impact without thrust':Cutoff.duration(route.impact.dt)+' · '+met(Math.round(p.met+route.impact.dt))}:{})});
  $('feedNote').textContent='Modeled booster position and motion. No booster GPS.';
  $('past').disabled=pair.trail.length<2;$('past').title='Modeled booster return';
  if(modelChoice!=='community-booster'||tab==='flight')Model.choose('B');
  modelChoice='community-booster';Model.split(null);Model.reference(v,'B',true);Model.align(b.pose??null,'B');
  $('scopeLabel').textContent='Super Heavy';$('poseInfo').textContent='Illustrative booster attitude';
  $('poseInfo').classList.remove('held');
  coastControl(route);
  Globe.update(b,pair.trail,[],ship?[{...ship,secondary:true}]:[],focus,trail,StagePair.camera(b,p.met),route);
  if(!record){flag('Booster estimate');chart(p.adaptive?gauges:history,null);clock()}
  return false;
 }
 function display(p,focus,record=null){
  if(typeof Engines!=='undefined')Engines.draw(p.projection||p.coarse?null:p);
  const located=finite(p.lat)&&finite(p.lon),age=Math.max(0,Math.round(Date.now()/1000-p.utc));
  if(!record&&p.adaptive&&p.met<=410)MissionTimeline.get(p.flight);
  const split=MissionTimeline.separation(p.flight);
  const stack=finite(split)&&p.met<split,scope=stack?'A':'S';
  const illustration=finite(p.speed)&&finite(p.alt)&&overlay(p,record,located,split),sim=illustration?.ship;
  const visual=located?p:sim?.point||null;
  const currentFit=record?null:Cutoff.fittedTrail(p),fitted=record?null:currentFit||previousTrail(p);
  const received=record?WebcastReplay.trail(p,record):history;
  const reconstructed=!p.gapEstimate&&!p.retrospective&&!fitted&&isOrbit(p)&&Cutoff.reconstructedTrail(p,received,!!record);
  const trail=fitted||reconstructed||received;
  const predicted=p.projection,source=p.modelOnly?'Estimated':predicted?'Predicted':'Webcast';
  const elapsed=predicted?Cutoff.duration(p.gap):'';
  chosen=record?p:null;vehicle=record?'webcast-replay':'community-ship';
  $('mapName').textContent=flightName(p.flight);$('mapTitle').textContent=record?'EARTH · FLIGHT '+p.flight+' REPLAY':predicted?'ORBIT PREDICTION · '+elapsed+' SINCE UPDATE':'COMMUNITY WEBCAST · ESTIMATE';
  $('location').textContent=located?'≈ '+fmt(p.lat,2)+'°, '+fmt(p.lon,2)+'°':record?'No position recorded at this time':'Awaiting a globe reading';
  $('dataTitle').textContent='FLIGHT '+p.flight+(record?' · WEBCAST':predicted?' · PREDICTED':' · SHARED');
  if(p.autoReference==='ascent'){
   $('mapTitle').textContent='S42-BASED POSITION ESTIMATE · NO GPS USED';
   $('location').textContent=(p.alt<1000?fmt(p.alt)+' m':fmt(p.alt/1000,1)+' km')+' · '+met(p.met);
  }
  const v=p.velocity,phase=p.adaptive?{label:phases[phaseKey(p.phase)]}:Cutoff.phase(p.met),low=p.alt<1000;
  $('metrics').innerHTML=metric('Altitude',!finite(p.alt)?'N/A':low?fmt(p.alt):fmt(p.alt/1000,finite(p.rawAltitude)?3:1),finite(p.alt)&&low?'m':'km',finite(p.rawAltitude)?'Velocity estimate':source)+
    metric('Speed',finite(p.speed)?fmt(p.speed*3.6):'N/A','km/h',source)+
    metric('Vertical rate',fmt(v?.vz,1),'m/s')+metric('Horizontal speed',fmt(v?.horizontal,1),'m/s');
  const details={Heading:v?.horizontal>=3?'≈ '+fmt(v.bearing,1)+'°':v?(v.speed<.5?'Still':'Vertical'):'N/A',
   'Flight path angle':finite(v?.path)?fmt(v.path,2)+'°':'N/A',
   'Flight phase':phase.burn||phase.label,Reading:met(p.reading??p.met),
   Position:predicted?'Predicted · '+elapsed+' since update':p.age?'Projected '+p.age+' s':located?['Globe estimate','Inset globe','Large globe','Orbital fit'][p.map??0]:'Gauges only'};
  if(finite(p.rawAltitude))details['Raw webcast altitude']=fmt(p.rawAltitude/1000,1)+' km';
  if(record&&p.autoReference)details.Position='Auto · Ship 42 '+p.autoReference+' estimate';
  if(located&&tab==='vehicle')details.Coordinates=fmt(p.lat,2)+'°, '+fmt(p.lon,2)+'°';
  if(finite(p.inclination))details.Inclination=fmt(p.inclination,2)+'°';
  if(p.fixes)details['Orbit data']=fmt(p.fixes)+' fixes'+(p.span?' · '+Cutoff.duration(p.span):'');
  Cutoff.diagnostics(details,p.period);
  if(p.relativeClock)details['Launch time']='Estimated from webcast';
  if(!predicted&&finite(p.activeSessions))details['Sharing sessions']=String(p.activeSessions);
  if(!record&&p.map===3&&p.period&&isOrbit(p))
   details['Shared curve']=p.curveTime?'Prior fit · '+(p.t-p.curveTime)+' s old':p.orbitCurve?'Full orbit fit':fitStatus[p.arcStatus]||'Not sent by contributor';
  if(p.models)details['Shared curve']=p.models.length+' fits combined'+(p.curveTime?' · prior':'');
  if(p.gapEstimate)details.Position='Estimated across recording gap';
  if(p.retrospective)details.Position='Retrospective webcast fit';
  if(p.recoveredGlobe&&!p.interpolated)details['Globe reading']='Confirmed by later observations';
  if(reconstructed)details.Trail='Estimated orbit · '+Cutoff.duration(p.met-trail[0].met);
  if(fitted)details.Trail=(currentFit?'Orbit fit · ':'Prior fit · ')+Cutoff.duration(p.met-fitted[0].met);
  if(p.gaugeChecks)details['Gauge checks']=p.gaugeChecks+' matching session'+(p.gaugeChecks===1?'':'s');
  if(p.positionAids)details['Short sessions']=p.positionAids+' position · '+p.coastAids+' coast';
  if(!record&&!predicted&&!p.orbitCurve&&p.map===3&&isOrbit(p)&&!p.arcStatus)details['Shared solution']=p.span>=1200?'Physics coast':'Position and plane';
  if(p.excluded)details['Outside consensus']=p.excluded+' fit'+(p.excluded===1?'':'s');
  if(finite(p.spreadKm))details['Model spread']=fmt(p.spreadKm,1)+' km · now';
  if(finite(p.changeKm)&&!p.models)details['Fit revision']=fmt(p.changeKm,1)+' km · max to 90 min';
  const space=stack?null:sharedPose(p);
  if(space){
   const b=space.bearing;
   if(space.levelFit&&!space.endsKnown)details['Body axis']=fmt(b%180,1)+'° / '+fmt(b%180+180,1)+'°';
   else details['Nose bearing']='≈ '+fmt(b,1)+'°';
   details['Nose pitch']=space.levelFit?'≈ 0° · level':space.level?'Unknown · level assumed':'≈ '+fmt(space.pitch,1)+'°';
  }else if(finite(p.axis))details['Screen angle']=fmt(90-Math.abs(p.axis),1)+'°';
  if(p.caught)details['Tower status']='Caught · webcast';
  if(finite(p.arms))details['Catch arms']=fmt(p.arms,1)+'° each';
  details.Source=record?(p.coarse?'Webcast overview':p.interpolated?'Interpolated webcast':'Recorded webcast'):p.coastOnly?'Last fitted position and velocity':predicted?'Last shared orbit fit':'Viewer webcast';
  if(p.modelOnly){
   details.Source='Ship 42 ascent model';
   details.Position='Estimated · recording gap';
   delete details.Reading;
  }
  if(predicted)details[p.coastOnly?'Position age':'Fit age']=Cutoff.duration(p.age);
  // Keep illustrations separate from the recorded position, trail, sky
  // prediction and motion fit. A missing ship fix stays missing.
  let marker=null,boosterPair=null;
  if(!predicted&&!p.coarse&&!p.diverted&&finite(split)&&p.met>=split&&(!record||record.flight===p.flight)){
   if(p.flight===16&&p.met<410&&!(typeof Cast!=='undefined'&&Cast.strict?.()&&Cast.linked?.()))
    boosterPair=flight16BoosterView(p.met,located?p:null);
   else if(illustration?.booster?.point?.velocity)boosterPair=illustration.booster;
   marker=boosterPair?.point;
   if(!marker&&located&&p.met<=split+12){
    const prior=trail.findLast(q=>q.met<p.met);
    marker=separationIllustration(p.met,split,p,true,prior);
   }
   if(!marker&&p.flight===15&&located&&!(typeof Cast!=='undefined'&&Cast.strict?.()&&Cast.linked?.())){
    const b=StagePair.get(p.met,false,true)?.point;
    if(b)marker={...b,illustrative:true,name:(b.splash?'Splashdown':'Super Heavy')+' · illustrative'};
   }
  }
  marker??=illustration?.booster?.point;
  if(sim?.point||sim?.envelope){
   $('mapTitle').textContent=sim.point||sim.envelope?.sector?sim.label.toUpperCase():'MODEL · HEADING UNRESOLVED';
   $('location').textContent=MissionPlan.caption(sim,p.met);
   details['Map model']=sim.label;
  }
  if(marker)details['Super Heavy']=marker.offshore?'Offshore divert · illustrative':'Illustrative position';
  $('technical').innerHTML=rows(details);
  if(!record){
   $('attribution').textContent='Community webcast · unverified estimate';
   $('sourceState').textContent='Live GPS unavailable. Showing shared webcast data.';
   $('feedNote').textContent='Viewer reading from '+age+' s ago. Connect your own webcast to follow it instead.';
   if(predicted){
    $('attribution').textContent='Orbit prediction · no live readings';
    $('sourceState').textContent=p.coastOnly?'Shared webcast interrupted. Predicting from the last position and velocity.':
     'Shared webcast interrupted. Predicting from the last orbit fit.';
    $('feedNote').textContent='Last reading at '+met(p.reading)+' · '+elapsed+' since update. Speed and altitude are predicted.';
   }
   $('timelineName').textContent=predicted?'ORBIT PREDICTION':'COMMUNITY WEBCAST';$('timeCode').textContent=met(p.met);
  }
  const boosterRoute=boosterPair?StagePair.forecast(boosterPair.point,p.met):null;
  if(typeof StagePair!=='undefined')StagePair.switcher(!!boosterPair);
  else $('stageSwitch').hidden=true;
  if(boosterPair){
   StagePair.gauges(null,null);
   if(StagePair.focus==='B')return showBooster(boosterPair,boosterRoute,p,visual,sim?.trail||trail,focus,record);
  }
  const selector=$('vehicle'),key=record?'replay-'+record.flight:'community';
  if(selector.dataset.list!==key){
   selector.replaceChildren(new Option(flightName(p.flight)+(record?' · webcast replay':' · community estimate'),vehicle));
   selector.dataset.list=key;
  }
  $('past').title=reconstructed?'Estimated orbital trail · '+Cutoff.duration(p.met-trail[0].met):record?'Show recorded webcast positions':fitted?'Reconstructed trail from the shared orbit fit':'Received positions in this tab';
  $('past').disabled=trail.length<2;
  const route=located&&p.velocity?Cutoff.estimate(p,p.met,p.velocity,'Community webcast'):null;
  if(route?.impact) $('technical').innerHTML+=rows({'Impact without thrust':Cutoff.duration(route.impact.dt)+' · '+met(Math.round(p.met+route.impact.dt))});
  coastControl(route||boosterRoute);
  const reset=modelChoice!=='community';
  if(reset||tab==='flight')Model.choose(scope);
  modelChoice='community';Model.split(null);
  const descending=p.adaptive?p.phase==='entry':p.met>=77727;
  Model.reference(v,scope,true,descending?p.alt:null,p.adaptive?descending:p.met>=77737);
  const along=located&&finite(split)&&(p.met<=split+12||p.autoReference==='ascent')&&!finite(p.axis)&&finite(v?.path);
  const title=stack?'Starship stack':flightName(p.flight);
  // Preserve an independent vehicle inspection or detail preset.
  if(reset||tab==='flight'||!$('detail').value||$('detail').value==='0'&&['Ship 43','Starship','Starship stack'].includes($('scopeLabel').textContent)){
   Model.align(along?90-v.path:p.axis??null,scope,space,p.face??null);
   $('scopeLabel').textContent=title;
  }
  const label=along?'Direction of motion · estimated':space?.levelFit?'Webcast · level fit':space?.level?'Compass · level assumed':
   space?.landing?'Webcast · landing axis':finite(p.axis)?'Shared webcast · estimated attitude':'Illustrative attitude';
  $('poseInfo').textContent=(p.heldPose?'Held · ':'')+label;
  $('poseInfo').classList.toggle('held',!!p.heldPose);
  if(!record)flag(predicted?'Predicted · '+elapsed:'Community estimate');
  const camera=visual&&!(p.adaptive&&p.met<=0)?followCamera(p.met,visual,stack?null:split??0,
   along?v.path:null,along?'Illustrative attitude':''):null;
  if(camera){
   camera.title=stack?title:p.name;camera.webcastPose=!!space;camera.noAttitude=!space&&!along;
   if(record&&p.caught)camera.caught=true;
   if(finite(p.arms)){camera.armAngle=p.arms;camera.armSource='Webcast'}
  }
  Globe.update(visual,sim?.point?sim.trail:trail,[],marker?[{...marker,secondary:true}]:[],focus,[],camera,route,sim?.envelope,boosterRoute);
  if(sim?.point||sim?.envelope)$('feedNote').textContent='Gauges only. The map shows an illustration based on this flight’s plan and past flight data.';
  if(!record){chart(p.adaptive?gauges:history,null);clock()}
  return !!(sim?.point||sim?.envelope);
 }
 connected(false);
 return {sharedPose,connected,mission,observe,pause,checkingClock,resetEligibility,contribute,latest,poll,tick,display,frame};
})();
