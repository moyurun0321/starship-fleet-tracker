// Resolve the selected mission once for every view. Site coordinates, clocks
// and measured positions are different kinds of evidence.
const MissionPlan=(()=>{
 const entries=new Map(),histories=new Map(),localNotices=new Map();
 const number=slug=>Number(/^starship-flight-([1-9]\d{0,2})$/.exec(slug)?.[1])||null;
 const location=p=>p&&finite(p.lat)&&finite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180?
   {...p,alt:finite(p.alt)?p.alt:p.id==='starbase-2'?93:0}:null;
 function events(rows){
  const flight=rows.filter(p=>p.seconds>0&&!/check|opportunity|decision|possible|backup|contingency/i.test(p.label));
  const booster=p=>/super heavy|booster|first stage/i.test(p.label);
  const at=(re,kind)=>flight.find(p=>re.test(p.label)&&(kind==null||kind===booster(p)))?.seconds;
  const split=at(/hot[ -]?stag|stage sep|starship separat/i);
  const cutoff=at(/starship engine (?:cut|shut)|\bseco\b|ship (?:engine )?cut[ -]?off/i,false);
  const insertion=at(/insertion burn.*(shut|cut|end|complet)|orbit insertion complete/i,false);
  const deorbit=at(/de[ -]?orbit burn(?!.*(shut|cut|end|complet))/i,false);
  const maneuvers=flight.filter(p=>!booster(p)&&/insertion burn|de[ -]?orbit burn|engine (?:restart|relight)|raptor relight|landing burn|orbit.raise burn|maneuver burn/i.test(p.label));
  const burns=maneuvers.filter(p=>!/(shutdown|cutoff|ends?|complete|engines? to| to \d)/i.test(p.label)).map(p=>{
   const end=maneuvers.find(b=>b.seconds>p.seconds&&b.seconds-p.seconds<=300&&/shut|cut|end|complete/i.test(b.label));
   return [p.seconds,end?.seconds??p.seconds+15];
  });
  return {split,cutoff,insertion,deorbit,burns,maxQ:at(/max(?:imum)?[ -]?q\b/i),boostback:at(/boostback.*(?:start|ignition)/i),
   boostbackEnd:at(/boostback.*(?:end|shutdown|cutoff)/i),
   entry:at(/(?:atmospheric|starship) (?:re[ -]?)?entry/i,false),
   shipLanding:at(/catch|touchdown|splashdown|landing burn shutdown/i,false),
   boosterLanding:at(/catch|touchdown|splashdown|landing burn shutdown/i,true)};
 }
 function get(n){
  if(!Number.isInteger(n)||n<1||n>999)return null;
  const timeline=MissionTimeline.get(n);
  const scheduled=schedule?.missions?.find(m=>number(m.slug)===n);
  const old=entries.get(n);
  if(old&&old.revision===timeline.revision&&old.schedule===scheduled)return old;
  const a=scheduled?.details||{},b=timeline.details||{};
  const plan={n,revision:timeline.revision,schedule:scheduled,...events(timeline.rows)};
  // In a conflict don't resolve a return tower by choosing whichever
  // request happened to finish last. Never carry over another flight.
  for(const k of ['launch','shipTarget','boosterTarget']){
   const p=location(a[k]),q=location(b[k]);
   plan[k]=p&&q&&p.id!==q.id?null:p||q;
  }
  // A known location from one response cannot override a different,
  // unmapped pad in the other response.
  if(a.launchBlocked||b.launchBlocked)plan.launch=null;
  else if(!a.launch&&!b.launch)plan.launch=location(LaunchPads.historical(n));
  for(const k of ['heading','inclination','trackerEnabled','shipId','boosterId','webcastId','webcastType','launchSite','returnSite'])
   plan[k]=b[k]??a[k]??null;
  plan.launchUtc=scheduled?(scheduled.kind==='launch'&&!scheduled.stale&&!scheduled.paused&&scheduled.holdSeconds==null?
    a.launchUtc??null:null):b.launchUtc??null;
  plan.noticeTime=scheduled?(!scheduled.paused&&!scheduled.stale&&scheduled.holdSeconds==null?scheduled.target:null):
    finite(plan.launchUtc)?plan.launchUtc*1000:null;
  const auto=Object.hasOwn(a,'corridor')?a.corridor:b.corridor;
  if(!finite(plan.heading)){
   plan.corridor=[auto,localNotices.get(n)].find(c=>c&&LaunchCorridor.valid(c,n,plan.launch,plan.noticeTime));
  }
  entries.set(n,plan);
  return plan;
 }
 function setNotice(n,text){
  const p=get(n);
  if(!p||n<17)return false;
  if(text){
   if(finite(p.heading)||p.corridor&&!p.corridor.local)return false;
   const c=LaunchCorridor.parse(text,n,p.launch,p.noticeTime);
   if(!c)return false;
   localNotices.set(n,{...c,local:true});
  }else localNotices.delete(n);
  entries.delete(n);
  return true;
 }
 function active(n,t){
  const p=get(n),m=p?.schedule;
  if(!m||m.paused||m.stale||m.holdSeconds!=null||!finite(t)||!finite(m.target))return false;
  const zero=Date.now()-1000*t;
  return m.kind==='window'?finite(m.windowClose)&&zero>=m.target-60000&&zero<=m.windowClose+180000:
    Math.abs(m.target-zero)<=180000;
 }
 function flightFor(v){
  if(v?.flight>0)return v.flight;
  if(!finite(v?.gps)||!finite(v.met))return null;
  const zero=when(v)-v.met*1000;
  const matches=(schedule?.missions||[]).filter(m=>!m.paused&&!m.stale&&m.holdSeconds==null&&finite(m.target)&&
   (m.kind==='window'?finite(m.windowClose)&&zero>=m.target-60000&&zero<m.windowClose+180000:Math.abs(m.target-zero)<180000));
  return matches.length===1?number(matches[0].slug):null;
 }
 function modeAt(n,t){
  const m=get(n);
  if(!m||!finite(t))return {next:Infinity,start:0,powered:false};
  const intervals=m.burns;
  const start=Math.max(m.cutoff&&t>=m.cutoff?m.cutoff:0,...intervals.filter(b=>b[1]<=t).map(b=>b[1]));
  const next=intervals.find(b=>b[0]>t)?.[0]??Infinity;
  return {next,start,powered:t<(m.cutoff??0)||intervals.some(b=>t>=b[0]&&t<b[1])};
 }
 function progress(v,t,period){
  const plan=get(v?.flight);
  if(!plan?.insertion||t<plan.insertion||v.phase&&v.phase!=='orbit'&&t<(plan.deorbit??Infinity))return null;
  return Orbit.webcastProgress(v,t,period,plan.insertion,plan.deorbit??Infinity);
 }
 function webcastUrl(m){
  const id=m?.webcastId;
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{5,80}$/.test(id))return null;
  if(m.webcastType==='x-live-studio')return 'https://x.com/i/broadcasts/'+id;
  if(['youtube','youtube-live'].includes(m.webcastType))return 'https://www.youtube.com/watch?v='+id;
  return null;
 }
 function summary(n,elapsed){
  const m=get(n);
  if(!m)return '';
  const facts=[['Launch pad',m.launch?.name||m.launchSite],['Ship return',m.shipTarget?.name],['Booster return',m.boosterTarget?.name],
   ['Planned inclination',finite(m.inclination)?m.inclination+'°':null],['Launch heading',finite(m.heading)?m.heading+'°':null]];
  if(m.corridor){
   const c=m.corridor;
   facts.push(['Estimated launch direction',c.bearing+'° · '+(c.local?'Pasted notice':'USCG')+(c.bulletin?' BNM '+c.bulletin:'')]);
  }else if(!finite(m.heading)&&m.launch?.id==='lc-39a'){
   facts.push(['FAA planning range',LaunchCorridor.limits(m.launch.id).join('° to ')+'°']);
  }
  const url='https://www.spacex.com/launches/starship-flight-'+n;
  const video=webcastUrl(m),timing=m.schedule;
  if(timing?.windowOpen)facts.push(['Launch window · local',localStamp(timing.windowOpen)+(timing.windowClose?' to '+localStamp(timing.windowClose):'')]);
  if(timing?.paused||timing?.stale||timing?.changed)facts.push(['Countdown',timing.paused?'On hold':timing.stale?'Timing stale':'Revised T−0']);
  if(n>15&&finite(elapsed)&&MissionTimeline.get(n)?.published){
   const at=MissionTimeline.aligned(n,elapsed);
   if(finite(at))facts.push(['Equivalent Flight 15 phase',met(at)+' · estimated']);
  }
  return '<section class="missionBrief"><div><strong>Flight '+n+'</strong><a href="'+url+'" target="_blank" rel="noopener">SpaceX mission</a>'+(video?'<a href="'+video+'" target="_blank" rel="noopener noreferrer">Open webcast</a>':'')+'</div><dl>'+
    facts.filter(([,v],i)=>v||i<3).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v||'Unconfirmed')+'</dd></div>').join('')+
    '</dl><p>Scheduled times are approximate. Return checks do not confirm a divert.</p></section>';
 }
 function range(p,site){
  if(!site||!p)return Infinity;
  const d=Math.PI/180;
  return 12742000*Math.asin(Math.min(1,Math.hypot(Math.sin((p.lat-site.lat)*d/2),
     Math.sqrt(Math.cos(p.lat*d)*Math.cos(site.lat*d))*Math.sin((p.lon-site.lon)*d/2))));
 }
 function reset(){histories.clear()}
 function estimate(n,t,stage,measured,h,s,phase,diverted,origin='cast',split=null){
  const m=get(n);
  if(!m||!finite(t)||t<=0||diverted||!FlightProfiles.adaptive(n))return null;
  const booster=stage==='B',key=origin+'-'+n+'-'+(booster?'B':'S');
  const hist=histories.get(key)??{real:[],trail:[],t};
  if(t<hist.t||t-hist.t>60){hist.real=[];hist.trail=[];hist.outbound=hist.inbound=null}
  hist.t=t;histories.set(key,hist);
  if(measured&&!measured.illustrative&&finite(measured.lat)&&finite(measured.lon)){
   if(!measured.proxy&&!measured.stale&&!measured.held&&!measured.projection&&!(measured.age>0)&&
      (!measured.estimated||measured.globe||measured.map)&&finite(measured.alt)){
    const last=hist.real.at(-1);
    if(last?.met===t)hist.real.pop();
    hist.real.push({met:t,lat:measured.lat,lon:measured.lon,alt:measured.alt,velocity:measured.velocity||measured.fit});
    if(hist.real.length>64)hist.real.shift();
    const p=hist.real.at(-1);
    if(!booster&&m.launch&&t<=(split??m.split??141)&&range(p,m.launch)>10000)hist.outbound=p;
    if(!booster&&m.shipTarget&&t>900&&p.alt<=65000&&range(p,m.shipTarget)>10000)hist.inbound=p;
   }
   hist.trail=[];return null;
  }
  const fix=hist.real.at(-1),prior=fix&&hist.real.findLast(p=>p.met<=fix.met-8) || hist.real.at(-2);
  const returning=!booster&&(phase==='entry'||m.entry&&t>=m.entry||t>900&&finite(h)&&h<=65);
  const launch=!returning&&!booster;
  if(launch&&(!m.launch||t>(m.cutoff??490)||phase==='orbit')||booster&&!m.boosterTarget||returning&&!m.shipTarget)return null;
  if(!$(launch?'launchFallback':'returnFallback').checked||!recording.length)return null;
  const stageSplit=split??m.split??141;
  if(booster&&(t<stageSplit||t>(m.boosterLanding??stageSplit+249)))return null;
  if(returning&&(m.shipLanding&&t>m.shipLanding||finite(h)&&h>80))return null;
  const courseKey=launch?[m.launch.id,m.heading,m.corridor?.bearing,m.corridor?.local].join('/'):null;
  if(hist.courseKey!==courseKey)hist.trail=[];
  hist.courseKey=courseKey;
  const input={corridor:launch?m.corridor:null,phase:booster?'booster':returning?'return':'ascent',t,pad:m.launch,
   shipTarget:m.shipTarget,boosterTarget:m.boosterTarget,azimuth:m.heading??undefined,
   // USCG BNM 0108-26 and 0137-26 share all 16 high-risk vertices. Auto may
   // borrow the recorded outbound course. Never infer a return or orbit.
   allowReferenceCourse:launch&&n===14&&m.launch.id==='starbase-2',
   inclination:m.inclination??undefined,split:stageSplit,maxQ:m.maxQ,boostback:m.boostback,boostbackEnd:m.boostbackEnd,
   landing:booster?m.boosterLanding:m.shipLanding,cutoff:m.cutoff,fix,prior,
   orientationFix:returning?hist.inbound:histories.get(origin+'-'+n+'-S')?.outbound,
   alt:finite(h)?h*1000:undefined,speed:finite(s)?s/3.6:undefined,diverted};
  const result=FlightModel.estimate(recording,input);
  if(!result?.point)return result;
  const p=result.point;
  Object.assign(p,{flight:n,adaptive:true,scenario:true,estimated:true,illustrative:true,leg:input.phase,
    name:booster?'Super Heavy':t<stageSplit?'Starship stack':'Starship',id:'scenario-'+key,dual:booster,met:t,
    range:range(p,booster?m.boosterTarget:returning?m.shipTarget:m.launch),uncertaintyKm:result.uncertaintyKm});
  if(hist.trail.at(-1)?.met===t)hist.trail.pop();
  if(hist.trail.at(-1)?.met<t-10||hist.trail.at(-1)?.leg!==p.leg)hist.trail=[];
  hist.trail.push(p);if(hist.trail.length>800)hist.trail.shift();
  return {...result,trail:hist.trail};
 }
 function caption(result,t){
  const p=result.point;
  return (p?'Illustrative':'Possible range')+' · '+met(t)+(finite(p?.uncertaintyKm)?' · ~'+fmt(p.uncertaintyKm,p.uncertaintyKm<5?1:0)+' km spread':'');
 }
 return {get,setNotice,events,number,modeAt,summary,webcastUrl,progress,active,flightFor,range,estimate,reset,caption};
})();
