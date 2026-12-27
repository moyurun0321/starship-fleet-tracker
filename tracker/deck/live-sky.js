// Keep GPS history and broadcast-only estimates separate. A webcast can
// supply a current state without being recorded as a telemetry fix.
const LiveSky=(()=>{
 const ship=id=>/^s(?:hip)?[ _-]?43$/i.test(id);
 const booster=id=>/^(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?23$/i.test(id);
 const launchKey='starship-f16-liftoff-v2';
 let liftoff=null,cache=null,videoCache=null;
 try{liftoff=Number(localStorage.getItem(launchKey))||null}catch{}
 const airborne=()=>Number.isFinite(liftoff)&&liftoff>=forecastOpen-3900&&liftoff<=forecastClose+300&&liftoff<Date.now()/1000;
 function valid(p){
  return p&&!p.held&&!p.stale&&[p.lat,p.lon,p.alt,p.gps].every(finite)&&
   Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180&&p.alt>=0&&p.alt<2e6;
 }
 function record(items){
  if(airborne())return;
  const fix=items.find(p=>(ship(p.id)||booster(p.id))&&valid(p)&&ageFix(p)>=-2&&ageFix(p)<=120&&
    p.met>0&&p.met<90000&&(p.alt>130||p.spd>5));
  if(fix){
   const zero=when(fix)/1000-fix.met;
   if(zero<forecastOpen-3900||zero>forecastClose+300)return;
   liftoff=zero;
   try{localStorage.setItem(launchKey,String(zero))}catch{}
   if(typeof Orbital!=='undefined')updatePlan();
  }
 }
 function started(){
  // A delayed telemetry stream must never extend an archive replay past T0.
  return airborne()||!forecastHold&&Date.now()/1000>=forecastBase;
 }
 function current(){
  if(report)return null;
  return feed.filter(v=>(ship(v.id)||v.adaptive&&/^s(?:hip)?[ _-]?\d+$/i.test(v.id))&&!(v.met<0)&&valid(v)&&ageFix(v)>=-2&&ageFix(v)<=bridgeSeconds)
   .sort((a,b)=>b.gps-a.gps)[0]||null;
 }
 function published(v){
  // Discard stale epochs, broken cadence, impossible jumps and below-ground
  // samples. A coast supplied by the API may end early during ascent.
  const route=[{lat:v.lat,lon:v.lon,alt:v.alt,t:0}];
  if(!Array.isArray(v.trajectory))return [];
  let last=-Infinity;
  for(const raw of v.trajectory.slice(0,1500)){
   const gps=num(raw?.time??raw?.gps_time??raw?.gps);
   const q={lat:num(raw?.latitude??raw?.lat),lon:num(raw?.longitude??raw?.lon),alt:num(raw?.altitude??raw?.alt),gps,t:gps-v.gps};
   if(!valid(q)||gps<=last||q.t>6*3600)break;
   if(last===-Infinity&&Math.abs(q.t)>65)return [];
   last=gps;
   const p=route.at(-1),dt=q.t-p.t;
   if(dt<=0)continue;
   if(dt>90)break;
   const a=toECEF(p),b=toECEF(q);
   const speed=Math.hypot(...a.map((x,i)=>b[i]-x))/dt;
   if(speed>12000||speed<1&&v.spd>100)break;
   route.push(q);
  }
  return route.length>=2?route:[];
 }
 function shortRange(v,h){
  const p=h.at(-1);
  if(!p||v.gps-p.gps>45)return [];
  const dt=v.gps-p.gps;
  const m=direction(p,v);
  if(!m||m.speed<1)return [];
  const out=[];
  const powered=poweredMotion(v);
  if(powered){
   out.push({...v,t:0});
   for(let t=2;t<=bridgeSeconds;t+=2){
    const point=liveStep(v,v.met+t);
    if(!point)break;
    out.push({lat:point.lat,lon:point.lon,alt:point.alt,t});
   }
   return out;
  }
  // Only extrapolate over a small interval. Never project a linear ascent
  // for a whole pass or label the truncated endpoint as a set time.
  for(let t=0;t<=bridgeSeconds;t+=2){
   const lat=v.lat+(v.lat-p.lat)*t/dt,lon=wrap(v.lon+wrap(v.lon-p.lon)*t/dt),alt=v.alt+m.vz*t;
   if(alt<0||Math.abs(lat)>90)break;
   out.push({lat,lon,alt,t});
  }
  return out;
 }
 // Sky passes have their own time horizon, independent of the map's
 // orbit count. Chain finite coasts using the propagated local velocity.
 function passForecast(v,velocity,beta,entry){
  const t=v.met,f15=v.flight===15;
  const [insertion,burn,shutdown,entryTime]=f15?[1590,77757,77767,79846]:[1576,77727,77737,79801];
  if(!finite(t)||t<insertion||t>=entryTime||t>=burn&&t<shutdown||
     v.alt<80000||v.diverted)return null;
  const planned=t<burn,stop=planned?(burn+shutdown)/2:entryTime;
  const route=[];
  let elapsed=0,state=v,motion=velocity;
  const learned=planned&&v.orbitCurve&&$('dragBeta').value==='auto'&&Orbit.arcForecast(v,t,stop-t);
  if(learned){
   for(const p of learned.points)route.push({...p,t:p.dt});
   state=learned.points.at(-1);motion=learned.endVelocity;elapsed=stop-t;
  }
  while(elapsed<stop-t){
   const arc=Orbit.coast(state,motion,stop-t-elapsed,beta,4,entry);
   if(!arc)return null;
   for(const p of arc.points)if(!route.length||p.dt>0)route.push({...p,t:elapsed+p.dt});
   state=arc.points.at(-1);
   if(arc.impact||!arc.endVelocity||state.dt<=0)return {route,throughEntry:false};
   elapsed+=state.dt;
   motion=arc.endVelocity;
  }
  if(!planned)return {route,throughEntry:true};
  // Illustrative end of flight. Approximate the scheduled burn as a
  // single change in horizontal speed at its midpoint. Match the planned
  // entry time to the ~85 km altitude seen at that event on Flight 15.
  // Never apply this assumption to the vehicle marker or impact forecast.
  const duration=entryTime-stop;
  const tail=drop=>Orbit.coast(state,{...motion,horizontal:motion.horizontal-drop},duration,beta,1);
  let lo=0,hi=180,arc=tail(0);
  if(!arc||arc.points.at(-1).alt<85000)return {route,throughEntry:false};
  const lower=tail(hi);
  if(!lower||lower.points.at(-1).alt>85000)return {route,throughEntry:false};
  for(let i=0;i<10;i++){
   const mid=(lo+hi)/2;
   const trial=tail(mid);
   if(!trial)return {route,throughEntry:false};
   if(trial.points.at(-1).alt>=85000){lo=mid;arc=trial}else hi=mid;
  }
  for(const p of arc.points)if(p.dt>0)route.push({...p,t:elapsed+p.dt});
  return {route,throughEntry:true,planned:true,arcFit:!!learned};
 }
 function webcast(v){
  const velocity=v.velocity,t=v.met,count=Cutoff.span(),beta=Cutoff.drag(t);
  const key=[v.skyKind,v.utc,t,v.lat,v.lon,v.alt,velocity?.bearing,velocity?.horizontal,
   velocity?.vz,count,beta,$('dragBeta').value,v.flight,v.diverted,v.orbitCurve,v.models].join('/');
  if(videoCache?.key===key)return videoCache;
  const kind=v.skyKind;
  let route=[];
  // A position alone supports direction and elevation. Only propagate a
  // resolved velocity. Project the current state, never an S42 future path.
  if(velocity&&!v.pad&&t>0&&!(t>600&&v.alt<=100)){
   const f15=v.flight===15,independent=v.orbitOnly||v.adaptive;
   const plan=independent&&!v.webcastOnly&&typeof MissionPlan!=='undefined'?MissionPlan.modeAt(v.flight,t):null;
   const next=independent?plan?.next:(f15?[140,1570,77757,81130]:[140,1556,77727,81111]).find(x=>x>t);
   const powered=independent?(plan?.powered||['launch','powered'].includes(v.phase)):(Cutoff.burning(t,f15)||t>=(f15?81130:81111));
   const limit=Math.min(next?next-t:Infinity,powered?bridgeSeconds:Infinity);
   const entry=powered||independent?null:Cutoff.entryFor(v,t,null,f15);
   const long=!powered&&!independent&&passForecast(v,velocity,beta,entry);
   if(long)return videoCache={key,kind:long.arcFit?kind+' · full orbit fit':kind,...long};
   const learned=independent&&!powered&&v.orbitCurve&&$('dragBeta').value==='auto'&&Orbit.arcForecast(v,t,Math.min(5400*count,limit));
   const coast=learned||Orbit.coast(v,velocity,finite(limit)?limit:null,beta,count,entry);
   if(coast)route=coast.points.map(p=>({...p,t:p.dt}));
  }
  return videoCache={key,kind,route};
 }
 function predict(v){
  if(v.skyKind)return webcast(v);
  const count=Cutoff.span(),beta=Cutoff.drag(v.met);
  const h=(historyFeed[v.id]||[]).filter(p=>valid(p)&&p.gps<v.gps&&v.gps-p.gps<=300&&
    (!finite(v.met)||!finite(p.met)||Math.abs(v.met-p.met-(v.gps-p.gps))<3));
  const key=[v.id,v.gps,v.lat,v.lon,v.alt,h.length,count,v.met,beta,$('dragBeta').value].join('/');
  if(cache?.key===key&&cache.v===v)return cache;
  let route=[],kind='';
  // Exclude planned powered flight from long ballistic extrapolation.
  const plan=v.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.modeAt(v.flight,v.met):null;
  const powered=plan?plan.powered:finite(v.met)&&Cutoff.burning(v.met);
  const entry=powered?null:Cutoff.entryFor(v,v.met,[...h,v]);
  let fit=null;
  if(!powered&&!entry?.v&&v.alt>=80000&&h.length>=3)fit=Cutoff.solution(v,v.met,h,false,false,0,true);
  // Preserve a published low-altitude route when one is available.
  const supplied=v.alt<80000?published(v):[];
  const vector=supplied.length?null:entry?.v||fit?.v;
  const long=!v.adaptive&&vector&&passForecast(v,{inertial:vector},beta,entry);
  if(long)return cache={key,v,kind:entry?'GPS entry estimate':'GPS orbital fit',...long};
  const coast=vector&&Orbit.coast(v,{inertial:vector},null,beta,count,entry);
  if(coast){
   route=coast.points.map(p=>({...p,t:p.dt}));
   kind=coast.lift?'GPS entry estimate':coast.impact?'GPS coast':'GPS orbital fit';
  }else{
   route=v.alt<80000?supplied:published(v);
   kind='Feed projection';
   if(!route.length){route=shortRange(v,h);kind='Short GPS trend'}
  }
  if(finite(v.met)){
   // A feed projection during a burn may assume cutoff. Limit its use
   // for sightings until the ship coasts again.
   if(powered)route=route.filter(p=>p.t<=90);
   const next=plan?plan.next:[140,1556,77727,81111].find(t=>t>v.met);
   if(next)route=route.filter(p=>p.t<=next-v.met);
  }
  return cache={key,v,route,kind};
 }
 return {ship,booster,record,started,current,predict,published,get airborne(){return airborne()},get liftoff(){return airborne()?liftoff:null}};
})();
