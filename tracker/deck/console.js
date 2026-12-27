'use strict';
const $=k=>document.getElementById(k),all=s=>[...document.querySelectorAll(s)];
const ico={camera:'M3 9V5h4l2-2h6l2 2h4v14H3V9 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',restore:'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5',pin:'M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13M15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',target:'M3 12h4m10 0h4M12 3v4m0 10v4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',plus:'M4 12h16M12 4v16',minus:'M4 12h16',reset:'M3 4v6h6M3 10a9 9 0 1 1 1 7',turn:'M4 8Q1 10 2 13Q4 18 12 18C25 18 26 6 9 6M12 3 9 6l3 3M12 12v2',settings:'M3 6h4m4 0h10M3 18h10m4 0h4M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',expand:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',x:'M5 5l14 14M5 19 19 5',play:'M6 3l14 9-14 9z',pause:'M8 5v14M16 5v14',cast:'M3 10V5h18v14h-7M3 14q6 0 6 6M3 18q2 0 2 2'};
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+ico[k]+'"/></svg>';
for(let b of all('[data-icon]')){b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon));if(b.title)b.setAttribute('aria-label',b.title)}
const V=(a,b,c)=>Math.max(b,Math.min(c,a)),wrap=a=>((a+540)%360+360)%360-180;
const finite=x=>typeof x==='number'&&Number.isFinite(x),num=x=>x==null||x===''||!['string','number'].includes(typeof x)||!Number.isFinite(+x)?null:+x;
const fmt=(n,places=0)=>finite(n)?n.toLocaleString('en-US',{minimumFractionDigits:places,maximumFractionDigits:places}):'N/A';
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const gpsSec=315964800-18,when=p=>p?.gps==null?null:(p.gps+gpsSec)*1000;
const deviceZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const localLabel=deviceZone==='UTC'?'Device time':deviceZone.replaceAll('_',' ');
const twoDigits=n=>String(n).padStart(2,'0');
// Use the local offset of each event, including dates across DST changes.
function localStamp(ms,seconds=true){
 if(!finite(ms)||Math.abs(ms)>=8.64e15)return 'Time unknown';
 const d=new Date(ms);
 return d.getFullYear()+'-'+twoDigits(d.getMonth()+1)+'-'+twoDigits(d.getDate())+' '+
    twoDigits(d.getHours())+':'+twoDigits(d.getMinutes())+(seconds?':'+twoDigits(d.getSeconds()):'');
}
const stamp=ms=>localStamp(ms)+' local';
function milestoneList(title,events,launchMs,clickable=false){
 const dated=finite(launchMs);
 const head='<h3>'+esc(title)+'</h3><div class="eventZone">'+(dated?'Device time · '+esc(localLabel):'Launch time unconfirmed')+'</div>';
 return head+events.map(({seconds:t,label})=>{
  const at=dated?localStamp(launchMs+t*1000):null;
  const row='<time>'+met(t)+'</time><span>'+esc(label)+'</span>'+
     (at?'<time class="wallClock">'+at.slice(11)+'<small>'+at.slice(0,10)+'</small></time>':'');
  return (typeof clickable==='function'?clickable(t):clickable)?'<button class="eventRow jumpEvent" data-at="'+t+'">'+row+'</button>':'<div class="eventRow">'+row+'</div>';
 }).join('');
}
const met=t=>{if(!finite(t))return 'T unknown';let v=Math.floor(Math.abs(t));return 'T'+(t<0?'−':'+')+[Math.floor(v/3600),Math.floor(v/60)%60,v%60].map(t=>(''+t).padStart(2,'0')).join(':')};
const metric=(s,v,u='',note='')=>'<div class="metric"><label>'+esc(s)+'</label><strong>'+esc(v)+(u?' <em>'+esc(u)+'</em>':'')+'</strong>'+(note?'<small>'+esc(note)+'</small>':'')+'</div>';
const rows=o=>Object.entries(o).map(([k,v])=>'<div>'+esc(k)+'<span>'+esc(v)+'</span></div>').join('');
const isB=k=>/^(super[\s_-]?heavy|sh\d|b(?:ooster)?[ _-]?\d|booster)/i.test(k);
const nameOf=k=>{const m=/^(?:ship|s|booster|sh|super[\s_-]?heavy|b)[ _-]?(\d+)$/i.exec(k);return m?(isB(k)?'Booster ':'Ship ')+m[1]:k};
function normalize(raw){
 let arr=[];
 if(Array.isArray(raw?.samples))arr=raw.samples.map((q,i)=>[q?.veh??q?.vehicle??q?.id??q?.name??'Vehicle '+(i+1),q]);
 else if(Array.isArray(raw))arr=raw.map((q,i)=>[q?.veh??q?.vehicle??q?.id??q?.name??'Vehicle '+(i+1),q?.current??q,q?.trajectory]);
 else if(raw&&typeof raw==='object')arr=Object.entries(raw).filter(([id,q])=>q?.current&&id!=='metadata').map(([id,q])=>[id,q.current,q.trajectory]);
 return arr.flatMap(([id,q,trajectory])=>{
  if(!q||q.valid===false||q.fix_valid===false||q.gps_valid===false)return [];
  const xyz=q.r_ecef??q.ecef;
  const ecef=Array.isArray(xyz)&&xyz.length===3&&xyz.every(finite)&&Math.hypot(...xyz)>6350000&&Math.hypot(...xyz)<8500000&&Math.hypot(xyz[0],xyz[1])>1;
  const pos=ecef&&q.lat==null&&q.latitude==null&&q.lon==null&&q.longitude==null?Orbit.geodetic(xyz,0):null;
  const lat=num(q.lat??q.latitude??pos?.lat),lon=num(q.lon??q.longitude??pos?.lon),key=String(id).slice(0,60);
  if(lat==null||lon==null||Math.abs(lat)>90||Math.abs(lon)>180||['__proto__','constructor','prototype'].includes(key))return [];
  const a=num(q.altitude??q.alt??pos?.alt),s=num(q.speed??q.spd),gps=num(q.gps??q.gps_time);
  return [{id:key,name:nameOf(key),lat,lon,trajectory:trajectory??q.trajectory,xyz:Array.isArray(xyz)&&xyz.length===3&&xyz.every(finite)?xyz:null,alt:a!=null&&Math.abs(a)<1e8?a:null,spd:s!=null&&s>=0?s:null,gps:gps!=null&&gps>0&&gps<1e11?gps:null,met:num(q.met??q.mission_time)}]
 });
}
const dataKey='starship-fleet-history-v1';
let historyFeed=Object.create(null),feed=[],mode='live',source='SpaceX',report='',vehicle='',liveGeneration=0,chosen=null,tab='flight',schedule=null,modelChoice='',lastRequest=0;
try{const h=JSON.parse(localStorage.getItem(dataKey)||'{}');for(const k of Object.keys(h))if(Array.isArray(h[k]))historyFeed[k]=h[k].filter(p=>[p?.gps,p?.lat,p?.lon].every(finite)).slice(-3000)}catch{}
let sourceRequest=0;
let replay,recording=[],seconds=4717,playing=false,rate=60,lastTick=0,historyImported=Object.create(null),trail=[],imported=[];
function stage(v){return isB(v?.id||'')?'B':'S'}
function toECEF(q){
 const d=Math.PI/180,a=q.lat*d,l=q.lon*d,h=q.alt||0;
 const n=6378137/Math.sqrt(1-.00669438*Math.sin(a)**2);
 return [(n+h)*Math.cos(a)*Math.cos(l),(n+h)*Math.cos(a)*Math.sin(l),(n*(1-.00669438)+h)*Math.sin(a)]
}
function direction(a,b){
 const t=b?.gps-a?.gps;if(!finite(t)||t<.5||t>95||![b.alt,a.alt,a.gps,b.gps].every(finite))return null;
 const p=toECEF(a),q=toECEF(b),v=q.map((x,i)=>(x-p[i])/t);
 const lat=(a.lat+b.lat)*Math.PI/360,lon=(a.lon+wrap(b.lon-a.lon)*.5)*Math.PI/180;
 const E=-Math.sin(lon)*v[0]+Math.cos(lon)*v[1],N=-Math.sin(lat)*(Math.cos(lon)*v[0]+Math.sin(lon)*v[1])+Math.cos(lat)*v[2],vz=(b.alt-a.alt)/t,speed=Math.hypot(...v);
 if(speed>13500)return null;
 return {speed,vz,bearing:Math.hypot(E,N)<3?null:(Math.atan2(E,N)*180/Math.PI+360)%360,path:speed<3?null:Math.atan2(vz,Math.hypot(E,N))*180/Math.PI}
}
function hist(samples,db){
 let last=new Map();
 for(let q of samples){
   let key=q.id,h=db[key]??=[];
   if(q.gps!=null){
    const p={id:key,name:q.name,lat:q.lat,lon:q.lon,alt:q.alt,met:q.met,gps:q.gps,spd:q.spd,reported_speed_m_s:q.spd};
    const idx=h.findIndex(a=>a.gps===q.gps);if(idx>=0)h[idx]=p;else h.push(p);
    if(h.at(-2)?.gps>q.gps||idx>=0)h.sort((a,b)=>a.gps-b.gps);
    if(h.length>3000)h.splice(0,h.length-3000)
   }
   if(!last.has(key)||last.get(key).gps<=q.gps)last.set(key,q)
 }
 if(db===historyFeed)try{localStorage.setItem(dataKey,JSON.stringify(db))}catch{}
 return [...last.values()]
}
let liveVehicle='';
try{liveVehicle=localStorage.getItem(dataKey+'-selection')||''}catch{}
function freshLive(p){
 const age=ageFix(p);
 return !p.held&&age>=-10&&age<=120;
}
function mergeLive(items){
 const prior=new Map(feed.filter(freshLive).map(v=>[v.id,v]));
 const valid=items.filter(q=>{
  if(!freshLive(q)||/^(?:s(?:hip)?[ _-]?42|(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?22)$/i.test(q.id))return false;
  const p=prior.get(q.id);
  if(!p)return true;
  if(q.gps<p.gps||q.gps===p.gps&&(q.lat!==p.lat||q.lon!==p.lon))return false;
  if(q.lat===0&&q.lon===0&&Math.hypot(p.lat,p.lon)>1&&!(q.alt>0))return false;
  return true
 });
 return hist(valid,historyFeed)
}
let boosterAPI=null;
function positionSource(){
 return typeof Cast!=='undefined'&&Cast.source?Cast.source():$('gpsSource').value;
}
function boosterReadout(t,tolerance=1.5){
 const b=boosterAPI;
 return b&&finite(t)&&ageFix(b)>=-2&&ageFix(b)<=40&&Math.abs(t-b.met)<=tolerance?b:null;
}
function boosterReference(t){
 if(!finite(t))return null;
 const src=positionSource();
 if(['auto','flight'].includes(src)&&!report){
  const fresh=feed.filter(v=>isB(v.id)&&!v.held&&!v.stale&&finite(v.alt)&&finite(v.met)&&ageFix(v)<=bridgeSeconds&&ageFix(v)>=-2&&Math.abs(t-v.met)<.55);
  if(fresh.length===1){
   const live=fresh[0],m=liveVector(live);
   return {...live,met:t,dual:true,reference:'Live booster GPS',speed:m?.speed??live.spd,velocity:m,fit:m&&{...m,reference:'Live booster GPS'}};
  }
 }
 return null;
}
let castBoosterClock=null;
function castPair(q){
 const t=q.seconds;
 // A seek into the booster return may never have shown the split HUD.
 // This clock enables a map layer only, without declaring a staging event.
 castBoosterClock=q.observedFlight===16&&!q.adaptive&&!q.orbitOnly&&!q.diversion&&
  Number.isInteger(t)&&t>=140&&t<410&&(!q.clock||q.clock.quality>=.78&&q.clock.value===t)?t:null;
 const paired=separation!=null||castBoosterClock!=null;
 latestBooster=paired&&(!q.adaptive||q.canUseGPS)&&!q.orbitOnly&&q.observedFlight!==15?boosterReference(t):null;
 if(q.adaptive&&latestBooster&&MissionPlan.flightFor(latestBooster)!==q.observedFlight)latestBooster=null;
 if(!q.adaptive&&q.observedFlight===16&&latestBooster&&!/^(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?23$/i.test(latestBooster.id))latestBooster=null;
 const show=paired&&(latestBooster||q.dual||finite(t)&&t<=(q.plannedBoosterEnd??410));
 if(!show&&StagePair.focus==='B')$('feedStage').value='auto';
 if(show)StagePair.focus=$('feedStage').value==='B'?'B':'S';
 StagePair.switcher(!!show);
}
let loadingBoosterView=false,retryBoosterView=0;
function loadBoosterReference(){
 if(loadingBoosterView||Date.now()<retryBoosterView)return;
 loadingBoosterView=true;
 loadRecording().then(()=>render()).catch(()=>{retryBoosterView=Date.now()+30000})
  .finally(()=>{loadingBoosterView=false});
}
// Call only for an identified Flight 16. The stored reference is a
// display layer and must never create a fix or confirm a catch.
function flight16BoosterView(t,ship=null,livePair=null){
 if(!finite(t)||t<140||t>=410)return null;
 if(!livePair&&!forecastRows.length&&recording.length)updatePlan();
 if(!livePair&&!forecastRows.length){
  if(!loadingBoosterView&&Date.now()>=retryBoosterView){
   loadingBoosterView=true;
   preparePlan().then(()=>render()).catch(()=>{retryBoosterView=Date.now()+30000})
    .finally(()=>{loadingBoosterView=false});
  }
  return null;
 }
 // Do not draw two diverging trajectories as a pair when the observed
 // ship is already far outside this reference ascent.
 if(!livePair&&ship&&!ship.proxy&&[ship.met,ship.lat,ship.lon].every(finite)&&Math.abs(ship.met-t)<=3){
  const ref=recordedShip(forecastRows,ship.met,0);
  if(ref&&111195*Math.hypot(ship.lat-ref.lat,wrap(ship.lon-ref.lon)*Math.cos(ref.lat*Math.PI/180))>
     30000+Math.max(0,t-140)*1000)return null;
 }
 const pair=livePair||StagePair.get(t,true,true);
 if(!pair)return null;
 const point={...pair.point,illustrative:true,name:'Super Heavy · illustrative',reference:'Booster return · illustrative'};
 return {...pair,point};
}
// Draw only the first moments of staging. Return a fresh marker with no
// GPS time, motion fit or source identifiers. Never feed this into fusion.
function separationIllustration(t,split,anchor,booster,prior=null){
 const valid=p=>p&&!p.stale&&!p.held&&!p.illustrative&&[p.met,p.lat,p.lon,p.alt].every(finite)&&
  Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180&&p.alt>0&&p.alt<150000;
 if(!finite(t)||!finite(split)||split<=30||split>300||t<split||t>split+12||
    !valid(anchor)||anchor.met<split-6||anchor.met>t)return null;
 const elapsed=t-split,dt=t-anchor.met;
 let motion=anchor.velocity??anchor.fit;
 if(!finite(motion?.bearing)&&valid(prior)&&prior.met<anchor.met&&anchor.met-prior.met<=10&&
    prior.id===anchor.id&&prior.flight===anchor.flight&&!anchor.gap)
  motion=direction({...prior,gps:prior.met},{...anchor,gps:anchor.met});
 const horizontal=motion?.horizontal??Math.sqrt(Math.max(0,motion?.speed**2-motion?.vz**2));
 const moving=[horizontal,motion?.bearing,motion?.vz].every(finite)&&horizontal>=0&&
  Math.hypot(horizontal,motion.vz)<=5000;
 // Without a resolved track, briefly mark the common location. Do not
 // infer an azimuth from a launch site or an unrelated mission.
 if(!moving&&(elapsed>3||dt>3))return null;
 // A short tangent extrapolation with a coasting booster and a powered
 // ship. The relative spacing is illustrative, including when the
 // anchor is already an independent ship or booster position.
 const offset=s=>s>0?4.9*s*s:0;
 const difference=(booster?-1:1)*offset(elapsed)-(anchor.dual?-1:1)*offset(anchor.met-split);
 const fall=(booster?offset(elapsed):0)-(anchor.dual?offset(anchor.met-split):0);
 const alt=moving?anchor.alt+motion.vz*dt-fall:anchor.alt;
 if(alt<=0)return null;
 const pos=moving?arcPoint(anchor,(horizontal*dt+difference)/(6371000+anchor.alt),motion.bearing):anchor;
 return {met:t,lat:pos.lat,lon:pos.lon,alt,dual:booster,estimated:true,illustrative:true,
  id:booster?'booster-illustration':'ship-illustration',name:(booster?'Super Heavy':'Starship')+' · illustrative',
  reference:'Stage separation · illustrative'};
}
function castSeparation(t,split,ship,booster){
 if(!finite(split)||!finite(t)||t<split||t>split+12||Cast.diverted?.()||positionSource()==='orbit')return null;
 const n=Cast.flight?.(),adaptive=Cast.adaptive?.();
 if(n===16&&Math.abs(split-140)>6||n===15&&Math.abs(split-144)>6)return null;
 const eligible=p=>p&&p.met<=t&&p.met>=split-6&&(!p.flight||p.flight===n)&&
  (!adaptive||n>0&&p.flight===n&&!p.fromPad&&!p.proxy);
 const history=webcastTracks.S;
 const recent=history.findLast(eligible);
 const stack=!adaptive&&optical?.points.findLast(p=>!p.dual&&p.met<=split&&eligible(p));
 const last=eligible(ship)?ship:recent;
 const anchor=last||stack||(eligible(booster)&&!booster.illustrative?booster:null);
 if(anchor){
  const prior=(anchor===stack?optical.points:anchor.dual?webcastTracks.B:history)
   .findLast(p=>p.met<anchor.met&&p.id===anchor.id);
  return {anchor,prior};
 }
 // Only Flight 16 permits this retimed historical ascent. Respect the
 // user's reference setting and never restart it following a GPS fix.
 if(n===16&&!Cast.strict?.()&&!adaptive&&!autoPlanHadGPS&&$('launchFallback').checked){
  const ref=Plan16.launchReference(recording,split);
  if(ref)return {anchor:{...ref,met:split}};
 }
 return null;
}
function castForecast(v,t){
 if(!v||heldFrame||!finite(t)||!finite(v.met)||Math.abs(t-v.met)>=2)return null;
 // A webcast course is usable by the coast integrator. Keep its much
 // coarser positions out of the GPS orbit and turn estimators.
 if(v.returnModel)return Cutoff.estimate(v,t,v.velocity,'Flight 15 return estimate');
 if(v.globe)return v.velocity?Cutoff.estimate(v,t,v.velocity,'Webcast globe'):null;
 if(v.fromPad)return v.speed>=.5?Cutoff.estimate(v,t,v.velocity,'Assumed course'):null;
 const arch=positionSource()==='f15',plan=castPlan()&&!Cast.diverted?.();
 const live=v.reference?.startsWith('Live')?feed.find(p=>p.id===v.id&&ageFix(p)<=bridgeSeconds):null;
 if(v.reference?.startsWith('Live')&&!live)return null;
 const fix=live?{...v,gps:live.gps}:v;
 return Cutoff.estimate(fix,t,v.velocity||v.fit,arch?'Flight 15':plan?'Flight 16':'Live',
  arch?recording:plan?forecastRows:live?historyFeed[live.id]:null,arch?archiveDelay(t):0);
}
function castMap(focus){
 const t=Cast.time(),diverted=Cast.diverted?.(),plan=castPlan()&&!diverted,arch=positionSource()==='f15';
 const site=Cast.adaptive?.()?Cast.site?.():launchPad,scenario=Cast.scenario?.();
 if(site&&positionSource()!=='orbit'&&finite(t)&&(t<0||t===0&&!latestShip)){showPad(t,focus,site);return true}
 const band=StagePair.focus==='B'&&scenario?.B?.envelope&&!latestBooster?scenario.B:scenario?.S?.envelope&&!latestShip&&!(StagePair.focus==='B'&&(latestBooster||scenario?.B?.point))?scenario.S:null;
 if(band){
  $('mapTitle').textContent=band.envelope.sector?band.label.toUpperCase():'MODEL · HEADING UNRESOLVED';
  $('mapName').textContent=band===scenario.B?'Super Heavy':'Starship';
  $('location').textContent=fmt(band.envelope.innerKm,1)+' to '+fmt(band.envelope.outerKm,1)+' km from '+(band===scenario.B||t<650?site?.name:'target')+' · '+met(t);
  $('past').disabled=true;coastControl(null);Globe.update(null,[],[],[],focus,[],null,null,band.envelope);return true;
 }
 if(latestShip?.globe&&(!finite(latestShip.met)||!finite(latestShip.alt))){
  const p=latestShip;
  $('mapName').textContent=p.name||'Starship';
  $('mapTitle').textContent='WEBCAST GLOBE · ESTIMATE';
  $('location').textContent='≈ '+fmt(p.lat,1)+'°, '+fmt(p.lon,1)+'° · '+(finite(p.alt)?'Clock unavailable':'Ground position only');
  $('past').disabled=true;coastControl(null);
  Globe.update(p,[],[],[],focus);
  return true;
 }

 const flight16=!Cast.strict?.()&&finite(t)&&t===castBoosterClock&&Cast.flight?.()===16&&!diverted&&!arch;
 const split=flight16&&(separation==null||Math.abs(separation-140)>6)?140:separation;
 const paired=split!=null;
 const lastBooster=webcastTracks.B.at(-1);
 const measuredB=latestBooster||(!arch&&(!plan||autoPlanActive)&&lastBooster&&t>=lastBooster.met&&t-lastBooster.met<=3&&t<=410?lastBooster:null);
 const livePair=paired&&!measuredB&&!arch&&!plan&&!Cast.adaptive?.()&&positionSource()==='auto'&&latestShip&&
   /^s(?:hip)?[ _-]?43$/i.test(latestShip.id)&&StagePair.fromLive(t,historyFeed[latestShip.id]);
 const pair=!paired||measuredB||Cast.strict?.()?null:arch?StagePair.get(t,false,true):
   flight16?flight16BoosterView(t,latestShip,livePair):livePair;
 const fields=Cast.boosterFields?.();
 const modeled=!measuredB&&StagePair.refine(pair,fields?.h,fields?.s,fields?.fit);
 let booster=measuredB||scenario?.B?.point||modeled?.point,s=latestShip||scenario?.S?.point;
 if(paired&&(!s||!booster)){
  const seed=castSeparation(t,split,s,booster);
  if(seed){
   s??=separationIllustration(t,split,seed.anchor,false,seed.prior);
   booster??=separationIllustration(t,split,seed.anchor,true,seed.prior);
  }
 }
 if(!Cast.adaptive?.()||t-shipTrail.at(-1)?.met<=3)s??=shipTrail.at(-1);
 const wantsBooster=paired&&StagePair.focus==='B';
 const bFocus=!!(paired&&booster&&(wantsBooster||!s));
 if(!s&&!booster)return false;
 const v=bFocus?booster:s||booster;
 if(!v||!finite(t))return false;
 const other=paired?(bFocus?s:booster):null;
 const secondary=other?{...other,secondary:true,stale:!finite(other.met)||Math.abs(t-other.met)>3}:null;
 if(secondary?.stale)secondary.name='Last estimate · '+Math.max(0,Math.round(t-other.met))+' s ago';
 const webcastOnly=s?.globe||s?.fromPad||s?.returnModel;
 const shipPath=webcastOnly?null:arch?recording:plan?forecastRows:null;
 const offset=arch?archiveDelay(t):0;
 const base=webcastOnly?[]:shipPath?shipPath.filter(p=>p.met<=t-offset).slice(-210).map(p=>plan?{...p,estimated:true,proxy:true}:p):
   paired?optical.points.filter(p=>!p.dual&&p.met<=split):optical.points;
 const seen=castHistory(base,webcastTracks.S,t,offset);
 // Interleaving the reference and real GPS points would draw a zigzag
 // every time they disagree. Keep each path tied to its current source.
 const pastB=booster?.scenario?scenario.B.trail:modeled?.point?.illustrative?modeled.trail:booster?castHistory(modeled?.trail||[],webcastTracks.B,t):[];
 const fitted=!bFocus&&!diverted&&!arch&&v.met===t&&v.globe&&v.phaseFit&&Cutoff.fittedTrail(v);
 const reconstructed=!fitted&&!bFocus&&!diverted&&!arch&&v.globe&&v.met===t&&
   Cutoff.reconstructedTrail(v,seen);
 const trail=bFocus?pastB:v.scenario?scenario.S.trail:fitted||reconstructed||seen;
 const expired=v.estimated&&v.met!==t;
 const caught=Cast.caught?.(t,bFocus);
 const boosterRoute=paired&&!heldFrame&&!diverted&&!Cast.caught?.(t,true)&&booster?.met===t?
  StagePair.forecast(booster,t):null;
 const route=bFocus?boosterRoute:v.illustrative||caught||expired||wantsBooster&&!booster?null:castForecast(v,t);
 const stale=expired||t-v.met>3||heldFrame;
 const frame=(arch||plan||v.returnModel)&&!bFocus?Cast.mapFrame?.():null;
 const display=frame&&frame.id===v.id&&frame.t===t&&v.met===t?
  {...v,lat:frame.lat,lon:frame.lon,alt:frame.alt,ascentTime:frame.time,frameTimed:true}:v;
 const camera=bFocus&&(modeled||v.scenario)?StagePair.camera(v,t):bFocus?StagePair.camera({...v,leg:'GPS',range:v.adaptive?MissionPlan.range(v,MissionPlan.get(v.flight)?.boosterTarget):Math.hypot((v.lat-launchPad.lat)*111195,(v.lon-launchPad.lon)*99940)},t):followCamera(display.ascentTime??t,Cast.strict?.()?{...display,independent:true}:display,split,v.fit?.path??(t<25?90:null),stale?'Last estimate · '+Math.max(0,Math.round(t-v.met))+' s ago':'');
 if(camera&&bFocus){
  const arms=Cast.boosterArms?.(t);
  if(arms){camera.armAngle=arms.angle;camera.armSource='Webcast'}
  camera.caught=!!caught;
 }
 if(camera?.returning&&!bFocus&&diverted&&!caught){
  camera.returning=false;camera.note='';
 }
 if(camera?.returning&&!bFocus&&!Cast.strict?.()){
  const arms=stale?null:Cast.towerArms?.(t);
  const clip=v.returnModel?Fusion.returnSample(recording,v.returnModel,camera.t)?.time:
   arch?camera.t:plan?Plan16.mapTime(camera.t,true):null;
  approach(camera,clip,arms);
  camera.caught=!!caught;
  if(caught&&!arms)camera.armAngle=0;
 }
 if(camera?.returning&&!bFocus&&!stale&&Cast.shipIcon?.())
  camera.note=v.alt<2000?'Tower approach · webcast pose':'';
 if(camera?.caught)camera.note='Caught · webcast';
 else if(arch&&camera?.returning&&!bFocus&&t>=Attitude.catchTime&&!stale)camera.note='At tower · estimate';
 const ship43=!bFocus&&(paired||v.globe||v.returnModel)&&Cast.flight?.()===16;
 if(camera&&ship43){
  camera.title='Ship 43';
  camera.webcastPose=!stale&&Cast.shipIcon?.();
 }
 $('mapName').textContent=ship43?'Ship 43':paired||v.globe||v.returnModel?v.name:'Starship stack';
 $('mapTitle').textContent=(v.reference||'Webcast estimate').toUpperCase();
 $('location').textContent=(v.alt<1000?fmt(v.alt,finite(v.ascentTime)?0:1)+' m':fmt(v.alt/1000,finite(v.ascentTime)?3:1)+' km')+' · '+met(stale?v.met:t)+(stale?' · held':'');
 if(wantsBooster&&!booster)$('mapTitle').textContent='SHIP TRACK · NO BOOSTER POSITION';
 if(bFocus){
  $('location').textContent=(modeled?'Estimated · ':'')+fmt(v.lat,4)+'°, '+fmt(v.lon,4)+'° · '+met(v.met)+(stale?' · held':'');
  camera.title=modeled?v.name:v.estimated?'Booster · est.':v.name;camera.noAttitude=!modeled;
  camera.note=stale?'Last booster position':v.reference;
 }
 if(v.scenario){
  const sim=bFocus?scenario.B:scenario.S;
  $('mapTitle').textContent=sim.label.toUpperCase();
  $('mapName').textContent=v.name;
  $('location').textContent=MissionPlan.caption(sim,t);
  camera.title=v.name;camera.note='Illustrative position';camera.noAttitude=true;
 }else if(v.illustrative){
  $('mapTitle').textContent=bFocus&&modeled?'BOOSTER RETURN':'STAGE SEPARATION';
  $('mapName').textContent=bFocus?'Super Heavy':ship43?'Ship 43':'Starship';
  $('location').textContent='Illustrative position · '+met(t);
  camera.title=v.name;camera.note='Illustrative position';camera.noAttitude=!(bFocus&&modeled);
 }
 $('past').disabled=trail.length<2;$('past').title=bFocus&&v.illustrative&&modeled?'Illustrative booster return':fitted?'Reconstructed trail from the webcast orbit fit':reconstructed?'Estimated orbital trail · '+Cutoff.duration(t-trail[0].met):'Recorded positions';coastControl(route||boosterRoute);
 if(display!==v&&trail.at(-1)?.met===t)trail[trail.length-1]={...display,gap:!!trail.at(-1).gap};
 Globe.update(display,trail,[],secondary?[secondary]:[],focus,paired?bFocus?seen:pastB:[],camera,route,null,bFocus?null:boosterRoute);
 return true;
}
function linkMode(active){
 $('poseInfo').classList.remove('illustrative');
 StagePair.switcher(false);
 for(const id of ['replayPicker','liveMode','replayMode','play','seek','rate','events'])$(id).hidden=active;
 $('syncPast').hidden=!active;
 $('linkedMode').hidden=!active;$('castMode').hidden=true;
 if(active){
  sourceRequest++;
  if(typeof WebcastReplay!=='undefined')WebcastReplay.leave();
  Model.reference(null);
  $('vehicle').disabled=true;$('vehicle').replaceChildren(new Option('Waiting for video',''));
  $('vehicle').dataset.list='waiting';$('metrics').replaceChildren();$('technical').replaceChildren();
  $('feedNote').textContent='Waiting for the first webcast frame.';$('dataTitle').textContent='WEBCAST';
  $('timeCode').textContent='';$('timelineName').textContent='WEBCAST · ALTITUDE';chart([],null);
  playing=false;mode='cast';liveGeneration++;optical??=boosterTrack();
  $('missionName').textContent='Webcast';$('mission').textContent='Reading clock';$('mission').disabled=true;
  flag('Linked',true);
 }
}
let optical,heldFrame=false,latestBooster=null;
let autoPlanActive=false,autoPlanFlight=false,autoPlanHadGPS=false;
const castPlan=()=>positionSource()==='plan'||positionSource()==='auto'&&autoPlanActive;
function resetAutoPlan(){
 autoPlanActive=autoPlanFlight=autoPlanHadGPS=false;
}
function updateAutoPlan(q,liveCapture=false){
 if(positionSource()!=='auto'||!finite(q.seconds))return false;
 const t=q.seconds;
 // A recognised Flight 16 remains recognised through HUD/clock-only
 // cuts. For a live screen share without a readable flight number,
 // infer identity only when the Flight 16 schedule agrees with the clock.
 const mission=schedule?.missions?.find(m=>
  (m.slug==='starship-flight-16'||/flight\s*16\b/i.test(m.title||''))&&finite(m.target)&&m.target>0);
 const target=Math.max(forecastBase,(mission?.target||0)/1000);
 // Permit launch holds without requiring a readable flight-number label.
 // Do not apply this wall-clock inference to local videos/screenshots.
 const scheduled=liveCapture&&!forecastHold&&Math.abs(Date.now()/1000-target-t)<7200;
 if(q.flight===16||q.flight==null&&scheduled)autoPlanFlight=true;
 else if(finite(q.flight)&&q.flight!==16)autoPlanFlight=false;
 // Once a real S43 fix has been acquired, retain the existing bounded
 // GPS bridge/hold behavior rather than jumping to an unrelated plan.
 if(autoPlanFlight){
  const aligned=p=>!p.held&&!p.stale&&finite(p.alt)&&finite(p.met)&&p.met>0&&
   ageFix(p)>=-2&&ageFix(p)<=65&&t-p.met>=-.55&&t-p.met<=bridgeSeconds;
  const ship=id=>/^s(?:hip)?[ _-]?43$/i.test(id);
  if(feed.some(p=>ship(p.id)&&aligned(p))||
     Object.keys(historyFeed).some(id=>ship(id)&&historyFeed[id].some(aligned)))autoPlanHadGPS=true;
 }
 const active=autoPlanFlight&&!autoPlanHadGPS&&forecastRows.length>0;
 if(active!==autoPlanActive){
  // Never connect an illustrative past trace to a measured GPS trace.
  webcastTracks.S.length=0;shipTrail=[];optical?.reset();
  autoPlanActive=active;
 }
 return autoPlanFlight&&!autoPlanHadGPS;
}
const launchPad={lat:25.99683,lon:-97.158038,alt:93,name:'Starbase',met:0};
// For display only. A countdown does not supply a GPS or altitude sample.
function padPosition(t,site=launchPad){
 return {...site,met:t,name:'Starship stack',speed:0,pad:true,estimated:true};
}
function showPad(t,focus=false,site=launchPad){
 const p=padPosition(t,site);
 $('mapName').textContent=site.name;
 $('mapTitle').textContent='FULL STACK · ASSUMED POSITION';
 $('location').textContent='On the launch pad · '+met(t);
 $('mapMessage').textContent='';
 $('past').disabled=true;coastControl(null);
 Globe.update(p,[],[],[],focus,[],followCamera(t,p,null,90,''),null);
}
const defaultPad=launchPad;
function padReadout(launchPad=defaultPad){
 $('metrics').innerHTML=metric('Altitude',launchPad.alt?fmt(launchPad.alt):'N/A',launchPad.alt?'m':'','Pad reference')+
  metric('Speed','0','km/h','Assumed')+metric('Vertical speed','0','m/s','Assumed')+
  metric('Horizontal speed','0','m/s','Assumed');
 $('technical').innerHTML=rows({Position:launchPad.name+' · assumed',Coordinates:fmt(launchPad.lat,4)+'°, '+fmt(launchPad.lon,4)+'°'});
 $('feedNote').textContent='Assuming the full stack is stationary at '+launchPad.name+' until liftoff.';
}
function followCamera(t,pos,split,pitch,kind){
 if(!finite(t))return null;
 const atPad=t<=0;
 const target=atPad?(pos?.pad?pos:pos?.adaptive?pos:launchPad):pos;
 if(!target||!finite(target.alt))return null;
 const destination=target.independent||target.webcastOnly?null:target.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.get(target.flight)?.shipTarget:launchPad;
 const range=typeof MissionPlan!=='undefined'?MissionPlan.range(target,destination):Math.hypot((target.lat-launchPad.lat)*111195,(target.lon-launchPad.lon)*99940);
 // Start framing the descent independently of the tower pose gate.
 // Early returns can also qualify by altitude, without a scheduled burn.
 const entry=split!=null&&!target.dual&&!target.stale&&t>1800&&
  (!target.adaptive&&!target.orbitOnly&&t>=(target.id==='ship42'?77767:77737)||target.alt<150000);
 const returning=!!destination&&!target.orbitOnly&&t>600&&split!=null&&!target.dual&&!target.stale&&range<500000&&target.alt<100000;
 if(returning){
  // A descending velocity vector is not the nose direction. This pose is
  // illustrative unless an independent orientation is available.
  const upright=Attitude.entryPitch(target.alt);
  return {target,t,split,entry,returning,range,pitch:upright,title:target.id==='ship42'||target.reference?.startsWith('Flight 15')?'Ship 42':'Starship',note:target.alt<2000?'Tower approach · illustrative pose':'Return · illustrative pose'};
 }
 return {target,t,split,entry,range,pitch:atPad?90:pitch,title:atPad?(pos?.pad?'Stack':'Launch site'):split==null?'Stack':target.dual?'Booster est.':'Starship',note:kind};
}
let shipTrail=[],separation=null,dualSince=null,latestShip=null;
function approach(cam,clipTime,arms=null){
 const fall=Attitude.landing(cam.target.alt,clipTime);
 if(!fall)return;
 cam.pitch=fall.space.pitch;
 cam.replayApproach=finite(clipTime);
 cam.armAngle=arms?.angle??fall.arms;
 cam.armSource=arms?(arms.held?'Held':'Webcast'):'Estimated';
 return {...fall.space,time:cam.t};
}
function coastControl(route){
 $('future').disabled=!route;
 $('future').title=route?'Show the coast from this point with no further thrust':'Waiting for an in-flight position and velocity';
}
// The empirical ascent offset does not date the catch. Ease it out
// before the last descent fix so both replay clocks agree at the arms.
function archiveDelay(t){return 3*Math.max(0,Math.min(1,(81100-t)/40))}
function shipReference(t,orbitalOnly=false){
 if(!finite(t))return null;
 const choice=orbitalOnly||castPlan()?'plan':positionSource();
 if(choice==='plan'&&!orbitalOnly&&positionSource()==='auto'&&t>0&&t<=489&&$('launchFallback').checked===false)return null;
 if(choice==='f15'){
  if(!recording.length||t< -60)return null;
  const fix=t<0?{...launchPad,met:t,speed:0,reference:'Flight 15 pad'}:recordedShip(recording,t,archiveDelay(t));
  return fix&&{...fix,id:'ship42',name:'Ship 42',archiveTime:Math.max(0,t-archiveDelay(t))};
 }
 if(choice==='plan'){
  const p=t<=0&&t>=-60?{...launchPad,met:t,gps:t,speed:0,velocity:{horizontal:0,vz:0,bearing:null}}:recordedShip(forecastRows,t,0);
  if(!p)return null;
  p.id='ship43';p.name='Ship 43 · estimate';
  const row=typeof Orbital!=='undefined'?Orbital.rowAt(t):null;
  p.orbitalSource=row?.orbitalSource||null;p.referencePhase=!!row?.referencePhase;
  if(orbitalOnly&&!p.orbitalSource)return null;
  p.reference=(p.orbitalSource||'S42-based position estimate')+' · no GPS used';
  p.estimated=true;p.proxy=true;
  if(p.fit)p.fit.reference=p.reference;
  return p;
 }
 if(t<0)return null;
 if(!['auto','flight'].includes(choice)||report)return null;
 const candidates=feed.filter(x=>/^s(?:hip)?[ _-]?\d+$/i.test(x.id)&&!x.held&&finite(x.alt)&&finite(x.met)&&
   ageFix(x)>=-2&&ageFix(x)<bridgeSeconds&&Math.abs(t-x.met)<.55);
 if(candidates.length!==1)return null;
 const x=candidates[0],h=historyFeed[x.id]||[],i=h.findIndex(p=>p.gps===x.gps);
 const m=poweredMotion(x)||direction(h[i-1],h[i]);
 const fit=m&&m.speed>.1&&i>0&&h[i].gps-h[i-1].gps<=45?{...m,horizontal:Math.sqrt(Math.max(0,m.speed**2-m.vz**2)),reference:'Live ship GPS'}:null;
 return {...x,fixMet:x.met,met:t,gps:t,reference:'Live ship GPS',speed:fit?.speed??x.spd??null,fit};
}
// Keep aligned positions in broadcast seconds. Raw recording and live
// history stay untouched, including the GPS clock offset for Flight 15.
const webcastTracks={S:[],B:[]};
function trackPoint(list,p,t){
 if(!p||!finite(t)||p.held||p.stale||![p.met,p.lat,p.lon,p.alt].every(finite)||p.met!==t)return;
 if(list.length&&p.id!==list.at(-1).id&&p.id&&list.at(-1).id)list.length=0;
 while(list.length&&list.at(-1).met>=t)list.pop();
 // Once the direction is resolved, reconstruct the warm-up segment from
 // the observed gauge distances. Never draw a zigzag through raw fixes.
 if(p.globe&&list.at(-1)?.arc>p.arc)list.length=0;
 if(p.globe&&p.velocity&&finite(p.arc)&&list===webcastTracks.S){
  for(let i=list.length-1;i>=0;i--){
   const q=list[i];
   if(!q.globe||!finite(q.arc)||q.velocity||q.fitted||t-q.met>90)break;
   Object.assign(q,arcPoint(p,q.arc-p.arc,p.velocity.bearing),{fitted:true});
  }
 }
 const prior=list.at(-1);
 const reacquired=p.globe&&prior?.returnModel||p.returnModel&&prior?.globe&&
  (t-prior.met>10||111195*Math.hypot(p.lat-prior.lat,wrap(p.lon-prior.lon)*Math.cos(p.lat*Math.PI/180))>
   500+1.35*Math.max(0,t-prior.met)*Math.max(p.speed||0,prior.speed||0));
 list.push(reacquired?{...p,gap:true}:{...p});
 // Preserve a full turn even at one point per second. The chart and
 // booster buffers have their own limits.
 if(list.length>(list===webcastTracks.S?5701:1800))list.shift();
}
function castHistory(base,updates,t,shift=0){
 // Prefer a synced frame over a raw point at the same instant. Interleave
 // the original fixes when the video skips frames or a gauge drops out.
 const result=[];
 let j=0;
 function append(p){
  if(p.globe&&!p.velocity&&!p.fitted&&p.met<t)return;
  const prev=result.at(-1);
  if(prev&&prev.met===p.met)result.pop();
  result.push(prev&&p.met-prev.met>(p.globe?10:45)?{...p,gap:true}:p);
 }
 for(const pos of base){
  const time=pos.met+shift;
  if(!finite(time)||time>t)continue;
  while(j<updates.length&&updates[j].met<time)append(updates[j++]);
  if(updates[j]?.met!==time)append(shift?{...pos,met:time}:pos);
 }
 while(j<updates.length&&updates[j].met<=t)append(updates[j++]);
 return result;
}
// Raw fixes are the only GPS anchors. An estimated frame can refine the
// integral, but it can never restart the 40 second clock.
const bridgeSeconds=40;
function liveVector(fix){
 const h=historyFeed[fix.id]||[],i=h.findIndex(p=>p.gps===fix.gps);
 if(i<1||h[i].gps-h[i-1].gps>45)return null;
 const m=direction(h[i-1],h[i]);
 if(!m||m.speed<.5)return null;
 const speed=fix.spd>0?fix.spd:m.speed;
 return {...m,speed,horizontal:speed*Math.cos((m.path??90)*Math.PI/180),
   vz:speed*Math.sin((m.path??90)*Math.PI/180)};
}
// Interval velocities are centered between fixes. Shift them to the
// latest epoch using only earlier observations from the same vehicle.
function poweredMotion(fix){
 const t=fix.met,plan=fix.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.get(fix.flight):null;
 if(isB(fix.id)||!(t>0&&t<(plan?.cutoff??488))||fix.estimated)return null;
 const h=historyFeed[fix.id]||[],i=h.findIndex(p=>p.gps===fix.gps);
 if(i<1)return null;
 function interval(a,b){
  if(!a||!finite(a.met)||!finite(b.met)||b.met<=0||b.gps-a.gps>45||
     Math.abs(b.gps-a.gps-(b.met-a.met))>1)return null;
  const dt=b.met-Math.max(0,a.met);
  if(dt<2)return null;
  const m=direction({...a,gps:b.gps-dt},b);
  if(!m)return null;
  return {dt,vz:m.vz,horizontal:Math.sqrt(Math.max(0,m.speed*m.speed-m.vz*m.vz)),bearing:m.bearing};
 }
 const a=h[i-1],m=interval(a,fix);
 if(!m)return null;
 const pad=a.met<=0&&a.alt<300&&fix.alt>a.alt+30;
 const prior=pad?{dt:0,horizontal:0,vz:0}:interval(h[i-2],a);
 if(!prior)return null;
 const dt=(prior.dt+m.dt)/2;
 // A boost cutoff changes the acceleration regime. Drop the trend
 // across the stage boundary, and never continue thrust through SECO.
 const crossing=t>=(plan?.split??138)&&h[i-2]?.met<(plan?.split??140);
 const accel=k=>crossing?0:V((m[k]-prior[k])/dt,-30,30);
 let up=accel('vz'),along=accel('horizontal');
 if(!finite(m.bearing))along=0;
 let vz=m.vz+up*m.dt/2,horizontal=Math.max(0,m.horizontal+along*m.dt/2);
 const measured=fix.spd>0?fix.spd:null;
 if(measured&&Math.hypot(horizontal,vz)>0){
  const scale=measured/Math.hypot(horizontal,vz);
  horizontal*=scale;vz*=scale;
 }
 if(horizontal>=3&&!finite(m.bearing))return null;
 return {vz,horizontal,bearing:m.bearing,speed:Math.hypot(horizontal,vz),
  path:Math.atan2(vz,horizontal)*180/Math.PI,up,along};
}
function advanceTrack(prev,dt,alt,horizontal,bearing){
 const arc=(horizontal+(prev.fit?.horizontal??horizontal))*.5*dt/(6371000+(alt+prev.alt)*.5);
 return arcPoint(prev,arc,bearing);
}
function arcPoint(prev,arc,bearing){
 const rad=Math.PI/180,y=prev.lat*rad,a=bearing*rad;
 const lat=Math.asin(Math.sin(y)*Math.cos(arc)+Math.cos(y)*Math.sin(arc)*Math.cos(a));
 const dl=Math.atan2(Math.sin(a)*Math.sin(arc)*Math.cos(y),Math.cos(arc)-Math.sin(y)*Math.sin(lat));
 return {lat:lat/rad,lon:wrap(prev.lon+dl/rad)};
}
function liveStep(fix,t,booster=false,fields=null,prior=null){
 if(!fix||fix.stale||fix.held||!finite(fix.alt)||!finite(fix.met)||!finite(t)||t<=0)return null;
 const dt=t-fix.met;
 if(dt<=0||dt>bridgeSeconds)return null;
 const motion=!booster&&!fix.fit?poweredMotion(fix):null;
 const m=fix.fit||motion||liveVector(fix);
 const gauge=fields&&finite(fields.h)&&finite(fields.s)&&fields.h>=0&&fields.s>=0&&fields.s<=40000;
 if(!m&&!gauge)return null;
 if(!booster&&!gauge&&!fix.adaptive&&fix.met>600){
  const projected=Cutoff.entryStep(fix,dt,historyFeed[fix.id]);
  if(projected)return projected;
 }
 let speed=gauge?fields.s/3.6:m.speed;
 if(gauge&&m&&Math.abs(speed-m.speed)>70*dt+60)return null;
 const measurement=gauge&&finite(fields.fit?.path)?fields.fit:null;
 let alt=gauge?fields.h*1000:fix.alt+m.vz*dt;
 let trend=null,braking=false,travel=null;
 if(motion&&!gauge){
  const plan=fix.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.get(fix.flight):null;
  const burn=Math.min(dt,(fix.met<(plan?.split??138)?(plan?.split??138):(plan?.cutoff??488))-fix.met);
  const seconds=Math.max(0,burn);
  const vz=m.vz+motion.up*seconds;
  const horizontal=Math.max(0,m.horizontal+motion.along*seconds);
  alt=fix.alt+(m.vz+vz)*.5*seconds+vz*(dt-seconds);
  travel=(m.horizontal+horizontal)*.5*seconds+horizontal*(dt-seconds);
  speed=Math.hypot(horizontal,vz);
  trend={vz,horizontal};
 }else if(!gauge&&m.vz<0&&fix.alt>0&&(alt<=0||
    (booster||fix.met>600)&&fix.alt<10000)){
  // Brake progressively in the last few hundred metres. A modelled
  // descent cannot confirm contact or send us back to the old GPS fix.
  const target=fix.adaptive?MissionPlan.get(fix.flight)?.shipTarget:launchPad;
  const nearTower=!booster&&target&&Math.hypot((fix.lat-target.lat)*111195,
    wrap(fix.lon-target.lon)*111195*Math.cos(target.lat*Math.PI/180))<5000;
  const floor=nearTower?Math.min(target.alt,fix.alt):0;
  // A long interval ending near the tower includes high-speed descent.
  // Taper this average together with lateral drift on final approach.
  const room=fix.alt-floor,band=Math.min(room,Math.max(120,-m.vz*(nearTower?6:4)));
  const delay=(room-band)/-m.vz;
  if(dt>=delay){
   const terminal=nearTower&&room<500&&!(fix.spd>0);
   const rate=terminal?Math.min(-m.vz,band/12):-m.vz;
   const decay=band?Math.exp(-rate*(dt-delay)/band):0;
   const factor=decay*rate/-m.vz;
   alt=floor+band*decay;
   trend={vz:m.vz*factor,horizontal:m.horizontal*factor};
   travel=m.horizontal*(delay+band*(1-decay)/-m.vz);
   speed=Math.hypot(trend.horizontal,trend.vz);braking=true;
  }
 }
 if(!finite(alt)||alt<0||Math.abs(alt-fix.alt)>Math.max(speed,m?.speed||0)*dt+650)return null;
 const vz=trend?trend.vz:measurement?speed*Math.sin(measurement.path*Math.PI/180):
  dt>=3&&gauge?(alt-fix.alt)/dt:m?.vz??(alt-fix.alt)/dt;
 const vertical=V(vz,-speed,speed),horizontal=trend?.horizontal??Math.sqrt(Math.max(0,speed**2-vertical**2));
 let bearing=m?.bearing,assumed=!!fix.assumed;
 if(!finite(bearing)){
  if(booster&&horizontal>=.01)return null;
  if(horizontal>=3&&(fix.adaptive||!gauge||t>490))return null;
  assumed=true;
  bearing=booster?0:110;
 }
 const continuous=prior&&prior.met<t&&prior.met>fix.met&&prior.baseTime===fix.met&&prior.id===fix.id;
 const last=continuous?prior:{...fix,fit:m};
 const point=travel==null?advanceTrack(last,t-last.met,alt,horizontal,bearing):
   advanceTrack({...fix,fit:null},dt,alt,travel/dt,bearing);
 const velocity={horizontal,vz:vertical,bearing:horizontal>=3?bearing:null,path:speed>=.5?Math.atan2(vertical,horizontal)*180/Math.PI:null,speed};
 const reference=braking?'GPS descent estimate':motion&&!gauge?'GPS acceleration estimate':(gauge?'Webcast':'GPS')+' estimate · '+(assumed?'assumed course':'recent GPS course');
 return {...fix,...point,met:t,baseTime:fix.met,dual:booster,alt,speed,spd:speed,xyz:null,
   fit:velocity,velocity,estimated:true,assumed,reference};
}
function webcastBridge(q,key){
 const t=q.seconds,booster=key==='B',source=positionSource();
 if(!finite(t)||q.flight===15&&source!=='off')return null;
 if(q.adaptive){
  if(!q.canUseGPS||!['auto','flight'].includes(source))return null;
  const matches=Object.keys(historyFeed).filter(id=>booster?isB(id):/^s(?:hip)?[ _-]?\d+$/i.test(id)).map(id=>
   historyFeed[id].findLast(p=>!p.held&&finite(p.met)&&p.met<=t&&t-p.met<=bridgeSeconds&&ageFix(p)>=-2&&ageFix(p)<=90&&
    MissionPlan.flightFor(p)===q.observedFlight)).filter(Boolean);
  if(matches.length!==1)return null;
  const fix={...matches[0],adaptive:true,flight:q.observedFlight,dual:booster};
  const v=poweredMotion(fix)||liveVector(fix);
  if(fix.met===t)return {...fix,fit:v,velocity:v,speed:fix.spd??v?.speed,reference:booster?'Live booster GPS':'Live ship GPS'};
  const next=MissionPlan.modeAt(fix.flight,fix.met).next;
  if(!v||t>=next)return null;
  const step=liveStep(fix,t,booster,q.fused?.[key]);
  if(!step)return null;
  if(!booster&&fix.alt>=120000&&v.speed>6500){
   const solution=Cutoff.solution(fix,fix.met,historyFeed[fix.id],false,false,0,true);
   const projection=solution&&Orbit.coast(fix,{inertial:solution.v},t-fix.met,Cutoff.drag(t),1);
   const end=projection?.points.at(-1);
   if(end&&!projection.impact)Object.assign(step,{lat:end.lat,lon:end.lon,alt:end.alt,reference:'GPS orbit fit',velocity:projection.endVelocity||step.velocity});
  }
  return {...step,gps:t};
 }
 if(!['auto','off'].includes(source))return null;
 const fields=q.fused?.[key];
 const list=webcastTracks[booster?'B':'S'];
 const prev=list.findLast(p=>p.met<t);
 let anchor=null;
 if(source==='auto'){
  // Allow a delayed webcast to use the newest fix at or before its own T.
  const ids=Object.keys(historyFeed).filter(id=>booster?/^(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?23$/i.test(id):/^s(?:hip)?[ _-]?43$/i.test(id));
  for(const id of ids){
   const fix=historyFeed[id].findLast(p=>!p.held&&finite(p.met)&&p.met<=t&&ageFix(p)>=-2&&ageFix(p)<=65);
   if(fix&&(!anchor||fix.met>anchor.met))anchor={...fix,id,name:nameOf(id),spd:fix.spd??fix.reported_speed_m_s};
  }
 }
 // A continuously watched ascent supplies a common separation position.
 // Do not invent a starting point when a video opens in mid-flight.
 if(!anchor&&!booster&&!castPlan()&&!autoPlanHadGPS&&separation!=null&&key!=='A'){
  const stack=optical?.points.findLast(p=>!p.dual&&p.met<=separation&&separation-p.met<=10&&!p.estimated);
  // Continue a watched launch with fresh ship gauges after separation.
  // The pad heading is an explicit assumption until the globe resolves.
  // Never restart this path from a stale GPS fix or an unrelated clip.
  const last=prev?.fromPad?prev:stack;
  if(last&&t>last.met&&t-last.met<=5&&!prev?.globe&&fields?.hs==='Webcast'&&fields.ss==='Webcast'){
   const bearing=last.fit?.bearing??110;
   const step=liveStep({...last,estimated:true,fit:{...last.fit,bearing}},t,false,fields);
   if(step){
    // On coast the local north axis turns as the vehicle circles Earth.
    // Transport the assumed course instead of following a fixed compass
    // bearing all the way to a pole.
    const turn=t>=(q.flight===15?489:488)?
     wrap(step.lon-last.lon)*Math.sin((step.lat+last.lat)*Math.PI/360):0;
    const velocity={...step.velocity,bearing:(bearing+turn+360)%360,reference:'Webcast · assumed launch course'};
    return {...step,id:'webcast-ascent',name:'Starship · estimate',gps:null,baseTime:null,
     assumed:true,fromPad:true,fit:velocity,velocity,reference:velocity.reference};
   }
  }
 }
 if(anchor&&anchor.met===t&&ageFix(anchor)<=65){
  const fit=poweredMotion(anchor)||liveVector(anchor);
  return {...anchor,met:t,gps:t,dual:booster,fit,velocity:fit,speed:anchor.spd??fit?.speed,reference:booster?'Live booster GPS':'Live ship GPS'};
 }
 const pos=liveStep(anchor,t,booster,fields,prev);
 if(pos&&!booster&&q.phase?.id==='orbit'&&!q.phase.burn&&anchor.alt>=120000&&
    anchor.met>=q.phase.arc?.[0]&&t<q.phase.arc?.[1]){
  const fit=Cutoff.solution(anchor,anchor.met,historyFeed[anchor.id],false,false,0,true);
  const coast=fit&&Orbit.coast(anchor,{inertial:fit.v},t-anchor.met,Cutoff.drag(t),1);
  const end=coast?.points.at(-1);
  if(end&&!coast.impact)Object.assign(pos,{lat:end.lat,lon:end.lon,alt:end.alt,reference:'GPS orbit fit',velocity:coast.endVelocity||pos.velocity});
 }
 return pos?{...pos,gps:t}:null;
}
function liveAnimation(p){
 if(!p||p.stale||report||!finite(p.met)||p.met<=0||!finite(p.alt)||p.alt<=100&&p.spd===0)return p;
 const age=ageFix(p);
 if(age<.5)return p;
 const dt=Math.min(age,bridgeSeconds),b=isB(p.id);
 const step=liveStep(p,p.met+dt,b);
 if(!step)return p;
 // Prefer a fitted orbit to a straight-line continuation during coast.
 const bounds=p.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.modeAt(p.flight,p.met):null;
 if(bounds&&step.met>=bounds.next)return p;
 if(!b&&!step.entryStep&&p.alt>80000&&(bounds?!bounds.powered:!Cutoff.burning(p.met)&&!Cutoff.burning(step.met))){
  const fit=Cutoff.solution(p,p.met,historyFeed[p.id],false,false,0,true);
  const coast=fit&&Orbit.coast(p,{inertial:fit.v},dt,Cutoff.drag(p.met),1,Cutoff.entryFor(p,p.met,historyFeed[p.id]));
  const end=coast?.points.at(-1);
  if(end&&!coast.impact)Object.assign(step,{lat:end.lat,lon:end.lon,alt:end.alt,reference:'GPS orbit estimate'});
 }
 return {...step,fixGps:p.gps,gps:p.gps+dt,age,expired:age>bridgeSeconds};
}
function bridgeFrame(q){
 if(!finite(q.seconds))return;
 if((!q.adaptive&&(q.observedFlight!==16||!boosterAPI?.id||/^(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?23$/i.test(boosterAPI.id))||q.canUseGPS&&MissionPlan.flightFor(boosterAPI)===q.observedFlight)&&separation!=null&&q.flight!==15&&['auto','flight'].includes(positionSource())){
  const a=boosterReadout(q.seconds,.55),b=q.fused.B;
  if(finite(a?.h)&&b.hs!=='API'){b.h=a.h;b.hs='API';b.dp=3}
  if(finite(a?.s)&&b.ss!=='API'){b.s=a.s;b.ss='API'}
 }
 const key=separation==null?'A':'S';
 if(!latestShip){
  latestShip=webcastBridge(q,key);
  if(latestShip){
   if(key==='A')q.anchor=latestShip;
   const f=q.fused[key];
   if(!f.fit)f.fit=latestShip.fit;
   if(latestShip.estimated){
    if(!finite(f.h)){f.h=latestShip.alt/1000;f.hs='GPS estimate';f.dp=2}
    if(!finite(f.s)){f.s=latestShip.speed*3.6;f.ss='GPS estimate'}
   }
  }
 }
 // After a GPS bridge, prefer an optical globe reading to the proxy below.
 if(!q.diversion&&!latestShip&&key==='S'&&autoPlanFlight&&autoPlanHadGPS&&positionSource()==='auto'&&orbitalLabel(q.seconds)){
  latestShip=shipReference(q.seconds,true);
  if(latestShip)q.fused.S=Fusion.select(q,'S',latestShip);
 }
 if(!latestBooster&&separation!=null){
  latestBooster=webcastBridge(q,'B');
  if(latestBooster&&!latestBooster.estimated)q.fused.B=Fusion.select(q,'B',latestBooster);
  if(latestBooster&&!q.fused.B.fit)q.fused.B.fit=latestBooster.fit;
  if(latestBooster?.estimated&&latestBooster.baseTime!=null){
   const fields=q.fused.B;
   if(!finite(fields.h)){fields.h=latestBooster.alt/1000;fields.hs='GPS estimate';fields.dp=1}
   if(!finite(fields.s)){fields.s=latestBooster.speed*3.6;fields.ss='GPS estimate'}
  }
 }
}
function resetSplit(){webcastTracks.S.length=webcastTracks.B.length=0;latestBooster=null;separation=dualSince=latestShip=null;shipTrail=[];Model.split(null)}
function stageFrame(q){
 const t=q.seconds;
 if(!finite(t)){latestShip=latestBooster=null;return}
 if((positionSource()==='f15'||castPlan())&&!q.dual&&!q.fields.some(Boolean)&&t<(castPlan()?140:144))q.right=true;
 if(finite(optical?.time)&&t<optical.time-2){resetSplit();optical.reset()}
 if(q.dual&&t>30&&q.fields.some(Boolean)&&(q.fields[0]||q.fields[1]||t>100)){
  dualSince??=t;
  if(separation==null&&(t-dualSince>=2||t>=140&&q.fields.slice(0,2).some(Boolean)&&q.fields.slice(2).some(Boolean)))separation=dualSince;
 }else if(!q.dual&&q.right&&separation==null)dualSince=null;
 if(separation==null&&q.adaptive&&finite(q.planSplit)&&t>=q.planSplit&&(!q.right||!q.fields.some(Boolean)))separation=q.planSplit;
 if(separation==null&&t>=144&&positionSource()==='f15'&&!q.right&&(!q.dual||t>=147))separation=144;
 // When the gauges disappear, use the planned split only as part of
 // the illustrative track; prefer the actual two-stage HUD layout.
 if(separation==null&&castPlan()&&t>=140&&(!q.right||!q.fields.some(Boolean))&&(!q.dual||t>=143))separation=140;
 if(separation==null&&t>170&&!q.right&&!q.dual&&(q.arms||q.fields[0]&&q.fields[1]))separation=positionSource()==='f15'?144:t-21;
 if(separation!=null){
  q.split=Math.max(0,t-separation);
  if(q.right){
   q.dual=true;q.right=false;q.rs=q.speed;q.rh=q.alt;q.rhDecimal=q.hasDecimal;
   q.speed=q.alt=null;q.icon=null;
  }
 }
 latestShip=shipReference(t);
 if(q.adaptive&&latestShip){
  if(latestShip.proxy||!q.canUseGPS||MissionPlan.flightFor({...latestShip,gps:feed.find(p=>p.id===latestShip.id)?.gps})!==q.observedFlight)latestShip=null;
  else latestShip={...latestShip,adaptive:true,flight:q.observedFlight};
 }
 if(!q.adaptive&&latestShip&&!latestShip.proxy&&latestShip.reference==='Live ship GPS'&&
    (q.observedFlight===15||q.observedFlight===16&&!/^s(?:hip)?[ _-]?43$/i.test(latestShip.id)))latestShip=null;
 if(q.diversion&&latestShip?.proxy)latestShip=null;
 if(!latestShip)return;
 if(!q.dual&&separation==null&&(q.right||t<140))q.anchor=latestShip;
 if(separation!=null){
  if(castPlan()&&!optical?.points.length)q.seed=shipReference(Math.min(138,separation-1));
  if(positionSource()==='f15'&&!optical?.points.length)q.seed=recordedShip(recording,Math.min(138,separation-1));
 }
}
function acceptOptical(q){
 if(!optical)optical=boosterTrack();
 const before=optical.points.at(-1);
 if(!q.adaptive&&!q.orbitOnly&&finite(q.seconds)&&q.seconds>=-60&&q.seconds<=0&&!q.dual&&!q.anchor)
  q.anchor={...launchPad,met:q.seconds,gps:q.seconds,speed:0,reference:'Starbase pad reference'};
 const input=q.fused?.A?.integrated?{...q,alt:q.fused.A.h,speed:q.fused.A.s}:q;
 if(separation==null&&positionSource()==='auto'&&$('launchFallback').checked===false&&optical.points.some(p=>p.proxy||p.assisted))optical.reset();
 const point=!q.adaptive&&!q.orbitOnly&&separation==null?optical.push(input):null;
 if(point&&finite(q.ascentTime)){
  point.ascentTime=q.ascentTime;
  // With no GPS, preserve the webcast-only launch track and its assumed
  // course. Replace just the current second, including subsecond movement.
  if(!latestShip&&before&&before.met<=point.met&&finite(before.range)&&point.met-before.met<=2){
   const elapsed=point.ascentTime-(before.ascentTime??before.met);
   if(elapsed>=0&&elapsed<=2){
    const bearing=point.fit.bearing??110;
    const progress=advanceTrack(before,elapsed,point.alt,point.fit.horizontal,bearing);
    Object.assign(point,progress);
    point.range=before.range+elapsed*(point.fit.horizontal+(before.fit?.horizontal??before.vx??0))*.5*6371000/(6371000+point.alt);
   }
  }
 }

 // Store only the final selected position. The source-specific IDs
 // prevent drawing a segment between a globe estimate and a GPS fix.
 if(separation!=null||latestShip?.globe||latestShip?.returnModel)trackPoint(shipTrail,latestShip,q.seconds);
 trackPoint(webcastTracks.S,latestShip,q.seconds);
 if(separation!=null)trackPoint(webcastTracks.B,latestBooster,q.seconds);
 heldFrame=!!q.clock?.paused||!finite(q.seconds);
 $('castMode').hidden=true;
 if(mode==='cast'){render();return}
 if(!before&&(point||optical.points.length)&&(mode==='live'||mode==='replay'&&!playing)&&(!chosen||chosen.stale||q.anchor||q.seed||positionSource()==='f15'))setMode('cast');
 else if(mode==='cast')render();
}
function clearOptical(){
 resetSplit();optical?.reset();heldFrame=false;$('castMode').hidden=true;
 if(!Cast.linked()&&mode==='cast')setMode('live');
}
function renderCast(focus){
 // The optical stack track ends at separation. A stack sample must
 // never become the booster location in the absence of independent data.
 const a=separation==null?optical.points:shipTrail;
 const v=a.at(-1),held=heldFrame||!v||separation==null&&v.met!==optical.time;
 chosen=v;trail=a;
 const stage=separation!=null?'S':'A';
 $('vehicle').dataset.list='cast';
 $('vehicle').replaceChildren(new Option(stage==='S'?'Starship':'Full stack','estimate'));
 $('vehicle').disabled=true;
 $('mapTitle').textContent='EARTH · WEBCAST ESTIMATE';
 $('mapName').textContent=stage==='S'?'Starship':'Starship stack';
 $('location').textContent=v?'≈ '+fmt(v.range/1000,1)+' km along track · '+met(v.met):'Waiting for liftoff';
 flag(held?'Estimate held':stage==='S'?'Ship track':'Estimated',!held);
 $('metrics').innerHTML=metric('Altitude',fmt(v?.alt/1000,1),'km')+metric(v?.reference?'GPS speed':'Webcast speed',fmt(v?.speed*3.6),'km/h')+metric('Vertical speed',fmt(v?.fit?.vz),'m/s')+metric('Horizontal speed',fmt(v?.fit?.horizontal),'m/s');
 $('technical').innerHTML=rows({'Flight path':v?.fit?fmt(v.fit.path,1)+'°':'Unresolved','Assumed course':optical.turn?'290° · return':'110° · outbound','Along track':fmt(v?.range/1000,1)+' km'});
 $('feedNote').textContent=(held?'Last estimate only. ':'')+'From Starbase, heading assumed. '+(v?.bridged?'Interpolated across missing gauges. ':'')+(v?.reference||v?.origin?.reference?'Anchor: '+(v.reference||v.origin.reference)+'.':'No GPS fix used.');
 if(tab==='flight'&&v&&!Cast.linked()){
  Model.split(null);
  Model.follow(stage);
  const pose=stage==='A'?Cast.stackPose():null;
  Model.align(pose?.angle??null,stage);
  $('poseInfo').textContent=pose?.source||'Attitude unavailable';
 }
 if(stage==='S'){
  $('location').textContent=v?fmt(v.alt/1000,1)+' km · '+met(v.met):'Waiting for ship coordinates';
  $('mapTitle').textContent=v?.reference||'Ship track';
  $('feedNote').textContent='Booster coordinates unavailable.';
 }
 const camera=followCamera(v?.ascentTime??v?.met,v,separation,v?.fit?.path??null,held?'Last estimate':'');
 const vector=v?.fit||Cast.motionAt?.(v?.met);
 const caught=stage==='S'&&Cast.caught?.(Cast.time());
 if(camera&&caught){camera.caught=true;camera.note='Caught · webcast';camera.armAngle=0}
 const cutoff=vector&&!held&&!caught?Cutoff.estimate(v,v.met,{...vector,bearing:vector.bearing??110},'Webcast'):null;
 Globe.update(v,a,[],[],focus,[],camera,cutoff);
 $('past').disabled=a.length<2;coastControl(cutoff);
 $('past').title='Estimated track';
 $('timelineName').textContent='WEBCAST · ALTITUDE';$('timeCode').textContent=met(v?.met);
 $('attribution').textContent=v?.reference||v?.origin?.reference||'Optical estimate · No GPS';$('sourceState').textContent='Webcast track uses local optical data.';
 chart(a,'cast');clock();
}

function setMode(m){
 StagePair.switcher(false);
 if(!$('watch').hidden)Observer.close();
 if(Cast.linked()&&m!=='cast'){switchTab('webcast');$('readingNote').textContent='Disconnect the video before changing time sources.';return}
 ++sourceRequest;
 if(m!=='webcastReplay'&&typeof WebcastReplay!=='undefined')WebcastReplay.leave();
 if(playback()&&mode!==m&&tab!=='webcast'){Model.split(null);Model.align(null);$('poseInfo').textContent=''}
 if(mode==='cast'&&m!=='cast'&&tab!=='webcast'){Model.split(null);Model.align(null);$('poseInfo').textContent=''}
 $('castMode').classList.toggle('selected',m==='cast');
 $('events').hidden=m==='cast';$('mission').disabled=m==='cast';

 if(mode===m&&m==='live'){refresh();return}
 mode=m;liveGeneration++;modelChoice='';vehicle=m==='live'?liveVehicle:'';
 if(!playback())playing=false;
 $('liveMode').classList.toggle('selected',m==='live');$('replayMode').classList.toggle('selected',m==='replay');
 for(let k of ['play','seek','rate'])$(k).hidden=!playback();
 if(m==='live'){render(true);refresh()}else render(true)
}
let replayIdx=0;
function atTime(t){
 const track=timeRows();
 let a=0,b=track.length-1;
 while(b>a+1){let i=(a+b)>>1;if(track[i].met<=t)a=i;else b=i}
 replayIdx=a;
 const p=track[a],q=track[b],k=V((t-p.met)/(q.met-p.met),0,1);
 const curve=t>=0?recordedShip(track,t,0):null;
 if(curve)return {...p,...curve,gps:p.gps+t-p.met,name:p.name,stale:false};
 if(t>=-60&&t<0)return {...p,...launchPad,speed:0,velocity:{horizontal:0,vz:0,bearing:null},gps:p.gps+t-p.met,met:t,stale:false,name:p.name};
 return {...p,lat:p.lat+k*(q.lat-p.lat),lon:wrap(p.lon+wrap(q.lon-p.lon)*k),alt:p.alt+k*(q.alt-p.alt),met:t,gps:p.gps+t-p.met,stale:false};
}
function simplify(a,from,to){return a.slice(Math.max(0,from),to).map((q,i,b)=>i>0&&q.gps-b[i-1].gps>120?{...q,gap:true}:q)}
function ageFix(v){return v?.gps==null?Infinity:(Date.now()-when(v.fixGps==null?v:{gps:v.fixGps}))/1000}
function flag(t,active=false){$('fresh').textContent=t;$('fresh').dataset.tone=active?'active':'idle'}
function renderCatalog(p,focus){
 chosen=null;vehicle='';
 $('mapName').textContent=p.name;$('mapTitle').textContent='EARTH · PROPAGATED ORBIT';
 $('location').textContent='≈ '+fmt(p.lat,2)+'°, '+fmt(p.lon,2)+'°';
 $('dataTitle').textContent='SHIP 43 · ORBIT ESTIMATE';
 $('metrics').innerHTML=metric('Altitude',fmt(p.alt/1000,1),'km','SGP4');
 $('technical').innerHTML=rows({Source:p.label,Position:'Propagated · no live fix'});
 $('attribution').textContent=p.label+' · SGP4 estimate';
 $('sourceState').textContent='No fresh ship GPS. Showing an orbital estimate.';
 $('feedNote').textContent='Catalog orbit propagated to the current time. Burns can change the track.';
 $('timelineName').textContent='AWAITING GPS';$('timeCode').textContent='';
 $('vehicle').replaceChildren(new Option('Ship 43 · estimate',''));$('vehicle').dataset.list='catalog';
 $('stageSwitch').hidden=true;$('past').disabled=true;coastControl(null);
 Model.choose('S');modelChoice='catalog';Model.split(null);$('poseInfo').textContent='Illustrative attitude';
 flag('Orbit estimate');Globe.update(p,[],[],[],focus,[],null,null);chart([],null);clock();
}
function render(focus=false){
 if(typeof Engines!=='undefined'&&mode!=='replay'&&mode!=='webcastReplay')Engines.draw(Cast.linked()?Cast.engines?.():null);
 if(Cast.linked()){
  if(Cast.syncedPoint?.()){Cast.sync(focus);return}
  if(tab==='flight'){
   const rendered=castMap(focus);
   if(!rendered&&optical?.points.length&&separation==null)renderCast(focus);
   else if(!rendered){
    $('mapName').textContent=separation!=null&&StagePair.focus==='B'?'Super Heavy':'Webcast';
    $('mapTitle').textContent=Cast.diverted?.()?Cast.adaptive?.()?'WEBCAST · RETURN ESTIMATE PAUSED':'WEBCAST · STARBASE ESTIMATE PAUSED':'EARTH · WEBCAST CLOCK';
    $('location').textContent=Cast.diverted?.()?'Waiting for a position fix':'No matched position';
    $('future').disabled=$('past').disabled=true;
    Globe.update(null,[],[],[],false);
    $('mapMessage').textContent=StagePair.focus==='B'?'Booster coordinates unavailable':'No matched position';
   }
  }
  Cast.sync();return;
 }
 $('dataTitle').textContent=mode==='cast'?'TRACK ESTIMATE':'TELEMETRY';
 $('events').hidden=mode==='cast';$('mission').disabled=mode==='cast';
 for(const id of ['play','seek','rate'])$(id).hidden=!playback();
 if(mode==='cast')return renderCast(focus);
 $('vehicle').disabled=false;
 const rep=playback(),live=mode==='live';
 if(live)feed=feed.filter(freshLive);
 if(mode==='webcastReplay')return WebcastReplay.render(focus);
 if(rep){$('seek').min=Math.ceil(timeRows()[0].met);$('seek').max=Math.floor(timeRows().at(-1).met)}
 let list=rep?[atTime(seconds)]:(live?feed:imported).map(p=>({...p,stale:live&&(p.held||ageFix(p)>120||ageFix(p)<-10||!!report)}));
 if(live)list=list.map(p=>{
  if(p.adaptive&&!p.flight&&typeof MissionPlan!=='undefined')p={...p,flight:MissionPlan.flightFor(p)};
  return liveAnimation(p);
 });
 if(live&&(tab==='flight'||tab==='vehicle')&&typeof Community!=='undefined'&&!list.some(p=>(/^s(?:hip)?[ _-]?\d+$/i.test(p.id)||isB(p.id))&&!p.stale&&ageFix(p)<=bridgeSeconds)){
  const shared=Community.latest();
  if(shared)return Community.display(shared,focus);
 }
 if(live&&tab==='flight'&&typeof Orbital!=='undefined'&&!list.some(p=>!p.stale&&ageFix(p)<=bridgeSeconds)){
  const estimate=Orbital.live();
  if(estimate)return renderCatalog(estimate,focus);
 }
 if(live&&StagePair.focus==='B'&&!$('stageSwitch').hidden){
  const b=list.find(p=>isB(p.id)&&!p.stale&&ageFix(p)<=bridgeSeconds&&
    p.met>=(p.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.get(p.flight)?.split??0:140));
  const ship=list.find(p=>/^s(?:hip)?[ _-]?\d+$/i.test(p.id)&&!p.stale);
  if(b||ship)vehicle=(b||ship).id;
 }
 const v=list.find(p=>p.id===(vehicle||(live?liveVehicle:"")))||list.find(p=>live&&/^s(?:hip)?[ _-]?\d+$/i.test(p.id)&&!p.stale)||list.find(p=>!p.stale)||list[0]||null;
 chosen=v;vehicle=v?.id||'';if(live&&v)liveVehicle=vehicle;
 const opts=JSON.stringify(list.map(p=>p.id));
 if($('vehicle').dataset.list!==opts){$('vehicle').dataset.list=opts;$('vehicle').replaceChildren(...list.map(p=>new Option(p.name,p.id)));if(!list.length)$('vehicle').add(new Option('No coordinates',''))}
 $('vehicle').value=vehicle;
 $('mapName').textContent=v?.name||'Awaiting a fix';
 $('mapTitle').textContent=rep?'EARTH · FLIGHT 15 REPLAY':!live?'IMPORTED COORDINATES':v?.stale?'EARTH · LAST REPORTED POSITION':'EARTH · REPORTED POSITION';
 $('location').textContent=v?Math.abs(v.lat).toFixed(4)+'° '+(v.lat<0?'S':'N')+'  /  '+Math.abs(v.lon).toFixed(4)+'° '+(v.lon<0?'W':'E'):'No reported position';
 if(rep)flag(playing?'Replay':'Paused',true);else if(!live)flag('Imported');else if(v?.stale)flag(report||v.held?'Last known':'Stale fix');else if(v)flag('Receiving',true);
 const series=rep?timeRows():(live?historyFeed:historyImported)[vehicle]||[];
 const idx=rep?replayIdx:v?series.findIndex(q=>q.gps===(v.fixGps??v.gps)):-1;
 const j=rep?Math.min(idx+1,series.length-1):idx;
 const motion=v?.estimated?v.fit:(live&&v&&poweredMotion(v))||direction(series[j-1],series[j]),delta=direction(series[j-2],series[j-1]);
 const speed=rep&&finite(v.speed)?v.speed:v?.spd>0?v.spd:motion?.speed,climb=rep&&v.velocity?v.velocity.vz:motion?.vz;
 let acc=delta&&motion?2*(motion.speed-delta.speed)/(series[j].gps-series[j-2].gps):null;
 // Do not show the mean of the entire first GPS interval on the pad.
 if(rep&&seconds>=-60&&seconds<140&&v.velocity){
  const earlier=seconds>.5?recordedShip(series,seconds-.5,0):null;
  acc=seconds<=0?0:(speed-(earlier?.speed??0))/Math.min(.5,seconds);
 }
 let shownSpeed=speed!=null?fmt(speed*3.6,0):'N/A';
 const low=v?.alt!=null&&Math.abs(v.alt)<1000;
 const info=metric('Altitude',v?.alt!=null?fmt(low?v.alt:v.alt/1000,low?2:rep&&v.alt<100000?3:1):'N/A',low?'m':'km');
 const xyz=v?.xyz||(v&&finite(v.alt)?toECEF(v):null);
 const sparse=!!v&&!motion&&xyz;
 const fix=v?.gps!=null?stamp(when({...v,gps:v.fixGps??v.gps})).slice(5):'Unknown';
 $('metrics').innerHTML=info+(sparse&&!(v?.spd>0)?metric('Fixes recorded',fmt(series.length)):metric(v?.estimated?'Estimated speed':v?.spd>0?'Reported speed':'Derived speed',shownSpeed,'km/h'))+(sparse?'':metric('Vertical rate',fmt(climb,1),'m/s')+metric('Speed change',fmt(acc,2),'m/s²'));
 const tech=sparse?{'ECEF X':fmt(xyz[0]/1000,3)+' km','ECEF Y':fmt(xyz[1]/1000,3)+' km','ECEF Z':fmt(xyz[2]/1000,3)+' km','GPS fix':fix}:{'Heading':finite(motion?.bearing)?fmt(motion.bearing,1)+'°':'N/A','Flight path angle':finite(motion?.path)?fmt(motion.path,1)+'°':'N/A','GPS fix':fix};
 if(rep){
  delete tech['GPS fix'];tech['Recorded time']=fix;
  if(v.velocity)tech['Heading']=v.velocity.horizontal>=3?fmt(v.velocity.bearing,1)+'°':'N/A';
  if(v.fit)tech['Flight path angle']=fmt(v.fit.path,1)+'°';
  else if(v.velocity&&seconds<25)tech['Flight path angle']=speed>.5?
    fmt(Math.atan2(v.velocity.vz,v.velocity.horizontal)*180/Math.PI,1)+'°':'N/A';
 }
 if(tab==='vehicle'){
  tech['Ground reference']='Earth-fixed';tech['Surface mesh']='1,507,542 tris';tech['Stack height']='124.4 m';tech['Hull diameter']='9 m';tech['Engines']='33 + 6'
 }
 $('technical').innerHTML=rows(tech);
 $('feedNote').textContent=(v?.stale?'Last known fix only. ':'')+(rep?'Recorded ship positions, interpolated between fixes. ':list.some(x=>isB(x.id))?'A booster position is available. ':'No booster coordinates in this feed. ')+(list.length>1?'Select a vehicle to inspect.':'');
 if(sparse)$('feedNote').textContent+=(v.xyz?' Earth-fixed coordinates from the feed.':' Earth-fixed coordinates derived from the fix.')+(speed==null?' Speed needs successive fixes.':'');
 if(tab==='webcast')$('feedNote').textContent=(v?.stale?'Last known GPS fix. ':'')+'The position feed uses its own clock. Webcast angles use only the shared video.';
 if(live&&!v){
  // clock() resolves the live standby display from the SpaceX listing.
  $('metrics').innerHTML='';$('technical').innerHTML='';
  $('feedNote').textContent=report==='Telemetry temporarily unavailable'?'Feed unavailable. Retrying when polling is enabled.':'No fresh GPS fixes. Open Webcast to track a broadcast.';
  if(tab==='flight'&&!modelChoice){Model.choose('A');modelChoice='idle'}
  if(tab==='flight')$('poseInfo').textContent='Vehicle model · no live fix';
 }else if(live&&tab==='flight')$('poseInfo').textContent='';
 if(modelChoice!==vehicle&&tab!=='webcast'&&v){Model.choose(stage(v));modelChoice=vehicle}
 if(live&&v?.estimated){
  $('mapTitle').textContent=v.expired?'EARTH · ESTIMATE HELD':'EARTH · '+v.reference.toUpperCase();
  $('feedNote').textContent='Estimated from GPS · last fix '+fmt(v.age,0)+' s ago. '+(v.expired?'Waiting for a new fix.':'Updates for up to 40 s.');
  flag(v.expired?'Held':'Estimated',!v.expired);
 }
 const dataPoints=series.slice(0,idx+1);
 trail=simplify(dataPoints,idx-226,idx+1);
 if(rep||live&&v?.estimated)trail.push(v);
 const timed=live&&!v?.stale&&(v?.expired||ageFix(v)<=bridgeSeconds)?v?.met:null;
 const mt=rep?seconds:timed;
 const angle=v?.fit?.path??(mt<25?90:motion?.path);
 const flight16=live&&v&&!v.adaptive&&(LiveSky.ship(v.id)||LiveSky.booster(v.id));
 const mission=v?.adaptive&&typeof MissionPlan!=='undefined'?MissionPlan.get(v.flight):null;
 const staging=flight16?140:rep?144:mission?.split??(live&&v&&(isB(v.id)||mt>600)?0:Infinity);
 const split=finite(mt)&&mt>=staging?staging:null;
 const onBooster=live&&v&&isB(v.id);
 const cam=onBooster&&finite(mt)?StagePair.camera({...v,dual:true,pose:0,leg:'GPS',range:v.adaptive?MissionPlan.range(v,MissionPlan.get(v.flight)?.boosterTarget):Math.hypot((v.lat-launchPad.lat)*111195,(v.lon-launchPad.lon)*99940)},mt):rep||live?followCamera(mt,v,split,angle,''):null;
 if(cam&&onBooster){cam.noAttitude=true;cam.note=v.estimated?v.reference:'Booster GPS';cam.title=v.estimated?'Booster · est.':v.name}
 // For unlinked replay and prediction the phase is the only attitude
 // cue. This is display-only and never enters the trajectory solution.
 const entryEnd=mode==='replay'?77767:77737;
 const phasePose=cam?.entry&&(rep||flight16)&&!onBooster&&!v.stale;
 if(phasePose){
  cam.pitch=Attitude.entryPitch(v.alt,mt>=entryEnd?mt-entryEnd:600);
  if(!cam.returning)cam.note='Entry · illustrative pose';
 }
 $('poseInfo').classList.toggle('illustrative',!!phasePose);
 if((cam?.returning||phasePose)&&!onBooster&&tab==='flight'){
  const landing=cam.returning?approach(cam,rep?mt:null):null;
  Model.split(null);Model.align(landing?.angle??90-cam.pitch,'S',landing);
  if(landing&&!(rep&&WebcastReplay.hasArms15(mt))){
   $('technical').innerHTML+=rows({'Catch arms':'≈ '+fmt(cam.armAngle)+'° each · est.'});
   if(rep)$('feedNote').textContent='Flight 15 webcast timing. Ship pitch, arm opening and position between GPS fixes are estimated.';
  }
  $('poseInfo').textContent='Return · illustrative pose';
  if(rep&&seconds>=Attitude.catchTime){
   cam.caught=true;
   cam.note='Caught · Flight 15';
   $('feedNote').textContent='Webcast catch circle at T+22:32:27. First stationary GPS fix at T+22:32:46.8.';
  }else if(rep&&seconds>=81131&&seconds<Attitude.catchTime){
   cam.note='Tower approach · illustrative pose';
   $('feedNote').textContent='Ship and arm motion estimated from the Flight 15 webcast. Arm closure precedes engine shutdown.';
  }
 }else if((rep||flight16&&!onBooster&&finite(mt))&&tab==='flight'&&StagePair.focus!=='B'){
  const scope=mt<staging?'A':'S';
  Model.split(null);Model.align(90-(angle??0),scope);
  $('poseInfo').textContent=mt<=0?'Pad orientation':finite(angle)?'Direction of motion':'Attitude unavailable';
 }else if(onBooster&&tab==='flight'){
  Model.split(null);Model.follow('B');Model.align(null);
  $('poseInfo').textContent=v.estimated?'Position estimated · attitude unavailable':'Booster GPS · attitude unavailable';
 }
 const companion=(flight16||v?.adaptive)&&split!=null&&list.find(p=>!p.stale&&ageFix(p)>=-2&&ageFix(p)<=bridgeSeconds&&finite(p.met)&&Math.abs(p.met-mt)<=bridgeSeconds&&
  (onBooster?/^s(?:hip)?[ _-]?\d+$/i.test(p.id):isB(p.id))&&(!v.adaptive||Math.abs(p.gps-p.met-v.gps+v.met)<3));
 let model=rep?StagePair.get(seconds,false):flight16&&!onBooster&&!companion&&!v.expired?StagePair.fromLive(mt,dataPoints):null;
 // If only the ship has GPS, use this mission's published recovery plan.
 // Never substitute the previous flight's pad, vehicle or event times.
 if(live&&mission?.boosterTarget&&split!=null&&!onBooster&&!companion&&!v.expired&&!v.stale&&
    positionSource()==='auto'&&mt<=(mission.boosterLanding??split+249)&&$('returnFallback').checked){
  if(!recording.length)loadBoosterReference();
  else{
   const sim=MissionPlan.estimate(v.flight,mt,'B',null,null,null,'launch',false,'gps',split);
   if(sim?.point?.velocity)model=sim;
  }
 }
 const recorded=mode==='replay'&&model?StagePair.samples(mt).at(-1):null;
 const sample=live&&!onBooster&&!companion&&split!=null?boosterReadout(mt,40):null;
 const aligned=recorded&&Math.floor(mt)===recorded.gps?recorded:sample&&Math.abs(mt-sample.met)<1?sample:null;
 const pair=StagePair.refine(model,aligned?.h,aligned?.s);

 const standalone=live&&!v&&boosterReadout(boosterAPI?.met);
 const telemetryOnly=!pair&&(rep||flight16)&&!onBooster&&!companion&&split!=null&&mt<=410;
 if(companion)StagePair.focus=onBooster?'B':'S';
 StagePair.switcher(!!pair||!!companion||telemetryOnly);
 const selection=!!standalone||telemetryOnly&&StagePair.focus==='B';
 const chosenB=pair&&StagePair.focus==='B';
 const bLive=onBooster?v:companion;
 const gauges=standalone||sample||aligned;
 StagePair.gauges(gauges?.h??(bLive&&!bLive.estimated&&finite(bLive.alt)?bLive.alt/1000:null),gauges?.s??(bLive&&!bLive.estimated&&bLive.spd>0?bLive.spd*3.6:null));
 const course=chosenB?pair.point.velocity:!v||v.stale||live&&ageFix(v)>bridgeSeconds?null:
   v.velocity||v.fit||(idx>=1&&series[j].gps-series[j-1].gps<=45?motion:null);
 Model.reference(course,chosenB||onBooster?'B':rep||flight16?mt<staging?'A':'S':v?stage(v):null,!!chosenB,
   cam?.entry&&!onBooster&&!chosenB?v.alt:null,!!phasePose);
 if(phasePose&&!chosenB&&v.alt>=2000&&tab==='flight')
  $('poseInfo').textContent=v.alt<20000?'Shield down · est.':v.alt<100000?'Entry · shield est.':'Entry · illustrative pose';
 // Validate the interval between real fixes. The age of the current
 // estimate is bounded separately by bridgeSeconds below.
 const vel=(rep||live&&v?.estimated)&&v?.velocity?v.velocity:motion&&idx>=1&&series[idx].gps-series[idx-1].gps<=45?
  {...motion,horizontal:Math.sqrt(Math.max(0,motion.speed**2-motion.vz**2))}:null;
 const at=rep?seconds:v?.met;
 const otherBooster=companion&&!onBooster?companion:pair?.point;
 const secondaryRoute=!onBooster&&otherBooster?StagePair.forecast(otherBooster,mt,
   otherBooster.velocity||otherBooster.fit||liveVector(otherBooster)):null;
 const cutoff=selection||cam?.caught?null:chosenB?secondaryRoute:
  onBooster?StagePair.forecast(v,mt,vel):
  v&&!v.expired&&(!live||ageFix(v)>=-2&&ageFix(v)<=bridgeSeconds)?Cutoff.estimate(v,at,vel,
    rep?'Flight 15':live?'Live':'Imported',series):null;
 if(cutoff?.impact&&cam?.returning&&!chosenB){
  $('technical').innerHTML+=rows({'Impact without thrust':Cutoff.duration(cutoff.impact.dt)+' · '+met(Math.round(mt+cutoff.impact.dt))});
 }
 let readings;
 if(mode==='replay'&&(selection||chosenB))WebcastReplay.apply15(mt,cam,true);
 if(selection){
  readings=StagePair.showReadings(mt,rep,gauges,!!standalone);
  $('mapTitle').textContent=standalone?'SUPER HEAVY · NO POSITION':'SHIP TRACK · NO BOOSTER POSITION';
  if(standalone){$('mapName').textContent=nameOf(boosterAPI.id||'booster23');flag('Gauges only',true)}
  Globe.update(v,trail,[],[],focus,[],cam,null);
 }else if(chosenB){
  const b=pair.point;
  $('mapName').textContent=b.name;$('mapTitle').textContent='SUPER HEAVY · ILLUSTRATION';
  $('location').textContent=b.offshore?'Gulf of Mexico · position estimated':fmt(b.lat,3)+'° / '+fmt(b.lon,3)+'°';
  $('dataTitle').textContent=aligned?'BOOSTER · '+(recorded?'WEBCAST':'API'):'BOOSTER ESTIMATE';
  $('vehicle').replaceChildren(new Option(b.name,b.id));$('vehicle').disabled=true;$('vehicle').dataset.list='illustration';
  const label=recorded?'Webcast':'API';
  $('metrics').innerHTML=metric('Altitude',b.alt<1000?fmt(b.alt,1):fmt(b.alt/1000,2),b.alt<1000?'m':'km',finite(aligned?.h)?label:'Estimated')+
    metric('Speed',fmt(b.speed*3.6),'km/h',finite(aligned?.s)?label:'Estimated')+
    metric('Vertical speed',fmt(b.fit.vz,1),'m/s')+metric('Horizontal speed',fmt(b.fit.horizontal,1),'m/s');
  $('technical').innerHTML=rows({'Flight path angle':finite(b.fit.path)?fmt(b.fit.path,1)+'°':b.splash?'Splashdown':'At tower','Heading':finite(b.velocity?.bearing)&&b.velocity.horizontal>=3?'≈ '+fmt(b.velocity.bearing,1)+'°':'N/A','Return target':b.offshore?'Gulf of Mexico':b.scenario?mission.boosterTarget.name||'Mission target':'Starbase',
    ...(gauges&&!aligned?{'Last booster reading':met(gauges.met)}:{})});
  $('feedNote').textContent=(b.offshore?'Offshore divert':b.leg)+' · Modeled position and motion. No booster GPS.';
  Model.split(null);Model.follow('B');Model.align(b.pose??null,'B');$('poseInfo').textContent=b.splash?'Splashdown · illustration ended':'Illustrative booster attitude';
  Globe.update(b,pair.trail,[],[{...v,secondary:true}],focus,trail,StagePair.camera(b,mt),cutoff);
 }else{
  const others=pair?[{...pair.point,secondary:true}]:list.filter(p=>p!==v&&(!live||!isB(p.id)||p===companion)).map(p=>p===companion?{...p,secondary:true}:p);
  const secondPath=companion?(historyFeed[companion.id]||[]).filter(p=>p.gps>=companion.gps-300&&p.gps<=companion.gps):pair?.trail||[];
  if(pair)$('feedNote').textContent='Ship GPS · Super Heavy return estimated from separation.';
  if(telemetryOnly)$('feedNote').textContent=rep?
    'Ship 42 GPS. Select Super Heavy for recorded webcast readings.':
    'Ship GPS only. Link the webcast for Super Heavy speed and altitude.';
  if(onBooster&&!v.stale)$('dataTitle').textContent=v.estimated?'BOOSTER · ESTIMATE':'BOOSTER GPS';
  if(companion&&!onBooster)$('feedNote').textContent='Independent booster GPS available. Select Super Heavy for its track.';
  // A live estimate can cross staging before a new GPS fix brackets
  // it. The extra marker never becomes a selectable fix or a forecast.
  if((flight16||v?.adaptive)&&split!=null&&!pair&&!companion&&!v.expired&&!v.stale&&ageFix(v)>=-2&&ageFix(v)<=bridgeSeconds){
   const anchor=onBooster?{...v,dual:true}:v,prior=dataPoints.at(v.estimated?-1:-2);
   const marker=separationIllustration(mt,split,anchor,!onBooster,prior)||
    (flight16&&!onBooster&&flight16BoosterView(mt,v)?.point);
   if(marker){
    others.push({...marker,secondary:true});
    $('feedNote').textContent=onBooster?'Ship separation is illustrative. No ship position was reported.':
     'Super Heavy is illustrative. No booster position was reported.';
   }
  }
  if(mode==='replay')WebcastReplay.apply15(mt,cam,false);
  Globe.update(v,trail,[],others,focus,secondPath,cam,cutoff,null,secondaryRoute);
 }

 $('past').title=trail.length>1?'Show recorded positions':'A trail needs two fixes';
 $('past').disabled=trail.length<2;coastControl(cutoff||secondaryRoute);
 $('attribution').textContent=rep?'StarDash · Recorded telemetry from SpaceX':live?source+' · '+(v?.gps!=null?stamp(when(v)):'No timestamp'):'Local JSON import';
 $('sourceState').textContent=(report||source)+' · '+list.length+' vehicle(s). '+(list.length?list.map(p=>p.id).join(', '):'No reported vehicles.');
 $('timelineName').textContent=rep?'FLIGHT 15 · ALTITUDE':live?'ALTITUDE HISTORY':'IMPORTED ALTITUDE';
 $('timeCode').textContent=rep?met(seconds):v&&!v.stale&&v.met!=null?met(v.met):'';
 if(rep)syncPlayback();
 if(selection){
  $('timelineName').textContent='SUPER HEAVY · '+(rep?'WEBCAST SAMPLES':gauges?'API SAMPLE':'AWAITING TELEMETRY');
  $('attribution').textContent=rep?'Flight 15 · Booster webcast readings · Ship 42 GPS':source+(gauges?' · Booster gauges':' · Waiting for booster telemetry');
  chart(readings,'samples');
  $('seek').hidden=true;
 }else if(chosenB){
  $('timelineName').textContent='SUPER HEAVY · ESTIMATED ALTITUDE';
  $('attribution').textContent='Super Heavy · Estimated return'+(aligned?' with '+(recorded?'webcast':'API')+' readings':'');
  const history=recorded?castHistory(pair.trail,StagePair.samples(mt).filter(x=>finite(x.alt)).map(x=>({...x,met:x.gps,gps:replay.liftoffUnix-gpsSec+x.gps})),mt):pair.trail;
  chart([...history,...(pair.future||[]).slice(1)],null);
  $('seek').hidden=true;
 }else chart(rep?series:series.slice(-200),rep?seconds:null);
 clock()
}
function syncPlayback(){
 const seek=$('seek'),button=$('play'),label=playing?'Pause':'Play';
 seek.value=seconds;
 seek.setAttribute('aria-valuetext',met(seconds));
 if(button.textContent!==label)button.innerHTML=icon(playing?'pause':'play')+label;
}
let lastChart=[];
function chart(a,playTime,cursor=null){
 lastChart=[a,playTime,cursor];let el=$('chart'),w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;
 if(el.width!==w*2||el.height!==h*2){el.width=w*2;el.height=h*2}
 let ctx=el.getContext('2d');ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,w,h);
 let pts=a.filter(q=>finite(q.alt)&&finite(q.gps));let start=pts[0]?.gps,end=pts.at(-1)?.gps;
 ctx.strokeStyle='#213242';ctx.lineWidth=1;
 for(let k=0;k<=4;k++){let x=w*k/4;ctx.beginPath();ctx.moveTo(x,2);ctx.lineTo(x,h-3);ctx.stroke()}
 ctx.beginPath();ctx.moveTo(0,h-4);ctx.lineTo(w,h-4);ctx.stroke();
 if(playTime==='samples'&&pts.length<2){
  ctx.fillStyle='#9eb0c2';ctx.font='13px Segoe UI, sans-serif';
  ctx.fillText(pts.length?met(pts[0].gps)+' · '+fmt(pts[0].alt/1000,1)+' km':'Waiting for a booster reading',6,31);
  $('ticks').textContent='';return
 }
 if(pts.length<2){ctx.fillStyle='#9eb0c2';ctx.font='14px Segoe UI, sans-serif';ctx.fillText(pts.length?'Waiting for another timestamped fix. Try the recorded flight.':'No altitude samples yet.',6,31);$('ticks').textContent='';return}
 let hi=Math.max(1,...pts.map(q=>q.alt)),lo=Math.min(0,...pts.map(q=>q.alt));
 const xx=v=>(v-start)/Math.max(1,end-start)*w,yy=v=>h-5-(v-lo)/(hi-lo)*(h-14);
 if(playTime==='samples'){
  ctx.fillStyle='#61d9e6';
  for(const p of pts){ctx.beginPath();ctx.arc(V(xx(p.gps),4,w-4),yy(p.alt),3,0,2*Math.PI);ctx.fill()}
  $('ticks').innerHTML=[start,end].map(t=>'<span>'+met(t)+'</span>').join('');
  return;
 }
 const line=new Path2D(),area=new Path2D();
 const replayChart=typeof playTime==='number';
 pts.forEach((p,i)=>{
  const continuous=i&&!p.gap&&p.gps-pts[i-1].gps<(playTime==='cast'?11:125);
  const x=xx(p.gps),y=yy(p.alt);
  line[continuous?'lineTo':'moveTo'](x,y);
  if(replayChart){
   if(!continuous){
    if(i)area.lineTo(xx(pts[i-1].gps),h);
    area.moveTo(x,h);
   }
   area.lineTo(x,y);
  }
 });
 ctx.strokeStyle='#61d9e6';ctx.lineWidth=1.55;ctx.stroke(line);
 if(playTime==='cast'){
  const p=pts.at(-1);
  ctx.fillStyle='#f5d09f';ctx.beginPath();ctx.arc(w-3,yy(p.alt),2.5,0,2*Math.PI);ctx.fill();
 }
 if(playTime!=null&&playTime!=='cast'){
  area.lineTo(w,h);const fill=ctx.createLinearGradient(0,0,0,h);fill.addColorStop(0,'#45e0ed44');fill.addColorStop(1,'#45e0ed00');ctx.fillStyle=fill;ctx.fill(area);
  const shown=cursor||chosen;let x=xx(shown.gps);ctx.fillStyle='#f5d09f';ctx.fillRect(x-1,1,2,h);if(finite(shown.alt)){ctx.beginPath();ctx.arc(x,yy(shown.alt),4,0,2*Math.PI);ctx.fill()}
 }
 $('ticks').innerHTML=Array.from({length:5},(_,i)=>'<span>'+(finite(pts[0]?.met)?met(pts[0].met+i*(end-start)/4):playTime==='cast'||cursor?.undated?met(start+i*(end-start)/4):localStamp((gpsSec+start+i*(end-start)/4)*1000,false).slice(11))+'</span>').join('');
}
new ResizeObserver(()=>{if(lastChart.length)chart(...lastChart)}).observe($('chart'));
async function refresh(){
 if(mode!=='live'&&!(mode==='cast'&&['auto','flight'].includes(positionSource()))&&!Observer.watching16())return;
 const generation=liveGeneration,req=++lastRequest;
 try{
  $('refresh').disabled=true;
  const r=await fetch('/telemetry?fallback='+($('fallback').checked?1:0)+'&stages=1',{cache:'no-store',signal:AbortSignal.timeout(8500)});
  if(!r.ok)throw Error('No upstream feed');let raw=await r.json();
  if((mode!=='live'&&mode!=='cast'&&!Observer.watching16())||generation!==liveGeneration||req!==lastRequest)return;
  source=r.headers.get('X-Telemetry-Source')||'SpaceX';
  boosterAPI=raw?.boosterGauges??null;
  const items=normalize(raw);report=items.length?'':Number(r.headers.get('X-Telemetry-Stale'))?'Previous fixes expired':'No vehicles reported';
  feed=mergeLive(items).map(p=>{
   const flight=typeof MissionPlan!=='undefined'?MissionPlan.flightFor(p):null;
   return flight===16||!flight&&/^(?:s(?:hip)?[ _-]?43|(?:b(?:ooster)?|sh|super[ _-]?heavy)[ _-]?23)$/i.test(p.id)?p:
    {...p,flight,adaptive:true};
  });LiveSky.record(feed);if(!feed.length&&!report)report='No valid position'
 }catch(e){if(generation!==liveGeneration||req!==lastRequest)return;feed=[];report='Telemetry temporarily unavailable'}
 finally{if(req===lastRequest)$('refresh').disabled=false}
 if(mode==='live'||mode==='cast')render();
 Observer.update();clock()
}
const orbitTables=new WeakMap();
function orbitReading(){
 if(!$('watch').hidden)return null;
 const linked=Cast.linked(),source=linked?(castPlan()&&!Cast.diverted?.()?'plan':positionSource()):'';
 if(linked&&Cast.syncedRecord?.()){
  const p=Cast.syncedPoint();
  return p?.flight===16?Orbit.webcastProgress(p,p.met,p.period):typeof MissionPlan!=='undefined'?MissionPlan.progress(p,p?.met,p?.period):null;
 }
 if(linked&&Cast.adaptive?.())return Cast.globeOrbit?.()||null;
 if(linked&&(source==='orbit'||Cast.diverted?.()&&source==='plan'))return null;
 if(linked&&source!=='f15'){
  const fitted=Cast.globeOrbit?.();
  if(fitted)return fitted;
 }
 if(!linked&&mode==='webcastReplay'){
  const v=WebcastReplay.point;
  return v?.flight===16?Orbit.webcastProgress(v,seconds,v.period):typeof MissionPlan!=='undefined'?MissionPlan.progress(v,seconds,v?.period):null;
 }
 if(!linked&&mode==='live'&&typeof Community!=='undefined'&&vehicle==='community-ship'){
  const shared=Community.latest();
  if(shared?.adaptive)return typeof MissionPlan!=='undefined'?MissionPlan.progress(shared,Community.frame(shared)?.met??shared.met,shared.period):null;
  if(shared)return Orbit.webcastProgress(shared,Community.frame(shared)?.met??shared.met,shared.period);
 }
 const archive=linked?source==='f15':mode==='replay';
 const plan=linked&&source==='plan';
 const live=!archive&&!plan;
 if(live&&(linked?source!=='auto':mode!=='live'))return null;
 const fix=live?LiveSky.current():null;
 if(live&&(!fix||!finite(fix.met)||fix.alt<0||!linked&&chosen&&isB(chosen.id)))return null;
 const t=linked?Cast.time():live?fix.met+Math.max(0,ageFix(fix)):seconds;
 if(!finite(t)||live&&Math.abs(t-fix.met)>bridgeSeconds)return null;
 // Count whole revolutions only up to the start of the deorbit burn.
 // Flight 16 uses its scheduled burn time until an earlier descent is seen.
 if(fix?.adaptive)return typeof MissionPlan!=='undefined'?MissionPlan.progress(fix,t):null;
 const start=archive?1590:1576,deorbit=archive?77757:77727;
 if(t<start)return null;
 const samples=archive?recording:plan?forecastRows:historyFeed[fix.id];
 if(!samples?.length)return null;
 // A synced Flight 15 webcast uses the same three-second GPS offset
 // as the ship marker. Never borrow a planned route for live tracking.
 const delay=linked&&archive?3:0;
 const tag=samples.at(-1);
 let table=orbitTables.get(samples);
 if(!table||table.tag!==tag||table.delay!==delay){
  const points=live?samples.filter(p=>Math.abs(p.gps-p.met-(fix.gps-fix.met))<5):samples;
  const earlyEntry=live?points.find(p=>p.met>start&&finite(p.alt)&&p.alt<=85000)?.met:null;
  const stop=Math.min(deorbit-delay,earlyEntry??Infinity);
  table={tag,delay,at:Orbit.revolutions(points,start-delay,stop)};
  orbitTables.set(samples,table);
 }
 const value=table.at(t-delay);
 if(!value)return null;
 return {...value,estimated:plan||live||value.estimated};
}
function showOrbit(){
 const panel=$('orbitCount'),value=orbitReading();
 panel.hidden=!value;
 if(!value)return;
 const {completed,current,percent,ended,estimated}=value;
 const prefix=estimated?'≈ ':'';
 const label=prefix+(ended?completed+' orbit'+(completed===1?'':'s')+' complete':'Orbit '+twoDigits(current)+' · '+percent+'%');
 if($('orbitText').textContent===label)return;
 $('orbitText').textContent=label;
 $('orbitProgress').setAttribute('stroke-dasharray',(ended?100:percent)+' 100');
 panel.setAttribute('aria-label',(estimated?'Estimated. ':'')+(ended?label.slice(prefix.length)+'.':'Orbit '+current+', '+percent+' percent. '+completed+' complete.')+' Counted from insertion shutdown.');
}
// An empty live globe is driven by the launch list, independently of any
// old replay epoch. Never turn a launch site into a vehicle position.
let launchStandby;
function showLaunchStandby(m,now,previous){
 const plan=typeof MissionPlan!=='undefined'?MissionPlan.get(MissionPlan.number(m?.slug)):null;
 const site=plan?plan.launch:m?.details?.launch??null;
 launchStandby={mission:m,site};
 const put=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value};
 const title=m?.title||'Starship';
 const place=site?.name||plan?.launchSite||m?.details?.launchSite||'Launch site pending';
 put('missionName',m?title:'SpaceX');
 put('mission',m?scheduledClock(m,now):'Next Launch TBD');
 put('mapTitle',m?title.toUpperCase():'STARSHIP');
 put('mapName',m?'Awaiting telemetry':'Next Launch TBD');
 put('location',m?place:'');
 put('dataTitle',m?'TELEMETRY':'STANDBY');
 put('feedNote',m?place:'');
 put('poseInfo','');
 const status=m?(m.paused||m.holdSeconds!=null?'Hold':m.live?'Live':'Scheduled'):'Standby';
 if($('fresh').textContent!==status)flag(status);
 if(!previous||previous.site!==site||previous.mission!==m)Globe.paint();
}
function clock(){
 const previous=launchStandby;
 launchStandby=undefined;
 updateMissionClock(previous);
 const idle=!!launchStandby&&!launchStandby.mission;
 if(idle!==(!!previous&&!previous.mission))$('layout').classList.toggle('unlisted',idle);
 if(previous&&!launchStandby)Globe.paint();
}
function updateMissionClock(previous){
 showOrbit();
 const now=Date.now();$('utc').textContent=localStamp(now).slice(11)+' local';$('utc').title=localLabel;
 if(Cast.capturing()){
  $('missionName').textContent=Cast.clockName?.()??'Webcast';
  $('mission').textContent=Cast.clockText?.()??(finite(Cast.time())?met(Cast.time()):'Reading clock');
  return;
 }
 const skyLive=Observer.liveMode();
 if(mode==='webcastReplay'&&!skyLive){
  $('missionName').textContent='Flight '+WebcastReplay.record.flight+' · Webcast';
  $('mission').textContent=met(seconds);return;
 }
 const fix=skyLive?LiveSky.current():mode==='live'?feed.find(p=>/^s(?:hip)?[ _-]?\d+$/i.test(p.id)&&ageFix(p)<=bridgeSeconds)||chosen:null;
 if(fix&&!report&&!fix.stale&&finite(fix.met)&&ageFix(fix)>=-2&&ageFix(fix)<=bridgeSeconds){
  $('missionName').textContent=(fix.flight?'Flight '+fix.flight+' · ':!fix.adaptive&&(LiveSky.ship(fix.id)||LiveSky.booster(fix.id))?'Flight 16 · ':'')+fix.name+' GPS';
  $('mission').textContent=met(fix.met+Math.max(0,ageFix(fix)));return
 }
 const sharedClock=mode==='live'&&vehicle==='community-ship'&&typeof Community!=='undefined'&&!LiveSky.current()?Community.latest():null;
 if(sharedClock){
  $('missionName').textContent='Flight '+(sharedClock.flight??16)+(sharedClock.projection?' · orbit prediction':' · shared webcast');$('mission').textContent=met(Community.frame(sharedClock)?.met??sharedClock.met);
  if(vehicle==='community-ship')$('timeCode').textContent=$('mission').textContent;
  return;
 }
 if(mode==='live'&&!fix&&boosterReadout(boosterAPI?.met)){
  $('missionName').textContent=nameOf(boosterAPI.id||'booster23')+' · Gauges';
  $('mission').textContent=met(boosterAPI.met);return;
 }
 const catalog=mode==='live'&&tab==='flight'&&!skyLive&&!chosen&&typeof Orbital!=='undefined'?Orbital.live():null;
 if(catalog){
  $('missionName').textContent='Flight 16 · propagated orbit';
  $('mission').textContent='≈ '+met(catalog.met);return;
 }
 const m=upcomingFlight(now);
 if(mode==='live'&&!skyLive&&!fix&&!Cast.linked()){
  showLaunchStandby(m,now,previous);
  return;
 }
 if(skyLive||mode==='live'&&LiveSky.started()){
  const fresh=fix&&!report&&!fix.stale&&ageFix(fix)>=-2&&ageFix(fix)<=bridgeSeconds;
  $('missionName').textContent=fresh?fix.name+' GPS':'Live telemetry';
  $('mission').textContent=fresh?'No mission time':'Awaiting GPS';return
 }
 if(mode==='cast'){$('missionName').textContent='Webcast';$('mission').textContent=met(optical.time);return}
 if(mode==='replay'){$('missionName').textContent='Flight 15 · Ship 42';$('mission').textContent=met(seconds);return}
 $('missionName').textContent=m?.title||'SpaceX schedule';
 $('mission').textContent=m?scheduledClock(m,now):schedule?'No announced time':'Timeline'
}
function upcomingFlight(now=Date.now()){
 const list=(schedule?.missions||[]).filter(m=>!m.archivedClock);
 return list.find(m=>m.paused||m.holdSeconds!=null||m.live)||
  list.find(m=>m.target!=null&&(m.target>now||m.windowClose>now||now-m.target<900000))||
  list.find(m=>m.target==null);
}
function scheduledClock(m,now){
 if(m.paused||m.holdSeconds!=null)return m.holdSeconds==null?'HOLD':'Hold · '+met(-Math.abs(m.holdSeconds));
 if(!finite(m.target))return m.stale?'Timing stale':'Time pending';
 if(m.kind==='window')return m.target>now?'Window · '+met((now-m.target)/1000):
  m.windowClose&&now>m.windowClose?'Window closed':'Window open';
 return m.target>now?met((now-m.target)/1000):'Awaiting liftoff';
}
function updateWebcastLink(){
 const link=$('officialWebcast'),m=upcomingFlight();
 const n=MissionTimeline.current()||Number(m?.slug?.split('-').pop());
 const data=MissionPlan.get(n),video=MissionPlan.webcastUrl(data);
 const href=video||(data?'https://www.spacex.com/launches/starship-flight-'+n:'https://www.spacex.com/launches/');
 if(link.getAttribute('href')!==href){
  link.href=href;
  link.textContent=data?'Flight '+n+(video?' webcast':' mission page'):'SpaceX launches';
 }
}
function scheduleInterval(now=Date.now()){
 const m=upcomingFlight(now);
 if(!m)return 120000;
 if(m.paused||m.live||m.holdSeconds!=null||finite(m.target)&&m.target-now<=3600000)return 5000;
 return 30000;
}
let scheduleBusy=false,nextSchedule=0;
async function getSchedule(){
 if(scheduleBusy)return;
 scheduleBusy=true;
 let ok=false;

 try{
  const r=await fetch('/mission-schedule',{cache:'no-store',signal:AbortSignal.timeout(8500)});
  const next=await r.json();
  if(!r.ok||!Array.isArray(next?.missions))throw Error('Schedule unavailable');
  ok=!next.timingUnavailable;
  next.missions=next.missions.filter(m=>!(m.slug==='starship-flight-16'||/flight\s*16\b/i.test(m.title))||
    Math.max(m.target||0,m.windowOpen||0)>=forecastOpen*1000);
  next.missions.sort((a,b)=>(a.target??Infinity)-(b.target??Infinity));
  schedule=next;
  if(typeof MissionPlan!=='undefined'){
   const labels=[];
   for(const m of next.missions){
    const id=MissionPlan.number(m.slug);
    if(!id)continue;
    const plan=MissionPlan.get(id);
    const direction=finite(plan.heading)?' · planned '+plan.heading+'°':plan.corridor?
      ' · '+(plan.corridor.local?'pasted':'USCG')+' estimate '+plan.corridor.bearing+'°':'';
    labels.push('Flight '+id+' · '+(plan.launch?.name||plan.launchSite||'Pad pending')+direction);
   }
   $('planStatus').textContent=labels.join(' / ')||'No upcoming Starship mission listed. Checking every two minutes.';
   Globe.paint();
  }
 }catch{
  if(schedule)schedule={missions:schedule.missions.map(m=>({...m,target:null,paused:false,holdSeconds:null,kind:'pending',stale:true}))};
  if($('planStatus'))$('planStatus').textContent='SpaceX schedule temporarily unavailable. Retrying automatically.'
 }finally{
  nextSchedule=Date.now()+(ok?scheduleInterval():10000);
  scheduleBusy=false;
 }
 updatePlan();
 if(typeof Orbital!=='undefined')Orbital.refresh();
 clock();updateWebcastLink();
 if($('eventList').open)showMilestones()
}
async function loadRecording(){
  if(!recording.length){
   replay=await (await fetch('/flight15-replay.json')).json();
   recording=replay.rows.map(([t,alt,lat,lon])=>({id:'ship42',name:'Ship 42',lat,lon,alt,met:t,gps:replay.liftoffUnix-gpsSec+t}));
   // Fit only the replay copy to the final gauge transitions. The
   // original replay.rows and live measurements keep their timestamps.
   // The white catch circle appears after the arms look closed.
   const contact=Attitude.catchTime,i=recording.findIndex(p=>p.met>=contact);
   const rest=recording[i],near=recording[i-1],far=recording[i-2];
   if(far?.alt>4000&&near?.alt>250&&near.alt<300&&rest?.alt<130&&rest.met-contact<30){
    const anchor=(p,met,alt=p.alt)=>({...p,met,alt,gps:p.gps+met-p.met,catchEstimate:true});
    // Locate intermediate altitude bins along the archived descent,
    // then interpolate smoothly in webcast time. The gauge rounds to
    // 100 m, so retain the high-resolution heights at GPS anchors.
    const atHeight=(met,alt)=>{
     let lo=far.met,hi=rest.met;
     for(let j=0;j<18;j++){
      const mid=(lo+hi)/2;
      if(recordedShip(recording,mid,0).alt>alt)lo=mid;else hi=mid;
     }
     const p=recordedShip(recording,(lo+hi)/2,0);
     return anchor({...near,lat:p.lat,lon:p.lon},met,alt);
    };
    recording.splice(i-2,2,anchor(far,81100),atHeight(81119.5,2100),atHeight(81131.5,920),
     atHeight(81136,520),anchor(near,81141),atHeight(81145.6,150),anchor(rest,contact));
   }
  }
 }
async function replayStart(){
 const request=++sourceRequest;
 if(typeof WebcastReplay!=='undefined')WebcastReplay.cancel();
 try{
  await loadRecording();
  if(request!==sourceRequest||Cast.linked())return;
  seconds=-60;rate=parseFloat($('rate').value);playing=true;lastTick=performance.now();setMode('replay');switchTab('flight');
  WebcastReplay.attach15();
 }catch(e){if(request===sourceRequest)flag('Replay unavailable')}
}
function readJSON(raw){
 try{
   let a=JSON.parse(raw);
   if(a.history)a={samples:Object.entries(a.history).flatMap(([k,v])=>v.map(p=>({...p,veh:k,spd:p.reported_speed_m_s})))};
   const list=normalize(a);
   if(!list.length)throw Error('No valid latitude and longitude pairs found');
   historyImported=Object.create(null);imported=hist(list,historyImported);$('error').textContent='';$('settings').close();setMode('file')
 }catch(e){$('error').textContent=e.message}
}
function saveFile(s,n,type){let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([s],{type}));a.download=n;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
function switchTab(next){
 if(next==='webcast'&&typeof MissionPlan!=='undefined')updateWebcastLink();
 if(next!=='flight'&&$('layout').classList.contains('immersive'))$('globeFull').click();
 if(next!==tab||!$('watch').hidden)Observer.close();
 tab=next;$('layout').dataset.view=tab;
 for(let b of all('[data-tab]')){b.classList.toggle('on',b.dataset.tab===tab);b.setAttribute('aria-pressed',String(b.dataset.tab===tab))}
 if(tab==='webcast'||Cast.linked()&&tab==='flight')Cast.sync();else {Model.split(null);Model.align(null);$('poseInfo').textContent='';modelChoice=''}
 $('expand').title=tab==='vehicle'?'Return to globe':'Expand model';
 Globe.paint();Model.paint();render()
}
for(let b of all('[data-tab]'))b.onclick=()=>switchTab(b.dataset.tab);
$('expand').onclick=()=>switchTab(tab==='vehicle'?'flight':'vehicle');
$('linkedMode').onclick=()=>switchTab('webcast');
$('castMode').onclick=()=>{setMode('cast');switchTab('flight')};
$('liveMode').onclick=()=>{setMode('live');switchTab('flight')};$('replayMode').onclick=replayStart;
$('play').onclick=()=>{if(seconds>=timeRows().at(-1).met)seconds=Math.max(0,timeRows()[0].met);playing=!playing;lastTick=performance.now();render()};
$('seek').oninput=e=>{seconds=+e.target.value;playing=false;render(true)};
$('rate').onchange=e=>rate=parseFloat(e.target.value);
$('vehicle').onchange=e=>{vehicle=e.target.value;StagePair.focus=isB(vehicle)?'B':'S';if(mode==='live'){liveVehicle=vehicle;try{localStorage.setItem(dataKey+'-selection',vehicle)}catch{}}render(true)};
$('options').onclick=document.querySelector('[data-action=sources]').onclick=()=>$('settings').showModal();
$('refresh').onclick=()=>{setMode('live');getSchedule()};$('fallback').onchange=refresh;$('automatic').onchange=()=>{if($('automatic').checked)refresh()};
$('classic').onclick=()=>location.href='/classic';
const trailSpan=$('communityTrail');
try{
 const pref=localStorage.getItem('fleet-community-trail');
 if(['1','2','4','all','received'].includes(pref))trailSpan.value=pref;
}catch{}
trailSpan.onchange=()=>{
 try{localStorage.setItem('fleet-community-trail',trailSpan.value)}catch{}
 render();
};
$('orbits').onchange=()=>render();$('plot').onclick=()=>readJSON($('input').value);$('upload').onclick=()=>$('jsonFile').click();
$('jsonFile').onchange=async e=>{const f=e.target.files[0];if(f)readJSON(await f.text());e.target.value=''};
$('download').onclick=()=>saveFile(JSON.stringify({exported_at:new Date().toISOString(),history:mode==='file'?historyImported:historyFeed}),'flight-history.json','application/json');
$('goReplay').onsubmit=e=>{
 e.preventDefault();
 if(!playback()||Cast.linked())return;
 const parts=$('goTime').value.split(':').map(Number);
 const t=parts[0]*3600+parts[1]*60+parts[2];
 const start=Math.max(0,timeRows()[0].met),end=timeRows().at(-1).met;
 if(!finite(t)||t<start||t>end){
  $('goTime').setCustomValidity('Enter a time from '+met(start)+' to '+met(end)+'.');$('goTime').reportValidity();return;
 }
 $('eventList').close();playing=false;seconds=t;render(true);
};
$('goTime').oninput=()=>$('goTime').setCustomValidity('');
function showMilestones(){
 const panel=$('eventData'),n=MissionTimeline.current();
 if(typeof MissionPlan!=='undefined')$('missionSummary').innerHTML=MissionPlan.summary(n,Cast.linked()?Cast.time():playback()?seconds:chosen?.met);
 if(mode==='webcastReplay')return WebcastReplay.milestones(panel);
 const timeline=MissionTimeline.get(n);
 panel.innerHTML=timeline?.rows.length?
   milestoneList('Flight '+n+(mode==='replay'?' · replay':timeline.published?' · milestones':' · planned milestones'),
      timeline.rows,MissionTimeline.launch(n),mode==='replay'):
   timeline?.pending?'<p>Loading mission timeline…</p>':'<p>No timeline available for this flight.</p>';
}
$('mission').onclick=$('events').onclick=async()=>{
 $('goReplay').hidden=!playback();
 $('goTime').setCustomValidity('');
 if(playback())$('goTime').value=met(Math.max(0,seconds)).slice(2);
 $('eventList').showModal();
 const n=MissionTimeline.current();
 showMilestones();
 await MissionTimeline.get(n)?.pending;
 if($('eventList').open)showMilestones();
};
$('dragLabel').onclick=()=>{$('settings').showModal();$('dragBeta').focus()};
$('dragBeta').onchange=()=>render();
// The visible clock is shared by live, replay and linked webcast sources.
// Start the flight instruments on the final ten countdown seconds.
// An unreadable clock or a hold cannot trigger the launch transition.
function broadcastTime(label){
 const m=/^T([+−-])(\d+):(\d{2}):(\d{2})$/.exec(label);
 if(!m||+m[3]>=60||+m[4]>=60)return null;
 const t=3600*Number(m[2])+60*Number(m[3])+Number(m[4]);
 return m[1]==='+'?t:t<=10?-t:null;
}
// Move the real clock so that telemetry can keep updating its digits
// during the transition. Only measure bounds when the layout changes.
function launchTransition(layout,mission){
 const readout=$('readout'),animations=new Set();
 function clear(){
  for(const animation of animations)animation.cancel();
  animations.clear();
  readout.classList.remove('departing');
  layout.classList.remove('launchReveal');
 }
 function play(el,frames,duration,delay=0){
  const a=el.animate(frames,{duration,delay,easing:'cubic-bezier(.22,.74,.25,1)',fill:'backwards'});
  animations.add(a);
  a.onfinish=()=>{
   if(!animations.delete(a))return;
   if(el===readout)readout.classList.remove('departing');
   if(!animations.size)layout.classList.remove('launchReveal');
  };
 }
 function prepare(t){
  clear();
  if(t===null||Math.abs(t)>10||!mission.animate||layout.classList.contains('hudOff')||
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return null;
  const before=mission.getBoundingClientRect(),panel=readout.getBoundingClientRect();
  if(!before.width)return null;
  if(panel.width){
   for(const k of ['left','top','width','height'])readout.style.setProperty('--from-'+k,panel[k]+'px');
   readout.classList.add('departing');
  }
  layout.classList.add('launchReveal');
  return ()=>{
   const after=mission.getBoundingClientRect();
   if(!after.width){clear();return}
   const x=before.left-after.left+(before.width-after.width)/2;
   const y=before.top-after.top+(before.height-after.height)/2;
   const quick=playback()&&!Cast.linked()&&rate>10?.55:1;
   if(panel.width)play(readout,[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(25px) scale(.97)'}],245*quick);
   play(mission,[
    {transform:'translate('+x+'px,'+y+'px) scale('+before.width/after.width+')',color:'#a6f1f2'},
    {transform:'translate('+x*.55+'px,'+y*.13+'px) scale(.94)',offset:.52},
    {transform:'translate(0,0) scale(1)'}
   ],760*quick);
   const rise=[{opacity:0,transform:'translateY(22px)'},{opacity:1,transform:'translateY(0)'}];
   play($('hudArc'),[{opacity:0,transform:'translateY(12px) scaleX(.48)'},{opacity:1,transform:'none'}],580*quick,100*quick);
   play($('hudEvents'),rise,460*quick,230*quick);
   play($('hudFlight'),rise,400*quick,330*quick);
   play($('hudGauges'),rise,520*quick,170*quick);
  };
 }
 return {prepare,clear};
}
function shortMilestone(name){
 const compact=name.split(' · ')[0].replace(/\s+/g,' ').trim();
 const keys=[
  [/max(?:imum)?[ -]?q\b|maximum dynamic pressure/i,'Max Q'],[/lift[ -]?off/i,'Liftoff'],
  [/stage sep|hot[ -]?stag|(?:ship|starship|booster) separat/i,'Stage sep'],
  [/^planned booster catch/i,'Planned catch'],[/offshore divert/i,'Offshore divert'],
  [/divert(?:ed)?\b/i,'Divert'],[/catch/i,/booster|super heavy/i.test(compact)?'Booster catch':'Ship catch'],
  [/\bmeco\b/i,'MECO'],[/flame diverter/i,'Diverter on'],
  [/landing burn/i,/booster|super heavy/i.test(compact)?'Booster landing burn':'Landing burn'],
  [/boost[ -]?back/i,'Boostback'],[/de[ -]?orbit/i,'Deorbit burn'],[/insertion/i,'Orbital insertion'],
  [/booster.*cutoff|hot[ -]?stage.*cutoff|beco/i,'BECO'],[/ship.*cutoff|seco/i,'SECO'],
  [/atmospheric entry/i,'Entry'],[/transonic/i,'Transonic'],[/subsonic/i,'Subsonic']
 ];
 return keys.find(([test])=>test.test(compact))?.[1]??compact.replace(/\s*\(.*\)\s*$/, '').slice(0,28);
}
// Keep the first instant of each burn on the HUD and graph. Preserve
// separate technical timing in the underlying timeline and phase model.
function hudMilestones(events){
 const list=[],recent=new Map();
 for(const [t,name] of events){
  const burn=/\b(?:burn|boost[ -]?back|de[ -]?orbit|insertion)\b/i.test(name)&&
   !/\b(?:catch|divert|check|decision|opportunity)\b/i.test(name);
  if(!burn){list.push([t,name]);continue}
  const label=shortMilestone(name.replace(/\b(?:start(?:[ -]?up|s)?|begins?|ignition|shut[ -]?down|cut[ -]?off|ends?|complete)\b/gi,' ').trim());
  const key=label.toLowerCase(),prior=recent.get(key);
  const end=/\b(?:shut[ -]?down|cut[ -]?off|ends?|complete)\b/i.test(name);
  if(prior!=null&&t>=prior&&t-prior<300&&(end||t-prior<3))continue;
  if(!end)recent.set(key,t);
  list.push([t,label]);
 }
 return list;
}
function broadcastMarkers(t,events,width=520){
 // Positions follow the same six-minute quadratic arc as the clock.
 // Resolve collisions as complete markers. Keep suppressed milestones
 // in the clock dialog without leaving unexplained dots on the arc.
 if(t===null)return [];
 const items=[];
 const priority=([at,label])=>Math.abs(at-t)-
  (/^(Stage sep|Liftoff)$/.test(shortMilestone(label))?2.5:0);
 const nearby=events.filter(([at])=>Math.abs(at-t)<=155)
   .sort((a,b)=>priority(a)-priority(b));
 for(const [at,name] of nearby){
  const x=(at-t)/360;
  const label=shortMilestone(name);
  const font=Math.min(14,Math.max(9,width/56));
  const half=Math.min(width*.38,font*(.35*label.length+.6));
  const room=width*(.5-Math.abs(x));
  const show=room>=half+3&&!items.some(item=>item.show&&
   Math.abs(item.at-at)*width/360<Math.max(108,half+item.half+20));
  items.push({at,name,label,half,show,x:50+x*100,y:(6+144*x*x)*100/44});
 }
 return items.sort((a,b)=>a.at-b.at);
}
function broadcastGauge(field,kind){
 const fallback=kind==='Speed'?'km/h':'km';
 const label=field?.querySelector('label')?.textContent||'';
 const unit=field?.querySelector('em')?.textContent||fallback;
 const text=field?.querySelector('strong')?.firstChild?.textContent.trim()||'';
 const n=Number(text.replaceAll(',',''));
 if(!text||!Number.isFinite(n)||!label.toLowerCase().includes(kind.toLowerCase()))
  return {text:'N/A',unit:fallback,fill:0};
 // Reference ranges, not vehicle limits. Preserve the displayed units.
 const fraction=kind==='Speed'?n/30000:n/(unit==='m'?300000:300);
 return {text:text.replaceAll(',',''),unit,fill:Math.max(0,Math.min(100,100*fraction))};
}
// Short displacements step through launch by seconds. Half an arc can
// traverse a full mission. This is independent of replay playback rate.
function scrubTime(origin,dx,width,start,end){
 const distance=Math.min(1,Math.abs(dx)/Math.max(100,width*.5));
 const step=Math.abs(dx)*.2+(end-start)*distance**4.5;
 return Math.min(end,Math.max(start,origin+Math.sign(dx)*Math.round(step)));
}
function installTimeScrub(){
 const arc=$('hudCenter'),pad=$('padClock'),clock=$('mission');
 let drag=null,frame=0,ignore=false;
 function draw(){
  frame=0;
  if(!drag?.moved)return;
  seconds=drag.next;
  arc.style.setProperty('--elapsed',100*(seconds-drag.min)/(drag.max-drag.min)+'%');
  render(true);
 }
 function move(e){
  if(!drag||e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.x;
  if(!drag.moved){
   if(Math.abs(dx)<5)return;
   drag.moved=true;playing=false;ignore=true;
   drag.host.setPointerCapture(drag.id);drag.host.classList.add('scrubbing');
  }
  drag.next=scrubTime(drag.origin,dx,drag.width,drag.min,drag.max);
  if(!frame)frame=requestAnimationFrame(draw);
 }
 function finish(e){
  if(!drag||e&&e.pointerId!==drag.id)return;
  if(e?.type==='pointerup')move(e);
  if(frame){cancelAnimationFrame(frame);frame=0}
  const item=drag;drag=null;
  if(!item.moved)return;
  item.host.classList.remove('scrubbing');
  if(item.mode!==mode||!playback()||Cast.linked())return;
  seconds=item.next;
  playing=item.resume&&seconds<item.max;
  lastTick=performance.now();
  render(true);
 }
 for(const host of [arc,pad]){
  host.addEventListener('pointerdown',e=>{
   if(e.button!==0||drag||!playback()||Cast.linked())return;
   const track=timeRows();
   if(track.length<2)return;
   ignore=false;
   drag={host,id:e.pointerId,mode,x:e.clientX,width:arc.clientWidth||Math.min(840,window.innerWidth*.44),origin:seconds,
    min:track[0].met,max:track.at(-1).met,resume:playing};
   // Capture on the original button for taps. Dragging transfers capture.
   (e.target===clock?clock:host).setPointerCapture(e.pointerId);
  });
  host.addEventListener('pointermove',move);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])host.addEventListener(type,e=>{
   if(type==='lostpointercapture'&&e.target!==host&&host.hasPointerCapture(e.pointerId))return;
   finish(e);
  });
  host.addEventListener('click',e=>{
   if(ignore&&e.detail){e.preventDefault();e.stopPropagation();ignore=false}
  },true);
 }
 window.addEventListener('blur',()=>finish());
 return {
  sync(){
   const allowed=playback()&&!Cast.linked();
   for(const host of [arc,pad])host.classList.toggle('canScrub',allowed);
   clock.title=allowed?'Drag to scrub · Tap for milestones':'Mission timeline';
  },
  stop(){finish();clock.title='Mission timeline';ignore=false;for(const host of [arc,pad])host.classList.remove('canScrub')}
 };
}

function hudMotion(fields,rows){
 const aux={};
 for(const field of Array.from(fields).slice(2)){
  const label=field.querySelector('label')?.textContent;
  const value=field.querySelector('strong')?.textContent;
  if(label&&value)aux[label]=value;
 }
 for(const row of rows){
  const label=row.firstChild?.textContent;
  if(label)aux[label]=row.querySelector('span')?.textContent;
 }
 return [aux.Heading,aux['Flight path angle']||aux['Flight path'],aux['Speed change']||aux['Horizontal speed'],aux['Vertical rate']||aux['Vertical speed'],aux['Speed change']?'Speed change':'Horizontal speed'];
}
function installBroadcast(){
 const layout=$('layout'),gauges=$('hudGauges'),mission=$('mission'),scrub=installTimeScrub();
 const transition=launchTransition(layout,mission);
 let flying=null,prior='';
 function put(id,value){if($(id).textContent!==value)$(id).textContent=value}
 function putRate(id,value){
  const el=$(id);
  if(el.textContent===value)return;
  const unit=/\s*(?:m\/s(?:²|\^2)?|km\/h|g)$/.exec(value);
  if(!unit){put(id,value);return}
  const suffix=document.createElement('small');
  suffix.textContent=unit[0];
  el.replaceChildren(value.slice(0,unit.index),suffix);
 }
 function expand(show){
  layout.classList.toggle('hudDetails',show);
  gauges.setAttribute('aria-expanded',String(show));
  gauges.title=show?'Hide telemetry details':'Show telemetry details';
 }
 gauges.onclick=()=>expand(!layout.classList.contains('hudDetails'));
 gauges.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&layout.classList.contains('hudDetails')){
   e.preventDefault();e.stopPropagation();expand(false);
  }
 });
 function refresh(){
  const t=broadcastTime(mission.textContent),flight=$('hudCenter').classList.contains('scrubbing')||(t!==null&&!$('padClock').classList.contains('scrubbing'));
  if(flying!==flight){
   const reveal=flying===false&&flight?transition.prepare(t):null;
   if(!flight)transition.clear();
   flying=flight;scrub.sync();
   layout.classList.toggle('airborne',flight);
   const focused=document.activeElement===mission;
   $(flight?'hudCenter':'padClock').append($('hudTime'));
   if(focused)mission.focus({preventScroll:true});
   expand(false);prior='';reveal?.();
  }
  if(!flight)return;
  // Suppress only the redundant altitude + MET line. Coordinates,
  // prediction ranges and stale-position warnings are still useful.
  const location=$('location');
  location.classList.toggle('hudDuplicate',/^[\d,.]+ k?m · T[+−-]\d+:\d\d:\d\d$/.test(location.textContent));
  const fields=$('metrics').children;
  for(const [kind,field] of [['Speed',fields[1]],['Altitude',fields[0]]]){
   const {text,unit,fill}=broadcastGauge(field,kind),key='hud'+kind;
   put(key+'Value',text);
   put(key+'Unit',unit);
   const arc=$(key+'Arc'),dash=fill.toFixed(2)+' 100';
   if(arc.getAttribute('stroke-dasharray')!==dash)arc.setAttribute('stroke-dasharray',dash);
  }
  const values=hudMotion(fields,$('technical').children);
  put('hudHeading',values[0]||'N/A');put('hudPath',values[1]||'N/A');
  putRate('hudRate',values[2]||'N/A');putRate('hudVertical',values[3]||'N/A');
  put('hudRateLabel',values[4]);
  const title=$('dataTitle').textContent;
  const booster=$('followBooster').getAttribute('aria-pressed')==='true'&&!$('stageSwitch').hidden;
  const source=booster?'Super Heavy':$('vehicle').selectedOptions?.[0]?.textContent||'';
  put('hudSource',/booster|super heavy/i.test(title)?title:[source,title].filter(Boolean).join(' · '));
  const name=$('missionName').textContent;
  const n=MissionTimeline.current(),timeline=MissionTimeline.get(n);
  const caption=mode==='replay'?'Starship Flight 15':name;
  put('hudFlight',caption);
  const width=$('hudCenter').clientWidth||520;
  const key=[t,caption,n,timeline?.revision,width].join('|');
  if(key===prior)return;
  prior=key;
  const events=timeline?.rows.length?hudMilestones(MissionTimeline.labels(n)):t!==null&&t<=10?[[0,'Liftoff']]:[];
  const marks=broadcastMarkers(t,events,width);
  const display=marks.filter(m=>m.show).map(({x,y,name,at,label})=>{
   const el=document.createElement('span');
   el.style.left=x+'%';el.style.top=y+'%';
   el.title=met(at)+' · '+name;
   el.className=at<=t?'elapsed':Math.abs(x-50)*width<850?'current':'upcoming';
   el.textContent=label;
   return el;
  });
  $('hudEvents').classList.toggle('onMark',marks.some(m=>m.show&&Math.abs(m.x-50)*width<850));
  if(!display.length&&t!==null){
   const next=events.find(([at])=>at>t);
   if(next){
    const el=document.createElement('small');
    el.textContent='Next · '+shortMilestone(next[1])+' '+met(next[0]);
    display.push(el);
   }
  }
  $('hudEvents').replaceChildren(...display);
 }
 function updateTimeline(n){if(n===MissionTimeline.current())refresh()}
 // Read after the active source finishes updating all its fields. No
 // duplicate animation loop or extrapolation is needed for the overlay.
 const observer=new MutationObserver(refresh);
 return {start(){
  MissionTimeline.subscribe(updateTimeline);
  for(const id of ['mission','metrics','technical','dataTitle','missionName','location'])observer.observe($(id),{childList:true});
  refresh();
 },stop(){
  MissionTimeline.unsubscribe(updateTimeline);
  observer.disconnect();transition.clear();scrub.stop();flying=null;prior='';
  layout.classList.remove('airborne');expand(false);
 }};
}

// Keep the mounted cameras and all original control event listeners.
function installGlobeFullscreen(){
 const root=document.documentElement,layout=$('layout'),button=$('globeFull'),hud=$('hudToggle');
 const native=()=>document.fullscreenElement||document.webkitFullscreenElement;
 let active=false,owned=false,session=0,returnFocus,scrollTop;
 const slots=[],outside=[],broadcast=installBroadcast();
 const camera=$('cameraTools'),tools=$('cameraRow');
 function showTools(open){
  layout.classList.toggle('toolsOpen',open);
  camera.setAttribute('aria-expanded',String(open));
  camera.innerHTML=icon(open?'x':'camera');
 }
 camera.onclick=()=>showTools(!layout.classList.contains('toolsOpen'));
 document.addEventListener('pointerdown',e=>{
  if(layout.classList.contains('toolsOpen')&&!camera.contains(e.target)&&!tools.contains(e.target))showTools(false);
 },true);
 window.addEventListener('orientationchange',()=>showTools(false));
 function showHud(show){
  layout.classList.toggle('hudOff',!show);
  hud.setAttribute('aria-pressed',String(show));
  hud.title=show?'Hide instruments':'Show instruments';
  if(show)Model.paint();
 }
 function toggle(on){
  if(active===on)return;
  active=on;showTools(false);
  ++session;
  if(on){
   returnFocus=document.activeElement;scrollTop=window.scrollY;
   for(const [id,target] of Object.entries({mission:'hudTime',play:'hudPlayback',rate:'hudPlayback',stageSwitch:'hudStages',imageCredit:'hudCredits'})){
    const el=$(id),marker=document.createComment(id);
    el.before(marker);slots.push([marker,el]);$(target).append(el);
   }
   broadcast.start();
   for(const el of document.querySelectorAll('body > header, main > :not(#layout)')){
    if(!el.inert){outside.push(el);el.inert=true}
   }
  }else{
   broadcast.stop();
   for(const [marker,el] of slots.splice(0))marker.replaceWith(el);
   for(const el of outside.splice(0))el.inert=false;
  }
  root.classList.toggle('globeFull',on);
  layout.classList.toggle('immersive',on);
  showHud(true);
  button.title=on?'Exit fullscreen':'Fullscreen globe';
  button.setAttribute('aria-label',button.title);
  button.setAttribute('aria-pressed',String(on));
  button.innerHTML=icon(on?'restore':'expand');
  if(!on)window.scrollTo(0,scrollTop);
  const next=on?$('world'):returnFocus?.isConnected&&returnFocus!==document.body?returnFocus:button;
  next.focus({preventScroll:true});
  Globe.paint();
 }
 function exit(){
  const release=document.exitFullscreen||document.webkitExitFullscreen;
  if(owned&&native()===root&&release){
   try{release.call(document)?.catch(()=>{})}catch{}
  }
  owned=false;toggle(false);
 }
 function changed(){
  if(owned&&!native()){owned=false;toggle(false)}
 }
 button.onclick=()=>{
  if(active)return exit();
  if(tab!=='flight'||!$('watch').hidden)return;
  toggle(true);
  const request=root.requestFullscreen||root.webkitRequestFullscreen;
  // The fixed view also works in embedded browsers and on iPadOS
  // when native fullscreen is unavailable or permission is declined.
  if(!request||native())return;
  const start=session;
  owned=true;
  try{
   request.call(root)?.then(()=>{
    if(!active&&native()===root){owned=true;exit()}
   }).catch(()=>{if(session===start)owned=false});
  }catch{owned=false}
 };
 hud.onclick=()=>showHud(layout.classList.contains('hudOff'));
 document.addEventListener('fullscreenchange',changed);
 document.addEventListener('webkitfullscreenchange',changed);
 document.addEventListener('keydown',e=>{
  if((active||layout.classList.contains('toolsOpen'))&&e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open]')){
   e.preventDefault();
   if(layout.classList.contains('toolsOpen')){showTools(false);camera.focus();return}
   exit();
  }
 });
 window.addEventListener('pagehide',()=>{if(active)exit()});
}

// Keep camera motion independent of the keyboard's repeat delay and rate.
function installShortcuts(){
 const pressed=new Set();
 let frame=0,last=0,vx=0,vy=0,target=null,turn=false,starting=false;
 function stop(){
  if(frame)cancelAnimationFrame(frame);
  frame=last=vx=vy=0;pressed.clear();target=null;turn=false;
 }
 function blocked(el){
  return document.hidden||document.querySelector('dialog[open]')||el?.isContentEditable||
   el?.closest?.('textarea,select,input:not(#seek):not(#videoSeek),[role="textbox"],[role="slider"],[role="combobox"]');
 }
 function camera(){
  if(tab==='vehicle'||document.activeElement===$('craft'))return Model;
  return tab==='flight'?Globe:null;
 }
 function step(now){
  frame=0;starting=false;
  if(blocked(document.activeElement)||camera()!==target)return stop();
  const dt=V((now-last)/1000,0,.06);last=now;
  const x=+pressed.has('d')-pressed.has('a'),y=+pressed.has('s')-pressed.has('w');
  const length=Math.max(1,Math.hypot(x,y));
  // Exponential response in seconds, with a quicker stop than start.
  const tau=pressed.size?.085:.05,k=1-Math.exp(-dt/tau);
  const ax=x/length,ay=y/length;
  const dx=ax*dt+(vx-ax)*tau*k,dy=ay*dt+(vy-ay)*tau*k;
  vx+=(ax-vx)*k;vy+=(ay-vy)*k;
  if(dx||dy)target.moveKeys(dx,dy,turn);
  if(!pressed.size&&Math.hypot(vx,vy)<.008)return stop();
  frame=requestAnimationFrame(step);
 }
 function seek(direction){
  if(!$('watch').hidden)return false;
  if(Cast.linked()){
   const video=$('video');
   if($('scrub').hidden||video.srcObject||!finite(video.duration))return false;
   video.currentTime=V(video.currentTime+direction*5*video.playbackRate,0,video.duration);
   return true;
  }
  if(!playback()||!timeRows().length)return false;
  const track=timeRows(),end=track.at(-1).met;
  seconds=V(seconds+direction*5*rate,track[0].met,end);
  if(seconds>=end)playing=false;
  lastTick=performance.now();
  render(true);
  return true;
 }
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.metaKey||e.ctrlKey||e.altKey||blocked(e.target))return stop();
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   if(seek(e.key==='ArrowLeft'?-1:1))e.preventDefault();
   return;
  }
  if(e.key==='Home'&&(e.target===$('seek')||e.target===$('videoSeek')))return;
  if(e.key==='Home'&&camera()===Globe){
   stop();e.preventDefault();$('focus').onclick();return;
  }
  if(e.key==='Shift'){if(pressed.size)turn=true;return}
  const key=e.key.toLowerCase();
  if(!['w','a','s','d'].includes(key))return;
  const view=camera();if(!view)return;
  e.preventDefault();
  if(e.repeat||pressed.has(key))return;
  if(target!==view)stop();
  target=view;turn=e.shiftKey;
  pressed.add(key);
  if(!frame){
   starting=true;last=performance.now();frame=requestAnimationFrame(step);
  }
  // A brief tap must register even if released before the next frame.
  if(starting){
   const x=+pressed.has('d')-pressed.has('a'),y=+pressed.has('s')-pressed.has('w');
   const gain=.28/Math.max(1,Math.hypot(x,y));
   vx=x*gain;vy=y*gain;
  }
 });
 document.addEventListener('keyup',e=>{
  pressed.delete(e.key.toLowerCase());
  if(e.key==='Shift'&&pressed.size)turn=false;
 });
 window.addEventListener('blur',stop);
 window.addEventListener('pagehide',stop);
 document.addEventListener('visibilitychange',stop);
 document.addEventListener('pointerdown',stop,true);
 document.addEventListener('focusin',stop);
}
function start(){
 installGlobeFullscreen();
 installShortcuts();
 const coastCard=$('coastPanel'),collapseKey='starship-fleet-coast-collapsed';
 // Keep the vehicle clear in a narrow pane until the user sets a preference.
 const small=window.matchMedia('(max-width:460px)');
 const panelKey=()=>collapseKey+(small.matches?'-narrow':'');
 let expanded;
 function fitCoast(){
  let pref=null;
  try{pref=localStorage.getItem(panelKey())}catch{}
  expanded=pref===null?!small.matches:pref==='0';
  coastCard.open=expanded;
 }
 fitCoast();small.addEventListener('change',fitCoast);
 coastCard.ontoggle=()=>{
  if(coastCard.open===expanded)return;
  expanded=coastCard.open;
  try{localStorage.setItem(panelKey(),expanded?'0':'1')}catch{}
 };
 MissionTimeline.subscribe(n=>{
  Globe.paint();
  if(n===MissionTimeline.current()||upcomingFlight()?.slug==='starship-flight-'+n){
   if(launchStandby)clock();
   updateWebcastLink();
   if($('eventList').open)showMilestones();
  }
 });
 clock();getSchedule();refresh();
 FlightGraphs.setup();
 Dashboard.init();
 WebcastReplay.restore();
 if(typeof Community!=='undefined'){
  Community.poll();
  setInterval(()=>{if($('automatic').checked){Community.tick();Community.poll()}if(vehicle==='community-ship'&&!Community.latest()&&!Cast.linked()&&mode==='live')render()},1000);
 }
 setInterval(()=>{if(playback()&&playing){const n=performance.now();seconds=Math.min(timeRows().at(-1).met,seconds+rate*(n-lastTick)/1000);lastTick=n;if(seconds>=timeRows().at(-1).met)playing=false;render()}},65);
 setInterval(()=>{clock();if(mode==='live'&&(boosterAPI||feed.some(p=>!freshLive(p)||finite(p.met)&&p.met>0&&ageFix(p)<bridgeSeconds+2)))render();Globe.tick()},1000);
 setInterval(()=>{if($('automatic').checked&&!$('refresh').disabled)refresh()},5000);
 setInterval(()=>{if(Date.now()>=nextSchedule)getSchedule()},1000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)getSchedule()})
}
