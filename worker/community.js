// Flight 16 reported liftoff, distinct from the scheduled window opening.
// https://en.wikipedia.org/wiki/List_of_spaceflight_launches_in_October%E2%80%93December_2026
const communityEpoch=Date.parse('2026-12-21T21:13:56Z')/1000;
const sharedFields=['t','alt','speed','lat','lon','bearing','vz','age','inclination'];
// Optional numerical fit and attitude fields keep older senders compatible.
// Accept no free text, extra objects, URLs or client identifiers.
const dialFields={shipLit:[0,63],shipKnown:[1,63],shipRing:[0,100],
 boosterLit:[0,2**33-1],boosterKnown:[1,2**33-1],boosterRing:[0,100],caught:[1,1]};
const optionalFields={...dialFields,lane:[1,512],changeKm:[0,80],arcStatus:[1,4],fixes:[1,81129],span:[0,81129],period:[5100,5700],map:[1,3],
 axis:[-180,180],face:[-180,180],poseMode:[1,3],heldPose:[1,1],nose:[0,360],pitch:[-90,90],ambiguous:[0,1],arms:[0,180]};
// Only legacy packets omit the phase and use the Flight 16 timeline.
const isOrbitalPacket=p=>p.phase===undefined?p.t<77727:p.phase==='orbit';
const arcStart=p=>p.phase===undefined?1576:0;
const arcEnd=p=>p.phase===undefined?77727:86400;
function validMotion(p){
 const orbit=isOrbitalPacket(p||{}),numbered=p?.phase!==undefined;
 if(numbered&&!orbit&&(p.map===3||p.period!==undefined||p.orbitCurve!==undefined||p.arcStatus!==undefined))return false;
 if(!p||!sharedFields.every(k=>Object.hasOwn(p,k)))return false;
 for(const k of Object.keys(p)){
  if(sharedFields.includes(k)||numbered&&k==='phase')continue;
  if(k==='heldGlobe'){
   const a=p.heldGlobe;
   if(!orbit||p.lat!==null||!Array.isArray(a)||a.length!==2||!a.every(Number.isFinite)||
      Math.abs(a[0])>90||Math.abs(a[1])>180)return false;
   continue;
  }
  if(k==='orbitCurve'){
   const a=p.orbitCurve;
   // The shared decoder checks the basis, coefficients, period and
   // signed nodal drift for both legacy and inclined orbit curves.
   if(!Orbit.arcProjector(a,p.t)||
      p.map!==3||!(p.span>=10800&&p.period>=5100&&orbit&&p.fixes>=100)||
      a[1]<p.span||a[0]-a[1]/2<arcStart(p)||a[2]<p.t-600)return false;
   continue;
  }
  if(k==='checks'){
   if(!p.orbitCurve||!Array.isArray(p.checks)||p.checks.length!==6||
      !p.checks.every((v,i)=>Number.isFinite(v)&&v>=0&&
       (i%2?v<=20016:Number.isInteger(v)&&v<=120)))return false;
   continue;
  }
  if(!Object.hasOwn(optionalFields,k))return false;
  const [lo,max]=optionalFields[k],v=p[k];
  const hi=numbered&&(k==='fixes'||k==='span')?86400:max;
  if(Object.hasOwn(dialFields,k)&&!Number.isSafeInteger(v))return false;
  if(!Number.isFinite(v)||v<lo||v>hi||
    (['lane','arcStatus','fixes','map','span','ambiguous','poseMode'].includes(k)&&!Number.isInteger(v)))return false;
 }
 for(const kind of ['ship','booster']){
  const lit=p[kind+'Lit'],known=p[kind+'Known'];
  if((lit===undefined)!==(known===undefined)||known===undefined&&p[kind+'Ring']!==undefined)return false;
  if(known!==undefined&&(BigInt(lit)&~BigInt(known))!==0n)return false;
 }
 if(p.caught&&p.arms===undefined)return false;
 if(p.changeKm!==undefined&&!p.orbitCurve)return false;
 if(p.arcStatus!==undefined&&(p.orbitCurve||p.map!==3||p.period===undefined||!orbit))return false;
 if((p.face!==undefined||p.heldPose!==undefined)&&p.axis===undefined||
    p.poseMode!==undefined&&(p.nose===undefined||p.poseMode<3&&p.pitch!==0))return false;
 if((p.nose===undefined)!==(p.pitch===undefined)||p.nose!==undefined&&p.axis===undefined||
    p.ambiguous!==undefined&&p.nose===undefined||p.map!==undefined&&p.lat===null||
    p.period!==undefined&&(!(p.span>=5400)||p.bearing===null||p.t<arcStart(p)+5400)||
    p.fixes>p.t+1||p.span>p.t)return false;
 const {t,alt,speed,lat,lon,bearing,vz,age,inclination}=p;
 if(![alt,speed].every(Number.isFinite)||alt<0||alt>450000||speed<0||speed>8300)return false;

 if(orbit&&(alt<120000||speed<6500))return false;
 if(lat===null)return [lon,bearing,vz,age,inclination].every(x=>x===null);
 if(![lat,lon,age].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lon)>180||
    age<0||age>(orbit?300:15))return false;
 if(bearing===null)return vz===null&&inclination===null;
 if(![bearing,vz].every(Number.isFinite)||bearing<0||bearing>=360||Math.abs(vz)>speed)return false;
 if(!orbit)return inclination===null;
 if(!Number.isFinite(inclination)||inclination<0||inclination>180||Math.abs(vz)>160)return false;
 // Check that the reported local course is compatible with its inertial plane.
 const rad=Math.PI/180,c=Math.cos(lat*rad),h=Math.sqrt(speed*speed-vz*vz);
 const east=h*Math.sin(bearing*rad)+(6378137+alt)*c*7.292115e-5,north=h*Math.cos(bearing*rad);
 const tilt=Math.atan2(Math.hypot(north,east*Math.sin(lat*rad)),c*east)/rad;
 return Math.abs(tilt-inclination)<1.5;
}
function compatible(a,b){
 const dt=a.t-b.t,wall=a.received-b.received;
 if(dt<3||dt>23||wall<2||Math.abs(wall-dt)>3)return false;
 const orbit=isOrbitalPacket(a);
 if(a.phase!==b.phase)return false;
 if(Math.abs(a.speed-b.speed)>(orbit?8+2*dt:100+100*dt)||
   Math.abs(a.alt-b.alt)>(orbit?1500+dt*200:1500+dt*8500))return false;
 if(a.lat===null)return true;
 if(b.lat===null)return false;
 const d=Orbit.groundAngle(a,b);
 if(d>1+dt*.085)return false;
 if(orbit&&a.bearing!=null){
  if(b.bearing==null||Math.abs(a.inclination-b.inclination)>1.5)return false;
  const expected=a.speed*dt/(6371000+a.alt)*180/Math.PI,az=a.bearing*Math.PI/180;
  // Project the older sample onto the tangent plane at the newer one.
  // Subtracting longitudes directly loses the direction across a pole.
  const r=Math.PI/180,x=a.lat*r,y=b.lat*r,l=(a.lon-b.lon)*r;
  const east=Math.cos(y)*Math.sin(l)/r;
  const north=(Math.sin(x)*Math.cos(y)*Math.cos(l)-Math.cos(x)*Math.sin(y))/r;
  if(Math.hypot(north-expected*Math.cos(az),east-expected*Math.sin(az))>.42)return false;
 }
 return true;
}
// Compare forecasts at matching mission times. Checks are residuals
// against later globe observations, not independent GPS uncertainties.
function candidate(p,t){
 if(!p.orbitCurve||t-p.t>15||t-p.orbitCurve[2]>600)return null;
 const model=Orbit.arcProjector(p.orbitCurve,t);
 if(!model)return null;
 const initial=model.place(p.t),motion=Orbit.curveMotion(model,p.t);
 if(!initial||!motion||Orbit.separationKm(initial,p)>12||Math.abs(initial.alt-p.alt)>6500||
    Math.abs(motion.speed-p.speed)>=90||Math.abs(motion.vz-p.vz)>=40||
    Orbit.courseAgreement(initial,motion.bearing,p,p.bearing)<=.999||
    Math.abs(model.period-p.period)>45)return null;
 const points=[0,600,5400,21600].map(dt=>model.place(Math.min(arcEnd(p)-1,t+dt)));
 if(points.some(x=>!x))return null;
 const errors=[0,2,4].filter(i=>p.checks?.[i]>=5).map(i=>p.checks[i+1]);
 const residual=errors.length?errors.reduce((x,y)=>x+y,0)/errors.length:25;
 // Bounded relative influence. One sender cannot claim zero uncertainty
 // and drown out all the rest. Shared image bias is never independent.
 const weight=Math.max(.2,1/(1+((p.changeKm??12)/20)**2+(residual/50)**2+(t-p.t)/15+p.age/300));
 return {p,points,weight};
}
function agree(a,b){
 return Math.abs(a.p.inclination-b.p.inclination)<.6&&
  a.points.every((x,i)=>Orbit.separationKm(x,b.points[i])<[40,50,90,220][i]);
}
function consensus(latest,sample){
 if(!sample||!isOrbitalPacket(sample)||!sample.period)return sample;
 const t=sample.t,distinct=new Map();
 for(const p of latest){
  const c=candidate(p,t);
  if(!c)continue;
  const key=p.orbitCurve.join(',');
  if(!distinct.has(key)||c.weight>distinct.get(key).weight)distinct.set(key,c);
 }
 const pool=[...distinct.values()].sort((a,b)=>b.weight-a.weight||b.p.t-a.p.t).slice(0,24);
 if(!pool.length){
  if(!sample.orbitCurve)return sample;
  const {orbitCurve,checks,changeKm,...rest}=sample;
  return {...rest,arcStatus:4};
 }
 // Prefer larger mutually consistent groups. For two incompatible
 // solutions the better supported one wins, never the point in between.
 let chosen=[],best=-1;
 for(const seed of pool){
  const group=[seed];
  for(const c of pool)if(c!==seed&&group.length<8&&group.every(x=>agree(c,x)))group.push(c);
  const score=group.length+group.reduce((s,c)=>s+c.weight,0)/10;
  if(score>best){chosen=group;best=score}
 }
 const excluded=pool.filter(c=>!chosen.includes(c)&&!chosen.every(x=>agree(x,c))).length;
 const primary=chosen.sort((a,b)=>b.p.t-a.p.t||b.weight-a.weight)[0].p;
 const reply={...primary};
 if(excluded)reply.excluded=excluded;
 if(chosen.length===1)return reply;
 const total=chosen.reduce((s,c)=>s+c.weight,0);
 const models=chosen.map(c=>[c.weight/total,c.p.orbitCurve]);
 // Anchor the result to the newest accepted donor, even when a
 // rejected contributor is farther ahead on the webcast clock.
 const epoch=primary.t;
 const model=Orbit.combinedModel(models,epoch);
 const here=model?.place(epoch),motion=model&&Orbit.curveMotion(model,epoch);
 if(!here||!motion)return reply;
 // Keep a real simultaneous gauge/attitude packet. Never time-shift the
 // HUD or fabricate gauges from model derivatives.
 const gauge=primary;
 if(Math.abs(here.alt-gauge.alt)>6500||Math.abs(motion.speed-gauge.speed)>90)return reply;
 const spreadKm=Math.max(...chosen.map(c=>Orbit.separationKm(here,Orbit.arcProjector(c.p.orbitCurve,epoch).place(epoch))));
 const mean=k=>chosen.reduce((s,c)=>s+c.weight*c.p[k],0)/total;
 const result={...gauge,lat:here.lat,lon:here.lon,bearing:motion.bearing,vz:motion.vz,
  inclination:mean('inclination'),period:mean('period'),models,spreadKm:+spreadKm.toFixed(2)};
 // A donor's validation history is not the ensemble's validation history.
 delete result.checks;delete result.changeKm;
 if(excluded)result.excluded=excluded;
 return result;
}
// Use partial observations without treating them as independent long arcs.
// One clock-checked stream supplies at most one vote at the chosen epoch.
function relayVelocity(p){
 return {speed:p.speed,bearing:p.bearing,vz:p.vz,horizontal:Math.sqrt(p.speed**2-p.vz**2)};
}
function aidLevel(p){
 if(!isOrbitalPacket(p)||p.map!==3||p.bearing===null||p.arcStatus>=2||
    !(p.span>=300&&p.span<=p.t-arcStart(p)&&p.fixes>=12&&p.age<=300))return 0;
 return p.span>=1200?2:1;
}
function shortCoast(p,seconds){
 const route=Orbit.coast(p,relayVelocity(p),seconds,3000,1);
 const end=route?.points.at(-1),v=route?.endVelocity;
 if(!end||end.dt!==seconds||!v||end.alt<120000||end.alt>450000)return null;
 return {...p,...end,t:p.t+seconds,speed:v.speed,vz:v.vz,bearing:v.bearing,age:p.age+seconds};
}
function support(base,streams){
 if(!base||!isOrbitalPacket(base))return base;
 const t=base.t,hasCurve=!!base.orbitCurve;
 const peers=[],gauges=[],seen=new Set();
 for(const {top,valid} of streams){
  if(top===base||top.orbitCurve||!isOrbitalPacket(top)||top.arcStatus>=2)continue;
  // Prefer matching HUD seconds. Only propagate forward for small offsets,
  // never move a gauge or pose to another timestamp.
  const p=valid.find(q=>q.t<=t&&t-q.t<=15);
  if(!p||p.orbitCurve||p.arcStatus>=2)continue;
  if(p.t===t&&Math.abs(p.alt-base.alt)<=1000&&Math.abs(p.speed-base.speed)<2)
   gauges.push(p);
  const level=aidLevel(p);
  if(!level||!aidLevel(base)&&!hasCurve||t-p.t+p.age>300)continue;
  const key=[p.t,p.lat,p.lon,p.bearing].join('/');
  if(seen.has(key))continue;
  seen.add(key);
  const q=t===p.t?p:shortCoast(p,t-p.t);
  if(!q||Math.abs(q.speed-base.speed)>5||Math.abs(q.alt-base.alt)>2000||
     Math.abs(q.inclination-base.inclination)>.5||
     Orbit.courseAgreement(q,q.bearing,base,base.bearing)<Math.cos(.75*Math.PI/180)||
     Math.abs(q.vz-base.vz)>35)continue;
  const km=Orbit.separationKm(q,base);
  if(!(km<35))continue;
  peers.push({q,level,km});
 }
 // Agreement from a gauge-only session is a check on a measured pair,
 // not permission to average or fabricate a new HUD number.
 const result=gauges.length?{...base,gaugeChecks:gauges.length}:base;
 if(!peers.length)return result;
 let reference;
 const dt=Math.min(600,arcEnd(base)-1-t);
 const accepted=[];
 for(const {q,level,km} of peers.sort((a,b)=>b.level-a.level||a.km-b.km).slice(0,8)){
  const physics=level===2&&dt>=60;
  if(physics){
   reference??=shortCoast(base,dt);
   const future=shortCoast(q,dt);
   if(!reference||!future||Orbit.separationKm(reference,future)>50)continue;
  }
  // Shorter baselines and extrapolated fixes have less leverage. The
  // common webcast is a source of correlated errors, so bound the sum.
  const weight=(physics?Math.min(.4,q.span/10800):.05)/
    (1+(km/20)**2+q.age/60);
  accepted.push({q,weight,physics});
 }
 if(!accepted.length)return result;
 const total=accepted.reduce((s,a)=>s+a.weight,0);
 const fraction=Math.min(hasCurve ? .2 : .4,total/(1+total));
 const course=Orbit.weightedCourse([[1-fraction,base],...accepted.map(({q,weight})=>[fraction*weight/total,q])]);
 const change=fraction*accepted.reduce((s,{q,weight})=>s+weight*(q.inclination-base.inclination),0)/total;
 const merged={...result,...course,inclination:base.inclination+change,
  positionAids:accepted.length,coastAids:accepted.filter(a=>a.physics).length};
 if(hasCurve){
  // Keep an unmodified state for forecasts beyond the short comparison.
  merged.longState=[base.lat,base.lon,base.bearing];
  const start=Orbit.combinedModel(base.models||[[1,base.orbitCurve]],t)?.place(t);
  if(!start||Orbit.groundAngle(merged,start)>=.095)return result;
 }
 return merged;
}
// Independent of the 32-slot telemetry ring. Only save paired observations,
// never a GET, a rendered frame, or a position generated by gap filling.
function usableCurve(p){
 return !!(candidate(p,p.t)&&Orbit.arcForecast({...p,flight:16,velocity:relayVelocity(p)},p.t,15));
}
function coastState(p){
 return p.t<77727&&p.map===3&&p.bearing!==null&&p.span>=1200&&p.fixes>=12&&
  p.age<=300&&p.arcStatus!==2&&p.arcStatus!==4;
}
async function checkpoint(db,lane,p,now){
 const revoke=p.arcStatus===4||p.t>=77727;
 if(!revoke&&!p.orbitCurve&&!coastState(p))return [];
 const start=lane===0?0:128+(lane-1)*32;
 const {results}=await db.prepare(`SELECT received,payload FROM webcast_samples
  WHERE slot>=? AND slot<? AND met BETWEEN ? AND ?`)
  .bind(start,start+(lane?32:128),p.t-23,p.t-3).all();
 const sample={...p,received:now};
 if(!results.some(r=>compatible(sample,{...JSON.parse(r.payload),received:r.received})))return [];
 const write=(kind,payload)=>db.prepare(`INSERT INTO webcast_orbits(lane,kind,met,received,payload)
  VALUES(?,?,?,?,?) ON CONFLICT(lane,kind) DO UPDATE SET
  met=excluded.met,received=excluded.received,payload=excluded.payload
  WHERE excluded.met>webcast_orbits.met`).bind(lane,kind,p.t,now,payload);
 if(revoke)return [write(1,null),write(0,null)];
 const {t,lat,lon,alt,speed,vz,bearing,inclination,fixes,span,period,map,age,orbitCurve,changeKm,checks}=p;
 const point={t,lat,lon,alt,speed,vz,bearing,inclination,fixes,span,period,map,age};
 if(orbitCurve){
  if(!usableCurve(p))return [];
  return [write(1,JSON.stringify({...point,orbitCurve,changeKm,checks}))];
 }
 // A fitted position without coefficients can support a brief physics
 // forecast, but cannot replace or renew a full orbit.
 return [write(0,JSON.stringify(point))];
}
async function communityFeed(request,env){
 const now=Math.floor(Date.now()/1000);
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(!env?.DB)return reply({error:'Storage unavailable'},503);
 try{
  const query=new URL(request.url).searchParams;
  if(request.method==='POST'){
   if(request.headers.get('origin')!==new URL(request.url).origin)return reply({},403);
   if(request.headers.get('content-type')!=='application/json'||
      !(Number(request.headers.get('content-length'))>0&&Number(request.headers.get('content-length'))<=1280))return reply({},400);
   const p=await request.json().catch(()=>null);
   if(query.has('archive')){
    if(query.get('archive')!=='1'||query.getAll('archive').length!==1||query.has('eligibility'))return reply({},400);
    return await acceptArchivedFlight(env.DB,p,now,reply);
   }
   if(query.has('eligibility'))return reply({},400);
   if(p&&Object.hasOwn(p,'flight'))return await acceptFlight(env.DB,p,now,reply);
   if(p&&Object.hasOwn(p,'phase'))return reply({reason:'phase'},422);
   if(!Number.isInteger(p?.t)||p.t<1576||p.t>=81129)return reply({reason:'phase'},422);
   const lag=now-communityEpoch-p.t;
   if(lag< -3||lag>90)return reply({reason:'clock',lag},422);
   const {raw,session}=p;
   if(session!==undefined&&(!Number.isInteger(session)||session<513||session>4294967295))return reply({},422);
   if(raw!==undefined&&(!Array.isArray(raw)||raw.length!==2||!raw.every(Number.isFinite)||
      Math.abs(raw[0])>90||Math.abs(raw[1])>180||p.age!==0||p.lat===null))return reply({},422);
   delete p.raw;delete p.session;
   if(!validMotion(p))return reply({reason:'motion'},422);
   const positionQuality=p.bearing!==null?(p.age===0?4:3):p.lat!==null?2:1;
   const quality=10*positionQuality+(p.orbitCurve?5:0)+(p.heldPose?1:p.nose!==undefined?3:p.axis!==undefined?2:0);
   // The original 128 slots still serve older clients. Each opt-in
   // randomly selects one of 512 short rings, never exposed on GET.
   const slot=p.lane?128+(p.lane-1)*32+p.t%32:p.t%128;
   const lane=p.lane||0;
   delete p.lane;
   const {heldGlobe,...live}=p;
   const save=env.DB.prepare(`INSERT INTO webcast_samples(slot,received,met,payload,quality) VALUES(?,?,?,?,?)
     ON CONFLICT(slot) DO UPDATE SET received=excluded.received,met=excluded.met,payload=excluded.payload,quality=excluded.quality
     WHERE excluded.met>webcast_samples.met OR
      (excluded.met=webcast_samples.met AND excluded.quality>
       CASE WHEN webcast_samples.quality<=4 THEN webcast_samples.quality*10 ELSE webcast_samples.quality END)`)
     .bind(slot,now,p.t,JSON.stringify(live),quality);
   const extra=await checkpoint(env.DB,lane,p,now);
   await preserveRings(env.DB,now);
   const stream=session??lane;
   const run=await freezeRun(env.DB,p,stream,now);
   const archive=archiveReading(env.DB,p,stream,now,quality,raw);
   await env.DB.batch([save,...extra,archive,...(run?[run]:[])]);
   return reply({accepted:true,lag});
  }
  if(request.method!=='GET')return reply({},405);
  const requested=query.has('flight')?flightNumber(query.get('flight')):null;
  if(requested===0)return reply({},400);
  if(query.has('eligibility')){
   const t=query.get('t');
   if(query.get('eligibility')!=='1'||!requested||query.getAll('flight').length!==1||
      query.getAll('t').length!==1||!(/^-?\d{1,5}$/).test(t)||+t< -3600||+t>=86400)return reply({},400);
   return reply(await contributionGate(env.DB,requested,+t,now));
  }
  if(requested&&requested!==16||!requested&&(now<communityEpoch+1573||now>communityEpoch+81219))
   return await readLiveFlight(env.DB,now,reply,requested);
  if(now<communityEpoch+1573||now>communityEpoch+81219)return reply({now,flight:16,sample:null});
  let activeSessions=0;
  async function select(since,archive){
   const {results}=await env.DB.prepare('SELECT slot,received,payload FROM webcast_samples WHERE received>=? ORDER BY met DESC,quality DESC LIMIT 768').bind(since).all();
   const lanes=new Map(),recent=[],streams=[];
   for(const r of results){
    const lane=r.slot<128?0:1+Math.floor((r.slot-128)/32);
    if(!lanes.has(lane))lanes.set(lane,[]);
    lanes.get(lane).push({...JSON.parse(r.payload),received:r.received});
   }
   const byLane=new Map();
   let coast=null;
   if(archive){
    const {results:stored}=await env.DB.prepare(
     'SELECT lane,kind,met,received,payload FROM webcast_orbits WHERE received>=? ORDER BY met DESC'
    ).bind(since).all();
    for(const r of stored){
     const rows=lanes.get(r.lane)||[];
     if(rows.some(q=>q.t>r.met&&(q.arcStatus===4||q.t>=77727)))continue;
     if(!r.payload){
      if(r.kind===1)lanes.set(r.lane,rows.filter(q=>q.t>r.met));
      continue;
     }
     const p={...JSON.parse(r.payload),received:r.received};
     if(r.kind===1){
      if(!byLane.has(r.lane)&&p.t<77727&&now-communityEpoch-p.orbitCurve[2]<5400&&usableCurve(p))
       byLane.set(r.lane,p);
     }else if(!coast&&coastState(p)&&now-communityEpoch-p.t+p.age<600)coast=p;
    }
    for(const lane of byLane.keys())if(!lanes.has(lane))lanes.set(lane,[]);
   }
   // Stored checkpoints passed the motion-pair test at write time.
   // Check older, pre-deployment packets against their original ring.
   for(const [lane,rows] of lanes){
    const valid=byLane.has(lane)?[]:rows.filter(p=>(archive||now-p.received<18&&now-communityEpoch-p.t<90)&&
     rows.some(other=>compatible(p,other)));
    const top=archive?byLane.get(lane)||valid.find(p=>p.orbitCurve&&usableCurve(p)):
     valid.find(p=>p.bearing!==null)||valid.find(p=>p.lat!==null)||valid[0];
    if(!top)continue;
    if(archive){
     if(!top.orbitCurve||top.t>=77727||now-communityEpoch-top.orbitCurve[2]>=5400||
        rows.some(q=>q.t>top.t&&(q.arcStatus===4||q.t>=77727)))continue;
    }
    recent.push(top);streams.push({top,valid});
   }
   if(!archive)activeSessions=recent.length;
   recent.sort((a,b)=>b.t-a.t);
   const primary=recent.find(p=>p.bearing!==null)||recent.find(p=>p.lat!==null)||recent[0]||null;
   // Prefer a validated full fit across normal webcast delay differences.
   // Without one, use the best available local solution, then basic motion,
   // then gauges. Never take a pre-burn solution into powered flight.
   if(!primary||primary.t>=77727)return archive?coast:primary;
   const close=recent.filter(p=>primary.t-p.t<=15);
   const full=close.find(p=>p.orbitCurve&&candidate(p,p.t));
   const anchor=full||close.find(p=>aidLevel(p)===2)||close.find(p=>aidLevel(p)===1)||primary;
   const result=consensus(recent.filter(p=>p.t<=anchor.t),anchor);
   return archive?result:support(result,streams);
  }
  const sample=await select(now-45,false);
  // Keep expired telemetry out of the live field, including on older
  // clients. Late joiners receive only the numerical forecast inputs.
  if(!sample?.orbitCurve&&now-communityEpoch<77727&&(!sample||sample.t<77727&&sample.arcStatus!==4)){
   const seed=await select(now-5400-24,true);
   if(seed&&!seed.orbitCurve){
    return reply({now,sample,activeSessions,epoch:communityEpoch,coast:seed});
   }
   if(seed?.orbitCurve){
    const {t,received,orbitCurve,models,period,inclination,fixes,span,lat,lon,alt,speed,bearing,vz}=seed;
    return reply({now,sample,activeSessions,epoch:communityEpoch,projection:{
     t,received,orbitCurve,models,period,inclination,fixes,span,lat,lon,alt,speed,bearing,vz}});
   }
  }
  return reply({now,sample,activeSessions,epoch:communityEpoch});
 }catch{return reply({error:'Shared estimates unavailable'},503)}
}

// Flight 16 public numerical history. Never use it as a live observation.
// Legacy contributors only identify their temporary lane. The archive ID
// on new clients is random per opt-in, never saved on the device.
let importedDB;
async function preserveRings(db,now){
 if(importedDB===db)return;
 const {results}=await db.prepare('SELECT id FROM f16_imports WHERE id=?').bind(1).all();
 if(!results.length)await db.batch([
  db.prepare(`INSERT OR IGNORE INTO f16_readings(met,stream,received,quality,payload)
   SELECT met,CASE WHEN slot<128 THEN 0 ELSE 1+CAST((slot-128)/32 AS INTEGER) END,
   received,quality,payload FROM webcast_samples`).bind(),
  db.prepare(`INSERT OR IGNORE INTO f16_readings(met,stream,received,quality,payload)
   SELECT met,lane,received,0,payload FROM webcast_orbits WHERE payload IS NOT NULL`).bind(),
  db.prepare('INSERT OR IGNORE INTO f16_imports(id,completed) VALUES(1,?)').bind(now)
 ]);
 // One-time correction of the Flight 16 public archive. Preserve shutdown
 // itself (T+21:35:37) and every earlier sample. Both unnumbered caches
 // are exclusive to Flight 16. A single transaction covers all copies.
 if(now>communityEpoch+81219){
  const done=await db.prepare('SELECT id FROM f16_imports WHERE id=?').bind(2).all();
  if(!done.results.length){
   const shutdown=21*3600+35*60+37;
   const pending=' AND NOT EXISTS (SELECT 1 FROM f16_imports WHERE id=2)';
   await db.batch([
    db.prepare('DELETE FROM f16_readings WHERE met>?'+pending).bind(shutdown),
    db.prepare('DELETE FROM webcast_samples WHERE met>?'+pending).bind(shutdown),
    db.prepare('DELETE FROM webcast_orbits WHERE met>?'+pending).bind(shutdown),
    db.prepare('DELETE FROM f16_forecasts WHERE issued>?'+pending).bind(shutdown),
    db.prepare('INSERT OR IGNORE INTO f16_imports(id,completed) VALUES(2,?)').bind(now)
   ]);
  }
 }
 importedDB=db;
}
function archiveReading(db,p,stream,now,quality,raw){
 return db.prepare(`INSERT INTO f16_readings(met,stream,received,quality,payload,raw_lat,raw_lon)
  VALUES(?,?,?,?,?,?,?) ON CONFLICT(met,stream) DO UPDATE SET
  received=CASE WHEN excluded.quality>quality THEN excluded.received ELSE received END,
  payload=CASE WHEN excluded.quality>quality THEN excluded.payload ELSE payload END,
  quality=max(quality,excluded.quality),
  raw_lat=coalesce(raw_lat,excluded.raw_lat),raw_lon=coalesce(raw_lon,excluded.raw_lon)
  WHERE excluded.quality>quality OR (raw_lat IS NULL AND excluded.raw_lat IS NOT NULL)`)
  .bind(p.t,stream,now,quality,JSON.stringify(p),raw?.[0]??null,raw?.[1]??null);
}
// Freeze one paired run per donor per mission minute. Both forecasts
// use the exact same input, even when the donor upgrades that second.
async function freezeRun(db,p,stream,now,flight=16,epoch=communityEpoch){
 if(!isOrbitalPacket(p)||p.map!==3||p.bearing===null||p.arcStatus>=2||!p.orbitCurve)return null;
 const minute=Math.floor(p.t/60);
 const modern=flight!==16;
 const read=modern?'SELECT issued FROM webcast_forecasts WHERE flight=? AND minute=? AND stream=?':
  'SELECT issued FROM f16_forecasts WHERE minute=? AND stream=?';
 const {results}=await db.prepare(read).bind(...(modern?[flight]:[]),minute,stream).all();
 if(results.length||!candidate(p,p.t))return null;
 const leads=[60,600,5400,10800,18000].filter(s=>p.t+s<arcEnd(p)&&p.t+s>now-epoch);
 if(!leads.length)return null;
 const v={...p,flight,adaptive:modern,velocity:relayVelocity(p)},last=leads.at(-1);
 const full=Orbit.arcForecast(v,p.t,last);
 if(!full?.arcFit)return null;
 const base=Orbit.coast(v,v.velocity,last,3000);
 const forecast=[];
 for(const dt of leads){
  const f=full.points[dt/15],b=base?.points[dt/15];
  if(f?.dt===dt&&b?.dt===dt)forecast.push({t:p.t+dt,full:[f.lat,f.lon,f.alt],fallback:[b.lat,b.lon,b.alt]});
 }
 if(!forecast.length)return null;
 const insert=modern?'INSERT OR IGNORE INTO webcast_forecasts(flight,minute,stream,issued,received,source,forecast) VALUES(?,?,?,?,?,?,?)':
  'INSERT OR IGNORE INTO f16_forecasts(minute,stream,issued,received,source,forecast) VALUES(?,?,?,?,?,?)';
 return db.prepare(insert).bind(...(modern?[flight]:[]),minute,stream,p.t,now,JSON.stringify(p),JSON.stringify(forecast));
}
// The console needs the original clock, gauges, motion and pose. Keep
// contributor identifiers, diagnostic arrays and fit coefficients out of
// playback responses, even if future packets include additional fields.
const replayFields=['alt','speed','lat','lon','bearing','vz','age','inclination'];
const replayOptional=[...Object.keys(dialFields),'map','period','fixes','span','axis','face','poseMode','heldPose','nose','pitch','ambiguous','arms'];
function replayPoint(flight,t,p){
 const phase=flightPhase.has(p.phase)?p.phase:flight===16?(t<77727?'orbit':'entry'):'track';
 const point={flight,t,phase};
 for(const k of replayFields)point[k]=Number.isFinite(p[k])?p[k]:null;
 for(const k of replayOptional)if(Number.isFinite(p[k]))point[k]=p[k];
 return point;
}
async function flightHistory(request,env){
 const url=new URL(request.url);
 const send=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='GET')return send({},405);
 if(!env?.DB)return send({error:'Archive unavailable'},503);
 const db=env.DB;
 try{
  const query=url.searchParams;
  const flight=query.has('flight')?flightNumber(query.get('flight')):16;
  if(!flight)return send({},400);
  const modern=flight!==16;
  if(!modern||query.has('flights'))await preserveRings(db,Math.floor(Date.now()/1000));
  if(query.get('flights')==='1'){
   const {results}=await db.prepare(`SELECT 16 AS flight,min(met) AS first,max(met) AS last,count(*) AS readings
    FROM f16_readings HAVING count(*)>0 UNION ALL SELECT flight,min(met),max(met),count(*)
    FROM webcast_readings GROUP BY flight ORDER BY flight DESC`).bind().all();
   return send({flights:results});
  }
  // Only fixed names from the schema are interpolated. All numeric input
  // (including the selected mission) is bound to statement parameters.
  const table=modern?'webcast_readings':'f16_readings',runsTable=modern?'webcast_forecasts':'f16_forecasts';
  const keyWhere=modern?' WHERE flight=?':'',prefix=modern?'flight=? AND ':'',id=modern?[flight]:[];
  if(!query.has('from')){
   const {results}=await db.prepare(`SELECT min(met) AS first,max(met) AS last,count(*) AS readings,min(stream) AS minStream FROM ${table}${keyWhere}`).bind(...id).all();
   const runs=await db.prepare(`SELECT min(issued) AS first,max(issued) AS last,count(*) AS runs FROM ${runsTable}${keyWhere}`).bind(...id).all();
   // Never date an archived flight from a provisional schedule or from
   // receipt times, which include webcast and network delay.
   const launch=modern?(await db.prepare('SELECT epoch,source FROM webcast_launches WHERE flight=? AND locked=1')
    .bind(flight).all()).results[0]:{epoch:communityEpoch};
   // A recording starts while a flight is still live. Wait through
   // the last permitted mission second and the 90 s relay delay, even
   // if all contributors have disconnected.
   const epoch=launch?.epoch??historicalEpoch(flight),{minStream,...coverage}=results[0];
   // A historical-only stream was accepted after an independent past
   // check. Older flights may have no reliable date for the local clock.
   const past=coverage.readings>0&&(epoch==null?minStream<0:Number.isSafeInteger(epoch)&&epoch>0&&
    Math.floor(Date.now()/1000)>=epoch+(modern?86400:81129)+90);
   return send({flight,...coverage,forecasts:runs.results[0],epoch,relativeClock:launch?.source==='webcast',past});
  }
  const start=Number(query.get('from')),end=Number(query.get('to')??start);
  const cursor=Number(query.get('after')??0);
  if(![start,end,cursor].every(Number.isSafeInteger)||start<0||end<start||end>=86400||cursor<0)return send({},400);
  if(query.get('trajectory')==='1'){
   if(end-start>=3600)return send({},400);
   // Compact numerical fit inputs only. Do not expose contributor IDs.
   const {results}=await db.prepare(`SELECT met,json_extract(payload,'$.lat','$.lon','$.alt','$.speed','$.age','$.phase') AS state,
    raw_lat,raw_lon,json_extract(payload,'$.heldGlobe') AS held FROM ${table} WHERE ${prefix}met BETWEEN ? AND ?
    AND (json_extract(payload,'$.lat') IS NOT NULL OR json_type(payload,'$.heldGlobe')='array'
      OR json_extract(payload,'$.phase')='powered')
    ORDER BY met`).bind(...id,start,end).all();
   return send({flight,positions:results.map(p=>{
    const row=[p.met,...JSON.parse(p.state),p.raw_lat,p.raw_lon];
    if(p.held)row.push(JSON.parse(p.held));
    return row;
   })});
  }
  if(query.get('replay')==='1'){
   const step=Number(query.get('step')??1);
   if(!Number.isInteger(step)||step<1||step>600||end-start>=1500*step)return send({},400);
   // Group only numeric columns. MET is below 86400, so score packs
   // quality first and then time. Resolve ties by stream in the index
   // and read just one payload per bin. Keep actual coverage bounds
   // separate from the chosen sample so gaps between bins stay visible.
   const {results}=await db.prepare(`WITH bins AS (
     SELECT min(met) AS lo,max(met) AS hi,max(quality*100000+met) AS score FROM ${table}
     WHERE ${prefix}met BETWEEN ? AND ? GROUP BY CAST((met-?)/? AS INTEGER))
    SELECT r.met,r.payload,d.payload AS equipment,b.lo,b.hi FROM bins b JOIN ${table} r ON r.rowid=(
     SELECT rowid FROM ${table} WHERE ${prefix}met=b.score%100000 AND quality=CAST(b.score/100000 AS INTEGER)
     ORDER BY stream LIMIT 1)
     LEFT JOIN ${table} d ON d.met=r.met AND d.stream=-1 ${modern?'AND d.flight=r.flight':''} ORDER BY r.met`).bind(...id,start,end,start,step,...id).all();
   const detail=query.get('detail')==='1';
   const points=results.map(r=>{
    const p=JSON.parse(r.payload);
    if(!detail)return [r.met,p.alt,p.speed,p.lat,p.lon];
    if(r.equipment){
     const detail=JSON.parse(r.equipment);
     for(const k of [...Object.keys(dialFields),'arms'])if(Number.isFinite(detail[k]))p[k]=detail[k];
     if(p.axis===undefined&&Number.isFinite(detail.axis)){
      for(const k of ['axis','face','nose','pitch','poseMode','ambiguous'])if(Number.isFinite(detail[k]))p[k]=detail[k];
     }
    }
    const point=replayPoint(flight,r.met,p);
    if(step>1){point.binStart=r.lo;point.binEnd=r.hi}
    return point;
   });
   return send({flight,points});
  }
  const runs=query.get('type')==='forecasts';
  const sql=runs?`SELECT * FROM ${runsTable} WHERE ${prefix}minute BETWEEN ? AND ? AND issued BETWEEN ? AND ? AND (minute,stream)>(?,?) ORDER BY minute,stream LIMIT 301`:
   `SELECT * FROM ${table} WHERE ${prefix}stream>=0 AND met BETWEEN ? AND ? AND (met,stream)>(?,?) ORDER BY met,stream LIMIT 301`;
  const unit=4294967296,key=[Math.floor(cursor/unit),cursor%unit];
  const args=runs?[Math.floor(start/60),Math.floor(end/60),start,end,...key]:[start,end,...key];
  const {results}=await db.prepare(sql).bind(...id,...args).all();
  const more=results.length>300;
  if(more)results.pop();
  const rows=results.map(x=>runs?
   {stream:x.stream,received:x.received,issued:x.issued,source:JSON.parse(x.source),forecast:JSON.parse(x.forecast)}:
   {stream:x.stream,received:x.received,sample:JSON.parse(x.payload),raw:x.raw_lat===null?null:[x.raw_lat,x.raw_lon]});
  return send({flight,rows,next:more?(runs?results.at(-1).minute:results.at(-1).met)*unit+results.at(-1).stream:null});
 }catch{return send({error:'Could not read flight history'},503)}
}

// Each numbered flight has its own launch clock, immutable after the
// first accepted sample. Clients cannot set the clock or choose a table.
const flightNumber=value=>typeof value==='string'&&/^[1-9]\d{0,2}$/.test(value)?Number(value):0;
const flightPhase=new Set(['launch','track','orbit','powered','entry']);
// A second viewer may join after the upcoming-launch card is gone.
// Reuse only an accepted flight clock, never arbitrary archived rows.
async function activeSchedule(db,missions){
 const now=Math.floor(Date.now()/1000);
 const {results}=await db.prepare('SELECT flight,epoch,source FROM webcast_launches WHERE locked=1 AND epoch BETWEEN ? AND ? ORDER BY epoch DESC')
  .bind(now-86399,now).all();
 for(const r of results){
  const slug='starship-flight-'+r.flight;
  const active={slug,title:'Starship Flight '+r.flight,target:r.epoch*1000,holdSeconds:null,kind:'launch',estimated:r.source==='webcast'};
  const item=missions.find(m=>m.slug===slug);
  if(item)Object.assign(item,active,{paused:false,stale:false});
  else{
   // Don't lose the pad or notice when SpaceX removes the upcoming card.
   const saved=typeof archivedMission==='function'?await archivedMission(db,slug).catch(()=>null):null;
   missions.push({...active,archivedClock:true,...(saved?.saved?{details:saved.saved.details}:{})});
  }
 }
}
async function rememberSchedules(db,missions,now){
 const updates=[];
 for(const m of missions){
  const flight=flightNumber(/^starship-flight-(\d+)$/.exec(m?.slug)?.[1]);
  if(!flight||flight===16||!Number.isFinite(m.target))continue;
  const start=Math.floor(m.target/1000),close=Math.floor(m.windowClose/1000);
  if(start>now+6*3600||start<now-86500)continue;
  const source=m.paused||m.holdSeconds!=null?'hold':m.kind==='launch'?'schedule':'window';
  if(source==='window'&&!(close>=start&&close-start<=6*3600))continue;
  updates.push(db.prepare(`INSERT INTO webcast_launches(flight,epoch,window_end,checked,source)
   VALUES(?,?,?,?,?) ON CONFLICT(flight) DO UPDATE SET epoch=excluded.epoch,window_end=excluded.window_end,
   checked=excluded.checked,source=excluded.source WHERE locked=0 AND checked<=excluded.checked AND
   (epoch!=excluded.epoch OR source!=excluded.source OR window_end IS NOT excluded.window_end OR checked<excluded.checked-60)`)
   .bind(flight,start,close>0?close:null,now,source));
 }
 if(updates.length)await db.batch(updates);
}
// A donor arriving after launch can recover an exact timestamp from the
// launch list and timing feed. A date without a time is never a live clock.
let scheduleRequest=null,checkedAt=-Infinity,refreshAfter=30;
async function launchSnapshot(now){
 if(!scheduleRequest||now-checkedAt>=refreshAfter||now<checkedAt){
  checkedAt=now;refreshAfter=30;
  scheduleRequest=(async()=>{
   const get=async url=>(await readFeed(url,'SpaceX mission timing',AbortSignal.timeout(5000))).data;
   const [upcoming,past,timings]=await Promise.all([
    get(LAUNCH_TILES).catch(()=>null),get(LAUNCH_TILES.replace(/\/upcoming$/,'')).catch(()=>null),
    get(LAUNCH_TIMINGS).catch(()=>null)
   ]);
   const missions=new Map(),completed=new Set();
   let complete=Array.isArray(upcoming)&&Array.isArray(past)&&!!timings&&typeof timings==='object'&&!Array.isArray(timings);
   for(const tile of [...(Array.isArray(past)?past:[]),...(Array.isArray(upcoming)?upcoming:[])]){
    const slug=tile?.link;
    if(!/^starship-flight-\d+$/.test(slug))continue;
    const timing=timingFor(tile,timings);
    const details=typeof keepSite==='function'?keepSite(tile,timing):null;
    const time=timing?.TZeroStale?null:epochMillis(timing?.TZeroLaunchDate);
    const exact=time??(!timing?.TZeroStale&&timing?.IsPrimaryLaunchTimeGiven?epochMillis(timing.PrimaryLaunchDate):null);
    const window=epochMillis(timing?.PrimaryLaunchWindow?.Open);
    const date=typeof tile.launchDate==='string'&&/T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(tile.launchDate)?
     Date.parse(tile.launchDate):null;
    const target=exact??window??date;
    const n=flightNumber(slug.slice('starship-flight-'.length));
    // A calendar date without a launch time can establish a completed
    // mission only once the entire UTC date and relay window have passed.
    const day=/^\d{4}-\d{2}-\d{2}$/.test(tile.launchDate)?Date.parse(tile.launchDate)/1000:NaN;
    if(tile.missionStatus==='final'&&day+86400+86490<=now)completed.add(n);
    if(!Number.isFinite(target)){
     if(n>16&&!completed.has(n)&&!(day>now+3))complete=false;
     continue;
    }
    missions.set(slug,{slug,target,details,correlationId:tile.correlationId,kind:!exact&&window?'window':'launch',
     confirmed:!!time||tile.missionStatus==='final',
     windowClose:epochMillis(timing?.PrimaryLaunchWindow?.Close),holdSeconds:timing?.TZeroPaused?0:null});
   }
   return {missions:[...missions.values()],complete,completed};
  })().catch(()=>({missions:[],complete:false,completed:new Set()}));
 }
 const status=await scheduleRequest;
 if(!status.complete)refreshAfter=6;
 return status;
}
async function refreshClocks(db,now){
 const {missions}=await launchSnapshot(now);
 await rememberSchedules(db,missions,now);
 if(typeof saveCard==='function')await Promise.all(missions.filter(m=>Math.abs(m.target/1000-now)<=86500)
  .map(m=>saveCard(db,m).catch(()=>{})));
}
let gpsReplayEpoch;
function historicalEpoch(flight){
 if(flight===16)return communityEpoch;
 if(flight!==15||typeof replay==='undefined')return null;
 if(gpsReplayEpoch===undefined){
  const data=typeof replay==='string'?JSON.parse(replay):replay;
  gpsReplayEpoch=Number.isSafeInteger(data?.liftoffUnix)?data.liftoffUnix:null;
 }
 return gpsReplayEpoch;
}
// Reuse the exact same clock calculation for read-only eligibility and
// the first actual submission. Only liveClock() can lock a launch date.
function clockCandidate(r,now,t){
 if(!r||r.source==='hold'||!Number.isSafeInteger(r.epoch)||r.epoch<=0)return null;
 if(r.locked||r.source!=='window')return r;
 const start=r.epoch,end=r.window_end,zero=now-t;
 if(!Number.isSafeInteger(end)||end<start||end-start>21600||zero<start-3||zero>end+90)return null;
 return {epoch:Math.max(start,Math.min(end,zero-15)),source:'webcast'};
}
async function contributionGate(db,flight,t,now){
 // The two completed replays have dedicated archives. Their eligibility
 // is independent of later launch windows and schedule service outages.
 if((flight===15||flight===16)&&now>=communityEpoch+81219){
  const epoch=historicalEpoch(flight);
  return {flight,mode:'archive',now,epoch,lag:epoch==null?null:now-epoch-t};
 }
 // Check the official lists even if there are no live donors. Re-read
 // stored clocks on every check, including each historical submission.
 const snapshot=await launchSnapshot(now);
 const {results}=await db.prepare('SELECT * FROM webcast_launches').bind().all();
 now=Math.floor(Date.now()/1000);
 const clocks=new Map(results.map(r=>[r.flight,r]));
 for(const m of snapshot.missions){
  const n=flightNumber(m.slug.slice('starship-flight-'.length));
  if(!n||n<=16||clocks.get(n)?.locked)continue;
  const source=m.holdSeconds!=null?'hold':m.kind==='window'?'window':'schedule';
  clocks.set(n,{flight:n,epoch:Math.floor(m.target/1000),source,checked:now,
   window_end:Math.floor(m.windowClose/1000),confirmed:m.confirmed});
 }
 clocks.set(16,{flight:16,epoch:communityEpoch,locked:1,source:'schedule'});
 let active=false;
 for(const r of clocks.values()){
  if(!Number.isSafeInteger(r.epoch)||r.epoch<=0||now<r.epoch-3)continue;
  const latest=r.source==='window'?Math.max(r.epoch,r.window_end||r.epoch+21600):r.epoch;
  if(now<latest+(r.flight===16?81129:86400)+90){active=true;break}
 }
 const r=clocks.get(flight),candidate=clockCandidate(r,now,t);
 const epoch=candidate?.epoch??historicalEpoch(flight),lag=epoch==null?null:now-epoch-t;
 let mode=null;
 const matched=flight>=16&&candidate&&(r.locked||now-r.checked<=150)&&lag>=-3&&lag<=90;
 // Match a countdown to the schedule without writing or locking T0.
 // The first nonnegative submission must still pass liveClock independently.
 if(matched&&flight>=17&&t<0&&!r.locked)mode='prelaunch';
 else if(active){
  if(matched&&(flight===16?t>=1576&&t<81129:t>=0))mode='live';
 }else if(snapshot.complete){
  const historical=flight<=16&&now>=communityEpoch+81219||snapshot.completed.has(flight)||
   !!(r?.locked||r?.confirmed)&&r.source!=='hold'&&r.source!=='window'&&epoch!=null&&now>=epoch+86490;
  if(historical)mode='archive';
 }
 return {flight,mode,now,epoch,lag};
}
async function acceptArchivedFlight(db,input,now,reply){
 if(!input||typeof input!=='object'||Array.isArray(input))return reply({},400);
 const {flight,phase,raw,session,...p}=input;
 if(!Number.isInteger(flight)||flight<1||flight>999||!flightPhase.has(phase)||
    !Number.isInteger(p.t)||p.t<0||p.t===0&&phase!=='launch'||p.t>=86400)return reply({reason:'phase'},422);
 if(!Number.isInteger(session)||session<513||session>4294967295||
    raw!==undefined&&(!Array.isArray(raw)||raw.length!==2||!raw.every(Number.isFinite)||
    Math.abs(raw[0])>90||Math.abs(raw[1])>180||p.age!==0||p.lat===null))return reply({},422);
 p.phase=phase;
 // The arm dial replaces speed at catch. Accept a missing speed only
 // on a position-free historical entry with a measured arm angle.
 const armsOnly=p.speed===null&&phase==='entry'&&p.t>600&&p.alt<=5000&&p.lat===null&&Number.isFinite(p.arms);
 const speedOnly=p.alt===null&&phase==='launch'&&p.t<600&&p.lat===null&&p.shipKnown&&p.boosterKnown;
 if(!validMotion(armsOnly?{...p,speed:0}:speedOnly?{...p,alt:0}:p))return reply({reason:'motion'},422);
 const gate=await contributionGate(db,flight,p.t,now);
 if(gate.mode!=='archive')return reply({reason:'unverified'},422);
 delete p.lane;
 // Negative streams are playback-only. Keep the live rings, forecast
 // tables and original readings untouched. At most one new stream per
 // improvement in the same second, regardless of how many tabs submit.
 const modern=flight!==16,table=modern?'webcast_readings':'f16_readings';
 const id=modern?[flight]:[],cols=modern?'flight,':'';
 // Reserve -1 for supplementary readings. Preserve original packets
 // and their priority for position, orbit, and measured speed.
 const quality=10*(p.bearing!==null?(p.age===0?4:3):p.lat!==null?2:1)+
  (p.orbitCurve?5:0)+(p.heldPose?1:p.nose!==undefined?3:p.axis!==undefined?2:0);
 const hasDetails=p.heldGlobe||p.arms!==undefined||p.shipKnown||p.boosterKnown||(p.lat===null&&p.axis!==undefined);
 // A better existing position must not prevent an engine or catch reading
 // at the same time being saved. Never include a second copy of a fix.
 if(hasDetails&&(p.lat===null||(await db.prepare(`SELECT 1 FROM ${table} WHERE ${modern?'flight=? AND ':''}met=?
   AND (stream>=0 OR quality>=?) LIMIT 1`).bind(...id,p.t,quality).all()).results.length)){
  const equipment={t:p.t,phase,alt:p.alt,speed:p.speed,lat:null,lon:null,bearing:null,vz:null,age:null,inclination:null};
  if(p.heldGlobe)equipment.heldGlobe=p.heldGlobe;
  for(const k of [...Object.keys(dialFields),'arms','axis','face','nose','pitch','poseMode','ambiguous','heldPose'])
   if(Number.isFinite(p[k]))equipment[k]=p[k];
  await db.prepare(`INSERT INTO ${table}(${cols}met,stream,received,quality,payload)
   VALUES(${modern?'?,':''}?,-1,?,?,?)
   ON CONFLICT(${cols}met,stream) DO UPDATE SET received=excluded.received,
   payload=json_patch(payload,excluded.payload),quality=max(quality,excluded.quality)
   WHERE excluded.quality>=quality`).bind(...id,p.t,gate.now,armsOnly||speedOnly?1:9,JSON.stringify(equipment)).run();
  return reply({accepted:true,flight,mode:'archive'});
 }
 await db.prepare(`INSERT INTO ${table}(${cols}met,stream,received,quality,payload,raw_lat,raw_lon)
  SELECT ${modern?'?,':''}?,?,?,?,?,?,?
  WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE ${modern?'flight=? AND ':''}met=? AND (stream>=0 OR quality>=?))
  ON CONFLICT(${cols}met,stream) DO UPDATE SET received=excluded.received,
   quality=excluded.quality,payload=excluded.payload,raw_lat=coalesce(excluded.raw_lat,raw_lat),
   raw_lon=coalesce(excluded.raw_lon,raw_lon) WHERE stream<0 AND excluded.quality>quality`)
  .bind(...id,p.t,-session,gate.now,quality,JSON.stringify(p),raw?.[0]??null,raw?.[1]??null,...id,p.t,quality).run();
 return reply({accepted:true,flight,mode:'archive'});
}
async function liveClock(db,n,now,t){
 const load=async()=>(await db.prepare('SELECT * FROM webcast_launches WHERE flight=?').bind(n).all()).results[0];
 let r=await load();
 if(!r?.locked&&(!r||r.source==='hold'||now-r.checked>150||now-r.epoch-t>90||now-r.epoch-t< -3)){
  await refreshClocks(db,now);
  r=await load();
 }
 const candidate=clockCandidate(r,now,t);
 if(!candidate||r.locked)return candidate;
 const {epoch,source}=candidate;
 const lag=now-epoch-t;
 if(lag< -3||lag>90)return {epoch,source};
 await db.prepare(`UPDATE webcast_launches SET epoch=?,source=?,locked=1
  WHERE flight=? AND locked=0 AND checked=? AND source=? AND epoch=?`)
  .bind(epoch,source,n,r.checked,r.source,r.epoch).run();
 r=await load();
 return r?.locked?r:null;
}
async function acceptFlight(db,input,now,reply){
 const {flight,phase,raw,session,...p}=input;
 if(!Number.isInteger(flight)||flight<1||flight>999||flight===16||
    !flightPhase.has(phase)||!Number.isInteger(p.t)||p.t<0||p.t===0&&phase!=='launch'||p.t>=86400)return reply({reason:'phase'},422);
 if(!Number.isInteger(session)||session<513||session>4294967295||
    raw!==undefined&&(!Array.isArray(raw)||raw.length!==2||!raw.every(Number.isFinite)||
     Math.abs(raw[0])>90||Math.abs(raw[1])>180||p.age!==0||p.lat===null))return reply({},422);
 p.phase=phase;
 if(!validMotion(p))return reply({reason:'motion'},422);
 const row=await liveClock(db,flight,now,p.t);
 if(!row)return reply({reason:'unverified'},422);
 const lag=now-row.epoch-p.t;
 if(lag< -3||lag>90)return reply({reason:'clock',lag},422);
 if(!row.locked)return reply({reason:'unverified'},422);
 delete p.lane;
 const quality=10*(p.bearing!==null?(p.age===0?4:3):p.lat!==null?2:1)+
  (p.orbitCurve?5:0)+(p.heldPose?1:p.nose!==undefined?3:p.axis!==undefined?2:0);
 const write=db.prepare(`INSERT INTO webcast_readings(flight,met,stream,received,quality,payload,raw_lat,raw_lon)
  VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(flight,met,stream) DO UPDATE SET
   received=CASE WHEN excluded.quality>quality THEN excluded.received ELSE received END,
   payload=CASE WHEN excluded.quality>quality THEN excluded.payload ELSE payload END,
   quality=max(quality,excluded.quality),
   raw_lat=coalesce(raw_lat,excluded.raw_lat),raw_lon=coalesce(raw_lon,excluded.raw_lon)
   WHERE excluded.quality>quality OR (raw_lat IS NULL AND excluded.raw_lat IS NOT NULL)`)
  .bind(flight,p.t,session,now,quality,JSON.stringify(p),raw?.[0]??null,raw?.[1]??null);
 const run=await freezeRun(db,p,session,now,flight,row.epoch);
 await db.batch(run?[write,run]:[write]);
 return reply({accepted:true,flight,lag,clock:row.source});
}
async function readLiveFlight(db,now,reply,requested){
 // Pick one active mission, then constrain every peer and every time
 // comparison to it. Identity never follows a temporary donor lane.
 const active=await db.prepare(`SELECT r.flight,l.epoch,l.source FROM webcast_readings AS r
  JOIN webcast_launches AS l ON l.flight=r.flight WHERE r.stream>=0 AND r.received BETWEEN ? AND ? AND l.locked=1
  AND l.epoch BETWEEN ? AND ? AND (? IS NULL OR r.flight=?) ORDER BY r.received DESC LIMIT 1`)
  .bind(now-120,now,now-86490,now+3,requested,requested).all();
 const row=active.results[0];
 if(!row)return reply({now,flight:requested,sample:null,activeSessions:0});
 const {flight,epoch,source}=row;
 const {results}=await db.prepare(`SELECT stream,received,payload FROM webcast_readings
  WHERE flight=? AND stream>=0 AND met BETWEEN ? AND ? AND received BETWEEN ? AND ?
  ORDER BY met DESC,quality DESC LIMIT 1024`).bind(flight,now-epoch-114,now-epoch+3,now-45,now).all();
 const lanes=new Map();
 for(const r of results){
  if(!lanes.has(r.stream))lanes.set(r.stream,[]);
  const {heldGlobe,...live}=JSON.parse(r.payload);
  lanes.get(r.stream).push({...live,received:r.received});
 }
 const streams=[];
 for(const rows of lanes.values()){
  const valid=rows.filter(p=>now-p.received<18&&now-epoch-p.t<=90&&p.phase===rows[0].phase&&
   rows.some(b=>compatible(p,b)));
  if(valid.length){
   const fresh=valid.filter(p=>valid[0].t-p.t<=3);
   streams.push({top:fresh.find(p=>p.bearing!==null)||fresh.find(p=>p.lat!==null)||valid[0],valid});
  }
 }
 const recent=streams.map(r=>r.top).sort((a,b)=>b.t-a.t);
 const close=recent.filter(p=>p.phase===recent[0].phase&&recent[0].t-p.t<=15);
 let sample=close.find(p=>p.bearing!==null)||close.find(p=>p.lat!==null)||close[0]||null;
 if(sample&&isOrbitalPacket(sample)){
  const best=close.find(p=>p.orbitCurve&&candidate(p,p.t))||close.find(p=>aidLevel(p)===2)||
    close.find(p=>aidLevel(p)===1)||sample;
  sample=support(consensus(close.filter(p=>p.t<=best.t),best),streams.filter(s=>close.includes(s.top)));
 }
 return reply({now,epoch,flight,clock:source,sample,phase:sample?.phase??(results.length?JSON.parse(results[0].payload).phase:null),
  activeSessions:streams.length});
}
