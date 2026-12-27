// Topocentric sightline using the same spherical Earth as the footprint.
const SkyMath=(()=>{
 const d=Math.PI/180,R=6371000;
 function look(o,p){
  const a=o.lat*d,b=p.lat*d,l=(p.lon-o.lon)*d,r=R+p.alt;
  const e=r*Math.cos(b)*Math.sin(l);
  const n=r*(Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(l));
  const u=r*(Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(l))-R;
  const h=Math.hypot(e,n);
  return {el:Math.atan2(u,h)/d,az:h<.001?null:(Math.atan2(e,n)/d+360)%360,km:Math.hypot(h,u)/1000};
 }
 function interpolate(a,b,t){
  const f=(t-a.t)/(b.t-a.t),dl=((b.lon-a.lon+540)%360)-180;
  return {lat:a.lat+f*(b.lat-a.lat),lon:a.lon+f*dl,alt:a.alt+f*(b.alt-a.alt)};
 }
 function track(o,pts,min,maxGap=95){
  const windows=[];
  function at(t){
   let l=0,r=pts.length-1;
   while(r-l>1){const i=(l+r)>>1;if(pts[i].t<t)l=i;else r=i}
   const position=interpolate(pts[l],pts[r],t);return {...look(o,position),t,position};
  }
  function edge(a,b,up){
   for(let i=0;i<16;i++){
    const mid=(a+b)/2;
    if((at(mid).el>=min)===up)b=mid;else a=mid;
   }
   return at((a+b)/2);
  }
  let win=null,prev=null;
  function end(last,partial){
   if(!win)return;
   win.end=last;win.partialEnd=partial;
   let a=Math.max(win.start.t,win.peak.t-6),b=Math.min(win.end.t,win.peak.t+6);
   for(let i=0;i<24;i++){
    const m=(b-a)/3;
    if(at(a+m).el<at(b-m).el)a+=m;else b-=m;
   }
   const peak=at((a+b)/2);
   if(peak.el>win.peak.el)win.peak=peak;
   if(last.t-win.start.t>.2)windows.push(win);
   win=null;
  }
  function take(q){
   if(q.el>=min){
    if(!win)win={start:prev?edge(prev.t,q.t,true):q,partialStart:!prev,peak:q};
    if(q.el>win.peak.el)win.peak=q;
   }else if(win)end(edge(prev.t,q.t,false),false);
   prev=q;
  }
  for(let i=0;i<pts.length;i++){
   const p=pts[i],last=pts[i-1];
   if(last){
    const dt=p.t-last.t;
    if(p.gap===true||dt>maxGap||dt<=0){end(prev,true);prev=null}
    else for(let j=5;j<dt;j+=5){const t=last.t+j;take({...look(o,interpolate(last,p,t)),t})}
   }
   take({...look(o,p),t:p.t});
  }
  end(prev,true);
  return {windows,at};
 }
 function coords(s){
  const m=/^\s*([+-]?\d+(?:\.\d+)?)\s*[,，\s]\s*([+-]?\d+(?:\.\d+)?)\s*$/.exec(s);
  return m&&Math.abs(+m[1])<=90&&Math.abs(+m[2])<=180?{lat:+m[1],lon:+m[2]}:null;
 }
 return {look,track,coords};
})();

const Observer=(()=>{
 const M=SkyMath,dlg=$('watch'),modeSelect=$('watchMode'),slider=$('skySeek'),message=$('geoMessage');
 let site=null,key='',result=null,selected=0,revision=0,zero=0,demo=false,follow=true;
 const direction=a=>a==null?'Overhead':fmt(a,1)+'° '+['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(a/22.5)%16];
 const angles=p=>direction(p.az)+' · '+fmt(Math.abs(p.el)<.05?0:p.el,1)+'° elevation';
 let sourceName='',mapRoute=[],resume=false,estimated=false;
 const formatClock=()=>new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 let local=formatClock();
 const utc=t=>finite(zero)?zero+t:null;
 const time=t=>finite(zero)?local.format(new Date(Math.round(zero+t)*1000)):met(Math.round(t));
 const tick=t=>demo?met(Math.round(t)):time(t);
 function illumination(p){
  return finite(zero)?Sun.sight(site,p.position,zero+p.t):{label:'Lighting unknown'};
 }
 function lightText(sky){
  const ground='Ground '+sky.ground+' (Sun '+fmt(sky.elev,1)+'°)';
  const ship='Ship '+sky.ship+(sky.ship==='twilight'?' (partial sun)':'');
  return ground+' · '+ship;
 }
 function passLighting(w){
  if(!finite(zero))return 'Launch time unavailable. Showing mission time only.';
  const {ranges,reason,visible}=w.lighting;
  if(!visible)return 'Not visible · '+reason;
  const span=([a,b])=>time(a).slice(-8)+(b-a<1?' (<1 s)':' to '+time(b).slice(-8));
  return 'Visible '+ranges.map(span).join(', ')+' · Lighting only';
 }
 function point(center=false){
  const w=result?.windows[selected];if(!w)return;
  const cur=result.at(w.start.t+(w.end.t-w.start.t)*slider.value/1000);
  const sky=illumination(cur);
  const readout=$('pointReadout');
  readout.dataset.visible=finite(zero)?sky.visible?'yes':'no':'unknown';
  readout.textContent=sky.label+' · '+time(cur.t)+' · '+angles(cur)+(finite(zero)?' · '+lightText(sky):'');
  Globe.observe({site,utc:utc(cur.t),name:sourceName,caption:tick(cur.t)+' · '+angles(cur)+' · '+sky.label,current:{...cur.position,name:estimated?'Starship · est.':demo?'Ship 42':'Ship 43'},route:mapRoute},center===true);
  const g=$('sky').getContext('2d');g.setTransform(2,0,0,2,270,270);g.clearRect(-135,-135,270,270);
  g.font='13px system-ui';g.textAlign='center';g.textBaseline='middle';
  g.strokeStyle='#2c4658';g.lineWidth=1;
  for(const r of [109,73,36]){g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.stroke()}
  g.beginPath();g.moveTo(0,-109);g.lineTo(0,109);g.moveTo(-109,0);g.lineTo(109,0);g.stroke();
  g.fillStyle='#c6dce9';for(const [t,x,y] of [['N',0,-123],['E',123,0],['S',0,123],['W',-123,0]])g.fillText(t,x,y);
  g.fillStyle='#90a8bc';g.fillText('30°',-18,-73);g.fillText('60°',-18,-36);
  const xy=p=>[109*(1-p.el/90)*Math.sin(p.az*Math.PI/180),-109*(1-p.el/90)*Math.cos(p.az*Math.PI/180)];
  function arc(a,b,color,width){
   g.lineWidth=width;g.strokeStyle=color;g.beginPath();
   for(let i=0;i<=120;i++)g.lineTo(...xy(result.at(a+i*(b-a)/120)));g.stroke();
  }
  arc(w.start.t,w.end.t,'#8a9cae',2);
  for(const [a,b] of w.lighting.ranges)arc(a,b,'#72e5da',3);
  for(const [p,col,r] of [[w.start,'#72e5da',4],[w.end,'#ffb472',4],[cur,'white',5]]){g.beginPath();g.arc(...xy(p),r,0,2*Math.PI);g.fillStyle=col;g.fill()}
 }
 function showPass(i,preservedTime=null){
  selected=i;const w=result.windows[i];if(!w)return;
  $('passTitle').textContent='Pass '+(i+1)+' of '+result.windows.length+' · '+fmt((w.end.t-w.start.t)/60,1)+' min';
  $('passTimes').innerHTML=[[w.partialStart?'Track start':'Rise',w.start],['Peak',w.peak],[w.partialEnd?'Track end':'Set',w.end]].map(([s,p])=>'<div><span>'+s+'</span><span>'+esc(time(p.t))+'<br><small>'+esc((demo&&finite(zero)?tick(p.t)+' · ':'')+angles(p))+'</small></span></div>').join('');
  mapRoute=Array.from({length:121},(_,j)=>result.at(w.start.t+(w.end.t-w.start.t)*j/120).position);
  $('sunWindow').dataset.visible=finite(zero)?w.lighting.visible?'yes':'no':'unknown';
  $('sunWindow').textContent=passLighting(w);
  let t=w.peak.t;
  if(w.lighting.visible&&!illumination(result.at(t)).visible){
   const [a,b]=w.lighting.ranges.reduce((best,r)=>r[1]-r[0]>best[1]-best[0]?r:best);
   t=(a+b)/2;
  }
  if(finite(preservedTime))t=Math.max(w.start.t,Math.min(w.end.t,preservedTime-zero));
  slider.value=Math.round(1000*(t-w.start.t)/(w.end.t-w.start.t));point(preservedTime==null);
  Array.from($('passList').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
 }
 function webcastMode(){
  return modeSelect.value==='active'&&(Cast.linked()?!!Cast.syncedRecord?.():mode==='webcastReplay');
 }
 // A sampled archive is already bounded to recorded mission seconds.
 // Missing locations and recorded outages must break a pass, even for
 // successive readings only one second apart. Never insert a pad fix.
 function webcastPoints(record){
  const points=[];
  let gap=false;
  for(const p of record.rows){
   if(!finite(p.met)||p.met<record.first||p.met>record.last)continue;
   if(![p.lat,p.lon,p.alt].every(finite)){gap=true;continue}
   points.push({lat:p.lat,lon:p.lon,alt:p.alt,t:p.met,gap:gap||!!p.gap});
   gap=false;
  }
  return points;
 }
 const readingSource=()=>Cast.source?.()??$('gpsSource').value;
 function archiveMode(){
  return webcastMode()||modeSelect.value==='demo'||modeSelect.value==='active'&&
   (Cast.linked()?readingSource()==='f15':mode==='replay');
 }
 function videoOnly(){return Cast.linked()&&modeSelect.value!=='gps'&&
  (Cast.adaptive?.()||['off','orbit','past','webcast','flight'].includes(readingSource()))}
 function watching16(){return !dlg.hidden&&!archiveMode()&&!videoOnly()}
 function liveMode(){return !dlg.hidden&&!archiveMode()}
 const timeOf=v=>v?.skyKind?v.utc:v?when(v)/1000:liveMode()?Date.now()/1000:webcastMode()?missionUnix(null):missionUnix();
 const marker=v=>v?{...v,name:v.name||'Starship'}:null;
 let emptyKey='',previousZero=0;
 function clear(text,fix=null){
  const next=[revision,fix?.gps,fix?.utc,fix?.lat,fix?.lon,fix?.alt,sourceName,text].join('|');
  if(next!==emptyKey||key){
   const caption=fix?.pad?'Awaiting liftoff':fix&&site?angles(M.look(site,fix)):
    fix?(estimated?'Estimated position':'Latest Ship 43 position'):site?$('watchSite').textContent:'Waiting for position';
   Globe.observe(site||liveMode()?{site,name:sourceName||'Observer',caption,
     current:marker(fix),route:[],utc:timeOf(fix)}:null,true);
   emptyKey=next;
   $('passList').replaceChildren();
   for(const id of ['skyNow','pointReadout','sunWindow','passTitle','passTimes'])$(id).textContent='';
  }
  $('skyView').hidden=true;$('watchSource').textContent=text;key='';result=null;mapRoute=[];
 }
 function update(){
  if(dlg.hidden)return;
  const live=liveMode();
  const linked=Cast.linked(),archive=modeSelect.value==='demo';
  const active=modeSelect.value==='active',webcast=webcastMode();
  const record=webcast?(linked?Cast.syncedRecord():WebcastReplay.record):null;
  const canRead=linked&&modeSelect.value!=='gps'&&readingSource()!=='f15';
  const frame=live&&canRead?Cast.skyPosition?.():null;
  const gps=live&&!videoOnly()?LiveSky.current():null;
  const shared=live&&!linked&&modeSelect.value!=='gps'&&typeof Community!=='undefined'?Community.latest():null;
  const v=frame?.pad&&active?frame:gps||frame||(finite(shared?.lat)?shared:null);
  const direct=!!v?.skyKind&&v.estimated===false;
  estimated=webcast||!!v?.skyKind;
  demo=!live;
  sourceName=webcast?(record?'Flight '+record.flight+' · webcast replay':'Webcast replay'):estimated?v.skyKind:live?(v?(v.name||'Starship')+' · live GPS':canRead?'Waiting for position':'Awaiting GPS'):'Flight 15 · replay';
  const fixBox=$('skyFix');
  fixBox.hidden=!live;
  if(!live)fixBox.textContent='';
  else if(estimated){
   fixBox.dataset.state=direct?'live':'estimate';
   fixBox.textContent=v.skyKind+(v.projection?' · '+Cutoff.duration(v.gap)+' since update':v.age?' · projected '+v.age+' s':'')+(site?' · ≈ '+angles(M.look(site,v)):'');
  }else if(live){
   fixBox.dataset.state=v?'live':'waiting';
   fixBox.textContent=v?source+' · '+(v.name||'Ship')+' GPS · '+Math.max(0,Math.floor(ageFix(v)))+' s ago'+
     (site?' · '+angles(M.look(site,v)):''):
     canRead?'Waiting for '+(videoOnly()?'webcast position':'GPS or webcast position'):
     'Waiting for fresh GPS'+($('automatic').checked?'':' · Automatic updates off');
  }
  if(live){
   flag(estimated?direct?'Ship GPS':v.pad?'At launch pad':'Webcast estimate':v?'Ship GPS':canRead?'Waiting for position':'Waiting for GPS',!!v&&!estimated);
   $('attribution').textContent=estimated?v.skyKind:v?source+' · '+(v.name||'Ship')+' · '+stamp(when(v)):canRead?'Sky view · Webcast':'Sky view · Live telemetry';
  }
  if(v?.pad){clear('At Starbase until liftoff. No pass forecast yet.',v);return}
  if(!site){clear('Choose an observing location to calculate passes.',v);return}
  const cutoff=parseFloat($('cutoff').value);
  let pts,now,tag,description;
  if(webcast){
   if(!record){clear('Loading the webcast recording…');return}
   zero=record.epoch;
   now=linked?Cast.time():seconds;
   tag='webcast:'+record.flight+':'+record.first+':'+record.last+':'+zero;
   description=sourceName+' · estimated passes'+(record.relativeClock?' · estimated launch time':'');
   if(key!==tag+':'+cutoff){
    pts=webcastPoints(record);
    if(pts.length<2){clear('Insufficient recorded positions to calculate passes.');return}
   }
  }else if(demo){
   if(!recording.length){clear('Loading the Flight 15 archive…');return}
   const offset=linked&&active?3:0;
   zero=replay.liftoffUnix-offset;
   now=!active?0:linked?Cast.time():playback()?seconds:0;
   if(!finite(now)){clear('Waiting for a readable webcast clock.');return}
   tag='archive'+offset;
   description='Flight 15 · historical Ship 42 passes';
   if(key!==tag+':'+cutoff)pts=[{...launchPad,t:0},...recording.filter(p=>p.met>0).map(p=>({...p,t:p.met+offset}))];
  }else{
   if(!v){
    clear(canRead?'Waiting for a current position and altitude.':'Waiting for a live ship position to calculate passes.');return
   }
   const model=LiveSky.predict(v),route=model.route;
   zero=timeOf(v);
   now=estimated&&v!==shared?0:Math.max(0,Date.now()/1000-zero);
   if(route.length<2||route.at(-1).t<=now){
    clear(estimated?'Approximate direction shown. Waiting for a reliable course to predict a pass.':'Last measured direction shown. Waiting for more Ship 43 fixes to predict a pass.',v);return
   }
   const horizon=route.at(-1).t;
   tag='live'+model.key+model.kind+horizon;
   sourceName=estimated?model.kind:'Ship 43 · '+model.kind;
   description=(estimated?'Low confidence · no thrust':model.kind)+' · '+(horizon<120?Math.floor(horizon)+' s':Math.round(horizon/60)+' min')+(estimated?' forecast':' from fix');
   if(model.throughEntry)description=(estimated?'Low confidence · '+model.kind:model.kind)+
    ' · Through expected entry at '+time(horizon)+(model.planned?' · Assumes planned deorbit':'')+
    ' · Later passes can shift';
   if(key!==tag+':'+cutoff)pts=route;
  }
  const nextKey=tag+':'+cutoff;
  const changed=key!==nextKey;
  const keep=changed&&live&&!follow&&key.startsWith('live')&&result?.windows[selected];
  const previous=keep?keep.peak.t+previousZero:null;
  const scrubbed=keep?previousZero+keep.start.t+(keep.end.t-keep.start.t)*slider.value/1000:null;
  if(changed){
   // Each bin contributes its best actual sample, at either end of its interval.
   const maxGap=record?.step?Math.max(4,record.step*2):95;
   result=M.track(site,pts,cutoff,maxGap);key=nextKey;follow=true;previousZero=zero;emptyKey='';
  }
  const windows=result.windows;
  const next=windows.findIndex(w=>w.end.t>=now);
  const zone=local.resolvedOptions().timeZone==='UTC'?'Device time':local.resolvedOptions().timeZone;
  $('watchSource').textContent=description+(finite(zero)?' · '+zone+' · approximate times':' · mission time only');
  if(!windows.length||live&&next<0){
   if(changed||!$('skyView').hidden){
    $('passList').replaceChildren();
    Globe.observe({site,name:sourceName,caption:demo?'No recorded pass above threshold':'No upcoming pass above threshold',utc:utc(now),current:marker(v),route:[]},true);
   }
   $('skyView').hidden=true;
   $('watchSource').textContent+=' · No pass above '+cutoff+'° in the '+(demo?'available recording.':'remaining forecast.');
   return
  }
  $('skyView').hidden=false;
  if(changed){
   const list=$('passList');list.replaceChildren();
   windows.forEach((w,i)=>{
    w.lighting=finite(zero)?Sun.intervals(w.start.t,w.end.t,t=>illumination(result.at(t))):{ranges:[]};
    const b=document.createElement('button');
    b.dataset.visible=finite(zero)?w.lighting.visible?'yes':'no':'unknown';
    b.textContent=(i+1)+' · '+(live?time(w.peak.t).slice(0,-3)+' · ':'')+fmt(w.peak.el,1)+'° · '+(finite(zero)?w.lighting.visible?'Visible':'Not visible':'Lighting unknown');
    b.title=passLighting(w);
    b.onclick=()=>{follow=false;showPass(i)};list.append(b)
   });
  }
  let index=next<0?windows.length-1:next;
  if(previous!=null){
   const same=windows.findIndex(w=>Math.abs(zero+w.peak.t-previous)<120&&w.end.t>=now);
   if(same>=0){follow=false;index=same}
  }
  if(changed||follow&&selected!==index)showPass(index,follow?null:scrubbed);
  const w=windows[next];
  let current=w&&now>=w.start.t?result.at(now):null;
  if(webcast&&follow){
   // Use the exact replay reading for the direction at the current time.
   // Never use the overview's interpolated arc to fill a known dropout.
   const fix=record.at(now,0);
   if(!fix||![fix.lat,fix.lon,fix.alt].every(finite)){
    $('skyNow').textContent='No recorded position at '+tick(now);
    return;
   }
   const directionNow=M.look(site,fix);
   current=directionNow.el>=cutoff?{...directionNow,t:now,position:fix}:null;
  }
  $('skyNow').textContent=!follow?'Selected pass · '+tick(windows[selected].start.t):!w?'No later passes in this track.':!current?(archive?'First recorded pass · ': 'Next pass · ')+tick(w.start.t)+' · '+direction(w.start.az):illumination(current).label+(live?' now · ':' at '+tick(now)+' · ')+angles(current);
 }
 function choose(p,name){
  local=formatClock();
  revision++;site=p;Globe.setObserver(site);key='';$('watchSite').textContent=name;$('clearSite').hidden=false;
  $('matches').replaceChildren();message.textContent='The observer pin stays on the flight globe in this tab until you clear the location.';update();Globe.paint()
 }
 $('findPlace').onsubmit=async e=>{
  e.preventDefault();const input=$('place').value.trim().replaceAll('°','').replaceAll('−','-'),coords=M.coords(input),id=++revision;
  $('matches').replaceChildren();
  if(coords){choose(coords,coords.lat.toFixed(4)+', '+coords.lon.toFixed(4));return}
  if(!input||/\d/.test(input)){message.textContent='Enter latitude from −90 to 90 and longitude from −180 to 180.';return}
  message.textContent='Searching for cities…';
  try{
   const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name='+encodeURIComponent(input),{referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
   if(!r.ok)throw Error();const data=await r.json();if(id!==revision)return;
   message.textContent=data.results?.length?'Select a location.':'No city found. Try decimal coordinates.';
   for(const x of data.results||[]){
    const b=document.createElement('button');b.type='button';b.textContent=[x.name,x.admin1,x.country].filter(Boolean).join(', ');
    b.onclick=()=>choose({lat:x.latitude,lon:x.longitude},b.textContent);$('matches').append(b)
   }
  }catch{if(id===revision)message.textContent='City search unavailable. Enter decimal coordinates or use GPS.'}
 };
 $('useGPS').onclick=()=>{
  if(!navigator.geolocation){message.textContent='Location unavailable. Enter coordinates instead.';return}
  const id=++revision;message.textContent='Waiting for location permission…';
  navigator.geolocation.getCurrentPosition(p=>{if(id===revision)choose({lat:p.coords.latitude,lon:p.coords.longitude},'Device location · ±'+Math.round(p.coords.accuracy)+' m')},()=>{if(id===revision)message.textContent='Location unavailable. Allow location access or enter coordinates.'},{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
 };
 $('clearSite').onclick=()=>{site=null;Globe.setObserver(null);revision++;$('place').value='';$('watchSite').textContent='';$('clearSite').hidden=true;$('matches').replaceChildren();message.textContent='Location cleared.';update()};
 async function prepare(){
  key=emptyKey='';
  update();
  if(watching16()&&$('automatic').checked&&!$('refresh').disabled)refresh();
  if(archiveMode()&&!webcastMode()&&!recording.length){
   try{await loadRecording();update()}
   catch{if(!dlg.hidden&&archiveMode()&&!webcastMode())clear('Recording unavailable.')}
  }
 }
 function close(){
  if(dlg.hidden)return;
  dlg.hidden=true;$('layout').classList.remove('watching');$('watchOpen').setAttribute('aria-expanded','false');
  Globe.observe(null);key=emptyKey='';
  if(resume&&playback()){playing=true;lastTick=performance.now()}
  resume=false;render(true)
 }
 function open(){
  if(!dlg.hidden){close();return}
  if(tab!=='flight')switchTab('flight');
  resume=playback()&&playing;
  if(resume){playing=false;render()}
  $('layout').classList.add('watching');dlg.hidden=false;$('watchOpen').setAttribute('aria-expanded','true');
  modeSelect.value='active';
  key='';prepare();Globe.paint();
 }
 $('watchOpen').onclick=open;$('closeSky').onclick=close;
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]'))close()});
 modeSelect.onchange=prepare;$('cutoff').onchange=update;slider.oninput=()=>{follow=false;point()};
 setInterval(()=>{if(!dlg.hidden)update()},1000);
 return {close,update,watching16,liveMode,get site(){return site?{lat:site.lat,lon:site.lon}:null}};
})();
