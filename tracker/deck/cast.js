const Cast=(()=>{
const video=$('video'),img=$('still'),box=$('boxes'),g=box.getContext('2d'),paint=document.createElement('canvas'),ctx=paint.getContext('2d',{willReadFrequently:true});
paint.width=1920;paint.height=1080;
let lastTime=null,stream=null,src=null,blob=null,loop=null,log=[],last=null,crop=null,marking='',marks=[],manual=null,track=null,lock=true,epoch=0;
const label=$('readingNote'),gray=(a,x,y)=>a[y*1920+x]||0;
const ascent=Fusion.ascent(),autoWorld=WebcastGlobe.tracker();
let world=autoWorld,flightWorld,videoWorld,previousSource='auto';
const independentSource=()=>['webcast','flight','past'].includes(automaticGPS||$('gpsSource').value);
function selectWorld(source){
 world=['webcast','past'].includes(source)?(videoWorld??=WebcastGlobe.tracker('-video-v3')):
  source==='flight'?(flightWorld??=WebcastGlobe.tracker('-flight-v3')):autoWorld;
}
let detectedFlight=null,seekFrom=null;
const profiles=FlightProfiles.create();
let motion=Attitude.tracker(),dimensions='',sourceName='',lastFrame=0,reader=null,signalLost=false,fitScale=1,search=0;
function bounds(input=src){
 const w=input?.displayWidth||input?.videoWidth||input?.naturalWidth,h=input?.displayHeight||input?.videoHeight||input?.naturalHeight;
 if(!w||!h)return;
 const pw=$('player').clientWidth,ph=$('player').clientHeight;
 if(box.width!==pw||box.height!==ph){box.width=pw;box.height=ph}else g.clearRect(0,0,pw,ph);
 const key=w+'x'+h;
 if(key!==dimensions){
  if(dimensions){manual=track=crop=null;marking='';box.classList.remove('mark')}
  dimensions=key;fitScale=1;search=0;
  $('sourceLabel').textContent=sourceName+' · '+w+' × '+h;
 }
 const z=Math.min(pw/w,ph/h),x=(pw-w*z)/2,y=(ph-h*z)/2;
 const unit=Math.min(w/1920,h/1080)*fitScale,p=crop||[(w-unit*1920)/2,(h-unit*1080)/2,unit*1920,unit*1080];
 return {w,h,z,x,y,p,X:x+z*p[0],Y:y+z*p[1],k:p[2]*z/1920,j:p[3]*z/1080};
}
function frame(b,input){
 // Keep HUD registration in 1080p coordinates. For larger inputs read
 // each region directly from the source, up to 1:1 at 3840 × 2160.
 const [left,top,width,height]=b.p;
 const hd=width>1920&&height>1080;
 if(paint.width!==(hd?3840:1920)){
  paint.width=hd?3840:1920;paint.height=hd?2160:1080;
 }
 if(!hd)ctx.drawImage(input,...b.p,0,0,1920,1080);
 const a=new Uint8Array(1920*1080);
 if(hd)a.detail={};
 function band(name,x,y,w,h){
  if(!hd){
   const px=ctx.getImageData(x,y,w,h).data;
   for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k+=4)a[(y+j)*1920+x+i]=(px[k]+2*px[k+1]+px[k+2])>>2;
   return;
  }
  const sx=width/1920,sy=height/1080,stride=2*w;
  ctx.drawImage(input,left+x*sx,top+y*sy,w*sx,h*sy,0,0,stride,2*h);
  const px=ctx.getImageData(0,0,stride,2*h).data;
  const data=new Uint8Array(4*w*h);
  for(let k=0,i=0;i<data.length;i++,k+=4)data[i]=(px[k]+2*px[k+1]+px[k+2])>>2;
  a.detail[name]={x,y,width:stride,data};
  // The normalized image finds the HUD. Retain the individual samples
  // for subpixel digit alignment, the ship silhouette and coastlines.
  for(let j=0;j<h;j++)for(let i=0,p=2*j*stride;i<w;i++,p+=2)
   a[(y+j)*1920+x+i]=(data[p]+data[p+1]+data[p+stride]+data[p+stride+1]+2)>>2;
 }
 if(manual)band('all',0,0,1920,1080);
 else{
  band('top',0,46,310,100);band('bottom',0,892,1920,188);
  band('ship',878,460,164,160);
  band('splitShip',1398,500,84,80);
  // Only read the disk when a ship is present. A split-screen globe
  // extends beyond the right edge of the full-screen capture region.
  a.loadMap=body=>{
   if(body.split)band('map',1180,280,520,520);
   else band('map',450,55,1020,970);
  };
 }
 return a
}
function patch(a,x,y){
 const m=[];for(let j=-10;j<=10;j+=2)for(let i=-10;i<=10;i+=2)m.push(gray(a,Math.round(x)+i,Math.round(y)+j));return m
}
function match(a,p){
 let min=Infinity,pt=p;
 for(let y=-20;y<=20;y+=2)for(let x=-20;x<=20;x+=2){
  const target=patch(a,p.x+x,p.y+y);let d=Math.hypot(x,y)*3;
  for(let i=0;i<target.length;i++)d+=Math.abs(target[i]-p.data[i]);
  if(d<min){min=d;pt={...p,x:p.x+x,y:p.y+y}}
 }
 return min<121*29?pt:null
}
function updateAxis(a,b){
 if(!manual)return null;
 if(!track)track=manual.map(p=>({...p,data:patch(a,p.x,p.y)}));
 else track=track.map(p=>match(a,p));
 if(track.some(t=>!t)||Math.hypot(track[0].x-track[1].x,track[0].y-track[1].y)<24){track=null;manual=null;return null}
 g.strokeStyle='#ffb077';g.lineWidth=2;g.beginPath();
 for(let i=0;i<2;i++)g[i?'lineTo':'moveTo'](b.X+track[i].x*b.k,b.Y+track[i].y*b.j);g.stroke();
 return Math.atan2(track[0].x-track[1].x,track[1].y-track[0].y)*180/Math.PI
}
let automaticGPS=null,loadingPlan=false;
let loadingReference=false,retryReference=0;
let diversion=null;
let candidate=null,archiveRequest=null,matchedRecord=null,matchedChart=null,matchError='',retryAfter=0;
// The chosen policy stays visible even while a matching GPS archive is in use.
const resolvedSource=()=>automaticGPS?'f15':$('gpsSource').value;
const syncing=()=>$('gpsSource').value==='past';
function clearMatch(){
 archiveRequest?.abort();archiveRequest=null;
 matchedRecord?.dispose();matchedRecord=matchedChart=null;
 candidate=null;matchError='';retryAfter=0;
}
function indicate(){
 const source=resolvedSource(),gps=source==='f15',past=source==='past';
 const other=source==='orbit'||detectedFlight!=null&&FlightProfiles.adaptive(detectedFlight)&&!gps&&!castPlan();
 const useReference=source==='auto'||source==='off';
 const plan=other&&typeof MissionPlan!=='undefined'?MissionPlan.get(detectedFlight):null;
 $('launchFallback').disabled=!useReference||!!other&&!plan?.launch;
 $('returnFallback').disabled=(!useReference||!!other&&!plan?.shipTarget&&!plan?.boosterTarget)&&!diversion?.active;
 const controls=$('modelAssumptions');
 if(controls)controls.hidden=!useReference;
 const panel=$('noticePanel');
 if(panel){
  panel.hidden=!(source==='auto'&&plan?.n>=17&&plan.launch&&!finite(plan.heading)&&
    finite(plan.noticeTime)&&$('launchFallback').checked&&(!plan.corridor||plan.corridor.local));
  const key=panel.hidden?'':[plan.n,plan.launch.id,plan.noticeTime].join('/');
  if(panel.dataset.flight!==key){
   panel.dataset.flight=key;panel.open=false;
   $('noticeText').value=$('noticeResult').textContent='';
  }
  if(!panel.hidden){
   $('noticeTitle').textContent='Flight '+plan.n+' · '+(plan.corridor?'Pasted estimate '+plan.corridor.bearing+'°':'Add launch notice');
  }
 }
 const hint=$('sourceHint');
 if(hint){
  const hints={auto:'Uses matching GPS, a fitted track, or a past-flight estimate according to flight phase and data quality.',
    flight:'Fits the track using this flight’s webcast and matching GPS only. No past-flight estimates.',
    webcast:'Fits the track from this capture’s globe and gauges only. No GPS or past-flight estimates.',
    past:'Match the flight number and clock to a GPS or community replay. Missing coverage stays on webcast readings.'};
  const text=hints[automaticGPS||source]||hints.past;
  if(hint.textContent!==text)hint.textContent=text;
 }
 const toggle=$('syncPast');
 toggle.classList.toggle('selected',syncing());
 toggle.setAttribute('aria-pressed',String(syncing()));
 toggle.title=syncing()?'Stop syncing and restore the previous source':'Match the flight number and mission clock to a recording';
 const status=$('flightMatch');
 status.hidden=!past&&!other&&!gps&&(!castPlan()||!!diversion?.active);
 let message=other?(source==='orbit'?'Orbit only · this capture':detectedFlight?'Flight '+detectedFlight+' · automatic':'Automatic · this capture'):gps?'Flight 15 · Ship 42 GPS':'Flight 16 · webcast model';
 if(past){
  message=matchError||(matchedRecord?'Flight '+matchedRecord.flight+' · community recording':
    archiveRequest?'Checking Flight '+candidate.flight+' recordings…':'Waiting for a flight number and mission clock');
 }
 if(!gps&&['webcast','flight'].includes(source)){
  status.hidden=!detectedFlight;
  message=detectedFlight?'Flight '+detectedFlight+(source==='webcast'?' · webcast only':' · same flight only'):'';
 }
 if(other&&plan?.launch&&!past)message+=' · '+plan.launch.name;
 status.textContent=message;
 $('linkedMode').textContent='Webcast linked';
}
$('syncPast').onclick=()=>{
 const choice=$('gpsSource');
 if(!syncing())previousSource=choice.value;
 choice.value=syncing()?previousSource:'past';
 choice.dispatchEvent(new Event('change'))
};
// Only bind to the number read from the HUD. A scheduled flight, a
// matching clock alone or an unconfirmed change is never enough.
function identify(q){
 const source=$('gpsSource');
 if(automaticGPS&&q.flight!=null&&q.flight!==15){
  automaticGPS=null;clearMatch();clearOptical();motion.clear();ascent.reset();last=null;
  for(const a of Object.values(series))a.length=0;
 }
 if(automaticGPS||!['auto','flight','past'].includes(source.value))return;
 const past=source.value==='past';
 if(candidate&&((q.labelFlight!=null&&candidate.flight!==q.labelFlight)||candidate.flight!==q.flight))clearMatch();
 const needPlan=updateAutoPlan(q,!!stream);
 indicate();
 if(needPlan&&!forecastRows.length&&!loadingPlan){
  const serial=epoch;
  loadingPlan=true;
  preparePlan().then(()=>{
   if(serial===epoch&&src&&source.value==='auto')analyze();
  }).catch(()=>{if(serial===epoch)label.textContent='S42 reference unavailable. Continuing with readable webcast data.'})
  .finally(()=>{if(serial===epoch)loadingPlan=false});
 }
 const n=q.labelFlight;
 if(!Number.isInteger(n)||n<=0||n>999||n!==q.flight||!finite(q.seconds)||
    (!past&&n!==15)||archiveRequest||matchedRecord||Date.now()<retryAfter)return;
 if(!candidate)candidate={flight:n,first:q.seconds};
 if(candidate.first===q.seconds&&src!==img&&!(q.clock?.quality>.89&&q.flightQuality>.82))return;
 const controller=archiveRequest=new AbortController(),original=source.value;
 indicate();
 const valid=()=>archiveRequest===controller&&!!src&&source.value===original&&detectedFlight===n;
 const request=n===15?loadRecording():WebcastRecording.open(n,{signal:controller.signal,pastOnly:true,onChange(){
  if(matchedRecord?.flight===n&&source.value==='past'&&src){render();Observer.update?.()}
 }});
 request.then(value=>{
  if(!valid()){if(n!==15)value.dispose();return}
  archiveRequest=null;matchError='';
  if(n===15){
   automaticGPS=original;
   clearOptical();motion.clear();ascent.reset();last=null;
   for(const a of Object.values(series))a.length=0;
   indicate();analyze();
  }else{
   matchedRecord=value;
   matchedChart=finite(value.epoch)?value.rows:value.rows.map(p=>({...p,gps:p.met}));
   indicate();render();Observer.update?.();
  }
 }).catch(()=>{
  if(!valid())return;
  archiveRequest=null;retryAfter=Date.now()+30000;
  matchError='No completed recording available for Flight '+n+'. Using webcast readings.';
  indicate();
 });
}
function syncedRecord(){
 return $('gpsSource').value==='past'&&matchedRecord&&last?.observedFlight===matchedRecord.flight&&
   finite(last.seconds)&&selected(last)!=='B'?matchedRecord:null;
}
function syncedPoint(){
 const record=syncedRecord();
 if(!record||last.seconds<record.first||last.seconds>record.last)return null;
 const sample=record.at(last.seconds,1);
 const p=typeof WebcastReplay!=='undefined'?WebcastReplay.displayHeight(sample):sample;
 return p&&!p.coarse?p:null;
}
function renderMatched(p,focus){
 const record=matchedRecord;
 $('mission').disabled=$('events').hidden=false;
 $('missionName').textContent=clockName();$('mission').textContent=clockText();
 Community.display(p,focus,record);
 $('mapTitle').textContent='EARTH · FLIGHT '+record.flight+' SYNCED';
 $('timelineName').textContent='FLIGHT '+record.flight+' · SYNCED ALTITUDE';
 $('timeCode').textContent=clockText();
 $('linkedMode').textContent='Flight '+record.flight+' synced';
 $('flightMatch').textContent='Flight '+record.flight+' · Synced to community recording';
 $('feedNote').textContent=finite(p.lat)?'Community estimate synced to the webcast clock.':'Recorded gauges only. No recorded position at this time.';
 $('attribution').textContent='Community webcast · Recorded estimates';
 $('sourceState').textContent='Flight '+record.flight+' recording · '+met(record.first)+' to '+met(record.last);
 chart(matchedChart,p.met,finite(record.epoch)?p:{...p,gps:p.met,undated:true});
 flag(signalLost?holdStatus:'Synced',!signalLost);
}
function resetIdentity(){
 clearDiversion();
 profiles.reset();detectedFlight=seekFrom=analyze.pending=null;
 if(typeof MissionPlan!=='undefined')MissionPlan.reset();
 if(typeof Orbital!=='undefined')resetWebcastAttempt();
 world.reset();
 world.memory.forgetUnknown();
 clearMatch();automaticGPS=null;loadingPlan=false;resetAutoPlan();$('flightMatch').hidden=true
}
$('gpsSource').addEventListener('change',async()=>{
 if(typeof Orbital!=='undefined')resetWebcastAttempt();
 // Reset before re-reading the current frame. A paused stream or still
 // image may never send another frame after the source is changed.
 const source=$('gpsSource').value;
 profiles.reset();
 if(typeof MissionPlan!=='undefined')MissionPlan.reset();
 selectWorld(source);
 if(src){log=[];$('saveCSV').disabled=true}
 detectedFlight=seekFrom=analyze.pending=null;
 if(!['past','f15'].includes(source))previousSource=source;
 if(source==='orbit'||last?.orbitOnly){
  clearDiversion();profiles.reset();detectedFlight=seekFrom=null;
  world.memory.forgetUnknown();
 }
 world.reset();
 clearMatch();automaticGPS=null;resetAutoPlan();
 if(typeof Community!=='undefined')Community.resetEligibility?.();
 chosen=null;clearOptical();motion.clear();ascent.reset();last=null;lastTime=null;
 for(const a of Object.values(series))a.length=0;
 indicate();
 if(src){
  analyze();
  if(!last){
   $('metrics').replaceChildren();$('technical').replaceChildren();
   $('feedNote').textContent='Waiting for a reading from the selected source.';
   $('dataTitle').textContent='WEBCAST';values(null);render();
  }
  Observer.update?.();
 }
});
function selected(q){
 const val=$('feedStage').value;
 if(val!=='auto')return val;
 if(q?.right||q?.seconds!=null&&(q.seconds<=20||q.seconds<144&&!q.dual&&resolvedSource()==='f15'))return 'A';
 return 'S';
}
function globeCoordinates(p){
 return '≈ '+fmt(Math.abs(p.lat),2)+'° '+(p.lat<0?'S':'N')+', '+fmt(Math.abs(p.lon),2)+'° '+(p.lon<0?'W':'E');
}
// A spoken decision belongs to this capture and this flight. Retain it
// across forward seeks, but never apply it to video before the call.
function clearDiversion(){
 if(!diversion)return;
 $('returnFallback').checked=diversion.enabled;
 diversion=null;
 if(last)last.diversion=null;
 $('returnStatus').hidden=true;
 if(!$('undoDivert').hidden&&typeof Callouts!=='undefined')Callouts.dismiss();
 indicate();
}
function applyDiversion(q){
 if(!diversion)return;
 if(last?.scenario&&q.seconds>=diversion.at)last.scenario=null;
 if(q.observedFlight&&diversion.flight&&q.observedFlight!==diversion.flight){
  clearDiversion();return;
 }
 const active=resolvedSource()!=='f15'&&(q.seconds??lastTime)>=diversion.at;
 if(active)q.diversion=diversion.reason;
 if(diversion.active===active)return;
 diversion.active=active;
 $('returnFallback').checked=active?false:diversion.enabled;
 $('returnStatus').hidden=!active;
 $('returnStatus').textContent=diversion.reason+' · '+met(diversion.at)+' · Return estimate paused by audio';
 if(!active)$('undoDivert').hidden=true;
 indicate();
}
function shipDivert({reason,at,flight}){
 if(!src||!last||signalLost||last.caught||last.clock?.paused||!finite(last.seconds)||
    !finite(at)||at>last.seconds||last.seconds-at>12||flight!==last.observedFlight||
    resolvedSource()==='f15'||diversion)return false;
 diversion={reason,at,flight,enabled:$('returnFallback').checked};
 applyDiversion(last);
 // Remove a modeled endpoint immediately, even if the next video frame
 // never arrives. Do not discard measured GPS, globe fixes or gauges.
 for(const list of [shipTrail,webcastTracks.S]){
  while(list.at(-1)?.returnModel||list.at(-1)?.proxy)list.pop();
 }
 if(latestShip?.proxy||latestShip?.returnModel||latestShip?.modelCourse||last?.scenario){
  if(latestShip?.modelCourse){
   latestShip={...latestShip,velocity:null,fit:null,modelCourse:false};
   world.reset();
  }else latestShip=null;
  last.returnModel=last.mapFrame=last.returning=null;
  if(last.stage==='S')last.result.fit=last.opticalFit;
  last.fused.S=Fusion.select(last,'S',null);
 }
 analyze();
 render();Observer.update?.();
 return true;
}
$('undoDivert').onclick=()=>{
 clearDiversion();
 if(src)analyze();
 Observer.update?.();
};
// Off still permits a local return model. Loading the existing archive
// must never switch to replay, date the webcast or enable the GPS feed.
function referenceReady(){
 if(!recording.length){
  if(loadingReference||loadingPlan||archiveRequest||performance.now()<retryReference)return false;
  const serial=epoch;
  loadingReference=true;
  loadRecording().then(()=>{
   if(serial===epoch&&src&&!signalLost)analyze();
  }).catch(()=>{retryReference=performance.now()+15000}).finally(()=>{loadingReference=false});
  return false;
 }
 return true;
}
function fillReturn(q,choice,manualAxis){
 if(q.adaptive||q.independent||q.diversion||!['auto','off'].includes(choice)||!$('returnFallback').checked||!Fusion.returnWindow(q)||
    latestShip&&!latestShip.proxy&&!Fusion.approachCue(q,latestShip)||!referenceReady())return;
 const point=Fusion.starbaseReturn(q,recording,webcastTracks.S.at(-1),latestShip);
 if(!point){
  // Do not silently fall back to the same nominal plan when fresh
  // observations contradict it. Keep an explicitly selected plan intact.
  if(latestShip?.proxy&&(finite(q.alt)||finite(q.speed)))latestShip=null;
  return;
 }
 const f=q.fused.S;
 if(f.hs!=='Webcast'){f.h=point.alt/1000;f.dp=1;f.hs='Flight 15 estimate'}
 if(f.ss!=='Webcast'){f.s=point.speed*3.6;f.ss='Flight 15 estimate'}
 f.fit=q.result.fit=point.velocity;
 if(latestShip?.globe){
  q.approachReading=q.globe;
  q.globe=null;
 }
 if(latestShip?.proxy)point.proxy=true;
 latestShip=point;
 q.returnModel=point.returnModel;
 // The camera and the illustrative vehicle must use the same phase
 // of the reference descent. Never overwrite a measured or marked axis.
 if(q.result.pose?.assumed&&point.alt<5000&&!finite(manualAxis)){
  const time=Fusion.returnSample(recording,point.returnModel,q.seconds)?.time;
  const pose=Attitude.landing(point.alt,time);
  if(pose)Object.assign(q.result.pose,{angle:pose.space.angle,space:pose.space});
 }
}
function applyNotice(clear){
 if($('noticePanel').hidden)return;
 const text=clear?'':$('noticeText').value.trim();
 if((!clear&&!text)||!MissionPlan.setNotice(detectedFlight,text)){
  $('noticeResult').textContent='No match. Check the flight number, launch area and UTC window.';
  return;
 }
 $('noticeText').value='';
 $('noticeResult').textContent=clear?'Local notice cleared.':'Applied as an ascent estimate in this tab.';
 indicate();
 if(src)analyze();
}
if($('noticeApply'))$('noticeApply').onclick=()=>applyNotice(false);
if($('noticeClear'))$('noticeClear').onclick=()=>applyNotice(true);
$('launchFallback').onchange=()=>{
 indicate();
 ascent.reset();
 if(!$('launchFallback').checked&&optical?.points.some(p=>p.proxy||p.assisted))optical.reset();
 if(src)analyze();
};
$('returnFallback').onchange=()=>{
 if(diversion){
  const enabled=$('returnFallback').checked;
  clearDiversion();$('returnFallback').checked=enabled;
 }
 if(!$('returnFallback').checked){
  for(const list of [shipTrail,webcastTracks.S]){
   while(list.at(-1)?.returnModel)list.pop();
  }
 }
 if(src)analyze();
 Observer.update?.();
};
function largeGlobeName(q){
 return q.largeView?.split?'Split-screen globe':q.largeView?'Full-screen globe':'Large globe';
}
function locateShip(a,b,q,opticalFit){
 if(q.orbitOnly&&!q.phase?.arc)return;
 function outline({x,y,radius:r},color){
  g.strokeStyle=color;g.lineWidth=1;
  g.strokeRect(b.X+(x-r)*b.k,b.Y+(y-r)*b.j,2*r*b.k,2*r*b.j);
 }
 // A direct fix takes precedence. During a gap keep fitting the video
 // independently so a long extrapolation can yield to a fresh coast fit.
 const bridge=latestShip?.estimated&&finite(latestShip.baseTime)&&q.phase?.id==='orbit'&&
  !q.archive&&q.fused.S.hs==='Webcast'&&q.fused.S.ss==='Webcast'?latestShip:null;
 if(latestShip&&!bridge&&!latestShip.proxy&&!latestShip.fromPad){
  q.largeView=world.fullView(a,q,a.loadMap,last?.seconds===q.seconds&&last?.largeView);
  if(q.largeView){
   outline(q.largeView,'#ffb475');
   q.positionSource=q.archive?'the Flight 15 recording':latestShip.baseTime!=null?'recent GPS':'GPS';
  }
  world.reset();return;
 }
 const base=latestShip?.proxy?latestShip:null;
 const match=q.isolatedGlobe||world.read(a,q,a.loadMap);
 if(q.largeView&&!match?.large){
  outline(q.largeView,'#ffb475');
  if(match)q.positionSource='the inset';
 }
 if(match)outline(match.center,'#64f3ee');
 const estimate=world.track(match,q,base,opticalFit);
 if(bridge&&!Fusion.preferOrbit(q,bridge,estimate)){
  q.positionSource='recent GPS';return;
 }
 if(!estimate)return;
 if(latestShip?.fromPad&&!estimate.velocity)return;
 const fields=q.fused.S;
 const point={...estimate,orbitStart:q.phase?.arc?.[0],flight:q.observedFlight,adaptive:q.adaptive,webcastOnly:q.webcastOnly,independent:q.independent,phase:q.phase?.id,orbitOnly:q.orbitOnly,id:'webcast-ship',name:q.observedFlight===16?'Ship 43':'Starship',met:q.seconds,
  estimated:true,globe:true,modelSource:base?.orbitalSource,reference:estimate.age?'Webcast globe · projected':estimate.large?largeGlobeName(q)+' · estimate':'Webcast globe · estimated position'};
 if(point.filtered)point.reference='Webcast · orbital filter';
 else if(point.phaseFit)point.reference='Webcast · '+q.phase.label.toLowerCase()+(point.projected?' projection':' fit');
 if(point.velocity&&!point.modelCourse){
  fields.fit=point.velocity;
  if(q.stage==='S')q.result.fit=point.velocity;
 }
 if(match&&point.age===0)q.acceptedGlobe=world.memory.book(q.observedFlight).get(q.seconds)?.fix;
 q.globe={lat:point.lat,lon:point.lon,score:point.score,age:point.age,
  large:point.large,revisited:point.revisited,phaseFit:point.phaseFit,filtered:point.filtered,
  reader:q.acceptedGlobe?.kind,resamples:q.acceptedGlobe?.samples,filterCount:point.filterCount,filterAge:point.filterAge,samples:world.memory.book(q.observedFlight).size,
  raw:match?{lat:match.lat,lon:match.lon}:null};
 latestShip=point;
}
function mirror(){
 if(!last)return false;
 const q=last,key=selected(q),fit=q.fused?.[key]?.fit??(q.stage===key?q.result.fit:null),pose=q.stage===key?q.result.pose:null;
 const fields=q.fused?.[key];
 const ship=q.dual&&key==='S',valid=q.dual?key!=='A':key===(q.right?'A':'S');
 const speed=fields?fields.s:!valid?null:ship?q.rs:q.speed;
 const h=fields?fields.h:!valid?null:ship?q.rh:q.alt;
 const precision=ship?q.rhDecimal:q.hasDecimal;
 const name={A:'Full stack',B:'Super Heavy',S:q.observedFlight===16?'Ship 43':'Starship'}[key];
 const stage=$('vehicle');
 if(stage.dataset.list!=='hud'+name){stage.replaceChildren(new Option(name,'hud'));stage.dataset.list='hud'+name}
 stage.disabled=true;
 $('dataTitle').textContent=q.mission===15?(signalLost?'FLIGHT 15 · HELD':q.archive?'FLIGHT 15 · SYNCED':'FLIGHT 15 · WAITING'):signalLost?'WEBCAST · HELD':'WEBCAST';
 const low=finite(h)&&h<1&&(q.seconds>600||fields?.integrated);
 $('metrics').innerHTML=metric('Altitude',low?fmt(h*1000,fields?.integrated?0:1):fmt(h,fields?.dp??(precision?1:0)),low?'m':'km',fields?.hs||'')+metric('Speed',fmt(speed),'km/h',fields?.ss||'')+
   metric('Vertical speed',fmt(fit?.vz,1),'m/s')+metric('Horizontal speed',fmt(fit?.horizontal,1),'m/s');
 const pitch=pose?90-Math.abs(pose.angle):null;
 const side=pose&&Math.abs(Math.sin(pose.angle*Math.PI/180))>.055?(pose.angle<0?' left':' right'):'';
 const details={'Mission time':met(q.seconds),'Nose angle':pose?fmt(pitch)+'°'+side:'N/A','Flight path':fit?fmt(fit.path,1)+'°':'N/A'};
 if(fields?.integrated&&finite(q.alt))details['Raw webcast altitude']=fmt(q.alt,q.hasDecimal?1:0)+' km';
 if(pose?.assumed)details['Nose angle']='≈ '+fmt(pitch)+'° · estimated';
 if(pose?.space){
  delete details['Nose angle'];
  details['Screen angle']=fmt(pitch)+'°'+side;
  if(pose.space.boosterAxis){
   details['Attitude source']='Super Heavy · webcast axis';
   details['Nose pitch']='≈ '+fmt(pose.space.pitch,1)+'° · track plane';
  }else if(pose.space.level){
   delete details['Screen angle'];
   if(pose.space.levelFit){
    const b=pose.space.bearing%180;
    if(pose.space.endsKnown)details['Nose bearing']=fmt(pose.space.bearing,1)+'° · est.';
    else details['Body axis']=fmt(b,1)+'° / '+fmt(b+180,1)+'°';
    details['Nose pitch']='≈ 0° · level';
    details['Attitude source']=pose.space.endsKnown?'Webcast hull · level fit':'Webcast axis · ends inferred';
   }else{
    details['Nose bearing']=fmt(pose.space.bearing,1)+'° · est.';
    details['Nose pitch']='Unknown · level assumed';
   }
  }
  else{
   details['3D nose elevation']=fmt(pose.space.pitch,1)+'° · est.';
   if(pose.space.fromLength){
    details['Nose bearing']=fmt(pose.space.bearing,1)+'° · est.';
    details['Attitude source']=pose.resolvedEnds?'Webcast hull · depth inferred':'Webcast axis · ends inferred';
   }
  }
 }
 if(pose?.space?.landing){
  delete details['Screen angle'];
  details['Nose pitch']='≈ '+fmt(pose.space.pitch,1)+'°';
  details['Attitude source']=pose.assumed?'Illustrative pose':'Webcast axis · estimated pitch';
 }
 if(key==='B'&&q.boosterArms)details['Super Heavy arms']='≈ '+fmt(q.boosterArms.angle)+'° each · webcast';
 if(key==='B'&&q.boosterCaught)details['Tower status']='Caught · webcast';
 if(key==='S'&&finite(q.armAngle))details['Catch arms']='≈ '+fmt(q.armAngle)+'° each · '+(q.arms?'webcast':'held');
 if(key==='S'&&q.caught)details['Tower status']='Caught · webcast';
 if(key==='S'&&pose&&q.seconds>1000&&(q.postBurn||q.returning||finite(q.alt)&&q.alt<100))
  details['Roll']='Heat shield · estimated';
 else if(finite(pose?.face))details['Visible side']='Estimated from icon shading';
 if(key==='B'&&q.mission===15)details['Return target']='Gulf of Mexico';
 const gps=key==='B'?null:q.archive;
 const booster=key==='B'&&latestBooster;
 const modeled=key==='B'&&!q.independent&&!booster&&separation!=null&&
  (q.mission===15||q.mission===16?StagePair.get(q.seconds,q.mission===16,true):
  latestShip&&/^s(?:hip)?[ _-]?43$/i.test(latestShip.id)&&StagePair.fromLive(q.seconds,historyFeed[latestShip.id]));
 if(key==='B'){
  $('dataTitle').textContent=signalLost?'SUPER HEAVY · HELD':booster&&!booster.estimated?'BOOSTER GPS':'SUPER HEAVY · WEBCAST';
  details[modeled||booster?.estimated?'Position estimate':'Booster position']=modeled?fmt(modeled.point.lat,4)+'°, '+fmt(modeled.point.lon,4)+'°':booster?
    fmt(booster.lat,4)+'°, '+fmt(booster.lon,4)+'°':'Unavailable';
  if(booster?.estimated)details['Last GPS sample']=met(booster.baseTime);
  if(!pose)delete details['Nose angle'];
 }
 const returning=key==='B'?booster||q.scenario?.B?.point||modeled?.point:q.returning;
 if(returning&&!signalLost&&!q.clock?.paused&&!(key==='S'?q.caught:q.boosterCaught)){
   const coast=key==='B'?StagePair.forecast(returning,q.seconds):castForecast(returning,q.seconds);
   if(coast?.impact)details['Impact without thrust']=Cutoff.duration(coast.impact.dt)+' · '+met(Math.round(q.seconds+coast.impact.dt));
   else if(returning.alt<=100)details['Coast forecast']='Ended at 100 m';
 }
 if(gps){
  details['S42 position']=fmt(gps.lat,4)+'°, '+fmt(gps.lon,4)+'°';
  details[gps.catchEstimate?'S42 · catch estimate':'S42 GPS · interpolated']=(gps.alt<1000?fmt(gps.alt,1)+' m':fmt(gps.alt/1000,2)+' km')+' · '+fmt(gps.speed*3.6)+' km/h';
 }
 // The expandable HUD reads this same row. Never substitute the
 // ship's nose azimuth or another stage's course for movement.
 const track=key==='B'?booster||q.scenario?.B?.point||modeled?.point:gps||latestShip||q.scenario?.S?.point;
 const matched=track&&finite(track.met)&&Math.abs(track.met-q.seconds)<2;
 const vector=matched?(track.velocity||track.fit||fit):fit;
 if(finite(vector?.bearing)&&vector.horizontal>=3){
  const approx=!!(track?.estimated||modeled||q.mission===16||track?.assumed);
  details.Heading=(approx?'≈ ':'')+fmt((vector.bearing+360)%360,1)+'°';
 }else if(matched&&vector?.horizontal<3){
  details.Heading=track.speed<.5?'Still':'Vertical';
 }
 if(key!=='B'&&latestShip?.orbitalSource&&latestShip.proxy){
  details['Ground track']=latestShip.orbitalSource;
  details['Altitude source']=fields?.hs||'Unavailable';
  details['Speed source']=fields?.ss||'Unavailable';
 }
 if(key==='S'&&q.returnModel&&latestShip){
  details['Return estimate']=globeCoordinates(latestShip);
  if(q.returnModel.inset)details['Approach']='Inset + Flight 15 route';
 }
 else if(key!=='B'&&latestShip?.proxy)details['Position estimate']=fmt(latestShip.lat,4)+'°, '+fmt(latestShip.lon,4)+'°'+(latestShip.orbitalSource?'':' · S42 reference');
 if(key!=='B'&&q.globe)details[q.globe.phaseFit?'Position estimate':'Webcast globe']=globeCoordinates(q.globe);
 if(track?.reference&&!track?.proxy&&!track?.globe&&!gps)details['Position source']=track.reference;
 if(q.adaptive){
  details.Mission=q.observedFlight?'Flight '+q.observedFlight:'Unidentified';
  const info=typeof MissionPlan!=='undefined'?MissionPlan.get(q.observedFlight):null;
  if(info?.launch)details['Launch site']=info.launch.name;
  const plan=q.webcastOnly?null:info;
  const target=key==='B'?plan?.boosterTarget:plan?.shipTarget;
  details.Route=q.webcastOnly?'Webcast only':target&&!q.diversion?'Planned · '+target.name:'No assumed target';
  const sim=key==='B'?q.scenario?.B:q.scenario?.S;
  if(sim?.point||sim?.envelope)details['Model']=sim.label;
  if(finite(sim?.point?.uncertaintyKm))details['Model spread']='~'+fmt(sim.point.uncertaintyKm,1)+' km';
 }
 if(key!=='B'&&q.phase&&q.seconds>0){
  details['Flight phase']=q.phase.burn||q.phase.label;
  if(q.phase.id==='orbit'){
   details['Observations']=q.orbitOnly||!q.observedFlight?'This capture only':world.memory.status;
   if(q.globe){
    if(q.globe.reader==='inset9')details['Globe reader']='Inset · '+q.globe.resamples+' samples';
    else if(q.globe.reader==='coastline')details['Globe reader']='Full globe · coastline fit';
    else if(!q.globe.age)details['Globe reader']=q.globe.large?largeGlobeName(q):'Inset';
    if(q.globe.filtered){
     details['Position model']='Orbital Kalman filter';
     details['Filter updates']=fmt(q.globe.filterCount)+(q.globe.filterAge?' · '+q.globe.filterAge+' s ago':'');
    }else if(q.globe.phaseFit)details['Position model']='Orbit fit';
    if(latestShip?.orbitCurve)details['Long forecast']='Full orbit fit';
   }
   if(finite(q.inclination))details['Fitted inclination']=fmt(q.inclination,2)+'°';
   Cutoff.diagnostics(details,q.learning?.period);
   if(latestShip?.orbitCurve&&finite(latestShip.changeKm))details['Fit revision']=fmt(latestShip.changeKm,1)+' km · max to 90 min';
   if(q.skipped)details['Skipped']=q.skipped;
   if(q.globeCheck)details['Position check']=q.globeCheck;
   if(q.recoveredGlobe)details['Positions confirmed later']=q.recoveredGlobe;
  }
  if(q.learning?.count)details[q.phase.label+' data']=fmt(q.learning.count)+(q.learning.count===1?' fix':' fixes')+
   (q.globe?.phaseFit?' · fitted':q.learning.used?' · saved':' · collecting');
 }else if(key!=='B'&&q.globe)details['This tab']=fmt(q.globe.samples)+(q.globe.samples===1?' reading':' readings');
 $('technical').innerHTML=rows(details);
 $('feedNote').textContent=(signalLost?'Frame held. ':'')+(key!=='B'&&latestShip?.proxy?'Position estimated from '+(latestShip.orbitalSource||'S42')+' · no ship GPS used. Readable altitude and speed use the webcast. ':'')+(gps?gps.catchEstimate?'Ship 42 · SpaceX catch timing estimate. ': 'Ship 42 synced to webcast. ':'')+
  (modeled?'Estimated boostback track · No booster GPS. ':key==='B'&&!booster?'No booster coordinates. '+(latestShip?'The map follows the ship. ':''):'')+
  ((key==='B'?latestBooster:latestShip)?.baseTime!=null?(key==='B'?latestBooster:latestShip).reference+'. ':'')+(fit?.reference||(!q.mission?'Gauge readings from video.':'Waiting for motion.'));
 $('missionName').textContent=clockName();$('mission').textContent=clockText();
 $('mission').disabled=$('events').hidden=!(q.observedFlight>0);
 flag(signalLost?holdStatus:!finite(q.seconds)?'Clock held':q.mission===16&&!(key==='B'&&booster&&!booster.estimated)?'Estimated':'Webcast',!signalLost&&finite(q.seconds));
 if(!signalLost&&!gps&&track&&!track.proxy&&!track.globe&&!track.fromPad&&/^Live .* GPS$/.test(track.reference)){
  flag('GPS',true);
 }
 if(key!=='B'&&q.globe){
  if(!signalLost)flag('Globe estimate');
  $('dataTitle').textContent=signalLost?'GLOBE · HELD':'WEBCAST · GLOBE';
  $('feedNote').textContent=(signalLost?'Last reading. ':'')+(latestShip?.modelCourse?'Course uses '+(latestShip.modelSource||'the S42 model')+'.':
   latestShip?.velocity?(q.globe.age?'Last globe fix '+q.globe.age+' s ago. ':q.globe.revisited?'Course fitted from this session. ':'Webcast course. ')+'Forecast assumes no thrust. Low confidence.':
   'Collecting globe readings and gauges to estimate the course.');
 }
 if(key!=='B'&&latestShip?.fromPad){
  flag('Webcast estimate');
  $('feedNote').textContent=(latestShip.assisted?'Webcast gauges refine the Flight 15 launch profile. ':
   'From Starbase using gauges and an assumed launch course. ')+
   (latestShip.late&&!latestShip.assisted?'Initial distance estimated from a linear speed ramp. ':'')+
   (latestShip.cue?'Heading adjusted with the nose icon. ':'')+'Low confidence.';
 }
 if(key==='S'&&q.globe?.phaseFit){
  if(!signalLost){
   flag(q.globe.filtered?'Orbital filter':q.phase.label+(q.globe.age?' projection':' fit'));
   $('dataTitle').textContent='WEBCAST · '+q.phase.label.toUpperCase();
  }
  $('feedNote').textContent=(signalLost?'Last reading. ':q.globe.age?'Nearest globe reading '+Cutoff.duration(q.globe.age)+' away. ':'')+
   (q.globe.filtered?'Filtered from webcast positions and gauges. ':'Fitted from saved observations. ')+'Forecast assumes no thrust. Low confidence.';
 }
 if(key==='S'&&q.awaitingPlane)$('feedNote').textContent='Collecting observations for the orbital plane. Forecast pending.';
 if(key==='S'&&q.skipped)$('feedNote').textContent=q.skipped+' skipped. Using a recent estimate.';
 if(key==='S'&&q.returnModel){
  flag(signalLost?holdStatus:'Return estimate');
  $('dataTitle').textContent=signalLost?'RETURN · HELD':'WEBCAST · RETURN ESTIMATE';
  $('feedNote').textContent=(signalLost?'Last estimate. ':'')+'Assumes Flight 15’s route to Starbase. Low confidence. A divert would change the route.';
 }
 if(key==='S'&&q.diversion){
  const note=q.diversion+' call · '+(q.adaptive?'Return':'Starbase')+' estimate paused.';
  if(!latestShip){
   flag('Estimate paused');
   $('feedNote').textContent=note+' Waiting for a new position fix.';
  }else $('feedNote').textContent=note+' '+$('feedNote').textContent;
 }
 const sim=key==='B'?q.scenario?.B:q.scenario?.S;
 if(sim?.point||sim?.envelope){
  flag(signalLost?holdStatus:sim.point?'Illustrative':'Range only');
  $('feedNote').textContent=sim.label+'. '+(sim.point?'Estimated from flight history and this mission’s plan. The spread is illustrative.':'Waiting for a measured direction. No exact position is known.');
 }
 const pad=q.adaptive?q.site:undefined;
 if((!q.adaptive||pad)&&!q.orbitOnly&&finite(q.seconds)&&(q.seconds<0||q.seconds===0&&!latestShip)){
  padReadout(pad);
  $('dataTitle').textContent='FULL STACK · PRELAUNCH';
  flag(signalLost?holdStatus:'Prelaunch');
 }
 if(q.clock?.paused){
  flag('Hold');
  $('dataTitle').textContent='COUNTDOWN HOLD';
  $('feedNote').textContent=signalLost?'Last visible countdown was on hold. Waiting for the webcast clock.':'Webcast countdown paused. Tracking resumes with the running clock.';
 }
 for(const id of ['play','seek','rate'])$(id).hidden=true;
 if(gps&&key!=='B'){
  $('timelineName').textContent='SHIP 42 · SYNCED ALTITUDE';
  const at=replay.liftoffUnix-gpsSec+gps.archiveTime;
  const synced=webcastTracks.S.map(p=>{
   const at=Math.max(0,p.met-archiveDelay(p.met));
   return {...p,met:at,gps:replay.liftoffUnix-gpsSec+at};
  });
  const merged=castHistory(recording,synced,Infinity);
  chart(merged,q.seconds,{...gps,alt:finite(h)?h*1000:gps.alt,gps:at});
 }else{
  $('timelineName').textContent=name.toUpperCase()+' · WEBCAST ALTITUDE';
  chart(series[key],'cast');
 }
 $('timeCode').textContent=clockText();
 $('attribution').textContent=key==='B'?(booster?'Super Heavy · GPS + webcast':'Super Heavy · Webcast gauges'):gps?'Flight 15 · Ship 42 GPS + webcast':latestShip?.reference==='Live ship GPS'?'Ship GPS + webcast':q.returnModel?'Webcast + Flight 15 · estimated return':latestShip?.proxy?'Webcast + '+(latestShip.orbitalSource||'S42 reference')+' · estimated position':'Local webcast · '+name;
 return true;
}
// Export the current ship or unsplit stack, never the displayed booster,
// an old trail endpoint, or future rows from the reference mission.
function skyPosition(){
 const q=last,t=q?.seconds,choice=resolvedSource();
 if(!src||!finite(t)||choice==='f15')return null;
 const received=q.received;
 const plan=q.adaptive&&!q.webcastOnly&&typeof MissionPlan!=='undefined'?MissionPlan.get(q.observedFlight):null;
 const utc=missionUnix(null)??(finite(plan?.launchUtc)&&Math.abs(plan.launchUtc+t-received)<180?plan.launchUtc+t:received);
 if(t<=0)return q.orbitOnly||q.adaptive&&!q.site?null:{...padPosition(t,q.site||launchPad),utc,skyKind:(q.site?.name||'Starbase')+' · assumed pad position'};
 if(signalLost||heldFrame||q.caught||q.clock?.paused||!finite(received)||
    src!==img&&Date.now()/1000-received>5)return null;
 const v=latestShip||(separation==null?optical?.points.at(-1):null);
 if(!v||v.met!==t||v.dual||v.stale||v.held||v.expired||v.alt<=0||
    ![v.alt,v.lat,v.lon].every(finite)||Math.abs(v.lat)>90||Math.abs(v.lon)>180)return null;
 const stage=separation==null?'A':'S',fields=q.fused?.[stage];
 const gauges=fields?.hs==='Webcast'||fields?.ss==='Webcast'||fields?.integrated;
 let kind,velocity=v.velocity||v.fit;
 if(q.adaptive&&v.reference==='Live ship GPS'&&['auto','flight'].includes(choice)){
  return {lat:v.lat,lon:v.lon,alt:v.alt,met:t,utc,skyKind:'Live ship GPS',adaptive:true,velocity,
   age:0,estimated:false,flight:q.observedFlight,name:v.name||'Starship'};
 }else if(v.returnModel){
  kind='Webcast · Flight 15 return estimate';
 }else if(v.globe){
  if(v.age>bridgeSeconds&&!v.acrossSeek&&!v.phaseFit)return null;
  kind=v.filtered?'Webcast · orbital filter':v.phaseFit?'Webcast · '+q.phase.label.toLowerCase()+' fit':v.acrossSeek?'Webcast · projected across seek':v.modelCourse?'Webcast globe + '+(v.modelSource||'S42 course'):'Webcast globe';
 }else if(v.proxy&&gauges&&choice!=='off'){
  kind='Webcast + '+(v.orbitalSource||'S42 reference');
 }else if(v.fromPad||v===optical?.points.at(-1)&&!v.reference&&separation==null){
  kind=v.assisted?'Webcast · Flight 15 launch profile':'Webcast · assumed launch course';
  if(velocity&&!finite(velocity.bearing))velocity={...velocity,bearing:110};
 }else if(v.estimated&&finite(v.baseTime)&&t-v.baseTime<=bridgeSeconds&&gauges&&['auto','flight'].includes(choice)){
  kind='Webcast + recent GPS';
 }else return null;
 return {lat:v.lat,lon:v.lon,alt:v.alt,met:t,utc,skyKind:kind,webcastOnly:q.webcastOnly,phase:q.phase?.id,orbitOnly:q.orbitOnly,adaptive:q.adaptive,velocity,orbitCurve:v.orbitCurve,diverted:!!q.diversion,
  age:v.globe?v.age:0,estimated:true,flight:q.observedFlight,name:stage==='A'?'Full stack · est.':q.observedFlight===16?'Ship 43 · est.':'Starship · est.'};
}
function clockName(){
 if(last?.adaptive)return last.observedFlight?'Flight '+last.observedFlight+' · Webcast':'Webcast · Automatic';
 if(last?.mission===15||last?.observedFlight===15)return 'Flight 15 · Webcast';
 if(last?.observedFlight===16||last?.mission===16)return 'Flight 16 · Webcast';
 return 'Webcast';
}
function clockText(){
 if(last?.globe&&!finite(last.seconds))return 'Reading clock';
 const t=last?.seconds??lastTime;
 if(!finite(t))return 'Reading clock';
 return last?.clock?.paused?'HOLD · '+met(t).replace('T+','T−'):met(t);
}
const series={A:[],S:[],B:[],observed:[]};
function restoreReadings(q){
 // Restore only the observed past. The local motion filter and pose
 // restart on a seek, but the map and chart keep separate earlier runs.
 if(!finite(q.seconds)||q.seconds<=0||q.archive||latestShip&&!latestShip.estimated)return;
 const past=world.earlier(q.observedFlight,q.seconds);
 if(!past.length)return;
 for(const stage of ['A','S']){
  const samples=past.filter(p=>p.stage===stage).slice(-599);
  series[stage].length=0;
  for(const p of samples)series[stage].push({gps:p.gps,alt:p.alt});
 }
 if(q.globe&&!webcastTracks.S.length){
  webcastTracks.S.push(...past.filter(p=>p.globe).slice(-5700));
 }
}
function recordFrame(q){
 if(!finite(q.seconds))return;
 // Retain the original HUD readings independently of display smoothing.
 const observed=series.observed;
 if(q.seconds<observed.at(-1)?.met)observed.length=0;
 if(!q.skipped&&(!q.right||q.dual)){
  const h=q.dual?q.rh:q.alt,s=q.dual?q.rs:q.speed;
  const fix=q.acceptedGlobe;
  if(finite(h)||finite(s)){
   if(q.seconds===observed.at(-1)?.met)observed.pop();
   const p={met:q.seconds,alt:finite(h)?h*1000:null,speed:finite(s)?s/3.6:null,...q.engines};
   if(fix&&!fix.recovered){p.lat=fix.lat;p.lon=fix.lon}
   if(finite(q.webcastAxis))p.axis=q.webcastAxis;
   if(finite(q.armAngle))p.arms=q.armAngle;
   observed.push(p);if(observed.length>7200)observed.shift();
  }
 }
 function add(k,h){
  const a=series[k];
  if(q.seconds<a.at(-1)?.gps)a.length=0;
  if(!finite(h))return;
  if(q.seconds===a.at(-1)?.gps)a.pop();
  const speed=q.fused?.[k]?.s;
  a.push({gps:q.seconds,met:q.seconds,alt:h*1000,speed:finite(speed)?speed/3.6:null});
  if(a.length>600)a.shift();
 }
 if(separation!=null){
  StagePair.remember(q);
  StagePair.gauges(q.fused.B.hs==='Webcast'||q.fused.B.hs==='API'?q.fused.B.h:null,q.fused.B.ss==='Webcast'||q.fused.B.ss==='API'?q.fused.B.s:null);
  add('B',q.fused.B.h);
 }
 if(q.dual){add('S',q.fused?.S.h??q.rh)}else add(q.right?'A':'S',q.fused?.[q.right?'A':'S'].h??q.alt)
}
function sync(focus=false){
 if(!last)return;
 const p=syncedPoint();
 if(p){renderMatched(p,focus);return}
 const record=syncedRecord();
 $('linkedMode').textContent=last.archive?'Flight 15 synced':'Webcast linked';
 if(resolvedSource()==='past'){
  chosen=null;
  $('sourceState').textContent=matchError||'Following the linked webcast.';
 }
 mirror();
 if(record){
  const within=last.seconds>=record.first&&last.seconds<=record.last;
  $('flightMatch').textContent='Flight '+record.flight+(within&&record.loading?' · Loading recorded samples':' · No reading at '+met(last.seconds));
  $('feedNote').textContent=$('flightMatch').textContent+'. Using webcast readings.';
 }
 const stageKey=selected(last),ref=stageKey==='B'?latestBooster:latestShip;
 const matched=!signalLost&&ref&&Number.isFinite(ref.met)&&Math.abs(ref.met-last.seconds)<2;
 const height=ref?.alt??last.fused?.S?.h*1000;
 const inbound=stageKey==='S'&&last.seconds>1000&&height>=0&&(last.postBurn||height<100000);
 const motionRef=matched?(ref.velocity||ref.fit):null;
 Model.reference(motionRef,stageKey,!!ref?.estimated||last.mission===16,inbound?height:null,!!last.postBurn);
 if(tab==='vehicle'&&!lock)return;
 Model.split(null);
 const key=selected(last);
 const pose=last?.stage===key?last.result.pose:motion.previous(key);
 if(lock&&pose){
  Model.align(pose.angle,key,pose.space,pose.face);
  if(key==='S'&&last.observedFlight===16)$('scopeLabel').textContent='Ship 43';
  const label=pose.space?.boosterAxis?pose.source:pose.space?.landing?(pose.assumed?'Landing · estimated pose':'Webcast · landing axis'):pose.space?.levelFit?'Webcast · level fit':pose.source==='Marked axis'?pose.source:pose.space?.fromLength?pose.source:
   pose.space?.level?'Compass · level assumed':finite(pose.face)?'Icon · roll estimated':
   pose.space?'3D estimate · track plane':pose.source;
  $('poseInfo').textContent=(signalLost||last?.result.held?'Held · ':'')+label;
 }
 else if(lock&&last?.result?.fit&&key==='S'&&last.result.fit.path>=0){Model.align(90-last.result.fit.path,key);$('poseInfo').textContent='Flight path estimate'}
 else if(!lock)Model.align(null);
 else if(last){
  Model.follow(key);
  if(key==='B'){
   const guess=!last.independent&&!latestBooster&&last.mission===15?StagePair.get(last.seconds,false,true):null;
   Model.align(guess?.point.pose??null,'B');
   $('poseInfo').textContent=guess?'Boostback · estimated attitude':'Booster attitude unavailable'
  }
  if(last.seconds>1000&&key==='S'&&finite(last.alt)&&last.alt<100){
   $('poseInfo').textContent='Icon unclear · pose held';
  }
 }
}
function values(q){
 const number=(k,v,u,dp=0)=>metric(k,fmt(v,dp),finite(v)?u:'');
 const pose=q?.result?.pose,fit=q?.result?.fit;
 const angle=pose?.angle;
 const pitch=finite(angle)?90-Math.abs(angle):null;
 const side=finite(angle)&&Math.abs(Math.sin(angle*Math.PI/180))>.055?(angle<0?' left':' right'):'';
 const key=selected(q),stageName={A:'Stack',S:q?.observedFlight===16?'Ship 43':'Ship',B:'Booster'}[key];
 const source=pose?(signalLost||q.result.held?'Held · ':'')+pose.source:'Waiting for orientation';
 let str=metric(q?.clock?.paused?'Countdown hold':'Mission time',finite(q?.seconds)?met(q.seconds):'N/A')+
  (pose?.space?.landing?metric('Ship pitch','≈ '+fmt(pose.space.pitch,1)+'°','',pose.assumed?'Illustrative pose':'Webcast axis · estimated'):
   pose?.space?.levelFit?metric('Ship pitch','≈ 0°','','Webcast · level fit'):
   pose?.space?.level?metric('Nose bearing',fmt(pose.space.bearing,1)+'°','','Compass estimate'):
   metric(pose?.space?stageName+' · screen':stageName+' nose',finite(pitch)?fmt(pitch)+'°'+side:'N/A','',source));
 const pair=(k,prefix)=>{
  const v=q?.fused?.[k],low=finite(v?.h)&&v.h<1&&(q.seconds>600||v.integrated);
  return metric(prefix+'speed',fmt(v?.s),finite(v?.s)?'km/h':'',v?.ss||'')+metric(prefix+'altitude',low?fmt(v.h*1000,v.integrated?0:1):fmt(v?.h,v?.dp||0),low?'m':finite(v?.h)?'km':'',v?.hs||'');
 };
 if(q?.dual)str+=pair('B','Booster ')+pair('S','Ship ');
 else if(q)str+=pair(key,stageName+' ');
 else str+=number('Speed',null,'')+number('Altitude',null,'');
 if(q?.boosterArms)str+=metric('Super Heavy arms','≈ '+fmt(q.boosterArms.angle),'°',q.boosterCaught?'Caught · webcast':'Each arm from vertical · HUD');
 if(key==='S'&&finite(q?.armAngle))str+=metric(q.caught?'Catch arms · Caught':'Catch arms','≈ '+fmt(q.armAngle),'°',q.arms?'Each arm from vertical · HUD':'Last reading · held');
 if(key==='S'&&q?.caught)str+=metric('Tower status','Caught','','Webcast circle');
 if(fit)str+=metric('Flight path',fmt(fit.path,1),'°',fit.reference||'Trailing '+fit.span+' s')+number('Vertical speed',fit.vz,'m/s',1)+number('Horizontal speed',fit.horizontal,'m/s',1);

 if(q?.dual&&key!=='B'&&q.result.boosterFit)str+=number('Booster path',q.result.boosterFit.path,'°',1);
 if(finite(q?.acc)&&(!q.dual||key==='B'))str+=number('Speed change',q.acc,'m/s²',1);
 $('broadcast').innerHTML=str;
 $('poseInfo').textContent=!lock?'Free rotation':pose?source:'Waiting for orientation';
 $('poseInfo').classList.toggle('held',!!pose&&(signalLost||q.result.held));
}
let holdStatus='Waiting for video';
function hold(reason,keepReadings=false,status='Waiting for video'){
 if(!marking&&!keepReadings)g.clearRect(0,0,box.width,box.height);
 if(signalLost&&holdStatus===status)return;
 holdStatus=status;
 if(typeof Community!=='undefined')Community.pause?.(reason);
 heldFrame=true;if(mode==='cast')render();
 signalLost=true;
 $('signal').textContent=status.toUpperCase();
 label.textContent=reason+(last?' Showing the last reading. No new samples are being logged.':'');
 values(last);sync()
}
// Draw current detections in normalized video coordinates before any
// clock hold or sensor fusion. A pose source label isn't a detection.
function drawReadings(b,q){
 const outline=(x,y,w,h)=>g.strokeRect(b.X+x*b.k,b.Y+y*b.j,w*b.k,h*b.j);
 g.lineWidth=1;g.strokeStyle='#64f3ee';
 for(const f of q.fields)if(f)outline(f.x-57,f.y-19,114,38);
 const t=q.clock;
 if(t){
  const left=t.paused?(t.small?-16:-21):(t.small?21:23);
  outline(t.x+left,t.y-(t.small?17:23),(t.small?181:237)-left,t.small?33:43);
  if(t.flightBox){
   const {x,y,w,h}=t.flightBox;
   outline(x,y,w,h);
  }
 }
 if(q.boosterIcon){
  const {x,y,angle,scale,known}=q.boosterIcon;
  outline(x-68,y-68,136,136);
  if(known)noseDot(b,x,y,angle,scale);
 }
 if(q.boosterArms)outline(q.boosterArms.x-76,q.boosterArms.y-84,152,110);
 if(q.arms)outline(q.arms.x-76,q.arms.y-84,152,110);
}
function drawAxis(b,q,angle){
 if(!finite(angle)||!q.icon)return;
 const {x,y}=q.icon;
 g.lineWidth=1;g.strokeStyle='#64f3ee';
 g.strokeRect(b.X+(x-68)*b.k,b.Y+(y-68)*b.j,136*b.k,136*b.j);
 // An undirected silhouette still merits a box, but not a nose marker.
 if(!q.result.pose?.measured||q.result.held||q.projectedAxis&&!q.resolvedEnds)return;
 noseDot(b,x,y,q.result.pose.angle,q.axisScale||1);
}
function noseDot(b,x,y,angle,scale){
 const r=angle*Math.PI/180,len=54*scale;
 g.fillStyle='#64f3ee';g.beginPath();g.arc(b.X+(x+len*Math.sin(r))*b.k,b.Y+(y-len*Math.cos(r))*b.j,3,0,Math.PI*2);g.fill();
}
function readWebcast(a){
 const q=HUD.read(a);
 if(q||last?.clock?.paused||last?.archive||last?.mission===16)return q;
 // The globe can remain visible during a clock or gauge dropout.
 const empty={seconds:null,alt:null,speed:null,fields:[],dual:false,right:false,independent:independentSource()};
 const match=world.read(a,empty,a.loadMap);
 return match?{...empty,isolatedGlobe:match}:null;
}
// Multiple decodes of a frozen graphic are still just one clock reading.
// Quarantine a discontinuity before clearing fits, logging, or sharing.
// Explicit file seeks already clear last in onseeked.
let clockCandidate=null;
function suspectClock(q,previous,now){
 const t=q.seconds,prior=previous?.seconds;
 if(!finite(t)||!finite(prior)||t>=prior&&t-prior<=10||
    q.flight&&previous.observedFlight&&q.flight!==previous.observedFlight){
  clockCandidate=null;return false;
 }
 // A running flight cannot become a countdown with airborne gauges.
 const reset=prior>0&&t<=0;
 if(reset&&(q.speed>10||q.alt>1||q.rs>10||q.rh>1)){
  clockCandidate=null;return true;
 }
 // The small prelaunch layout has neither speed nor altitude. Require a
 // consistent, directly read flight label and a moving countdown instead.
 const timerOnly=reset&&t>=-3600&&t<0&&!q.clock?.paused&&q.clock?.quality>=.78&&
  q.clock.value===t&&q.flight>0&&(!previous.observedFlight||q.flight===previous.observedFlight)&&
  (q.flightQuality>=.7||q.clock.small&&q.clock.countdownFlight===q.flight)&&
  !q.fields?.some(Boolean);
 const c=clockCandidate;
 if(!c||c.previous!==previous||t<c.t||t-c.t>(now-c.now)/1000*4+2||
    timerOnly&&(!c.timerOnly||q.flight!==c.flight||Math.abs((now-c.now)/1000-(t-c.t))>1.5)){
  clockCandidate={previous,t,now,timerOnly,flight:q.flight};return true;
 }
 // Permit real stream rewinds once the new clock actually advances.
 // A paused or repeated T-12:00:00 can never establish a new epoch.
 const countdown=timerOnly&&c.timerOnly&&now-c.now>=1200;
 if(t-c.t<2||now-c.now<450||reset&&!(q.right||q.speed===0||q.alt===0||countdown))return true;
 clockCandidate=null;return false;
}
function analyze(input=src){
 if(!src)return;
 if(!input||input.type&&input.target)input=src;
 if(marking&&dimensions===(input?.displayWidth||input?.videoWidth||input?.naturalWidth)+'x'+(input?.displayHeight||input?.videoHeight||input?.naturalHeight))return;
 let b=bounds(input);if(!b)return;
 try{
  let a=frame(b,input),q=readWebcast(a);
  // Always try the complete centered player first. If the webcast itself
  // has a second border, test progressively smaller letterboxed regions.
  if(!q&&!crop&&!manual){
   const scales=[1,.96,.92,.88,.84,.80,.76,.72,.68,.64,.60,.56,.52];
   const tries=src===img||!lastFrame?scales.length:2;
   const saved=fitScale;
   for(let i=0;i<tries&&!q;i++){
    fitScale=scales[search++%scales.length];if(fitScale===saved)continue;
    b=bounds(input);a=frame(b,input);q=readWebcast(a)
   }
   if(!q)fitScale=saved;
  }
  const manualAxis=updateAxis(a,b);
  if(q)drawReadings(b,q);
  if(!q&&!finite(manualAxis)){hold('Video received. Waiting for readable webcast telemetry.',false,'Waiting for telemetry');return}
  if(!finite(q?.seconds)&&(last?.archive||last?.mission===16||last?.clock?.paused)){hold('Video received. Waiting for the webcast clock.',true,'Clock unreadable');return}
  if(!q)q={seconds:null,speed:null,alt:null,fields:[],dual:false};
  if(stream||src===video){
   if(suspectClock(q,last,performance.now())){
    if(stream&&typeof Community!=='undefined')Community.checkingClock?.();
    hold('Waiting for the new clock to advance.',true,'Checking clock');return;
   }
  }else if(last&&finite(q.seconds)&&finite(last.seconds)&&(Math.abs(q.seconds-last.seconds)>10||last.phase?.id==='orbit'&&q.seconds<last.seconds)){
   if(!finite(analyze.pending)||Math.abs(analyze.pending-q.seconds)>2){analyze.pending=q.seconds;return}
  }
  const manualOrbit=resolvedSource()==='orbit';
  q.webcastOnly=['webcast','past'].includes(resolvedSource());q.independent=independentSource();
  const automatic=q.independent||resolvedSource()==='auto'||resolvedSource()==='off'||resolvedSource()==='past'||!!automaticGPS;
  q.labelFlight=q.flight;
  if(manualOrbit)q.flight=null;
  else if(automatic){
   if(!q.webcastOnly&&!q.flight&&stream&&!detectedFlight)q.flight=FlightProfiles.scheduled(schedule?.missions,q.seconds,Date.now()/1000);
   q.flight=profiles.identify(q,detectedFlight)??null;
  }
  const changing=q.flight!=null&&last?.observedFlight!=null&&q.flight!==last.observedFlight;
  if(changing){
   if(typeof MissionPlan!=='undefined')MissionPlan.reset();
   resetAutoPlan();clearDiversion();world.memory.forgetUnknown();
  }
  if(last&&(changing||
     finite(q.seconds)&&finite(last.seconds)&&(q.seconds<last.seconds||q.seconds-last.seconds>10))){
    seekFrom=last;
    if(typeof Callouts!=='undefined')Callouts.clock(q.seconds,true,null);
    if(typeof Orbital!=='undefined')resetWebcastAttempt();
    clearOptical();motion.clear();ascent.reset();world.reset();last=null;lastTime=null;
    for(const a of Object.values(series))a.length=0;
  }
  analyze.pending=null;
  // A manually selected unpowered coast has no mission-specific timing,
  // archive, launch-site prior, or public donor identity.
  q.orbitOnly=manualOrbit;
  identify(q);
  q.mission=resolvedSource()==='f15'?15:castPlan()?16:null;
  if(q.flight!=null)detectedFlight=q.flight;
  q.observedFlight=q.orbitOnly?0:q.flight??detectedFlight??q.mission;
  q.adaptive=!q.orbitOnly&&automatic&&(q.independent&&!automaticGPS||FlightProfiles.adaptive(q.observedFlight));
  const published=q.adaptive&&!q.webcastOnly&&typeof MissionPlan!=='undefined'?MissionPlan.get(q.observedFlight):null;
  q.site=published?.launch||null;
  q.planSplit=published?.split;
  q.plannedBoosterEnd=published?.boosterLanding;
  q.canUseGPS=q.adaptive&&!q.webcastOnly&&['auto','flight'].includes(resolvedSource())&&
    !!stream&&!!q.observedFlight&&typeof MissionPlan!=='undefined'&&MissionPlan.active(q.observedFlight,q.seconds);
  if(q.observedFlight>0&&typeof MissionTimeline!=='undefined')MissionTimeline.get(q.observedFlight);
  if(q.adaptive){
   q.observedFlight??=0;
   detectedFlight=q.observedFlight;
   FlightProfiles.preload(q.observedFlight);
   indicate();
  }
  if(changing&&!q.adaptive)indicate();
  q.phase=q.orbitOnly?null:profiles.phase(q,world.memory.book(q.observedFlight));
  if(q.orbitOnly&&finite(q.seconds)&&q.seconds>0&&q.alt>=120&&q.alt<=450&&
     q.speed>=23400&&q.speed<=29880&&!q.right&&!q.dual&&!q.arms){
   q.phase={id:'orbit',label:'Orbit',start:0,end:86400,arc:[0,86400]};
  }
  applyDiversion(q);
  if(typeof Callouts!=='undefined')Callouts.clock(q.seconds,false,q.observedFlight,!!q.clock?.paused);
  q.jumped=!!(seekFrom&&q.observedFlight===seekFrom.observedFlight&&
    finite(q.seconds)&&finite(seekFrom.seconds)&&Math.abs(q.seconds-seekFrom.seconds)>10);
  seekFrom=null;
  if(q.engines)q.dials={...q.engines,flight:q.observedFlight,met:q.seconds};
  if(typeof Engines!=='undefined')Engines.draw(q.dials);
  // Keep scanning the webcast while held. Neither noisy gauges nor
  // duplicate frames should move the track or create telemetry samples.
  if(q.clock?.paused&&last?.clock?.paused&&!signalLost&&q.seconds===last.seconds&&last.mission===q.mission){
   if(stream&&typeof Community!=='undefined')Community.observe?.(q);
   lastFrame=performance.now();return;
  }
  if(!q.fields.some(Boolean)&&last&&finite(q.seconds)&&!finite(manualAxis)){
   q.right=last.right;q.dual=last.dual;
  }
  signalLost=false;lastFrame=performance.now();
  stageFrame(q);castPair(q);
  const key=selected(q);
  const height=latestShip?.alt??(finite(q.alt)?q.alt*1000:null);
  const burnEnd=q.adaptive?published?.deorbit:q.orbitOnly?null:q.mission===15||q.flight===15?77767:q.mission===16||/^ship43$/i.test(latestShip?.id)?77737:null;
  q.postBurn=key==='S'&&finite(q.seconds)&&finite(burnEnd)&&q.seconds>=burnEnd;
  const entry=key==='S'&&finite(q.seconds)&&q.seconds>1000&&
   (q.postBurn||finite(height)&&height<100000);
  // The catch graphic occupies the speed slot. Zero is a real
  // reading. Only bridge a brief dropout on this same approach.
  if(entry){
   const recent=last?.stage==='S'&&q.seconds>=last.seconds&&q.seconds-last.armTime<=1;
   if(q.arms){
    const delta=q.arms.angle-last?.armAngle;
    q.armAngle=recent&&Math.abs(delta)<=2&&q.arms.angle>0?
      last.armAngle+.45*delta:q.arms.angle;
    q.armTime=q.seconds;
   }else if(recent&&finite(last.armAngle)&&!q.fields[0]){
    q.armAngle=last.armAngle;q.armTime=last.armTime;
   }
  }
  // Keep a confirmed event across the HUD fade. A new source, a
  // rewind or a fresh opening must not inherit a previous capture.
  q.boosterCaught=!!(q.boosterArms?.circle||last?.boosterCaught&&q.dual&&
    q.mission===last.mission&&q.seconds>=last.seconds&&q.seconds<=600&&
    (!q.boosterArms||q.boosterArms.angle<=5));
  q.caught=key==='S'&&!!(q.arms?.circle||last?.caught&&last.stage==='S'&&
    last.mission===q.mission&&q.seconds>=last.seconds&&
    (q.arms?q.arms.angle<=5:!finite(q.alt)||q.alt<.5));
  const prior=entry&&!q.independent?Attitude.entryPitch(height,q.postBurn?q.seconds-burnEnd:600):null;
  const boosterIcon=key==='B'&&q.boosterIcon?.known;
  const icon=boosterIcon&&!finite(manualAxis)?q.boosterIcon.angle:key===(q.right?'A':'S')&&!finite(manualAxis)?HUD.orientation(a,q):null;
  const observed=manualAxis??icon;
  q.result=motion.update(q,key,observed,finite(manualAxis)?'Marked axis':boosterIcon?'Super Heavy · webcast axis':'Webcast icon');
  if(key!=='B')drawAxis(b,q,icon);
  const accepted=q.result.pose?.measured&&!q.result.held;
  if(entry&&!accepted&&!finite(manualAxis)&&finite(prior)&&
     (!q.result.pose||q.seconds-q.result.pose.t>2)){
   const fall=q.independent||q.diversion?null:Attitude.landing(height,q.mission===15?q.seconds:q.mission===16?Plan16.mapTime(q.seconds,true):null);
   q.result.pose={angle:fall?.space.angle??90-prior,space:fall?.space,source:!q.diversion&&height<2000?'Landing · estimated pose':'Entry · estimated pose',t:q.seconds,assumed:true};
   q.result.held=false;
  }
  // Preserve the direct screen measurement before optional GPS alignment.
  if(finite(icon)&&!finite(manualAxis)&&key==='S')q.webcastAxis=icon;
  q.axis=accepted?q.result.pose.angle:null;q.stage=key;
  if(latestShip?.proxy&&resolvedSource()==='auto'&&!$('returnFallback').checked&&Fusion.returnWindow(q))latestShip=null;
  q.archive=q.mission===15&&latestShip?{...latestShip}:null;
  q.fused={A:Fusion.select(q,'A',q.anchor),S:Fusion.select(q,'S',latestShip),B:Fusion.select(q,'B',latestBooster)};
  if(typeof Orbital!=='undefined'&&stream&&['auto','plan'].includes(resolvedSource()))noteWebcast(q);
  bridgeFrame(q);
  const choice=resolvedSource();
  if(!q.adaptive&&(choice==='off'||choice==='auto'&&!autoPlanHadGPS&&$('launchFallback').checked!==false)&&
    (!latestShip||latestShip.proxy||latestShip.fromPad)&&!q.caught){
   const guided=q.phase?.id==='launch'&&q.observedFlight===16&&!q.diversion&&
     $('launchFallback').checked&&referenceReady();
   const launch=Fusion.climb(q,world.memory,launchPad,!latestShip?.proxy,
     guided?t=>Plan16.launchReference(recording,t):null);
   if(launch){
    latestShip=launch;
    const f=q.fused[q.right?'A':'S'];
    f.fit=launch.fit;
    if(q.right){q.anchor=launch;q.result.boosterFit=launch.fit}
   }
  }
  if(!q.orbitOnly&&!q.adaptive&&separation==null&&key==='A'&&(choice!=='auto'||$('launchFallback').checked!==false||latestShip&&!latestShip.proxy)){
   const media=src===img?null:finite(input.timestamp)?input.timestamp/1e6:video.currentTime;
   const source=latestShip?.fromPad?'webcast':castPlan()?'plan':choice;
   const a=ascent.update(q,latestShip,media,source,launchPad,shipReference);
   if(a){
    const f=q.fused.A;
    f.h=a.alt/1000;f.dp=3;f.hs='Velocity estimate';f.integrated=true;f.fit=a.fit;
    q.result.boosterFit=a.fit;
    q.ascentTime=a.time;
    if(latestShip&&finite(a.lat)&&finite(a.lon)){
     latestShip={...latestShip,lat:a.lat,lon:a.lon,alt:a.alt,fit:a.fit,
      velocity:a.fit,speed:a.fit.speed,ascentTime:a.time};
     q.anchor=latestShip;
    }
   }
  }else ascent.reset();
  const opticalFit=q.opticalFit=key==='S'?q.result.fit:null;
  q.result.fit=q.fused[key].fit;
  locateShip(a,b,q,opticalFit);
  // Keep the display model completely outside GPS history, the optical
  // filter, shared samples and the stage-separation measurement pipeline.
  const relayFix=latestShip;
  if(published&&choice==='auto'&&!q.diversion&&!q.clock?.paused&&finite(q.seconds)&&q.seconds>0&&
     (q.seconds<=650||q.phase?.id==='entry'||q.seconds>=published.entry||q.seconds>900&&finite(q.alt)&&q.alt<=65)&&referenceReady()){
    const f=q.fused[q.right?'A':'S'],b=q.fused.B;
    q.scenario={
     S:MissionPlan.estimate(q.observedFlight,q.seconds,'S',latestShip,f.h,f.s,q.phase?.id,q.diversion,'cast',separation),
     B:separation==null?null:MissionPlan.estimate(q.observedFlight,q.seconds,'B',latestBooster,b.h,b.s,q.phase?.id,q.diversion,'cast',separation)};
  }
  fillReturn(q,choice,manualAxis);
  if(latestShip&&(!latestShip.estimated||latestShip.proxy)){
   latestShip=Fusion.position(latestShip,q.fused[q.anchor?'A':'S']);
   if(q.anchor)q.anchor=latestShip;
  }
  if(latestBooster&&latestBooster.baseTime==null)latestBooster=Fusion.position(latestBooster,q.fused.B);
  if(key==='B'&&latestBooster)q.returning=latestBooster;
  else if(q.seconds>1000&&latestShip?.alt<100000)q.returning=latestShip;
  if(key==='A'&&q.result.fit&&q.seconds>10&&q.seconds<150&&!accepted&&
   (!q.result.pose||q.result.pose.source==='Path estimate'||q.result.held&&q.seconds-q.result.pose.t>3)){
   q.result.pose={angle:90-q.result.fit.path,source:'Path estimate',t:q.seconds};q.result.held=false;
  }
  if(key==='B'&&!finite(manualAxis)&&!accepted){
   q.result.pose=null;q.result.held=false;
  }else if(key==='S'&&q.seconds<500&&!accepted&&q.result.fit&&(!q.result.pose||q.result.held&&q.seconds-q.result.pose.t>3)&&q.result.fit.path>=0){
   q.result.pose={angle:90-q.result.fit.path,source:'Path estimate',t:q.seconds};q.result.held=false;
  }
  if(!last||q.globe&&!last.globe&&!webcastTracks.S.length)restoreReadings(q);
  if(finite(q.seconds))lastTime=q.seconds;
  q.received=last&&last.seconds===q.seconds?last.received:Date.now()/1000;
  const prev=log.at(-1)?.observedFlight===q.observedFlight?log.at(-1):null,dt=q.seconds-prev?.seconds;
  if(dt>=1&&dt<=8&&finite(q.seconds)&&finite(prev?.seconds)&&finite(prev?.speed)&&finite(q.speed)&&q.dual===prev.dual&&prev.stage===key&&Math.abs((q.speed-prev.speed)/dt)<430)q.acc=(q.speed-prev.speed)/(3.6*dt);
  else if(prev&&dt===0&&q.speed===prev.speed)q.acc=prev.acc;
  if(!q.clock?.paused&&(!prev||['seconds','speed','alt','axis','armAngle','caught','rs','rh','stage','dual'].some(k=>q[k]!==prev[k]))){
   log.push({...q,scenario:undefined,fields:undefined,clock:undefined,at:localStamp(Date.now())});if(log.length>60000)log.shift();
  }
  $('saveCSV').disabled=!log.length;
  $('signal').textContent=q.fields.some(Boolean)?'OPTICAL READING':manualAxis!=null?'MARKED AXIS':'CLOCK ONLY';
  const pose=q.result.pose;
  const missing=(q.dual?['B','S']:[key]).some(k=>!finite(q.fused[k].h)||!finite(q.fused[k].s));
  if(missing&&q.fields.some(Boolean))$('signal').textContent='PARTIAL GAUGES';
  label.textContent=(missing?'N/A means hidden or unreadable. ':'')+(q.dual?'Super Heavy on the left. Starship on the right. ':'')+
   (q.result.held?'Holding the last pose. ':pose?.source==='Vertical assumption'?'Early flight assumed vertical. ':pose?.source==='Path estimate'?'Using the flight path as a rough nose direction. ':pose?'Nose angle is relative to the screen horizon. ':'No reliable nose direction yet. ')+
   (q.result.fit?.reference?q.result.fit.reference+'.':q.result.fit?'Flight path is a trailing estimate, separate from nose direction.':'Only visible numbers are logged.');
  if(!optical?.points.length&&finite(q.seconds)&&q.seconds>25&&!castPlan()&&!q.adaptive&&q.flight!==16&&resolvedSource()==='auto')label.textContent+=' For a replay, choose Sync with past flights.';
  const pose3=pose;
  if(pose3?.source==='Super Heavy · webcast axis'){
   // Reproject the observed axis into the launch track plane. The
   // booster can point against its velocity during boostback.
   const bearing=latestBooster?.velocity?.bearing;
   const plane=finite(bearing)&&Math.abs(Math.sin((bearing-26)*Math.PI/180))>.2?bearing:q.adaptive?published?.heading:110;
   if(finite(plane))pose3.space={...Attitude.iconPose(pose3.angle,null,plane),boosterAxis:true};
   label.textContent='Super Heavy axis from the webcast. Depth and roll are estimated.';
  }else if(pose3?.space?.landing&&!pose3.assumed){
   pose3.space.time=pose3.t;pose3.space.video=src!==img;
   label.textContent='Tracking the ship axis. Pitch and depth are estimated from the approach.';
  }else if(pose3?.measured&&!q.result.held&&pose3.source!=='Marked axis'){
   const ref=key==='B'?latestBooster:latestShip;
   const course=ref?.velocity||ref?.fit;
   const heading=course?.horizontal>=3?course.bearing:null;
   const orbital=key==='S'&&!q.projectedAxis&&(q.adaptive?q.phase?.id==='orbit':
    q.seconds>=(q.mission===15?489:488)&&(q.fused.S.h>=100||!finite(q.fused.S.h)&&q.seconds<77727));
   const history=last?.stage===key&&q.seconds>=last.seconds&&q.seconds-last.seconds<=2?last.result.pose?.space:null;
   pose3.space=q.projectedAxis?Attitude.entryPose(pose3.angle,pose3.scale,heading,prior,history,q.hull):
    orbital?Attitude.compassPose(pose3.angle):Attitude.iconPose(pose3.angle,pose3.scale,heading);
   if(pose3.space?.levelFit)label.textContent='The ship fits the compass plane. Estimated pitch is 0°. '+(pose3.resolvedEnds?'':'The nose and engine ends are uncertain.');
   else if(q.projectedAxis)label.textContent=(pose3.resolvedEnds?'Nose and engine ends estimated from the whole ship. ':'Only the body axis is clear. Nose direction inferred. ')+
    'Depth is estimated. Track heading is the estimated direction of travel.';

   if(orbital)label.textContent='The model estimates nose bearing from the compass. Pitch is unknown, so the model assumes a level nose. The track shows the estimated direction of travel.';
  }
  // The icon angle is still in screen coordinates until the projection
  // above completes. Send the same pose used by sync(), never the raw
  // screen angle as pitch or a fallback return position as a globe fix.
  if(stream&&typeof Community!=='undefined'){
   Community.observe?.(q);
   Community.contribute(q,relayFix);
  }
  if(pose3?.assumed)label.textContent='Webcast attitude unavailable. Showing an illustrative return pose.';
  if(q.boosterCaught){
   $('signal').textContent='SUPER HEAVY CAUGHT';
   label.textContent='White circle detected on the Super Heavy tower indicator.';
  }else if(q.caught){
   $('signal').textContent='CAUGHT';
   label.textContent='Caught · white circle detected on the webcast tower indicator.';
  }
  else if(q.arms)label.textContent+=' Arm opening is measured on the webcast graphic.';
  if(key==='S'&&!q.diversion&&(q.mission||q.returnModel)&&src!==img&&!q.dual&&!q.globe){
   const media=finite(input.timestamp)?input.timestamp/1e6:video.currentTime;
   const sample=q.returnModel?t=>Fusion.returnSample(recording,q.returnModel,t):shipReference;
   q.mapFrame=Fusion.entryFrame(q.seconds,media,last?.mapFrame,q.archive||sample(q.seconds),q.fused.S,sample);
  }
  if(q.returnModel){
   if(!q.caught)$('signal').textContent='RETURN ESTIMATE';
   label.textContent+=' Position assumes a return to Starbase along Flight 15’s route. You can disable it in Webcast.';
   $('flightMatch').hidden=false;$('flightMatch').textContent=q.returnModel.inset?'Inset + Flight 15 approach · estimated':'Flight 15 return estimate · no current fix';
  }else if(q.globe){
   $('signal').textContent=q.globe.age?'PROJECTED':'GLOBE ESTIMATE';
   label.textContent=(q.globe.large?largeGlobeName(q)+' ':'Webcast globe ')+globeCoordinates(q.globe)+'. '+
    (q.globe.age?'Projected from a globe reading '+q.globe.age+' s ago.':
     latestShip?.modelCourse?'Estimated course from '+(latestShip.modelSource||'S42')+'.':latestShip?.velocity?'Course estimated from successive globe readings.':'Collecting globe readings and gauges for a course.');
   $('flightMatch').hidden=false;
   $('flightMatch').textContent=(q.globe.large?largeGlobeName(q):'Webcast globe')+' · no GPS · '+fmt(q.globe.samples)+(q.globe.samples===1?' reading':' readings')+' · '+(q.orbitOnly||!q.observedFlight?'This capture only':world.memory.status);
   if(q.globe.revisited)label.textContent+=' Using saved readings.';
   if(q.globe.phaseFit)label.textContent=(q.globe.filtered?'Orbital filter':q.phase.label+' model')+' · '+globeCoordinates(q.globe)+
    (q.globe.age?' · Projected from saved globe readings.':' · Fitted to globe readings and gauges.');
   if(q.skipped)label.textContent=q.skipped+' rejected. Using the recent orbital estimate.';
   if(q.awaitingPlane)label.textContent='Collecting globe readings for the orbital plane. Forecast pending.';
  }else{
   if(last?.globe||last?.returnModel||last?.seconds<=0||choice==='off')indicate();
   if(q.orbitOnly){
    indicate();
    label.textContent=q.phase?.arc?'Orbit only · waiting for a readable globe.':'Orbit only · waiting for orbital speed and altitude.';
   }else if(q.adaptive){
    indicate();
    if(!latestShip)label.textContent=q.scenario?.S?.label|| (q.webcastOnly?'Only Webcast · waiting for a readable globe.':q.site?q.site.name+' · waiting for a position.':'Automatic · waiting for GPS or a readable globe. No launch or return site assumed.');
   }else if(finite(q.seconds)&&q.seconds<0){
    $('flightMatch').hidden=false;$('flightMatch').textContent='Starbase · assumed pad position';
   }else if(latestShip?.fromPad){
    label.textContent+=latestShip.assisted?' Flight 15 launch profile adjusted with webcast gauges.':' Ascent estimated from gauges on an assumed course.';
    $('flightMatch').hidden=false;$('flightMatch').textContent='Webcast ascent · no GPS';
   }else if(q.mission===16&&latestShip?.proxy)label.textContent+=' Ship position uses the '+(latestShip.orbitalSource||'S42 reference')+'.';
  }
  if(q.largeView&&(q.positionSource||!q.globe?.raw)){
   label.textContent=largeGlobeName(q)+' detected. '+(q.positionSource?'Position from '+q.positionSource+'. ':'No reliable coastline match. ')+label.textContent;
  }
  if(q.diversion&&!latestShip){
   $('signal').textContent='RETURN ESTIMATE PAUSED';
   $('flightMatch').hidden=true;
  }
  if(q.clock?.paused){
   $('signal').textContent='COUNTDOWN HOLD';
   label.textContent='Pause symbol detected. Waiting for the webcast clock to resume.';
   ascent.reset();
  }else{
   if(!q.fields.some(Boolean)&&!q.globe&&!q.caught&&!q.boosterCaught){
    $('signal').textContent=finite(q.seconds)?'CLOCK ONLY':'WAITING FOR TELEMETRY';
    label.textContent='Video received. Waiting for readable webcast gauges.';
   }
   recordFrame(q);
  }
  last=q;acceptOptical(q);values(q);sync()
 }catch(e){console.warn('Webcast frame',e);hold('Frame unavailable.')}
}
function observe(){
 const id=epoch,source=stream?.getVideoTracks()[0];
 let latest=-Infinity,seen=performance.now();
 if(source&&typeof MediaStreamTrackProcessor==='function'){
  try{
   const frames=new MediaStreamTrackProcessor({track:source,maxBufferSize:1}).readable.getReader();reader=frames;
   (async()=>{
    try{while(epoch===id){
      const {done,value}=await frames.read();if(done)break;
      try{
       if(epoch===id){seen=performance.now();if(seen-latest>=220){latest=seen;analyze(value)}}
      }finally{value.close()}
    }}catch{}finally{if(reader===frames)reader=null;frames.releaseLock()}
   })()
  }catch{}
 }
 loop=setInterval(()=>{
  if(epoch!==id)return;
  if(source&&(source.muted||source.readyState==='ended')){hold('Video signal interrupted.');return}
  if(reader){if(performance.now()-seen>=1500)hold('No new frames. The player may be paused.');return}
  if(!video.paused&&video.readyState>=2)analyze();
  else if(source)hold('No new frames. The player may be paused.')
 },250);
}
const canCapture=typeof navigator!=='undefined'&&typeof navigator.mediaDevices?.getDisplayMedia==='function';
if(!canCapture&&typeof Callouts!=='undefined')$('audioControls').hidden=true;
if(!canCapture&&typeof document.querySelector==='function'){
 const help=document.querySelector('#castBlank p');
 if(help)help.textContent='Open a saved webcast video or screenshot to read the gauges. This browser does not support sharing a tab.';
 $('connect').hidden=true;
 $('openFile').classList.add('primary');
}
function controls(active){
 $('castBlank').hidden=active;$('stop').hidden=$('axisBtn').hidden=$('calibrate').hidden=$('resetCrop').hidden=!active;
 $('connect').hidden=active||!canCapture;
}
function close(){
 if(typeof Community!=='undefined')Community.connected(false);
 if(typeof Callouts!=='undefined')Callouts.stop();
 resetIdentity();
 lastTime=null;
 ++epoch;if(reader){reader.cancel().catch(()=>{});reader=null}
 src=null;last=null;linkMode(false);clearOptical();motion.clear();ascent.reset();dimensions='';signalLost=false;lastFrame=0;fitScale=1;search=0;
 clearInterval(loop);loop=null;src=null;last=null;manual=track=crop=null;marking='';marks=[];box.classList.remove('mark');
 if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;
 video.pause();video.srcObject=null;video.removeAttribute('src');video.load();img.removeAttribute('src');
 if(blob)URL.revokeObjectURL(blob);blob=null;
 $('scrub').hidden=img.hidden=video.hidden=true;controls(false);g.clearRect(0,0,box.width,box.height);
 label.textContent='Capture stopped. You can still export the previous session.';$('signal').textContent='NO FRAME';$('sourceLabel').textContent='Local analysis';values(null);sync();if(tab==='webcast')render()
}
function run(el,name){
 videoWorld=null;
 selectWorld($('gpsSource').value);
 lock=true;$('useAxis').setAttribute('aria-pressed','true');$('useAxis').textContent='Synced to icon';
 for(const a of Object.values(series))a.length=0;
 // A new tab or file is independent of the last replay selection.
 if(playback())playing=false;
 indicate();
 src=el;log=[];linkMode(true);$('saveCSV').disabled=true;el.hidden=false;controls(true);
 dimensions='';sourceName=name;$('sourceLabel').textContent=name;
 analyze();if(el===video)observe()
}
$('connect').onclick=async()=>{
 close();
 if(!navigator.mediaDevices?.getDisplayMedia){label.textContent='Tab capture is unavailable here. Use a desktop browser or open a local frame or video.';return}
 const id=epoch;
 try{
 const wanted=typeof Callouts!=='undefined'&&$('webcastAudio').checked;
 const s=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:15},displaySurface:'browser',width:{ideal:3840},height:{ideal:2160}},audio:wanted?{suppressLocalAudioPlayback:false}:false,systemAudio:'exclude',windowAudio:'exclude',selfBrowserSurface:'exclude',surfaceSwitching:wanted?'exclude':'include'});
 if(id!==epoch){s.getTracks().forEach(t=>t.stop());return}
 stream=s;
 if(typeof Community!=='undefined')Community.connected(s.getVideoTracks()[0]?.getSettings?.().displaySurface==='browser');
 if(typeof Callouts!=='undefined')Callouts.start(s,wanted,shipDivert);
 stream.getVideoTracks()[0].onended=()=>{if(id===epoch){
  if(typeof Callouts!=='undefined')Callouts.stop('Sharing ended. Callouts off.');
  if(typeof Community!=='undefined')Community.connected(false);
  clearInterval(loop);hold('Tab sharing ended.',false,'Disconnected');$('connect').hidden=false
 }};
 video.srcObject=wanted?new MediaStream(s.getVideoTracks()):s;await video.play();if(id===epoch)run(video,'Tab capture')
 }catch(e){if(id!==epoch)return;close();label.textContent='Tab capture did not start. Choose the player tab when prompted or open a local file.'}
};
$('stop').onclick=close;$('openFile').onclick=()=>$('mediaFile').click();
$('mediaFile').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;close();const id=epoch;e.target.value='';blob=URL.createObjectURL(f);
 try{
 if(f.type.startsWith('image/')){img.src=blob;await img.decode();if(epoch===id)run(img,'Still frame')}
 else{video.src=blob;await video.play();if(epoch!==id)return;run(video,'Local video');$('scrub').hidden=false;$('videoSeek').max=video.duration;$('videoPlay').textContent='Pause'}
 }catch{if(epoch===id){close();label.textContent='This file could not be decoded. Try a browser-compatible video or image.'}}
};
video.onseeked=()=>{if(!stream&&src===video){
 seekFrom=last;clearOptical();motion.clear();ascent.reset();world.reset();
 for(const a of Object.values(series))a.length=0;
 last=null;lastTime=null;signalLost=false;analyze();
}};
video.ontimeupdate=()=>{if(!stream&&src===video)$('videoSeek').value=video.currentTime};
$('videoSeek').oninput=e=>video.currentTime=+e.target.value;
$('videoPlay').onclick=()=>{if(video.paused){video.play();$('videoPlay').textContent='Pause'}else{video.pause();$('videoPlay').textContent='Play'}};
video.onended=()=>{$('videoPlay').textContent='Play';analyze()};
function mark(kind){marks=[];marking=kind;box.classList.add('mark');label.textContent=kind==='frame'?'Click the top-left and bottom-right corners of the complete 16:9 broadcast.':'Click the nose and then the tail on the preview.'}
$('calibrate').onclick=()=>mark('frame');$('axisBtn').onclick=()=>mark('axis');
box.onclick=e=>{
 if(!marking)return;const b=bounds();let x=e.offsetX,y=e.offsetY;
 if(marking==='frame')marks.push([V((x-b.x)/b.z,0,b.w),V((y-b.y)/b.z,0,b.h)]);
 else marks.push({x:V((x-b.X)/b.k,0,1919),y:V((y-b.Y)/b.j,0,1079)});
 if(marks.length===1){g.fillStyle='#ffb475';g.beginPath();g.arc(x,y,5,0,Math.PI*2);g.fill();return}
 if(marking==='frame'){let [[l,t],[r,z]]=marks;if(r-l>120&&z-t>70)crop=[l,t,r-l,z-t];manual=null}else manual=marks.slice();
 marking='';track=null;box.classList.remove('mark');analyze()
};
$('resetCrop').onclick=()=>{manual=track=crop=null;fitScale=1;motion.clear();ascent.reset();world.reset();last=null;signalLost=false;marking='';box.classList.remove('mark');analyze()};
$('feedStage').onchange=()=>{Model.choose(selected(last));if(src)analyze();sync()};
$('useAxis').onclick=()=>{lock=!lock;$('useAxis').setAttribute('aria-pressed',String(lock));$('useAxis').textContent=lock?'Synced to icon':'Sync orientation';values(last);sync()};
$('saveCSV').onclick=()=>saveFile('device_local_time,stage,met_s,speed_kmh,altitude_km,axis_deg,rate_mps2,second_speed_kmh,second_altitude_km,pose_stage,pose_source,nose_cw_from_up_deg,flight_path_deg,vertical_mps,horizontal_mps,path_source,webcast_arm_deg_each,webcast_catch_circle\n'+log.map(q=>[q.at,q.dual?'B+S':q.stage,q.seconds,q.speed,q.alt,q.axis,q.acc,q.rs,q.rh,q.stage,q.result.held?'held':q.result.pose?.source,q.result.held?null:q.result.pose?.angle,q.result.fit?.path,q.result.fit?.vz,q.result.fit?.horizontal,q.result.fit?.reference||(q.result.fit?'Optical':''),q.arms?.angle,q.arms?.circle].join(',')).join('\n'),'webcast-readings.csv','text/csv');
window.addEventListener('pagehide',close);new ResizeObserver(()=>{if(src&&tab==='webcast')analyze()}).observe($('player'));values(null);return {sync,mirror,observations:()=>series.observed,engines:()=>!signalLost&&last?.dials,syncedRecord,syncedPoint,skyPosition,clockText,clockName,site:()=>last?.site,scenario:()=>!signalLost&&!last?.diversion&&last?.scenario,strict:independentSource,source:resolvedSource,
 boosterFields:()=>last?.fused?.B,motionAt:t=>{const v=last?.result?.fit;return last?.seconds===t&&last?.stage!=='B'&&finite(v?.bearing)?v:null},linked:()=>!!src,time:()=>lastTime,flight:()=>last?.observedFlight,adaptive:()=>!!last?.adaptive,
 globeOrbit:()=>last?.webcastOnly?null:last?.adaptive&&latestShip&&typeof MissionPlan!=='undefined'?MissionPlan.progress(latestShip,last.seconds,last.learning?.period):last?.observedFlight===16&&last.globe&&!last.diversion&&latestShip?.met===last.seconds&&
   latestShip.globe?Orbit.webcastProgress(latestShip,last.seconds,last.learning?.period):null,mapFrame:()=>last?.mapFrame,
 caught:(t,booster=false)=>last?.seconds===t&&!!(booster?last?.boosterCaught:last?.caught),
 diverted:()=>!!last?.diversion,
 boosterArms:t=>!signalLost&&last?.seconds===t?last.boosterArms:null,
 towerArms:t=>!signalLost&&last?.stage==='S'&&last.seconds===t&&finite(last.armAngle)?{angle:last.armAngle,held:!last.arms}:null,
 shipIcon:()=>last?.stage==='S'&&last.result.pose?.measured&&!last.result.held&&!signalLost,capturing:()=>!!src,recheck:()=>{if(src)analyze()},stackPose:()=>lock?motion.previous('A'):null}
})();
