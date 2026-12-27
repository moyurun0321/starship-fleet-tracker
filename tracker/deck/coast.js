// One forecast for every phase. Never use the nominal future as the coast.
const Cutoff=(()=>{
 function burning(t,replay15=false){
  if(!finite(t)||t<=0)return false;
  const sec=replay15?Plan16.mapTime(t):t;
  return sec<=138||sec>=140&&sec<488||sec>=1556&&sec<1576||sec>=77727&&sec<77737;
 }
 function span(){
  const n=Number($('orbits')?.value);
  return [1,2,3,4].includes(n)?n:4;
 }
 // Mission seconds. Keep each burn in the incoming phase for display,
 // but never treat those powered seconds as training data for a coast.
 function phase(t,replay=false){
  if(!finite(t)||t<0)return null;
  const [seco,insert,shutdown,deorbit,cutoff]=replay?[489,1570,1590,77757,77767]:[488,1556,1576,77727,77737];
  if(t<seco)return {id:'launch',label:'Launch',start:0,end:seco};
  if(t<insert)return {id:'coast',label:'Initial coast',start:seco,end:insert,arc:[seco,insert]};
  if(t<deorbit)return {id:'orbit',label:'Orbit',start:insert,end:deorbit,
    burn:t<shutdown?'Insertion burn':null,arc:t<shutdown?null:[shutdown,deorbit]};
  return {id:'entry',label:'Reentry',start:deorbit,end:Infinity,
    burn:t<cutoff?'Deorbit burn':null,arc:t<cutoff?null:[cutoff,Infinity]};
 }
 function arc(t,replay){return phase(t,replay)?.arc??null}
 function solution(v,t,rows,archive=false,isPlan=false,offset=0,strict=false){
  if(!rows?.length||v.alt<80000||v.dual)return null;
  // Retiming a recording for a different mission would add artificial
  // velocity. Fit in the original physical seconds within each coast arc.
  const native=archive&&isPlan&&rows.some(p=>finite(p.nativeMet));
  const mt=native?Plan16.mapTime(t,true):t-offset;
  const own=v.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.modeAt(v.flight,mt):null;
  const bounds=own?(own.powered?null:[own.start,own.next]):finite(mt)?arc(mt,archive):[0,Infinity];
  if(!bounds)return null;
  const gps=archive?mt:v.gps;
  if(!finite(gps))return null;
  // A longer baseline reduces the influence of GPS jitter on coast
  // velocity. Keep burns, entry and centered replay fits separate.
  const span=!archive&&finite(mt)&&mt<77727&&v.alt>=150000?300:150;
  const recent=[];
  for(const q of rows){
   const m=native?q.nativeMet:q.met;
   const at=archive?m:q.gps;
   if(!finite(at)||Math.abs(gps-at)>span||!archive&&at>=gps)continue;
   if(finite(m)&&(m<bounds[0]||m>=bounds[1]))continue;
   if(!archive&&finite(mt)&&finite(m)&&Math.abs(mt-m-(gps-at))>3)continue;
   recent.push({...q,gps:at});
  }
  if(span>150&&recent.length>5){
   const long=Orbit.solve(recent,{...v,gps},false,false,span);
   if(long)return long;
  }
  return Orbit.solve(recent,{...v,gps},archive,!strict);
 }
 function drag(t,booster=false){
  const model=$('dragBeta').value;
  return model==='auto'?(booster?15000:finite(t)&&t<140?60000:3000):+model;
 }
 // Only Auto on a returning ship uses the Flight 15 entry profile. Arm it
 // after deorbit for a forecast starting in space, or on an observed early
 // return. A hypothetical loss of thrust on ascent is a different case.
 function entryFor(v,t,rows,archive=false,isPlan=false,offset=0){
  if(v.adaptive||$('dragBeta').value!=='auto'||v.dual||!returning(v,t))return null;
  const postBurn=arc(t,archive&&!isPlan)?.[1]===Infinity;
  if(!postBurn&&v.alt>=120000)return null;
  const entry={bank:0,age:0};
  if(!rows?.length||v.alt>=90000||v.alt<=17000)return entry;
  // Never derive a turn from rendered poses, extrapolated positions or
  // future GPS. Retimed previews need the native intervals for curvature.
  const now=archive?t-offset:v.gps;
  if(!finite(now))return entry;
  const fixes=[];
  for(let i=rows.length-1;i>=0&&fixes.length<3;i--){
   const p=rows[i],at=archive?p.met:p.gps;
   if(!finite(at)||at>now)continue;
   if(now-at>135)break;
   if(p.stale||p.held||p.estimated||p.dual||p.gap||(p.id&&v.id&&p.id!==v.id)||
      ![p.lat,p.lon,p.alt].every(finite)||p.alt<0||Math.abs(p.lat)>90||Math.abs(p.lon)>180)return entry;
   if(!archive&&finite(p.met)&&Math.abs(t-p.met-(now-at))>3)return entry;
   const gps=isPlan&&finite(p.nativeMet)?p.nativeMet:at;
   if(fixes.length&&fixes[0].gps-gps<8)continue;
   fixes.unshift({...p,gps,at});
  }
  if(fixes.length!==3||now-fixes[2].at>45)return entry;
  const motion=Orbit.entryMotion(...fixes);
  if(motion){
   entry.bank=motion.bank;
   entry.age=Math.max(0,now-fixes[2].at);
   // Only a raw live fix at this exact epoch can use the inferred velocity.
   if(!archive&&entry.age<.001&&!v.estimated&&!v.velocity&&!v.fit&&
      v.lat===fixes[2].lat&&v.lon===fixes[2].lon&&v.alt===fixes[2].alt)entry.v=motion.v;
  }
  return entry;
 }
 function entryStep(v,seconds,rows){
  if(v.alt<=17000||v.alt>=90000||v.estimated||v.stale||v.held)return null;
  const entry=entryFor(v,v.met,rows);
  if(!entry?.v)return null;
  const path=Orbit.coast(v,{inertial:entry.v},seconds,drag(v.met),1,entry);
  if(!path?.endVelocity)return null;
  const {lat,lon,alt}=path.points.at(-1),velocity=path.endVelocity;
  return {...v,lat,lon,alt,met:v.met+seconds,baseTime:v.met,dual:false,
    speed:velocity.speed,spd:velocity.speed,xyz:null,velocity,fit:velocity,
    estimated:true,entryStep:true,reference:'GPS entry estimate'};
 }
 function returning(v,t){
  return finite(t)&&(t>600||v?.dual&&t>250);
 }
 function estimate(v,t,velocity,origin,ref=null,offset=0){
  if(!v||v.held||v.stale||finite(t)&&t<=0||v.alt<=0)return null;
  const plan=origin==='Flight 16',arch=origin==='Flight 15'||plan;
  // Apply the cutoff to unrounded altitude, only on return. A stationary
  // point in the arms still has a hypothetical drop until this height.
  const inbound=returning(v,t);
  if(inbound&&v.alt<=100)return null;
  const beta=drag(t,v.dual);
  const entry=origin==='Booster'||v.orbitOnly||v.adaptive?null:entryFor(v,t,ref,arch,plan,offset);
  // A gravity-only fit across the previous 150 s lags rapid entry deceleration.
  const useLocal=entry&&v.alt<90000&&(velocity||entry.v);
  const solved=useLocal?null:solution(v,t,ref,arch,plan,offset);
  const nearCatch=inbound&&v.alt<2000;
  const inertial=solved?.v||entry?.v;
  const atRest=nearCatch&&!velocity&&(v.spd===0||v.speed===0);
  const vector=inertial?{inertial}:atRest?{horizontal:0,vz:0,bearing:null}:velocity;
  // The ground indicator always checks four periods. The red forecast
  // still respects the shorter display span chosen in settings.
  const learned=v.orbitCurve&&!arch&&!entry&&!solved&&$('dragBeta').value==='auto'&&
    (origin==='Webcast globe'||origin==='Community webcast')&&Orbit.arcForecast(v,t);
  const full=learned||Orbit.coast(v,vector,null,beta,4,entry);
  if(!full)return null;
  const boundary=!v.dual&&v.adaptive&&!v.webcastOnly&&typeof MissionPlan!=='undefined'?MissionPlan.modeAt(v.flight,t):null;
  const cap=boundary&&!boundary.powered&&v.alt>=120000?boundary.next-t:Infinity;
  const stop=Math.min(span()*full.period,cap);
  let route=full;
  if(full.points.at(-1).dt>stop){
   const i=full.points.findIndex(p=>p.dt>=stop),a=full.points[i-1],b=full.points[i];
   const f=(stop-a.dt)/(b.dt-a.dt);
   const end={dt:stop,lat:a.lat+(b.lat-a.lat)*f,alt:a.alt+(b.alt-a.alt)*f,
    lon:((a.lon+(((b.lon-a.lon+540)%360)-180)*f+540)%360)-180};
   const points=full.points.slice(0,i);points.push(end);
   const peak=points.reduce((p,q)=>q.alt>p.alt?q:p);
   route={...full,points,impact:null,peak,apex:peak.dt>0&&peak.dt<stop};
  }
  route.burnLimited=finite(cap)&&stop===cap&&full.points.at(-1).dt>=cap;
  route.groundCrossing=full.impact&&full.impact.dt<=Math.min(cap,4*full.period)?full.impact:null;
  const sample=route.points.find(p=>p.dt>=60)||route.points.at(-1);
  const nominal=arch&&ref?recordedShip(ref,t+sample.dt,offset):null;
  return {...route,sample,nominal,origin,met:t,nearCatch,offshore:!!v.offshore,fit:!!solved};
 }
 const duration=s=>{if(s<10)return s.toFixed(1)+' s';const n=Math.round(s);return n>=3600?Math.floor(n/3600)+' h '+Math.floor(n%3600/60)+' min':n>=60?Math.floor(n/60)+' min '+n%60+' s':Math.max(1,n)+' s'};
 function diagnostics(details,period){
  if(finite(period)&&period>0)details['Mean period']=fmt(period/60,2)+' min';
 }
 // Map-only points. Never insert a reconstructed position into history,
 // the altitude chart, telemetry, or the orbital fitter.
 function fittedTrail(p,span=$('communityTrail').value){
  const adaptive=p.adaptive&&p.phase==='orbit';
  if(span==='received'||!p.orbitCurve||!finite(p.met)||!(p.map===3||p.globe&&p.phaseFit)||p.diverted||
     !adaptive&&(p.flight!==16||p.met<1576||p.met>=77727)||!finite(p.lat)||!finite(p.lon)||!finite(p.alt))return null;
  const parts=p.models||[[1,p.orbitCurve]],model=Orbit.combinedModel(parts,p.met);
  if(!model)return null;
  const period=p.period>=5100&&p.period<=5700?p.period:model.period;
  const turns=span==='all'?Infinity:span==='4'?4:span==='2'?2:1;
  // Ensemble members can have different reference epochs. Use only
  // their shared time interval, never extrapolate back through insertion.
  const earliest=Math.max(adaptive?0:1576,...parts.map(([,a])=>a[0]-a[1]/2));
  const start=Math.max(earliest,p.met-turns*period);
  const end=p.projection?p.reading:p.met;
  const anchor=p.projection?p.projectedPath?.[0]:p;
  if(!anchor||!finite(end)||end>p.met||!(start<p.met))return null;
  const predicted=model.place(end);
  if(!(Orbit.separationKm(predicted,anchor)<(p.priorTrail?45:15)))return null;
  const line=[];
  function append(q,met){
   if(!q||![q.lat,q.lon,q.alt,met].every(finite))return false;
   line.push({id:p.id,fitted:true,lat:q.lat,lon:q.lon,alt:q.alt,met});
   return true;
  }
  // Sample the curve at a fixed cadence independent of packet arrivals.
  // Use a finer interval at the vehicle for high zoom and frame smoothing.
  for(let t=start;t<end;){
   const point=model.place(t);
   // Ease a small correction into the end of the line so a handoff
   // doesn't create a kink at the ship or cross the long way at ±180°.
   if(point&&end-t<120){
    const f=1-(end-t)/120,w=f*f*(3-2*f);
    point.lat+=w*(anchor.lat-predicted.lat);
    point.lon=(point.lon+w*((anchor.lon-predicted.lon+540)%360-180)+540)%360-180;
    point.alt+=w*(anchor.alt-predicted.alt);
   }
   if(!append(point,t))return null;
   t+=end-t<60?2:15;
  }
  if(p.projection){
   // Follow exactly the path used to advance the marker in an outage,
   // including the short-term coast correction at the last live fix.
   for(const q of p.projectedPath){
    const t=end+q.dt;
    if(t>=start&&t<p.met&&!append(q,t))return null;
   }
  }
  append(p,p.met);
  return line.length>1?line:null;
 }
 // Use a map-only reconstruction when no long-baseline fit is available.
 // Never infer an orbit from launch, recovery, or an unfiltered globe pixel.
 function reconstructedTrail(p,rows,recorded=false,span=$('communityTrail').value){
  if(span==='received'||!p?.velocity||p.projection||p.stale||p.held||p.dual||p.diverted||
     !(p.filtered||p.phaseFit||p.map===3)||p.phase&&p.phase!=='orbit')return null;
  const known=p.flight===16&&!p.webcastOnly;
  if(known&&(p.met<1576||p.met>=77727))return null;
  if(!known&&p.phase!=='orbit')return null;
  let start=known?1576:p.orbitStart;
  if(!finite(start))start=rows.find(q=>q.phase==='orbit')?.met;
  if(!finite(start))return null;
  for(let i=rows.length-1;i>=0;i--){
   const q=rows[i];
   if(q.met<start)break;
   if(q.met>p.met)continue;
   if(q.phase&&q.phase!=='orbit'||q.flight&&q.flight!==p.flight){
    start=rows[i+1]?.met??p.met;break;
   }
  }
  const turns=span==='all'?Infinity:span==='4'?4:span==='2'?2:1;
  return Orbit.pastOrbit(p,rows,start,turns,recorded);
 }
 function display(coast){
  const panel=$('coastPanel');
  // Keep the controls reachable even after Forecast is switched off.
  const empty=!coast||$('future').getAttribute('aria-pressed')!=='true';
  panel.classList.toggle('layersOnly',empty);
  const heading=empty?'Map layers':coast.origin==='Booster'?'Booster forecast':'Coast forecast';
  if($('coastTitle').textContent!==heading)$('coastTitle').textContent=heading;
  if(empty)return;
  const {sample,impact,points,origin}=coast;
  const km=p=>fmt(p.alt/1000,p.alt<10000?2:1)+' km';
  $('dragLabel').textContent=coast.arcFit?'Full orbit fit · empirical drift':coast.beta?(coast.lift?'Lift + drag':'Drag')+' · β '+fmt(coast.beta)+' kg/m²':'Gravity only';
  const periods=points.at(-1).dt/coast.period;
  const count=Math.round(periods);
  const full=count>=1&&Math.abs(periods-count)<1e-6;
  $('cutoffTime').textContent=coast.burnLimited?'Until planned burn':impact?'No further thrust':full?count+' orbit'+(count===1?'':'s')+' · no thrust':'No further thrust';
  $('cutoffAlt').textContent=impact?'Impact in '+duration(impact.dt):'No impact in '+duration(points.at(-1).dt);
  $('nominalAlt').textContent=impact&&finite(coast.met)?met(Math.round(coast.met+impact.dt)):'';
  const note=coast.banked?'Entry estimate · GPS turn':coast.lift?'Entry estimate · no turn assumed':'Estimated surface crossing · no lift';
  $('coastNote').textContent=coast.modeledBooster?'Modeled booster · no GPS':coast.arcFit?'+'+Math.round(sample.dt)+' s · '+km(sample)+' · orbit fit':origin==='Flight 15 return estimate'?'Flight 15 return model · low confidence':origin==='Webcast globe'?
   (impact?'Globe estimate · low confidence':'+60 s · '+km(sample)+' · globe estimate'):
   impact?(coast.offshore?'Offshore estimate · no booster GPS':coast.nearCatch?'Without thrust or tower support':note):'+60 s · '+km(sample)+' · '+(coast.fit?'GPS fit':origin);
  $('viewImpact').hidden=!impact;
 }
 return {burning,phase,arc,estimate,fittedTrail,reconstructedTrail,display,diagnostics,solution,span,drag,entryFor,entryStep,duration,returning};
})();
