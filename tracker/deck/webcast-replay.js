// Console adapter for recorded webcasts. Only the active source owns the
// playback clock. The GPS array and the live community buffer stay untouched.
const WebcastReplay=(()=>{
 let record=null,point=null,pending=null,overview=[];
 const notice=$('replayNotice'),retry=$('retryReplay'),cancelButton=$('cancelReplay');
 function setUrl(id){
  try{
   const u=new URL(location.href);
   if(id)u.searchParams.set('replay',id);
   else u.searchParams.delete('replay');
   if(location.href!==u.href)history.replaceState(history.state,'',u);
  }catch{}
 }
 function mark(){
  const selected=record?.flight;
  $('replayToggle').classList.toggle('selected',!!selected);
  for(const link of $('recordingList').children){
   const active=Number(link.dataset.flight)===selected;
   link.classList.toggle('selected',active);
   if(active)link.setAttribute('aria-current','true');else link.removeAttribute('aria-current');
  }
 }
 function cancel(){
  pending?.abort();pending=null;
  notice.hidden=true;
  $('replayToggle').removeAttribute('aria-busy');
 }
 // Flight 15 keeps GPS as the trajectory. Request the webcast independently
 // so a sparse recording cannot shorten playback or block the GPS track.
 let extras=null,controller15=null;
 function detach15(){
  controller15?.abort();controller15=null;extras?.dispose();extras=null;
 }
 async function attach15(){
  detach15();
  const controller=controller15=new AbortController();
  const refresh=()=>{if(controller===controller15&&mode==='replay'&&!Cast.linked())render()};
  try{
   const data=await WebcastRecording.open(15,{signal:controller.signal,onChange:refresh});
   if(controller!==controller15){data.dispose();return}
   extras=data;refresh();
  }catch{/* The built-in GPS replay remains available offline. */}
 }
 // Independently read 1080p webcast frames. No holds across missing
 // seconds. Later contributions at the same MET take priority.
 const frames15=new Map([
  [73,{boosterLit:8589934591,boosterKnown:8589934591,boosterRing:57}],
  [159,{boosterLit:8589926399,boosterKnown:8589934591,boosterRing:8,shipKnown:63,shipLit:63,shipRing:97}],
  [432,{shipKnown:63,shipLit:63,shipRing:18}]
 ]);
 function apply15(t,cam,booster){
  const p=extras?.at(Math.floor(t),playing?rate:0);
  const detail=p&&!p.coarse&&!p.interpolated?p:null;
  const frame=frames15.get(Math.floor(t));
  Engines.draw(frame?{...frame,...detail,flight:15,met:Math.floor(t)}:detail);
  if(!detail||booster)return;
  const info={};
  if(finite(p.arms)){
   info['Catch arms']=fmt(p.arms,1)+'° each · webcast';
   if(cam){cam.armAngle=p.arms;cam.armSource='Webcast'}
  }
  if(p.caught){
   info['Tower status']='Caught · webcast';
   if(cam)cam.caught=true;
  }
  if(finite(p.axis)){
   const space=Community.sharedPose(p);
   if(tab==='flight'){
    Model.align(p.axis,'S',space,p.face??null);
    $('poseInfo').classList.remove('illustrative');
    $('poseInfo').textContent=space?'Webcast attitude':'Webcast screen axis';
    if(cam&&space){cam.webcastPose=true;cam.noAttitude=false;cam.pitch=space.pitch}
   }
   info['Webcast axis']=fmt(p.axis,1)+'°';
  }
  if(finite(p.alt))info['Webcast altitude']=fmt(p.alt/1000,1)+' km';
  if(finite(p.speed))info['Webcast speed']=fmt(p.speed*3.6)+' km/h';
  $('technical').innerHTML+=rows(info);
  $('feedNote').textContent='Flight 15 · GPS positions with synchronized webcast readings.';
 }
 function leave(){
  detach15();
  cancel();
  if(record){
   record.dispose();record=point=null;overview=[];
   $('skipRecordingGap').hidden=true;
   mark();
  }
  setUrl(null);
 }
 cancelButton.onclick=()=>{cancel();setUrl(record?.flight)};
 function restore(){
  const id=new URLSearchParams(location.search).get('replay');
  if(id==='menu'){$('replayToggle').click();setUrl(null)}
  else if(/^[1-9]\d{0,2}$/.test(id))open(Number(id));
 }
 async function open(flight){
  if(Cast.linked())return;
  if(flight===15&&typeof replayStart==='function')return replayStart();
  const request=++sourceRequest;
  cancel();
  const controller=new AbortController();
  pending=controller;
  $('replayToggle').setAttribute('aria-busy','true');
  notice.hidden=false;retry.hidden=true;notice.dataset.error='false';
  cancelButton.textContent='Cancel';
  $('replayMessage').textContent='Loading Flight '+flight+' webcast…';
  let next;
  try{
   next=await WebcastRecording.open(flight,{signal:controller.signal,
    auto:{launch:$('launchFallback').checked!==false,arrival:$('returnFallback').checked!==false},onChange(){
    if(next&&record===next&&mode==='webcastReplay'&&!Cast.linked()){
     render();
     if(!$('watch').hidden)Observer.update();
    }
   }});
  }catch(error){
   if(pending!==controller||request!==sourceRequest)return;
   pending=null;$('replayToggle').removeAttribute('aria-busy');
   notice.dataset.error='true';cancelButton.textContent='Dismiss';
   $('replayMessage').textContent='Could not open the Flight '+flight+' recording.';
   retry.hidden=false;retry.onclick=()=>open(flight);
   return;
  }
  if(request!==sourceRequest||pending!==controller||Cast.linked()){next.dispose();return}
  pending=null;
  if(!$('watch').hidden)Observer.close();
  cancel();detach15();record?.dispose();
  record=next;point=null;
  overview=finite(record.epoch)?record.rows:record.rows.map(p=>({...p,gps:p.met}));
  seconds=record.firstPosition??record.first;
  // Preserve usable gauges at the start of a long position outage.
  if(seconds-record.first>90)seconds=record.first;
  rate=parseFloat($('rate').value)||10;playing=record.last>seconds;
  lastTick=performance.now();StagePair.focus='S';
  mark();setUrl(flight);
  // Only the recorded Flight 15 divert uses this GPS reference. The
  // webcast clock remains independent if the reference is unavailable.
  if(flight===15&&next.first<=410&&next.last>=144&&!recording.length){
   loadRecording().then(()=>{
    if(record===next&&mode==='webcastReplay'&&!Cast.linked())render();
   }).catch(()=>{});
  }
  setMode('webcastReplay');switchTab('flight');Globe.resume();
  MissionTimeline.get(flight).pending?.then(()=>{
   if(record===next&&mode==='webcastReplay'&&!Cast.linked()&&!playing)render();
  });
 }
 function displayHeight(p){
  return finite(p?.integratedAlt)?{...p,rawAltitude:p.alt,alt:p.integratedAlt}:p;
 }
 function trail(p,source=record){
  const span=$('communityTrail').value;
  const period=p?.period>=5100&&p?.period<=5700?p.period:5400;
  const path=source.trail(p?.met??seconds,['1','2','4'].includes(span)?Number(span)*period:Infinity,span==='received');
  return span==='received'?path:path.map(displayHeight);
 }
 function gap(focus){
  if(typeof Engines!=='undefined')Engines.draw(null);
  chosen=null;vehicle='webcast-replay';
  $('stageSwitch').hidden=true;
  $('mapTitle').textContent='EARTH · FLIGHT '+record.flight+' REPLAY';
  $('mapName').textContent=record.loading?'Loading readings':record.detailError?'Detail unavailable':'Recording gap';
  $('location').textContent='No position at '+met(seconds);
  $('dataTitle').textContent='FLIGHT '+record.flight+' · WEBCAST';
  $('metrics').replaceChildren();$('technical').replaceChildren();
  $('vehicle').replaceChildren(new Option('No reading',vehicle));$('vehicle').dataset.list='gap';
  $('poseInfo').textContent='No recorded attitude';
  if(modelChoice!=='replay-gap'){
   Model.choose('S');Model.split(null);Model.reference(null);Model.align(null);
   modelChoice='replay-gap';
  }
  const path=trail(null);
  $('past').disabled=path.length<2;
  coastControl(null);Globe.update(null,path,[],[],focus);
 }
 function render(focus=false){
  const {flight,first,last,epoch}=record;
  const title='Flight '+flight;
  seconds=V(seconds,first,last);
  const seek=$('seek');
  seek.min=first;seek.max=last;
  point=displayHeight(record.at(seconds,playing?rate:0));
  const illustrated=point&&Community.display(point,focus,record);
  if(!point)gap(focus);
  const located=finite(point?.lat);
  const skip=$('skipRecordingGap');
  skip.hidden=true;
  let note='Positions are estimated from the webcast.';
  if(!point)note=record.loading?'Loading recorded samples…':'No readings were recorded at this time.';
  else if(illustrated)note='Gauges only. The map shows an illustration based on this flight’s plan and past flight data.';
  else if(!located)note='Gauges only. No recorded globe position at this time.';
  else if(point.coarse)note='Overview between recorded samples. Pause to load more detail.';
  else if(point.interpolated)note='Interpolating between recorded webcast readings.';
  if(point?.retrospective)note='Webcast trajectory fitted with earlier and later readings from this flight.';
  if(point?.gapEstimate)note='Estimated position across a short recording gap. Based on fixes on both sides.';
  if(record.fitUnavailable)note='Full trajectory unavailable. Showing recorded webcast estimates.';
  if(point?.autoReference)note='Auto · Estimated '+point.autoReference+' position using Ship 42 and Flight 16 webcast readings.';
  if(record.detailError)note='Detailed samples unavailable. Showing available overview data.';
  if(point?.modelOnly)note='Recording gap · Position and motion estimated from Ship 42’s ascent.';
  if(point&&!$('stageSwitch').hidden&&StagePair.focus==='B')note='Modeled booster position and motion. No booster GPS.';
  if(!located&&!record.loading&&$('stageSwitch').hidden){
   const next=record.nextPosition(seconds);
   if(finite(next)){
    skip.hidden=false;
    skip.textContent='Next position · '+met(next);
    skip.onclick=()=>{seconds=next;playing=false;render(true)};
   }
  }
  $('feedNote').textContent=note;
  $('attribution').textContent='Community webcast · Recorded estimates';
  $('sourceState').textContent=title+' webcast replay · '+met(first)+' to '+met(last);
  $('timelineName').textContent='FLIGHT '+flight+' · ALTITUDE';
  $('timeCode').textContent=met(seconds);
  syncPlayback();
  flag(!point?(record.loading?'Loading':'Gap'):point.modelOnly?'Estimated':playing?'Replay':'Paused',!!point);
  const undated=!finite(epoch);
  chart(overview,seconds,{gps:undated?seconds:epoch+seconds-gpsSec,alt:point?.alt,undated});
  clock();
 }
 function milestones(panel){
  const {first,last,flight,epoch}=record;
  const entries=MissionTimeline.get(flight);
  const rows=[{seconds:first,label:'Recording begins'},...entries.rows];
  if(first!==last)rows.push({seconds:last,label:'Recording ends'});
  rows.sort((a,b)=>a.seconds-b.seconds);
  panel.innerHTML=milestoneList('Flight '+flight+' · webcast replay',rows,finite(epoch)?epoch*1000:null,
    t=>t>=first&&t<=last);
 }
 return {attach15,apply15,displayHeight,hasArms15:t=>finite(extras?.at(Math.floor(t),playing?rate:0)?.arms),open,cancel,leave,mark,restore,render,trail,milestones,
  get record(){return record},get point(){return point}};
})();
