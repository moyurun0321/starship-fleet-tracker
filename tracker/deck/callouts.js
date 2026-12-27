// Only an explicit ship decision on the current shared tab can suspend a
// return assumption. Speech never supplies coordinates or sets the clock.
const Callouts=(()=>{
 const toggle=$('webcastAudio'),status=$('audioState'),card=$('callout');
 const idle='Optional · On-device English recognition. Ship diversion calls pause the Starbase estimate. No microphone.';
 const hint='Choose the webcast tab and turn on Share tab audio. The first use downloads a speech model.';
 const unavailable='Local recognition unavailable. Video only.';
 let session=null,probe=null;
 const test=$('testAudio');
 function endTest(){
  if(probe){probe.worker.terminate();clearTimeout(probe.deadline);probe=null}
  test.disabled=false;
 }
 // Run an optional silent inference before the show, without asking to share.
 test.onclick=()=>{
  if(!toggle.checked||session||probe)return;
  test.disabled=true;status.textContent='Testing the local speech model with silence. First use downloads the model…';
  const done=ok=>{
   endTest();
   status.textContent=ok?'Model passed. Share the webcast tab with tab audio enabled.':'Local speech test failed. Check model access or continue with video only.';
  };
  try{
   const worker=new Worker('/speech.js',{type:'module',name:'Local model test'});
   probe={worker,deadline:setTimeout(()=>done(false),180000)};
   worker.onerror=()=>{if(probe?.worker===worker)done(false)};
   worker.onmessage=({data})=>{
    if(probe?.worker!==worker)return;
    if(data.ready)worker.postMessage({pcm:new Float32Array(16000)});
    else done(typeof data.text==='string');
   };
   worker.postMessage({init:true});
  }catch{done(false)}
 };
 // A place is context, never a decision. Keep the flight clock and speech
 // sources separate. Only a spoken destination can identify a selected return.
 const checkpoints=n=>(typeof MissionTimeline!=='undefined'?MissionTimeline.details(n)?.checks:null)??(n===16?Plan16.checks:[]);
 const plannedBurn=n=>(typeof MissionTimeline!=='undefined'?MissionTimeline.details(n)?.anchors.find(a=>a.key==='deorbit')?.seconds:null)??(n===16?burnTime:NaN);
 const burnTime=Plan16.events.find(([,name])=>name==='Deorbit burn')[0];
 function namedCheck(words,time,flight){
  const near=Number.isFinite(time)?checkpoints(flight).find(([t])=>Math.abs(t-time)<=600)?.[1]:null;
  const hawaii=/\bhawai(?:i|ian)\b/.test(words);
  const chile=/\b(?:chile|chilean|chili|chilly)\b/.test(words);
  if(hawaii&&chile)return {};
  const location=hawaii?'Hawaii':chile?'Chile':null;
  const explicit=chile&&/\bmid(?:dle)?\b/.test(words)?'Mid Chile':
   hawaii&&/\b(?:final|last|late|second)\b/.test(words)?'Final Hawaii':
   hawaii&&/\b(?:early|first)\b/.test(words)?'Early Hawaii':null;
  return {location,explicit,check:explicit||(location&&near?.endsWith(location)?near:location)||near};
 }
 function parse(text,time=null,flight=null){
  const result=[];
  let context=null;
  const add=(type,title,key=title,diversion=null)=>result.push({type,title,key,diversion});
  for(const sentence of text.match(/[^.!?\n]+[.!?]*/g)||[]){
   const w=sentence.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim()
    .replace(/\bde? orbit\b/g,'deorbit').replace(/\bcheck point\b/g,'checkpoint').replace(/\bsplash down\b/g,'splashdown')
    .replace(/\bhawai i\b/g,'hawaii').replace(/\bmidchi(?:le|li|lly)\b/g,'mid chile');
   if(!w||sentence.includes('?')||/\b(if|unless|would|could|may|might|should|possibly|possible|potential|option|scenario|in case|in the event|simulate\w*|exercise|practice|test call|discuss\w*|replay|previous\w*|earlier|yesterday|last (?:time|flight|attempt)|flight (?:15|fifteen)|no longer|not|never|didnt|wont|hasnt|havent|dont|isnt|arent|avoid\w*|ruled out|no (?:need|scrub|divert|hold|abort|return|ignition|burn|decision)|chance|risk|what happens|ready to|we expect|expecting|waiting for|whether|decide whether|example|in theory)\b/.test(w)){
    context=null;continue;
   }
   const booster=/\b(?:booster|super heavy|first stage)\b/.test(w);
   const ship=!booster&&/\b(?:ship|starship|second stage|upper stage)\b/.test(w);
   const definite=!booster&&!/\b(?:stand by|standing by|standby|prepare|preparing|planned|planning|scheduled|expected|considering|before|until|training|upcoming|possibility|opportunity|anticipating|expect|hypothetical|wouldve|couldve|rumor|standing down|believe|think|seems?|appears?|looks like|maybe|probably|likely|unsure|practice|poll|question|contingency|alternative|recap|ago|false alarm|correction|cancel|declined|off the table)\b/.test(w);
   const catchAbort=/\b(?:catch (?:has been |is )?(?:aborted|called off|no go|a no go)|(?:abort(?:ing|ed)?|no go for) (?:the )?(?:(?:starship|ship|booster|super heavy) )?(?:tower )?catch)\b/.test(w);
   if(catchAbort)add('generic','Catch abort',ship?'ship-catch-abort':'Catch abort',ship&&definite?'Ship catch abort':null);
   if(/\b(?:no go|negative|denied|cancelled|canceled|called off|wave off|waved off|scrubbed the burn)\b/.test(w))continue;
   const {location,explicit,check}=namedCheck(w,time,flight);
   const checkpoint=!!(explicit||location&&/\b(?:return check|decision point|return window|return opportunity|checkpoint|check)\b/.test(w)||
    check&&/\b(?:return check|return decision point)\b/.test(w));
   const name=checkpoint?check:context||check;
   // Some voices split “deorbit” into two words. Outside the short
   // planned window, never treat an ambiguous orbital burn as deorbit.
   const uncertain=Number.isFinite(time)&&Math.abs(time-plannedBurn(flight))<=90&&
    /\b(?:real |the |re )?orbit(?:al)? burn\b/.test(w)&&!/\bdeorbit\b/.test(w);
   const burnWords=uncertain?w.replace(/\b(?:real |re )?orbit(?:al)? burn\b/,'deorbit burn'):w;
   const burn=/\bdeorbit (?:burn|maneuver)(?: has| is| has been| is now)? (?:begun|started|starting|initiated|underway|under way|in progress|ignition|confirmed underway|start|has started)\b|\b(?:ignition|engine start|lit|initiated|initiating|started|starting|begun|performing|executing|beginning|begins)(?: of| for| on)?(?: the| its| our| starships)? deorbit burn\b|\b(?:initiated|started|begun|performing|executing) (?:the |its )?deorbit maneuver\b/.test(burnWords);
   if(burn&&!booster&&!/\b(?:in (?:about |just |t minus )?(?:\d+|a few|one|two|three|four|five|ten|thirty|sixty)|until|scheduled|planned|targeting|expected|will|before|after|upcoming|prepare|preparing|poll|shutdown|complete|completed|ended|nominal duration|go for|go to|ago|later|from now|seconds away|minutes away)\b/.test(w)){
    if(uncertain)add('uncertain','Possible deorbit burn · verify audio','uncertain-burn');
    else add('burn','Deorbit burn started','burn');
   }
   const orbit=/\b(?:go (?:to|for) (?:the )?(?:continue|continuing|continued|stay|staying|remain|remaining|another orbit|next orbit|another lap)|(?:will|we will|well|cleared to|have decided to|have elected to|going to) (?:continue|stay|remain)|(?:we are|were|starship is|the ship is) (?:continuing|staying|remaining))\b/.test(w);
   const proceed=orbit&&(/\b(?:orbit|orbital|coast|another lap)\b/.test(w)||name&&/\b(?:continue|mission|flight|past)\b/.test(w))||
    checkpoint&&/\b(?:go to proceed|go to stay|cleared to proceed|go to pass|go to skip|go past|go to move on)\b/.test(w);
   if(proceed&&!booster&&!/\b(?:continue (?:to|with) (?:the )?(?:deorbit|return|splashdown)|orbit insertion)\b/.test(w)){
    add('continue',(name?name+' · ':'')+'GO to continue in orbit','continue:'+(name||'orbit'));
    context=null;continue;
   }
   const divert=/\b(?:diverting|diverted|divert (?:(?:is |was |has been )?(?:confirmed|commanded|initiated|called|underway)|to|offshore|off shore)|(?:commanded|instructed|ordered|cleared) (?:the )?(?:(?:ship|starship) )?to divert|(?:called|calling|declared) (?:a |the )?(?:ship|starship) divert|(?:initiated|executing|confirmed|commanded|going for|go for) (?:the |an? )?(?:off ?shore |water )?divert|(?:will|going to|has to) divert|heading (?:out to sea|off ?shore)|off ?shore divert (?:is )?(?:underway|confirmed))\b/.test(w)||/^(?:(?:super heavy|booster|ship|starship) )?(?:off ?shore )?divert$/.test(w);
   const target=/\b(?:committed to|committing to|targeting|selected|selecting|confirmed|decided (?:on|to)|elected to|proceeding with|executing|heading (?:to|for)|returning to|will return to|will splashdown|will be splashing down|are splashing down|is splashing down|going to splashdown|go for|go to)\b/.test(w);
   const action=/\b(?:splashdown|splashing down|return|returning|landing|divert)\b/.test(w);
   const selected=location&&!booster&&!/\b(?:check|checkpoint|decision point|window|opportunity|weather|tracking station|site is ready|is available|passing over|overfly|ground station)\b/.test(w)&&
    (divert||target&&action||/\b(?:divert|return|splashdown|landing) (?:has been |is )?(?:selected|commanded|confirmed)\b/.test(w));
   if(selected){
    const place=explicit||location;
    const chosen=definite&&!/\b(?:starbase|texas|boca chica)\b/.test(w);
    add('return',(chosen?'Return confirmed · ':'Possible return · ')+place,'return:'+location,chosen?place:null);
    context=null;continue;
   }
   if(divert||ship&&target&&/\b(?:splashdown|splashing down)\b/.test(w)){
    const title=(booster?'Booster ':ship?'Ship ':'')+'divert';
    add('generic',title,title,ship&&definite&&!/\b(?:check|checkpoint|window|opportunity|decision point)\b/.test(w)?'Ship divert':null);
    continue;
   }
   if(checkpoint&&check&&!/\b(?:was|completed|passed|bypassed|skipped|behind us|minutes ago|hours ago|past the|after the|standing down)\b/.test(w)){
    context=check;
    const approaching=/\b(?:approaching|upcoming|coming up|coming to|nearing|ahead|away|until|next)\b/.test(w);
    add('check',check+(approaching?' · return check approaching':' · return check'),'check:'+check);
    continue;
   }
   if(/\b(?:scrubbed|scrubbing (?:the|this|today)|(?:is a|we have a|calling a|confirmed|launch) scrub|scrub (?:for|confirmed|called)|standing down (?:from|for)|stand down from)\b/.test(w)&&!/\b(?:return|deorbit|burn|splashdown)\b/.test(w)||/^scrub( scrub)*$/.test(w))add('generic','Launch scrub');
   if(/\b(?:hold hold|holding (?:at|the count|the clock)|(?:in|called|have) a hold|countdown (?:is )?on hold|hold (?:the )?(?:count|countdown|clock))\b/.test(w))add('generic','Countdown hold');
  }
  const decisive=result.some(e=>e.type!=='check');
  return [...new Map(result.filter(e=>!decisive||e.type!=='check').map(e=>[e.key,e])).values()];
 }
 function classify(text,time,flight){return parse(text,time,flight)[0]?.title||null}
 function tabOnly(stream){
  const v=stream.getVideoTracks(),a=stream.getAudioTracks();
  return v.length===1&&v[0].readyState==='live'&&v[0].getSettings?.().displaySurface==='browser'&&a.length===1&&a[0].readyState==='live';
 }
 function stop(reason){
  endTest();test.hidden=!toggle.checked;
  const s=session;
  session=null;
  if(s){
   clearTimeout(s.deadline);
   s.worker?.terminate();
   if(s.node)s.node.port.onmessage=null;
   s.node?.disconnect();s.input?.disconnect();
   s.track.stop();
   s.ctx?.close().catch(()=>{});
  }
  dismiss();
  status.textContent=reason||(toggle.checked?hint:idle);
 }
 function check(s){
  if(session!==s)return false;
  if(!toggle.checked||!tabOnly(s.stream)||s.track!==s.stream.getAudioTracks()[0]){
   stop('Tab audio ended. Share the webcast tab again to resume.');
   return false;
  }
  return true;
 }
 function dismiss(){
  card.hidden=true;$('calloutTitle').textContent=$('calloutText').textContent='';
  $('undoDivert').hidden=true;
  if(session)session.until=null;
 }
 function clock(time,jump=false,flight=null,paused=false){
  const s=session;
  if(!s)return;
  if(flight&&s.lastFlight&&flight!==s.lastFlight){
   s.peak=-Infinity;s.seen.clear();s.reminded.clear();jump=true;
  }
  if(flight)s.lastFlight=flight;
  if(jump){
   s.epoch++;s.node?.port.postMessage('reset');dismiss();
  }
  s.paused=paused;
  if(!Number.isFinite(time))return;
  s.met=time;s.clockAt=performance.now();s.flight=flight;s.peak=Math.max(time,s.peak);
  if(s.until&&time>s.until)dismiss();
  if(jump||paused||!flight||!s.node||s.track.muted||s.stream.getVideoTracks()[0].muted||time<s.peak)return;
  const next=checkpoints(flight).find(([t])=>time>=t-60&&time<t);
  if(!next||s.reminded.has(next[0]))return;
  const [at,place]=next;
  s.reminded.add(at);
  if(!card.hidden&&!s.until&&performance.now()-s.shown<30000)return;
  $('calloutTitle').textContent=place+' · return check approaching';
  $('calloutText').textContent='Planned check at '+met(at)+'. Waiting for a decision.';
  $('calloutNote').textContent='Flight '+flight+' schedule · Webcast clock only';
  $('undoDivert').hidden=true;
  s.until=at+15;
  card.hidden=false;
 }
 function show(s,{epoch,text,met:time,flight}){
  if(s.epoch!==epoch||!text||s.met<s.peak-12||s.track.muted||s.stream.getVideoTracks()[0].muted||
    Number.isFinite(time)&&time<s.peak-12)return;
  const now=performance.now();
  const parsed=parse(text,time,flight??s.flight);
  const current=Number.isFinite(time)&&time>140&&time<=s.met&&s.met-time<=12&&
    now-s.clockAt<=8000&&!s.paused&&flight===s.flight&&!parsed.some(e=>e.type==='continue')&&
    !/\b(?:correction|disregard|false alarm|negative on (?:the )?divert|no divert|cancel (?:the )?divert)\b/i.test(text);
  const events=parsed.filter(e=>{
   // An earlier advisory or stale transcript must not suppress a fresh decision.
   const key=current&&e.diversion?'decision:'+e.diversion:e.key;
   const prior=s.seen.get(key);
   if(prior&&(now-prior.now<45000||Number.isFinite(time)&&Number.isFinite(prior.time)&&time<=prior.time+30))return false;
   if(e.type==='uncertain'&&s.seen.has('burn'))return false;
   if(e.type==='check'&&s.seen.has(e.key.replace('check:','continue:')))return false;
   if(e.type==='check'||e.type==='continue')s.reminded.add(e.key.split(':')[1]);
   s.seen.set(key,{now,time});
   return true;
  });
  if(!events.length)return;
  s.shown=now;s.until=null;
  $('calloutTitle').textContent=events.map(e=>e.type==='generic'?'Possible '+e.title.toLowerCase():e.title).join(' · ');
  $('calloutText').textContent=text.trim().slice(0,250);
  // Ambiguous alerts remain advisory. An old worker result, a checkpoint
  // reminder or a contradictory call cannot move the return assumption.
  const decision=events.find(e=>e.diversion);
  const applied=decision&&current&&
   s.onDivert?.({reason:decision.diversion,at:time,flight});
  $('undoDivert').hidden=!applied;
  $('calloutNote').textContent='Speech estimate'+(Number.isFinite(time)?' · '+met(time):'')+
    (applied?' · Starbase estimate paused. Verify on air.':' · Verify on air.');
  card.hidden=false;
 }
 async function start(stream,wanted,onDivert){
  stop();
  if(!wanted||!toggle.checked||!tabOnly(stream)){
   stream.getAudioTracks().forEach(t=>t.stop());
   if(wanted&&toggle.checked)status.textContent='Video only. Share a browser tab with tab audio enabled to hear callouts.';
   return;
  }
  test.hidden=true;
  const s=session={stream,onDivert,track:stream.getAudioTracks()[0],epoch:0,met:null,peak:-Infinity,seen:new Map(),reminded:new Set(),shown:-Infinity};
  const fail=()=>{if(session===s)stop(unavailable)};
  try{
   for(const track of [s.track,stream.getVideoTracks()[0]]){
    track.addEventListener('ended',()=>{if(session===s)stop('Sharing ended. Callouts off.')},{once:true});
    track.addEventListener('mute',()=>{if(session===s){s.epoch++;s.node?.port.postMessage('reset')}});
   }
   stream.addEventListener('addtrack',()=>{if(session===s)stop('Capture changed. Callouts off.')},{once:true});
   status.textContent='Loading English speech model · tab audio only…';
   s.ctx=new AudioContext();
   s.deadline=setTimeout(fail,180000);
   await Promise.all([s.ctx.resume(),s.ctx.audioWorklet.addModule('/audio-frame.js')]);
   if(!check(s))return;
   if(s.ctx.state!=='running'||s.ctx.sampleRate<16000)throw Error('No audio processing');
   s.worker=new Worker('/speech.js',{type:'module',name:'Webcast callouts'});
   s.worker.onerror=fail;
   s.worker.onmessage=({data})=>{
    if(!check(s))return;
    if(data.error){fail();return}
    if(data.ready){
     try{
      clearTimeout(s.deadline);
      s.input=s.ctx.createMediaStreamSource(new MediaStream([s.track]));
      s.node=new AudioWorkletNode(s.ctx,'webcast-frames',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      s.node.port.onmessage=({data:pcm})=>{
       if(!check(s)||s.busy||s.track.muted||stream.getVideoTracks()[0].muted)return;
       s.busy=true;
       s.deadline=setTimeout(fail,40000);
       const time=performance.now()-s.clockAt<=8000?s.met:null;
       s.worker.postMessage({pcm,met:time,flight:s.flight,epoch:s.epoch},[pcm.buffer]);
      };
      s.input.connect(s.node);s.node.connect(s.ctx.destination);
      status.textContent='Listening to shared tab only · Ship diversion calls pause the Starbase estimate.';
     }catch{fail()}
    }else{
     clearTimeout(s.deadline);s.busy=false;show(s,data);
    }
   };
   s.worker.postMessage({init:true});
  }catch{fail()}
 }
 toggle.onchange=()=>{
  if(!toggle.checked)stop('Callouts off. Share again to include tab audio.');
  else{test.hidden=false;status.textContent=hint}
 };
 $('dismissCallout').onclick=dismiss;
 status.textContent=idle;
 return {classify,parse,start,stop,clock,tabOnly,dismiss};
})();
