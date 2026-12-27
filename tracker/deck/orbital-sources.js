// OMM GP/SupGP -> SGP4 (TEME). A G31-3 payload is only an early-coast phase proxy.
// All outputs are estimates, isolated from GPS history and measured gauges.
const Orbital=(()=>{
 const rad=Math.PI/180,angle=x=>((x+540)%360)-180,clamp=x=>Math.min(1,Math.max(0,x));
 const smooth=x=>clamp(x)**2*(3-2*clamp(x));
 const norm=v=>Math.hypot(...v),diff=(v,w)=>v.map((x,i)=>x-w[i]);
 const epoch=o=>typeof o?.EPOCH==='string'?Date.parse(o.EPOCH.replace(/Z?$/,'Z'))/1000:NaN;
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
 const out=v=>[v.x,v.y,v.z];
 let data,context,queried=false,stamp='',revision=0,pending=false,lastCheck=0,model=null;
 function valid(o,name){
  return o?.OBJECT_NAME?.trim().toUpperCase()===name&&Number.isFinite(epoch(o))&&
   ['MEAN_MOTION','ECCENTRICITY','INCLINATION','RA_OF_ASC_NODE','ARG_OF_PERICENTER','MEAN_ANOMALY','BSTAR','MEAN_MOTION_DOT','MEAN_MOTION_DDOT'].every(k=>Number.isFinite(o[k]))&&
   Math.abs(o.INCLINATION-30.5)<.35&&Math.abs(o.MEAN_MOTION-16)<.35&&o.ECCENTRICITY>=0&&o.ECCENTRICITY<.02&&
   ['RA_OF_ASC_NODE','ARG_OF_PERICENTER','MEAN_ANOMALY'].every(k=>o[k]>=0&&o[k]<=360);
 }
 // If the server has no product, check the public CORS feed once per
 // CelesTrak update interval. A miss is cached too. No webcast data leaves
 // the browser. choose() still checks the window on every use.
 const directCache=new Map();
 async function publicProduct(type){
  const payload=type==='plan',name=payload?'STARLINK-G31-3 SINGLE':'STARSHIP-16';
  const path=payload?'supplemental/sup-gp.php?FILE=starlink-g31-3&FORMAT=json':'gp.php?NAME=STARSHIP&FORMAT=JSON';
  const key='fleet.f16.gp.v1.'+type,checked=Date.now();
  let entry=directCache.get(key);
  try{const saved=JSON.parse(localStorage.getItem(key));if(saved?.checked>(entry?.checked||0))entry=saved}catch{}
  if(entry&&checked>=entry.checked&&checked-entry.checked<7200000)return valid(entry.value,name)?entry.value:null;
  function remember(value){
   const item={checked,value};
   directCache.set(key,item);
   try{localStorage.setItem(key,JSON.stringify(item))}catch{}
   return value;
  }
  remember(null);
  try{
   const response=await fetch('https://celestrak.org/NORAD/elements/'+path,{
    credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)
   });
   if(response.ok){
    const rows=await response.json();
    if(Array.isArray(rows))return remember(rows.filter(o=>valid(o,name)).sort((a,b)=>epoch(b)-epoch(a))[0]||null);
   }
  }catch{}
  return null;
 }
 async function completeProducts(fresh){
  const now=Date.now()/1000;
  if(fresh.backup||!context||context.hold||(!context.lift&&!context.webcast&&now>context.close))return fresh;
  const t=now-(context.lift||context.target);
  if(t>=77727)return fresh;
  const [plan,ship]=await Promise.all([
   fresh.plan===null?publicProduct('plan'):null,
   fresh.ship===null&&fresh.active&&t>1556?publicProduct('ship'):null
  ]);
  return {...fresh,plan:fresh.plan||plan,ship:fresh.ship||ship,viaBrowser:!!(plan||ship)};
 }
 function project(rec,utc){
  const d=new Date(Math.round(utc*1000)),state=SGP.propagate(rec,d);
  if(!state?.position)return null;
  const theta=SGP.gstime(d),p=SGP.eciToGeodetic(state.position,theta);
  if(!(p.height>140&&p.height<410&&Math.abs(p.latitude)<.57))return null;
  return {lat:p.latitude/rad,lon:p.longitude/rad,alt:p.height*1000,xyz:out(SGP.eciToEcf(state.position,theta))};
 }
 // Public Starlink MEME files give J2000 km and km/s, followed by covariance
 // blocks. Precess to the mean equator of date before rotating to Earth-fixed.
 // Remaining nutation and UT1 errors are small compared with our 20 km gate.
 function earthFixed(r,utc){
  const t=(utc-946728000)/(86400*36525),asec=rad/3600;
  const zeta=(2306.2181*t+.30188*t*t+.017998*t**3)*asec;
  const z=(2306.2181*t+1.09468*t*t+.018203*t**3)*asec;
  const th=(2004.3109*t-.42665*t*t-.041833*t**3)*asec;
  const rotate=([x,y,w],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),w];
  const [x,y,w]=rotate(r,zeta);
  return rotate([x*Math.cos(th)-w*Math.sin(th),y,x*Math.sin(th)+w*Math.cos(th)],z-SGP.gstime(new Date(utc*1000)));
 }
 function corroborate(states,rec,open,zero,now){
  const candidates=[];
  for(const p of states||[]){
   if(!p||p.r?.length!==3||p.v?.length!==3||![...p.r,...p.v,p.id,p.created,p.utc].every(Number.isFinite))continue;
   const t=p.utc-zero;
   if(t<2087||t>10800||p.created<zero+2087||p.created>now+5||p.utc>now+5||
     Math.abs(p.created-p.utc)>900||now-p.created>5400)continue;
   const [x,y,z]=p.r,[u,v,w]=p.v,h=[y*w-z*v,z*u-x*w,x*v-y*u];
   if(norm(p.r)<6550||norm(p.r)>6710||Math.abs(norm(p.v)-7.75)>.2||
     Math.abs(Math.acos(h[2]/norm(h))/rad-30.5)>.28||Math.abs(dot(p.r,p.v))/norm(p.r)>.14)continue;
   const a=project(rec,open+t),b=project(rec,open+t+1);
   if(!a||!b)continue;
   const delta=diff(earthFixed(p.r,p.utc),a.xyz),velocity=diff(b.xyz,a.xyz);
   const offset=dot(delta,velocity)/dot(velocity,velocity);
   if(!Number.isFinite(offset)||Math.abs(offset)>16||norm(diff(delta,velocity.map(x=>x*offset)))>20)continue;
   if(!candidates.some(c=>c.id===p.id))candidates.push({id:p.id,offset,t:Math.max(p.created,p.utc)-zero});
  }
  let best=[];
  for(const a of candidates){
   const agree=candidates.filter(b=>Math.abs(a.offset-b.offset)<3&&Math.abs(a.t-b.t)<900);
   if(agree.length>best.length)best=agree;
  }
  if(best.length<2)return null;
  const shift=best.reduce((v,c)=>v+c.offset,0)/best.length;
  // Small phase refinement only. The satellites separate and can maneuver.
  return {count:best.length,start:Math.max(...best.map(c=>c.t)),shift:Math.max(-3,Math.min(3,shift*.25))};
 }
 function choose(products,ctx,now){
  const {open,close,target,hold,lift}=ctx;
  const zero=lift||target,plan=products?.backup?null:products?.plan,ship=products?.ship;
  const ref=epoch(plan)-3711.81; // G31-3 SINGLE representative epoch relative to its window
  const result={zero,open:ref,hold,expired:!lift&&!ctx.webcast&&now>close};
  if(!hold&&valid(ship,'STARSHIP-16')&&epoch(ship)>=zero+1400&&epoch(ship)<zero+77727&&
    epoch(ship)<=now+60&&now-epoch(ship)<10800&&now-zero<77727){
   result.ship=SGP.json2satrec(ship);result.shipAt=epoch(ship)-zero;result.expired=false;
  }
  // Require the filed window, not just a matching mission name. An old
  // product must not be reused after a reschedule or a held countdown.
  if(hold||result.expired||!valid(plan,'STARLINK-G31-3 SINGLE')||Math.abs(ref-open)>120)return result;
  result.payload=SGP.json2satrec(plan);
  result.correction=corroborate(products.starlink?.states,result.payload,ref,zero,now);
  return result;
 }
 function estimate(m,t){
  if(!m||t<=1576||t>=77727)return null;
  if(m.ship&&t>=m.shipAt&&t-m.shipAt<10800){
   const p=project(m.ship,m.zero+t);
   if(p)return {...p,label:'CelesTrak · Ship 43 orbit',weight:smooth((t-m.shipAt)/210)*smooth((m.shipAt+10800-t)/900)*smooth((77727-t)/1200),direct:true};
  }
  if(!m.payload||t>=10800)return null;
  const c=m.correction,trust=c?smooth((t-c.start)/180)*smooth((c.start+3600-t)/1200):0;
  const p=project(m.payload,m.open+t+(trust?c.shift*trust:0));
  if(!p)return null;
  return {...p,label:trust?'G31-3 + Starlink · payload estimate':'CelesTrak G31-3 · payload estimate',
   weight:smooth((t-1576)/300)*smooth((10800-t)/2700)};
 }
 // For late coast discard the payload's along-track phase. Use r x v from
 // the filed orbit, rotated into the Earth-fixed frame at the current MET.
 // The retimed S42 point supplies only an approximate position along the plane.
 function planePoint(m,r){
  if(!m.payload||r.met<=8100||r.met>=77727)return null;
  const d=new Date(Math.round((m.open+r.met)*1000));
  const state=SGP.propagate(m.payload,d);
  if(!state?.position||!state.velocity)return null;
  const {x,y,z}=state.position,{x:u,y:v,z:w}=state.velocity;
  const n=out(SGP.eciToEcf({x:y*w-z*v,y:z*u-x*w,z:x*v-y*u},SGP.gstime(d)));
  const anchor=out(SGP.geodeticToEcf({latitude:r.lat*rad,longitude:r.lon*rad,height:r.alt/1000}));
  const scale=dot(anchor,n)/dot(n,n);
  const q=diff(anchor,n.map(k=>scale*k));
  if(!q.every(Number.isFinite)||norm(diff(anchor,q))>220)return null;
  const radius=norm(anchor)/norm(q);
  const geo=SGP.eciToGeodetic({x:q[0]*radius,y:q[1]*radius,z:q[2]*radius},0);
  const weight=smooth((r.met-8100)/2700)*smooth((77727-r.met)/1200);
  return {...r,lat:r.lat+(geo.latitude/rad-r.lat)*weight,
   lon:angle(r.lon+angle(geo.longitude/rad-r.lon)*weight),
   referencePhase:true,orbitalSource:'G31-3 plane · S42 timing estimate'};
 }
 function refine(rows,m=model){
  if(!m?.payload&&!m?.ship)return rows;
  return rows.map(r=>{
   if(r.met<=1576||r.met>=77727)return r;
   const p=estimate(m,r.met);
   const base=p?.direct?r:planePoint(m,r)||r;
   if(!p||!p.weight)return base;
   const lon=angle(p.lon-base.lon);
   if(Math.hypot(lon,p.lat-base.lat)>(p.direct?16:3)||Math.abs(p.alt-base.alt)>65000)return base;
   return {...base,lat:base.lat+(p.lat-base.lat)*p.weight,lon:angle(base.lon+lon*p.weight),
     alt:base.alt+(p.alt-base.alt)*p.weight,referencePhase:false,orbitalSource:p.label};
  });
 }
 function rowAt(t){
  if(!model||!forecastRows.length||t<=1576||t>=77727||!Number.isFinite(t))return null;
  const i=forecastRows.findIndex(p=>p.met>=t);
  return forecastRows[i]||null;
 }
 function at(t){return rowAt(t)?.orbitalSource||null}
 function status(){
  if(!model)return;
  const c=model.correction;
  $('orbitState').textContent=model.hold?'Countdown held. Orbital estimates suspended.':model.expired?
   'Window closed. Waiting for a revised attempt or flight data.':
   [model.ship?'Flight 16 orbit available.':'No current Ship 43 elements.',
    model.payload?'G31-3 matched. Early coast uses the payload estimate, then only the planned plane.':queried?'No matched G31-3 elements. Payload estimate off.':'Checking the launch window.',
    data?.viaBrowser&&(model.payload||model.ship)?'Direct CelesTrak lookup.':''].join(' ').trim();
  $('starlinkState').textContent=c?c.count+' compatible satellite orbits. Limited phase adjustment.':
   model.hold||model.expired?'Suspended for this launch window.':queried&&!model.payload?'No G31-3 match. No adjustment.':!data?.active||Date.now()/1000<model.zero+2087?
   'Waiting for payload deployment.':!data.starlink?'No current ephemeris response.':'No corroborated group in the sampled ephemerides.';
 }
 function set(ctx){
  context=ctx;
  const now=Date.now()/1000;
  let m;
  try{m=choose(data,ctx,now)}catch{m={...ctx,zero:ctx.target}}
  const key=JSON.stringify([ctx,m.expired,m.payload&&data.plan,m.ship&&data.ship,m.correction]);
  if(key!==stamp){stamp=key;revision++;model=m}
  status();
 }
 async function refresh(){
  if(pending||Date.now()-lastCheck<115000)return;
  pending=true;lastCheck=Date.now();
  let next=null;
  try{
   const hint=model?.payload&&data?.viaBrowser&&!model.hold&&!model.expired&&Date.now()/1000-model.zero<10800;
   const r=await fetch('/orbit-sources'+(hint?'?matched=1':''),{signal:AbortSignal.timeout(23000)});
   if(r.ok){
    const fresh=await r.json();
    if(fresh&&Math.abs(fresh.checked-Date.now()/1000)<300)next=await completeProducts(fresh);
   }
  }catch{}finally{pending=false}
  // A failed refresh must remove the previous orbit, including its phase
  // correction. Never promote the dated data returned by an older worker.
  data=next;queried=true;
  // Re-evaluate against the latest window even if the request started before a scrub.
  const before=revision;
  updatePlan();
  if(before!==revision){
   if(mode==='live')render();
   Observer.update();
  }
 }
 function live(){
  // Only an exact ship catalog match can start a standalone orbital track.
  // A payload forecast by itself never establishes that the rocket launched.
  const t=Date.now()/1000-model?.zero;
  if(!model?.ship||t<model.shipAt||t>=77727||t-model.shipAt>=10800)return null;
  const p=estimate(model,t);
  return p?.direct?{...p,met:t,estimated:true,id:'ship43',name:'Ship 43 · orbit estimate'}:null;
 }
 return {set,refresh,refine,at,rowAt,live,get revision(){return revision},get context(){return context},
  get available(){return !!(model?.ship||model?.payload)},choose,estimate,earthFixed};
})();
