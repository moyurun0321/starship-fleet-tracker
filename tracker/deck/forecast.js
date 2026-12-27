// Historical reference for a matched Flight 16 webcast. Anchor pairs are mission seconds [F15,F16].
// https://www.spacex.com/launches/starship-flight-15/
// https://www.spacex.com/launches/starship-flight-16/
// Mirror https://www.starbaseevents.com/live
const Plan16=(()=>{
 const nominal=Date.parse('2026-12-21T21:00:00Z')/1000;
 const anchors=[[0,0],[58,58],[139,138],[141,140],[489,488],[1570,1556],[1590,1576],
 [77757,77727],[77767,77737],[79846,79801],[80974,80947],[81013,80987],[81090,81070],[81130,81111],[81131,81112],[81147.2,81129]];
 const checks=[[5256,'Early Hawaii'],[25373,'Mid Chile'],[74312,'Final Hawaii']];
 const events=[[0,'Liftoff'],[58,'Max Q'],[138,'Booster engine cutoff'],[140,'Stage separation'],[145,'Boostback begins'],[182,'Boostback ends'],[364,'Booster landing burn'],[389,'Booster catch attempt'],[488,'Ship engine cutoff'],[1556,'Orbital insertion'],[1576,'Insertion shutdown'],[2087,'Deployment begins'],[4510,'Deployment ends'],...checks.map(([t,name])=>[t,name+' return check']),[77727,'Deorbit burn'],[77737,'Deorbit shutdown'],[79801,'Atmospheric entry'],[80947,'Transonic descent'],[80987,'Subsonic descent'],[81111,'Landing burn'],[81112,'Landing flip'],[81129,'Ship catch attempt']];
 function mapTime(t,rev=false){
  const i=rev?1:0,j=1-i;
  if(t<=0)return t;
  for(let k=1;k<anchors.length;k++){
   const a=anchors[k-1],b=anchors[k];
   if(t<=b[i])return a[j]+(t-a[i])*(b[j]-a[j])/(b[i]-a[i]);
  }
  return t+anchors.at(-1)[j]-anchors.at(-1)[i];
 }
 function build(data,epoch){
  const samples=data.filter(p=>p.met>0&&p.met<anchors.at(-1)[0]).map(p=>({...p,nativeMet:p.met,met:mapTime(p.met)}));
  // The archive brackets contact. Close at the planned tower, not a projected free fall.
  const tower={lat:25.996882,lon:-97.158027,alt:105.1};
  return [{...launchPad,met:-60},{...launchPad,met:0},...samples,{...tower,met:81129},{...tower,met:81159}].map(p=>({...p,id:'ship43',name:'Ship 43',gps:epoch+p.met-gpsSec}));
 }
 // Reuse the native Flight 15 path, time-aligned to Flight 16 staging
 // and cutoff. Do not differentiate the retimed clock to obtain speed.
 const launchCache=new WeakMap();
 function launchReference(rows,t){
  if(!rows?.length||!Number.isInteger(t)||t<=0||t>=488)return null;
  if(!launchCache.has(rows))launchCache.set(rows,new Map());
  const cache=launchCache.get(rows);
  if(!cache.has(t))cache.set(t,recordedShip(rows,mapTime(t,true),0));
  return cache.get(t);
 }
 return {events,checks,mapTime,build,nominal,launchReference};
})();
let forecastRows=[],forecastEpoch=Plan16.nominal,forecastBase=Plan16.nominal;
let forecastRevision=-1,forecastOpen=Plan16.nominal,forecastHold=false,forecastClose=Plan16.nominal+4500;
// A linked, time-aligned broadcast may keep the proxy available after the
// launch window closes. This never sets the GPS airborne flag or starts live mode.
let webcastAttempt=null,webcastVote=null;
function resetWebcastAttempt(){
 const changed=!!webcastAttempt;
 webcastAttempt=webcastVote=null;
 if(changed)updatePlan();
}
function noteWebcast(q){
 if(webcastAttempt||forecastHold||q.observedFlight!==16||q.clock?.paused||q.seconds<10||q.seconds>=77727)return;
 const f=q.fused?.[q.right?'A':'S'];
 if(f?.hs!=='Webcast'||f.ss!=='Webcast'||!(f.h>1&&f.s>100))return;
 const seen=Date.now()/1000,zero=seen-q.seconds;
 if(!(zero>=forecastOpen-120&&zero<=forecastClose+120))return;
 if(!webcastVote||Math.abs(zero-webcastVote.zero)>3||q.seconds<webcastVote.t){
  webcastVote={zero,t:q.seconds};return;
 }
 if(q.seconds-webcastVote.t<4)return;
 // Stream latency is unknown. Use the published target as the epoch for
 // comparisons unless Ship 43 supplies a measured zero.
 webcastAttempt=forecastOpen;updatePlan();
}
function orbitalLabel(t){return typeof Orbital!=='undefined'?Orbital.at(t):null}
const playback=()=>mode==='replay'||mode==='webcastReplay';
const timeRows=()=>mode==='webcastReplay'?WebcastReplay.record.rows:recording;
function updatePlan(){
 const m=schedule?.missions?.find(x=>x.slug==='starship-flight-16'||/flight\s*16\b/i.test(x.title));
 // Ignore an old primary time or a held T0 from a previous attempt.
 const prior=forecastOpen;
 const candidate=Math.max((m?.target||0)/1000,(m?.windowOpen||0)/1000);
 if(candidate>=forecastOpen){
  forecastOpen=m?.windowOpen/1000>=forecastOpen&&candidate-m.windowOpen/1000<10800?m.windowOpen/1000:
    candidate-forecastOpen<10800?forecastOpen:candidate;
  forecastBase=candidate;
  forecastHold=!!m.paused||m.holdSeconds!=null;
  forecastClose=m.windowClose/1000>forecastBase?m.windowClose/1000:Math.max(forecastOpen+4500,forecastBase);
 }
 if(prior!==forecastOpen||forecastHold)webcastAttempt=webcastVote=null;
 const end=forecastClose;
 const lift=typeof LiveSky!=='undefined'?LiveSky.liftoff:null;
 const actual=lift>=forecastOpen-3900&&lift<=end+300?lift:null;
 if(typeof Orbital!=='undefined')Orbital.set({open:forecastOpen,close:end,target:forecastBase,hold:forecastHold&&!actual,lift:actual,webcast:webcastAttempt===forecastOpen});
 const revision=typeof Orbital!=='undefined'?Orbital.revision:0;
 const zero=forecastBase;
 if((zero!==forecastEpoch||forecastRevision!==revision||!forecastRows.length)&&recording.length){
  const rows=Plan16.build(recording,zero);
  forecastRows=typeof Orbital!=='undefined'?Orbital.refine(rows):rows;
  forecastRevision=revision;
 }
 forecastEpoch=zero;
}
async function preparePlan(){
 await loadRecording();
 updatePlan();
}
$('eventData').addEventListener('click',e=>{
 const mark=e.target.closest('[data-at]');if(!mark||!playback())return;
 const t=Number(mark.dataset.at);
 $('eventList').close();
 seconds=V(t,timeRows()[0].met,timeRows().at(-1).met);playing=false;StagePair.focus='S';render(true);Globe.resume()
});
// A position-source switch does not change when the footage was shot.
// Use the same launch epochs as the Flight 15 GPS and Flight 16 public
// archives, even when neither archive is loaded by the webcast reader.
function missionUnix(undatedWebcast=Date.now()/1000){
 if(Cast.linked()){
  const t=Cast.time(),choice=Cast.source?.()??$('gpsSource').value;
  if(finite(t)&&choice!=='orbit'){
   const flight=Cast.flight?.(),record=Cast.syncedRecord?.();
   if(finite(record?.epoch)&&record.flight===flight)return record.epoch+t;
   if(flight===15)return (replay?.liftoffUnix??1794610056)+t;
   if(flight===16)return 1797887636+t;
   const published=flight&&typeof MissionTimeline!=='undefined'?MissionTimeline.details?.(flight)?.details?.launchUtc:null;
   if(finite(published)&&published>0&&published<=Date.now()/1000)return published+t;
  }
  if(finite(t)&&!['off','webcast','past','orbit'].includes(choice)){
   if(choice==='f15'&&replay)return replay.liftoffUnix+t;
   if(choice==='plan')return forecastEpoch+t;
   const anchor=feed.find(v=>!v.held&&!v.stale&&finite(v.gps)&&finite(v.met)&&ageFix(v)>=-2&&ageFix(v)<=15&&Math.abs(v.met-t)<3&&
     (choice!=='flight'||!!Cast.flight?.()&&typeof MissionPlan!=='undefined'&&MissionPlan.flightFor(v)===Cast.flight()));
   if(anchor)return when(anchor)/1000+t-anchor.met;
   const m=schedule?.missions?.find(m=>m.target&&m.kind!=='window'&&(!Cast.flight?.()||m.slug==='starship-flight-'+Cast.flight())&&/starship/i.test(m.slug||m.title)&&Math.abs(m.target/1000+t-Date.now()/1000)<900);
   if(m)return m.target/1000+t;
  }
  return undatedWebcast;
 }
 if(mode==='webcastReplay'){
  const epoch=WebcastReplay.record.epoch;
  return finite(epoch)?epoch+seconds:null;
 }
 if(mode==='replay')return replay.liftoffUnix+seconds;
 if(mode==='file')return chosen?.gps?when(chosen)/1000:null;
 return Date.now()/1000;
}
