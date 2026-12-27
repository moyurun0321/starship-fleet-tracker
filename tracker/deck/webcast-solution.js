// The session curve and the sequential state estimator have different jobs.
// Keep the original measurement book immutable here. Rebuild in mission
// order from direct v2 observations only after a seek or IndexedDB restore.
const WebcastSolution=(()=>{
 const sessions=new WeakMap();
 const eligible=(p)=>p?.fix?.reader===2&&!p.launch&&p.alt>=120000&&p.alt<=450000&&p.speed>=6500&&p.speed<=8300;
 function assimilate(s,t,r){
  const f=s.filter;
  if(t<=s.attempt||!eligible(r))return;
  // Adjacent video frames are strongly correlated. Keep every raw observation
  // for the arc fit, but use a spaced subset for the independent filter.
  if(f.lastTime!=null&&t-f.lastTime<(f.ready?15:30)&&
     (f.ready||s.start==null||t-s.start<150)&&!(r.fix.large&&!s.large))return;
  const before=f.generation;
  const point=f.push({t,lat:r.fix.lat,lon:r.fix.lon,alt:r.alt,speed:r.speed,large:!!r.fix.large});
  s.attempt=t;
  if(before!==f.generation){s.start=null;s.used=0}
  if(f.lastTime===t){
   s.start??=t;s.used++;s.large=r.fix.large;
   s.rejected=false;
  }else s.rejected=true;
  return point;
 }
 function current(data,t,phase,alt,speed){
  let s=sessions.get(data);
  const revision=data.revision||0;
  const previous=s?.revision??0;
  const inArc=r=>!phase.inferred||r?.segment===phase.arc[0];
  const row=inArc(data.get(t))?data.get(t):null;
  const change=previous!==revision;
  // An append at the current second is cheap. A backfill or a replacement
  // of an already assimilated observation invalidates the posterior.
  if(!s||s.begin!==phase.arc[0]||t<s.t||change&&(
      revision!==previous+1||!row||t===s.t&&s.attempt===t||data.lastWrite!==t)){
   s={filter:WebcastFilter.create(),begin:phase.arc[0],attempt:-Infinity,used:0};
   sessions.set(data,s);
   const history=[];
   for(const [time,r] of data)if(time>=s.begin&&time<t&&inArc(r)&&eligible(r))history.push(time);
   history.sort((a,b)=>a-b);
   // Limit synchronous catch-up on long, dense recordings. The independent
   // orbit curve still uses the whole session.
   const stride=Math.max(1,Math.ceil(history.length/360));
   for(let i=0;i<history.length;i+=stride)assimilate(s,history[i],data.get(history[i]));
   if(history.length)assimilate(s,history.at(-1),data.get(history.at(-1)));
  }
  s.t=t;s.revision=revision;
  let point=assimilate(s,t,row);
  if(!s.filter.ready||s.rejected)return null;
  point??=s.filter.project(t,alt,speed);
  if(!point||Math.abs(point.alt-alt)>3000||Math.abs(point.speed-speed)>20)return null;
  return {point,count:s.used,last:s.filter.lastTime};
 }
 function select(result,q,data,phase,match,base){
  const t=q.seconds,f=q.fused?.S;
  if(!Number.isInteger(t)||!phase?.arc||phase.id!=='orbit'||phase.burn||t<phase.arc[0]||t>=phase.arc[1]||
     q.archive||q.skipped||q.diversion||q.clock?.paused||q.arms||q.caught||q.dual||q.right||
     q.fields?.some(v=>v?.quality<.78)||f?.hs!=='Webcast'||f.ss!=='Webcast'||
     !(f.h>=120&&f.h<=450&&f.s>=23400&&f.s<=29880)||base?.orbitalSource?.includes('Ship 43'))return result;
  const direct=!!(match&&data.get(t)?.fix&&result?.age===0);
  if(!direct&&(q.jumped||match))return result;
  const solution=current(data,t,phase,f.h*1000,f.s/3.6);
  if(!solution)return result;
  const {point,count,last}=solution,velocity=point.velocity;
  // Never substitute a conflicting state for an independent robust curve.
  // The stricter check keeps a shared curve usable on older receivers too.
  if(result?.phaseFit&&Orbit.separationKm(result,point)>100)return result;
  if(result?.orbitCurve){
   const model=Orbit.arcProjector(result.orbitCurve,t);
   const start=model?.place(t),v=start&&Orbit.curveMotion(model,t);
   if(!v||Math.abs(start.alt-point.alt)>6400||Math.abs(v.speed-point.speed)>89||
      Math.abs(v.vz-velocity.vz)>39||Orbit.courseAgreement(start,v.bearing,point,velocity.bearing)<=.999||
      Orbit.groundAngle(start,point)>=.099)return result;
  }
  const age=direct?0:Math.min(result?.age??Infinity,t-last);
  q.awaitingPlane=false;
  return {...result,...point,phaseFit:true,modelCourse:false,filtered:true,filterCount:count,
    filterAge:t-last,age,projected:!direct,large:!!(direct&&data.get(t)?.fix.large)};
 }
 return {select};
})();
