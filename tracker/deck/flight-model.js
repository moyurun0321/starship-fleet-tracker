// Geographic illustrations for gaps in a public broadcast. All input times
// are elapsed seconds, all distances metres except output fields ending in Km.
// This module never writes to its inputs or fabricates a GPS timestamp.
const FlightModel=(()=>{
 const R=6371000,D=Math.PI/180,finite=Number.isFinite;
 const wrap=x=>((x%360+540)%360)-180,angle=x=>wrap(x)<0?wrap(x)+360:wrap(x);
 const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
 const norm=p=>Math.hypot(p.x,p.y),course=p=>angle(Math.atan2(p.x,p.y)/D);
 const valid=p=>p&&finite(p.lat)&&Math.abs(p.lat)<=90&&finite(p.lon)&&Math.abs(p.lon)<=180;
 const site=p=>valid(p)&&(p.alt==null||finite(p.alt)&&p.alt>=-500&&p.alt<=6000);
 const cache=new WeakMap();
 // Spherical azimuthal equidistant coordinates keep heading and range
 // relative to a site across both the date line and latitude changes.
 function local(origin,p){
  const a=origin.lat*D,b=p.lat*D,l=wrap(p.lon-origin.lon)*D;
  const x=Math.cos(b)*Math.sin(l),y=Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(l);
  const m=Math.hypot(x,y),dot=Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(l);
  if(m<1e-13)return {x:0,y:dot<0?Math.PI*R:0};
  const k=R*Math.atan2(m,dot)/m;
  return {x:x*k,y:y*k};
 }
 function map(origin,p){
  const a=origin.lat*D,b=course(p)*D,r=norm(p)/R;
  const lat=Math.asin(clamp(Math.sin(a)*Math.cos(r)+Math.cos(a)*Math.sin(r)*Math.cos(b),-1,1));
  return {lat:lat/D,lon:wrap(origin.lon+Math.atan2(Math.sin(b)*Math.sin(r)*Math.cos(a),Math.cos(r)-Math.sin(a)*Math.sin(lat))/D)};
 }
 function rotate(p,degrees){
  const a=degrees*D;
  return {x:p.x*Math.cos(a)+p.y*Math.sin(a),y:p.y*Math.cos(a)-p.x*Math.sin(a),alt:p.alt};
 }
 function timing(input={}){
  const split=input.split??141,boostback=input.boostback??split+5;
  return {split,boostback,boostbackEnd:input.boostbackEnd??boostback+37,
   cutoff:input.cutoff??split+348,landing:input.landing??(input.phase==='booster'?split+249:null)};
 }
 function curve(a,b,va,vb,d,f){
  return a+(b-a)*f*f*(3-2*f)+d*f*(1-f)*((1-f)*va-f*vb);
 }
 // Shape-preserving interpolation through the actual archived GPS rows.
 function profile(data,origin){
  const keys=data.map(p=>({...local(origin,p),alt:p.alt-origin.alt,t:p.met}));
  for(let i=0;i<keys.length;i++){
   const a=keys[i-1],b=keys[i],c=keys[i+1];
   b.slope={};
   for(const k of ['x','y','alt']){
    const u=a?(b[k]-a[k])/(b.t-a.t):0,v=c?(c[k]-b[k])/(c.t-b.t):0;
    b.slope[k]=u*v>0?2*u*v/(u+v):0;
   }
  }
  return t=>{
   const i=keys.findIndex(p=>p.t>=t),b=keys[i];
   if(!b||t<keys[0].t)return null;
   if(i===0)return {...b};
   const a=keys[i-1],d=b.t-a.t;
   if(d>65)return null;
   const out={};
   for(const k of ['x','y','alt'])out[k]=curve(a[k],b[k],a.slope[k],b.slope[k],d,(t-a.t)/d);
   return out;
  };
 }
 function template(rows){
  if(!Array.isArray(rows)||!rows.length)return null;
  const cached=cache.get(rows);
  if(cached?.count===rows.length)return cached;
  const data=rows.map(p=>Array.isArray(p)?{met:p[0],alt:p[1],lat:p[2],lon:p[3]}:p)
   .filter(p=>valid(p)&&finite(p.met)&&finite(p.alt)&&!p.illustrative)
   .sort((a,b)=>a.met-b.met).filter((p,i,a)=>!i||p.met>a[i-1].met);
  const pad=data.findLast(p=>p.met<=0);
  if(!pad||!data.length)return null;
  const up=profile([{...pad,met:0},...data.filter(p=>p.met>0&&p.met<560)],pad);
  const end=data.findIndex(p=>p.met>600&&p.alt<140&&p.alt>=0);
  const rest=data[end];
  const tail=rest?data.slice(0,end+1).filter(p=>p.met>=rest.met-850):[];
  const down=tail.length>=4?profile(tail,rest):null;
  const result={up,down,rest,count:rows.length};
  cache.set(rows,result);
  return result;
 }
 // Approximate time on the descending branch from observed height. No
 // assumption is made about how long the current mission stayed in orbit.
 function timeAtHeight(ref,h){
  let a=ref.rest.met-810,b=ref.rest.met;
  if(!ref.down(a)||ref.down(a).alt<h)return null;
  for(let i=0;i<24;i++){
   const t=(a+b)/2,p=ref.down(t);
   if(!p)return null;
   if(p.alt>h)a=t;else b=t;
  }
  return b;
 }
 // A kinematic sketch. Preserve the common ascent position and tangent
 // through staging, turn during boostback, taper motion at the selected
 // endpoint. No measured booster trajectory is implied by ship GPS.
 function boosterPath(up,target,z,times){
  const {split,boostback:start,boostbackEnd:end,landing}=times;
  if(!(split<start&&start<end&&end+40<landing&&landing-split<=600))return null;
  const a=up(split),pre=up(split-.5);
  if(!a||!pre)return null;
  const v={x:2*(a.x-pre.x),y:2*(a.y-pre.y),alt:2*(a.alt-pre.alt)};
  const dt=start-split,d=end-start;
  const b={x:a.x+dt*v.x,y:a.y+dt*v.y,alt:a.alt+dt*(v.alt-4.8*dt)};
  const dx=target.x-b.x,dy=target.y-b.y,l=Math.hypot(dx,dy);
  if(l>350000)return null;
  const k=Math.min(440,l/(landing-end))/Math.max(l,1);
  const w={x:dx*k,y:dy*k,alt:340};
  const c={x:b.x+(v.x+w.x)*d/2,y:b.y+(v.y+w.y)*d/2,alt:b.alt+d*(v.alt-9.6*dt+w.alt)/2};
  const stationary={x:0,y:0,alt:0};
  const span=landing-end,dx1=target.x-c.x,dy1=target.y-c.y;
  const knots=[
   [split,a,v],[start,b,{...v,alt:v.alt-9.6*dt}],[end,c,w],
   [end+span*.58,{x:c.x+.72*dx1,y:c.y+.72*dy1,alt:z+.69*(c.alt-z)},
    {x:1.35*dx1/span,y:1.35*dy1/span,alt:-1.65*(c.alt-z)/span}],
   [end+span*.89,{x:c.x+.977*dx1,y:c.y+.977*dy1,alt:z+.03*(c.alt-z)},
    {x:.33*dx1/span,y:.33*dy1/span,alt:-.54*(c.alt-z)/span}],
   [landing,{...target,alt:z},stationary]];
  return t=>{
   const i=knots.findIndex(k=>k[0]>=t);
   if(i===0&&t===split)return a;
   if(i<=0)return null;
   const [t0,p,u]=knots[i-1],[t1,q,w]=knots[i],r={};
   for(const k of ['x','y','alt'])r[k]=curve(p[k],q[k],u[k],w[k],t1-t0,(t-t0)/(t1-t0));
   return r;
  };
 }
 const none=label=>({point:null,envelope:null,uncertaintyKm:null,label});
 function observation(p,t){
  return valid(p)&&finite(p.met)&&p.met<=t&&t-p.met<=40&&!p.estimated&&!p.illustrative&&
   !p.stale&&!p.held&&!p.proxy&&!p.returnModel;
 }
 function estimate(rows,input={}){
  const {phase,t,pad,alt,speed,heading,azimuth,inclination}=input;
  const returning=phase==='return',booster=phase==='booster';
  if(!finite(t)||t<0||!['ascent','booster','return'].includes(phase))return none('Outside modeled phase');
  if(input.diverted||input.diversion||input.caught||input.hold)return none('Illustration suspended');
  const fix=observation(input.fix,t)?input.fix:null;
  if(fix?.met===t)return none('Use observed position');
  const times=timing(input),{split,cutoff,landing}=times;
  const origin=returning?input.shipTarget:pad;
  if(!site(origin)||booster&&!site(input.boosterTarget))return none('Site not established');
  if(booster&&![landing,times.boostback,times.boostbackEnd].every(finite))return none('Invalid stage timing');
  if(!returning&&(![split,cutoff].every(finite)||split<75||split>260||cutoff<=split||
     (booster?!(t>=split&&t<=landing):t>cutoff)))return none('Outside modeled phase');
  if(alt!=null&&(!finite(alt)||alt<0||alt>400000)||speed!=null&&(!finite(speed)||speed<0||speed>9000))
   return none('Invalid gauges');
  const ref=template(rows);
  if(!ref)return none('Reference unavailable');
  const z=origin.alt??0,age=fix?t-fix.met:0;
  // Keep the actual split if observed. A plausible published Max Q can
  // retime the reference climb without modifying any measured timestamps.
  const peak=input.maxQ;
  function ascentTime(s){
   if(s>split)return 141+348*(s-split)/(cutoff-split);
   if(!finite(peak)||peak<.25*split||peak>.65*split)return 141*s/split;
   return s<=peak?58*s/peak:58+83*(s-peak)/(split-peak);
  }
  const up=s=>ref.up(ascentTime(s));
  let start=booster?split:0,finish=booster?landing:cutoff,downTime;
  if(returning){
   if(!ref.down)return none('Descent reference unavailable');
   if(finite(landing)&&(t>landing||t<landing-720)||finite(alt)&&alt-z>65000)
    return none('Outside terminal approach');
   downTime=finite(alt)?timeAtHeight(ref,Math.max(0,alt-z)):
    finite(landing)?ref.rest.met+t-landing:null;
   if(!finite(downTime))return none('Need descent altitude or arrival time');
   start=t-720;finish=t+ref.rest.met-downTime;
  }
  const nominal=s=>returning?ref.down(downTime+s-t):up(s);
  const splitPoint=up(split),base=nominal(booster?split:t);
  if(!base||!returning&&!splitPoint)return none('Reference gap');
  const target=booster?local(pad,input.boosterTarget):null;
  function route(rotation){
   const at=s=>{
    const p=nominal(s);
    if(!p)return null;
    return rotate({...p,alt:p.alt+z},rotation);
   };
   return booster?boosterPath(at,target,input.boosterTarget.alt??0,times):at;
  }
  const originAngle=!returning?course(splitPoint):0;
  const observed=fix&&local(origin,fix);
  let rotation=null,learned=false;
  if(!returning&&finite(azimuth))rotation=azimuth-originAngle;
  // A site-to-fix bearing is usually better conditioned than a short
  // difference of noisy fixes. Never use the outbound ship as the booster.
  // A prior fix can resolve the plane after its position has expired.
  // Use it only for rotation, never as a present-day translation.
  const cue=input.orientationFix;
  if(observation(cue,cue?.met)&&cue.met<t&&t-cue.met<=360&&(!booster||cue.met<=split)){
   const p=nominal(cue.met),relative=local(origin,cue);
   if(p&&norm(relative)>10000&&norm(p)>10000&&Math.abs(norm(relative)-norm(p))<Math.max(10000,norm(p)*.35)){
    rotation=course(relative)-course(p);learned=true;
   }
  }
  if(fix&&norm(observed)>500&&(!booster||fix.met<=split)){
   const p=nominal(fix.met);
   if(p&&norm(p)>500){rotation=course(observed)-course(p);learned=true}
  }
  const prior=fix&&observation(input.prior,fix.met)&&fix.met-input.prior.met>=1?input.prior:null;
  const delta=prior?local(prior,fix):null;
  const bearing=finite(heading)?heading:finite(fix?.velocity?.bearing)?fix.velocity.bearing:
    delta&&norm(delta)>500?course(delta):null;
  if(!finite(rotation)&&finite(bearing)&&(!booster||t<=times.boostback)){
   const stamp=booster?split:t;
   let a=nominal(Math.max(start,stamp-.5)),b=nominal(Math.min(finish,stamp+.5));
   if(returning&&a&&b&&Math.hypot(b.x-a.x,b.y-a.y)<.5)a=nominal(stamp-30);
   if(a&&b&&Math.hypot(b.x-a.x,b.y-a.y)>.01){
    rotation=bearing-course({x:b.x-a.x,y:b.y-a.y});learned=true;
    // Converge on the heading at the vehicle, not the heading in the
    // tangent plane of a distant landing site.
    for(let i=0;i<4;i++){
     const x=map(origin,rotate(a,rotation)),y=map(origin,rotate(b,rotation));
     rotation+=wrap(bearing-course(local(x,y)));
    }
   }else if(!returning&&stamp===0){rotation=bearing-originAngle;learned=true}
  }
  // For a booster already returning, use a measured fix to choose the
  // orientation. Late points close to the target do not determine it.
  if(booster&&fix&&fix.met>split&&norm(local(input.boosterTarget,fix))>3000&&!finite(rotation)){
   let best=Infinity;
   for(let r=0;r<360;r+=4){
    const p=route(r)?.(fix.met);
    if(!p)continue;
    const d=Math.hypot(p.x-observed.x,p.y-observed.y);
    if(d<best){best=d;rotation=r;learned=true}
   }
  }
  // Use the original reference track without rotating it when the caller
  // explicitly permits a same-pad approximation. A measured course wins.
  const borrowed=phase==='ascent'&&input.allowReferenceCourse===true&&!finite(rotation);
  if(borrowed)rotation=0;
  // A safety corridor supplies a rough outbound axis only. Never let it
  // override a published course, observations or a measured velocity.
  const corridor=phase==='ascent'&&!finite(rotation)&&finite(input.corridor?.bearing)?input.corridor:null;
  if(corridor)rotation=corridor.bearing-originAngle;
  // Inclination alone has two branches and ignores steering and Earth
  // rotation. Display possible bearings only, never select one as a fix.
  if(!finite(rotation)){
   const bearings=[];
   if(!returning&&finite(inclination)&&inclination>=0&&inclination<=180){
    const s=Math.cos(inclination*D)/Math.cos(pad.lat*D);
    if(Math.abs(s)<=1){
     const b=Math.asin(s)/D;
     bearings.push(angle(b));
     if(Math.abs(wrap(180-2*b))>.01)bearings.push(angle(180-b));
    }
   }
   const ranges=[];
   for(let r=0;r<360;r+=booster?15:360){
    const p=route(r)?.(t);
    if(p)ranges.push(norm(p)/1000);
   }
   if(!ranges.length)return none('Reference gap');
   const spread=Math.max(returning?3:booster?5:.2,Math.max(...ranges)*(booster?.32:returning?.3:.18));
   const sector=phase==='ascent'&&pad.id==='lc-39a'?LaunchCorridor.limits(pad.id):null;
   const envelope={center:{lat:origin.lat,lon:origin.lon},innerKm:Math.max(0,Math.min(...ranges)-spread),
    outerKm:Math.max(...ranges)+spread,bearings};
   if(sector){
    envelope.sector=sector;
    envelope.bearings=bearings.filter(b=>b>=sector[0]&&b<=sector[1]);
   }
   return {point:null,envelope,uncertaintyKm:envelope.outerKm,
    label:sector?'FAA launch sector · '+sector.join('° to ')+'°':bearings.length?'Possible directions · inclination only':'Heading unknown · possible range'};
  }
  const at=route(rotation),p=at?.(t);
  if(!p)return none('Reference gap');
  // Apply an observed offset once. A mismatch beyond the scenario
  // tolerance invalidates this route instead of forcing an arrival.
  let mismatch=0;
  const anchor=fix&&fix.met>=start?at(fix.met):null;
  if(anchor){
   const dx=observed.x-anchor.x,dy=observed.y-anchor.y;
   mismatch=Math.hypot(dx,dy);
   const allowance=booster?45000:Math.max(5000,.45*norm(anchor));
   if(mismatch>allowance)return none('Observation conflicts with route');
   const weight=returning||booster?clamp((finish-t)/Math.max(1,finish-fix.met),0,1):1;
   p.x+=dx*weight;p.y+=dy*weight;
  }
  const maxHeightError=Math.max(booster?16000:3500,.32*Math.max(0,p.alt));
  if(finite(alt)&&Math.abs(alt-p.alt)>maxHeightError)return none('Altitude conflicts with route');
  const q=map(origin,p);
  const a=at(Math.max(start,t-.5)),b=at(Math.min(finish,t+.5));
  const dt=Math.min(finish,t+.5)-Math.max(start,t-.5);
  let velocity=null;
  if(a&&b&&dt>0){
   const d=local(map(origin,a),map(origin,b)),h=norm(d)/dt*(1+p.alt/R),v=(b.alt-a.alt)/dt;
   const refSpeed=Math.hypot(h,v),s=finite(speed)?speed:
    t===0&&!returning||t===finish&&(booster||returning)?0:refSpeed;
   if(finite(speed)&&Math.abs(s-refSpeed)>Math.max(booster?1200:350,.5*refSpeed))
    return none('Speed conflicts with route');
   const horizontal=refSpeed?s*h/refSpeed:0,vz=refSpeed?s*v/refSpeed:0;
   velocity={bearing:horizontal>.5?course(d):null,horizontal,vz,speed:s,path:s>.1?Math.atan2(vz,horizontal)/D:null};
  }
  // Scenario allowances, not empirical confidence intervals. Include
  // course dispersion, profile mismatch, stale anchor and timing error.
  const distance=returning?norm(p):booster?norm(local(input.boosterTarget,q)):norm(p);
  const spreadAngle=clamp(finite(input.headingUncertainty)?input.headingUncertainty:corridor?corridor.spread:borrowed?15:learned?12:7,1,90);
  const timingError=returning?(finite(alt)?3:20):booster?10:input.split==null?4:1;
  const floor=returning?3:booster?5:.2;
  const uncertaintyKm=Math.max(floor,Math.hypot(distance*Math.sin(spreadAngle*D),
   distance*(booster?.25:returning?.2:.08),mismatch,age*40,
   (velocity?.horizontal??0)*timingError)/1000);
  const label=corridor?(corridor.local?'Pasted notice':'USCG corridor')+' · est. '+corridor.bearing+'°':
   borrowed?'Ascent estimate · Flight 15 course':(booster?'Booster return':returning?'Ship approach':'Ascent')+' · illustrative';
  const point={...q,met:t,alt:finite(alt)?alt:p.alt,dual:booster,estimated:true,illustrative:true,
   name:booster?'Super Heavy':!returning&&t<split?'Starship stack':'Starship',
   id:booster?'booster-illustration':'ship-illustration',reference:label,uncertaintyKm,
   speed:velocity?.speed??null,velocity,fit:velocity};
  return {point,envelope:null,uncertaintyKm,label};
 }
 return {estimate,timing};
})();
