// Civilian flight visualization only. The public mission timeline supplies
// event times, not a measured booster ephemeris. Intermediate positions,
// nose angles and both endpoints are illustrations. Flight 15 diverted offshore.
const Booster=(()=>{
 const D=Math.PI/180,R=6371000;
 const pad={lat:25.99683,lon:-97.158038,alt:93};
 // Cubic Hermite interpolants return position and its time derivative.
 function sample(keys,t){
  for(let i=1;i<keys.length;i++){
   const [t0,y0,v0]=keys[i-1],[t1,y1,v1]=keys[i];
   if(t>t1)continue;
   if(t===t1)return [y1,v1];
   const dt=t1-t0,x=(t-t0)/dt,s=(y1-y0)/dt,a=3*s-2*v0-v1,b=v0+v1-2*s;
   return [y0+dt*x*(v0+x*(a+x*b)),v0+x*(2*a+3*b*x)];
  }
  return [keys.at(-1)[1],0];
 }
 function build(rows,isPlan=false){
  const split=isPlan?140:144,start=isPlan?145:146,end=182,burn=isPlan?364:370,finish=isPlan?389:390;
  if(!rows?.length)return [];
  const anchor=rows.find(p=>Number.isFinite(p.gps)&&Number.isFinite(p.met));
  const first=recordedShip(rows,split,0);
  if(!anchor||!first?.velocity||!first.fit)return [];
  const epoch=anchor.gps-anchor.met;
  const lat0=pad.lat*D,lat1=first.lat*D,dLon=(first.lon-pad.lon)*D;
  const n=Math.cos(lat0)*Math.sin(lat1)-Math.sin(lat0)*Math.cos(lat1)*Math.cos(dLon);
  const e=Math.cos(lat1)*Math.sin(dLon);
  const az=Math.atan2(e,n),range=R*Math.asin(Math.hypot(n,e));
  const v0=first.velocity.horizontal*R/(R+first.alt),z0=first.velocity.vz;
  const dt=start-split;
  // Flight 15 HUD readings at +197 s and +302 s constrain the return
  // profile. The same broad shape is used as a proxy in the Flight 16 plan.
  const t1=197,t2=302;
  const h1=89400,h2=61600,w1=226,w2=-739;
  const u1=Math.sqrt((1742/3.6)**2-w1*w1)*R/(R+h1);
  const u2=Math.sqrt((3229/3.6)**2-w2*w2)*R/(R+h2);
  // B22 diverted to the Gulf. Only the outcome is established. A 5 km
  // along-track offset and a roughly 6:30 splash are for illustration.
  // The linked Flight 15 frame at 6:21 reports 0.6 km altitude.
  const heights=isPlan?[[finish-6,181,-31],[finish,pad.alt,0]]:
    [[381,600,-100],[finish,0,-55]];
  // Both scenarios approach an offshore corridor. The final bend is
  // illustrative, not a measured turn point or a published flight path.
  const fork=345;
  const distances=isPlan?[[burn,1530,-142],[finish-6,9,-3],[finish,0,0]]:
    [[burn,5260,-42],[381,5020,-7],[finish,5000,0]];
  const transverse=[[split,0,0],[t2,0,0],[fork,1300,0],
    ...(isPlan?[[burn,1060,-68],[finish-6,11,-4],[finish,0,0]]:[[finish,1300,0]])];
  const h=[[split,first.alt,z0],[start,first.alt+dt*(z0-4.8*dt),z0-9.6*dt],
   [end,h1-15*w1-4.8*15**2,w1+9.6*15],[t1,h1,w1],[t2,h2,w2],
   [burn-36,33300,-1060],[burn-19,15300,-1000],[burn,2550,-236],
   ...heights];
  // Local along-track and cross-track components in metres.
  // There is no claim that a speed gauge alone determines the heading.
  const r2=27200,r1=r2+(t2-t1)*(u1+u2)/2;
  const dist=[[split,range,v0],[start,range+dt*v0,v0],[end,r1+15*u1,-u1],
   [t1,r1,-u1],[t2,r2,-u2],[328,13700,-435],[fork,7300,-305],...distances];
  const pose=[[split,90-first.fit.path,0],[start+3,-77,0],[end,-78,0],[t1,-66,0],
   [t1+40,-40,0],[t2,17,0],[burn-20,13,0],[burn,3,0],[finish-8,0,0]];
  const points=[];
  for(let t=split;t<=finish+20;t++){
   const splash=!isPlan&&t>=finish;
   const [alt,vz]=splash?[0,0]:sample(h,t),[s,v]=sample(dist,t);
   const [x,dx]=sample(transverse,t),arc=Math.hypot(s,x)/R;
   const radial=az+Math.atan2(x,s);
   const lat=Math.asin(Math.sin(lat0)*Math.cos(arc)+Math.cos(lat0)*Math.sin(arc)*Math.cos(radial));
   const dl=Math.atan2(Math.sin(radial)*Math.sin(arc)*Math.cos(lat0),Math.cos(arc)-Math.sin(lat0)*Math.sin(lat));
   const outbound=Math.atan2(Math.sin(dl)*Math.cos(lat0),Math.sin(lat)*Math.cos(lat0)*Math.cos(dl)-Math.cos(lat)*Math.sin(lat0));
   const bearing=((outbound-radial+az+Math.atan2(dx,v))/D+720)%360;
   const horizontal=Math.hypot(v,dx)*(1+alt/R),speed=Math.hypot(horizontal,vz);
   const velocity={horizontal,bearing:horizontal>.001?bearing:null,vz};
   const leg=t<fork?'Offshore approach':isPlan?'Tower dogleg':'Offshore divert';
   const fit={...velocity,speed,path:speed>0?Math.atan2(vz,horizontal)/D:null,reference:'Illustrative '+leg.toLowerCase()};
   points.push({lat:lat/D,lon:pad.lon+dl/D,alt,met:t,gps:epoch+t,
    id:isPlan?'booster23':'booster22',name:isPlan?'Booster 23 · est.':splash?'Splashdown · est.':'Booster 22 · est.',
    offshore:!isPlan,splash,leg,range:arc*R,
    dual:true,estimated:true,reference:fit.reference,speed,velocity,fit,pose:sample(pose,t)[0]});
  }
  return points;
 }
 return {build};
})();

const StagePair=(()=>{
 const tables=new WeakMap();
 let focus='S';
 function read(full,t){
  const idx=Math.floor(t-full[0]?.met),a=full[idx],b=full[idx+1];
  if(!a)return null;
  const f=t-a.met,point={...a};
  if(b&&f>0&&!b.splash){
   for(const k of ['lat','lon','alt','range','speed','pose','gps'])point[k]+=f*(b[k]-a[k]);
   point.met=t;
   // Blend velocity components, including through the boostback reversal.
   const d=Math.PI/180,u=a.velocity,v=b.velocity;
   const mix=fn=>(1-f)*fn(u)+f*fn(v);
   const east=mix(w=>w.horizontal*Math.sin(w.bearing*d)),north=mix(w=>w.horizontal*Math.cos(w.bearing*d));
   const horizontal=Math.hypot(east,north),vz=mix(w=>w.vz);
   point.velocity={horizontal,vz,bearing:horizontal>.001?(Math.atan2(east,north)/d+360)%360:null};
   point.speed=Math.hypot(horizontal,vz);
   point.fit={...a.fit,...point.velocity,speed:point.speed,path:point.speed>0?Math.atan2(vz,horizontal)/d:null};
  }
  return {point,trail:[...full.slice(0,idx),point],future:full.slice(idx,idx+61)};
 }
 function get(t,plan,linked=false){
  const data=plan?forecastRows:recording;
  if(!data.length||!finite(t)||t<(plan?140:144)||t>=(plan?410:411))return null;
  // A linked Flight 15 webcast uses the same three-second shift as
  // recordedShip, including the shared position at separation.
  const key=linked&&!plan?'cast':'plain';
  if(!tables.has(data))tables.set(data,{});
  const table=tables.get(data);
  if(!table[key]){
   const rows=key==='cast'?data.map(p=>({...p,met:p.met+3})):data;
   table[key]=Booster.build(rows,plan);
  }
  return read(table[key],t);
 }
 let lastLive=null;
 function fromLive(t,history){
  if(!finite(t)||t<140||t>=410||!history?.length)return null;
  const samples=history.filter(p=>[p.gps,p.met,p.alt,p.lat,p.lon].every(finite)&&!p.estimated&&!p.held&&
    Math.abs(p.met-140)<=65&&history.at(-1).gps-p.gps<=365);
  if(samples.length<2||samples[0].met>=140||samples.at(-1).met<140)return null;
  const key=samples.map(p=>[p.gps,p.met,p.lat,p.lon,p.alt].join('/')).join('|');
  if(key!==lastLive?.key)lastLive={key,full:Booster.build(samples,true)};
  return read(lastLive.full,t);
 }
 // The model supplies horizontal position only when no booster fix exists.
 // A measured altitude or speed may refine it without becoming a GPS fix.
 function refine(pair,h,s,fit){
  if(!pair||pair.point.splash)return pair;
  const point={...pair.point};
  if(finite(h)&&h>=0&&h<200)point.alt=h*1000;
  if(finite(s)&&s>=0&&s<15000)point.speed=s/3.6;
  const a=finite(fit?.path)?fit.path:point.fit.path;
  if(finite(a)){
   const vz=point.speed*Math.sin(a*Math.PI/180),horizontal=point.speed*Math.cos(a*Math.PI/180);
   point.velocity={...point.velocity,vz,horizontal};
   point.fit={...point.fit,...point.velocity,path:a,speed:point.speed};
  }
  return {...pair,point,trail:[...pair.trail.slice(0,-1),point]};
 }
 // These are individual webcast gauge observations, not a position
 // series. The speed at +381 in the old panel came from the model.
 const readings=new Map([[197,{h:89.4,s:1742}],[275,{h:78,s:2477}],
  [302,{h:61.6,s:3229}],[381,{h:.6,s:null}]]);
 function remember(q){
  if(!q.dual||q.mission!==15||!finite(q.seconds)||q.seconds<144||q.seconds>410)return;
  const t=Math.floor(q.seconds),prev=readings.get(t);
  const h=q.alt,s=q.speed;
  if(!finite(h)&&!finite(s))return;
  readings.set(t,{h:finite(h)?h:prev?.h??null,s:finite(s)?s:prev?.s??null});
 }
 function samples(t){
  return [...readings].filter(([at])=>at<=t).sort((a,b)=>a[0]-b[0])
   .map(([gps,v])=>({...v,gps,alt:finite(v.h)?v.h*1000:null}));
 }
 function gauges(h,s){
  const label=$('boosterGauges');
  const text=[finite(h)?fmt(h,1)+' km':'',finite(s)?fmt(s)+' km/h':''].filter(Boolean).join(' · ');
  if(label.textContent!==text)label.textContent=text;
  label.hidden=!text;
 }
 function showReadings(t,replay,sample,standalone=false){
  const data=replay?samples(t):sample?[{...sample,gps:sample.met,alt:finite(sample.h)?sample.h*1000:null}]:[],last=data.at(-1);
  const stamp=last?met(last.gps):null;
  $('dataTitle').textContent=replay?'BOOSTER 22 · WEBCAST':sample?'BOOSTER 23 · API':'SUPER HEAVY';
  $('vehicle').replaceChildren(new Option(replay?'Booster 22':'Booster 23',''));
  $('vehicle').dataset.list='booster-readings';$('vehicle').disabled=true;
  $('metrics').innerHTML=metric('Altitude',finite(last?.h)?fmt(last.h,1):'N/A',finite(last?.h)?'km':'')+
    metric('Speed',finite(last?.s)?fmt(last.s):'N/A',finite(last?.s)?'km/h':'');
  $('technical').innerHTML=rows({...(stamp?{'Last reading':stamp}:{}),'Booster position':'Unavailable','Map':standalone?'No position':replay?'Ship 42':'Ship 43'});
  $('feedNote').textContent=standalone?'Latest booster readings. No position was provided.':sample?'Booster readings without coordinates. The map follows Ship 43.':last?'Recorded webcast sample at '+stamp+'. Link the Flight 15 webcast for more readings.':
    'No booster fix. Link the webcast to read Super Heavy altitude and speed.';
  Model.split(null);Model.follow('B');Model.align(null);Model.reference(null,'B');
  $('poseInfo').textContent='Booster attitude unavailable';
  return data;
 }
 function switcher(show){
  $('stageSwitch').hidden=!show;
  if(!show)gauges(null,null);
  if(!show)focus='S';
  $('followShip').setAttribute('aria-pressed',String(focus==='S'));
  $('followBooster').setAttribute('aria-pressed',String(focus==='B'));
 }
 function select(key){
  focus=key;
  if(mode==='live'){
   const actual=feed.find(p=>(key==='B'?LiveSky.booster(p.id):LiveSky.ship(p.id))&&ageFix(p)<=bridgeSeconds);
   if(actual){vehicle=actual.id;modelChoice=''}
  }
  if(Cast.linked()){
   $('feedStage').value=key;$('feedStage').onchange();
  }
  render(true);Globe.retarget()
 }
 $('followShip').onclick=()=>select('S');$('followBooster').onclick=()=>select('B');
 // Use only this booster's instantaneous state. A separation marker,
 // range envelope, or planned landing site alone provides no velocity.
 function forecast(b,t,v=b?.velocity||b?.fit){
  if(!b||!v||b.held||b.stale||b.expired||b.caught||b.splash||b.diverted||
     !finite(t)||!finite(b.met)||Math.abs(t-b.met)>=2||b.alt<=100||
     ![b.lat,b.lon,b.alt,v.horizontal,v.vz].every(finite)||v.horizontal<0||
     v.horizontal>=3&&!finite(v.bearing))return null;
  const route=Cutoff.estimate({...b,dual:true},t,v,'Booster');
  if(!route?.impact)return null;
  return {...route,modeledBooster:!!(b.illustrative||b.leg&&b.leg!=='GPS')};
 }
 function camera(p,t){
  if(p.offshore)return {target:p,t,split:1,pitch:90-p.pose,offshore:true,
   title:p.splash?'Gulf splashdown · est.':'Booster 22 · est.',returning:p.alt<15000&&t>310,
   range:p.range,note:p.splash?'Splashdown · location approximate':p.leg+' · estimated'};
  return {target:p,t,split:1,pitch:finite(p.pose)?90-p.pose:null,title:p.leg==='GPS'?p.name:'Booster · est.',returning:p.alt<15000&&t>310,range:p.range,note:p.leg==='GPS'?p.reference||'Booster GPS':p.leg+' · estimated'};
 }
 return {get,fromLive,refine,forecast,remember,samples,gauges,showReadings,switcher,camera,get focus(){return focus},set focus(value){focus=value}};
})();
