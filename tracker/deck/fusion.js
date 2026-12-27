// Fuse only time-aligned samples from the same stage. The raw observations
// remain available to the chart, telemetry comparison and CSV exporter.
const Fusion=(()=>{
 function select(q,key,ref){
  const valid=q.dual?key!=='A':key===(q.right?'A':'S');
  const ship=q.dual&&key==='S';
  let h=valid?(ship?q.rh:q.alt):null,s=valid?(ship?q.rs:q.speed):null;
  let dp=(ship?q.rhDecimal:q.hasDecimal)?1:0;
  let hs=finite(h)?'Webcast':'',ss=finite(s)?'Webcast':'';
  const match=ref&&finite(q.seconds)&&finite(ref.met)&&Math.abs(ref.met-q.seconds)<=1.5&&
   !ref.stale&&!ref.held&&(key==='B'?!!ref.dual&&!ref.estimated:!ref.dual);
  let fit=key===q.stage?q.result?.fit:key==='B'?q.result?.boosterFit:null;
  if(match){
   const live=ref.reference?.startsWith('Live'),archive=ref.reference?.startsWith('Flight 15');
   const source=live?'API':archive?'S42 archive':ref.referencePhase?'S42-based estimate':ref.orbitalSource||'S42-based estimate';
   const alt=ref.alt/1000,speed=finite(ref.speed)?ref.speed*3.6:null;
   const sQuality=q.fields?.[ship||q.right?2:0]?.quality;
   const hQuality=q.fields?.[ship||q.right?3:1]?.quality;
   const conflictH=finite(h)&&Math.abs(alt-h)>Math.max(q.seconds<25?.45:3,alt*.18);
   const conflictS=finite(s)&&Math.abs(s-speed)>Math.max(q.seconds<25?90:300,speed*.17);
   // A good HUD reading can resolve motion between 30–40 second fixes.
   // Prefer direct GPS over a rounded gauge and reject implausible OCR jumps.
   if(finite(alt)&&alt>=0&&(live||!finite(h)||archive&&(
    q.seconds>1000&&alt<2||conflictH||hQuality<.78||!dp&&Math.abs(alt-h)<.55&&q.seconds>550))){
    h=alt;hs=source;dp=live?3:1;
   }
   const direct=live&&finite(ref.spd)&&ref.spd>0;
   if(direct){s=ref.spd*3.6;ss='API'}
   else if(finite(speed)&&speed>=0&&(!finite(s)||archive&&(conflictS||sQuality<.78))){
    s=speed;ss=live&&!direct?'GPS derived':source;
   }
   let gps=ref.fit;
   if(archive&&!gps&&q.seconds>0&&ref.speed>.5&&ref.velocity){
    const {vz,horizontal,bearing}=ref.velocity;
    gps={vz,horizontal,bearing,path:Math.atan2(vz,horizontal)*180/Math.PI,speed:ref.speed,
      reference:'S42 interpolation · low confidence'};
   }
   // Never allow a plan to override a well-resolved measured path. Where
   // altitude quantization permits, use a bounded optical correction to
   // archive slopes, with GPS bearing retained for the map.
   if(gps&&(live||archive||!fit)){
    if(archive&&fit&&fit.span>=7&&q.seconds>=25&&q.seconds<489&&
       hs==='Webcast'&&ss==='Webcast'&&hQuality>=.82&&sQuality>=.82&&
       Math.abs(fit.path-gps.path)<6&&(!q.dual||q.split>10)){
     const path=.7*gps.path+.3*fit.path;
     fit={...gps,path,reference:'S42 GPS + webcast slope'};
    }else fit=gps;
   }
   // A webcast flight-path slope can refine the magnitude and vertical
   // component, but cannot independently establish a ground bearing.
   if(ref.proxy&&fit&&!finite(fit.bearing)&&finite(ref.velocity?.bearing))
    fit={...fit,bearing:ref.velocity.bearing,reference:'Webcast slope · '+(ref.orbitalSource||'S42 course estimate')};
  }
  if(fit&&finite(s)&&s>=0&&finite(fit.path)){
   const a=fit.path*Math.PI/180;
   fit=s>0?{...fit,speed:s/3.6,vz:s/3.6*Math.sin(a),horizontal:s/3.6*Math.cos(a)}:null;
  }
  return {h,s,hs,ss,dp,fit};
 }
 function position(p,fields){
  if(!p||!fields)return p;
  const fit=fields.fit;
  return {...p,alt:finite(fields.h)?fields.h*1000:p.alt,speed:finite(fields.s)?fields.s/3.6:p.speed,
    fit:fit||p.fit,velocity:fit&&finite(fit.bearing)?fit:p.velocity};
 }
 // With a measured climb angle, the tilted compass provides another
 // constraint on heading. Test both ends of a small arc around the
 // assumed course and reject insensitive or ambiguous projections.
 function noseCourse(angle,path,bearing,scale){
  if(finite(scale)){
   const options=[-1,1].map(sign=>Attitude.iconPose(angle,scale,null,sign))
    .filter(v=>v&&Math.abs(v.pitch-path)<10&&Math.abs(v.bearing-bearing)<15);
   return options.length===1?options[0].bearing:null;
  }
  const d=Math.PI/180,[right,up]=Attitude.iconCamera();
  function projected(az){
   const east=Math.sin(az*d)*Math.cos(path*d),north=Math.cos(az*d)*Math.cos(path*d);
   const dot=row=>row[0]*east+row[1]*north+row[2]*Math.sin(path*d);
   return Math.atan2(dot(right),dot(up))/d;
  }
  let lo=bearing-14,hi=bearing+14;
  const lower=projected(lo),upper=projected(hi);
  if(upper-lower<6||angle<lower||angle>upper)return null;
  for(let i=0;i<7;i++){
   const mid=(lo+hi)/2;
   if(projected(mid)<angle)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
 }
 // Reconstruct powered flight from direct gauges in mission order. Store
 // only observations so an earlier pass can fill gaps after a video seek.
 function climb(q,memory,pad,allowLate,referenceAt=null){
  const t=q.seconds,stage=q.right?'A':'S',f=q.fused[stage];
  if(!Number.isInteger(t)||t<=0||t>=(q.observedFlight===15?489:488)||q.clock?.paused||
    f.hs!=='Webcast'||f.ss!=='Webcast'||!finite(f.s)||!finite(f.h)||
    f.s<0||f.s>31500||f.h<0||f.h>350||stage==='S'&&t<110)return null;
  const id=q.observedFlight??null,book=memory.book(id),old=book.get(t);
  const slot=q.dual||q.right?2:0;
  const quality=Math.min(q.fields[slot]?.quality??1,q.fields[slot+1]?.quality??1);
  const speed=f.s/3.6,alt=f.h*1000;
  if(quality<.78||t<25&&(speed>260||alt>3000))return null;
  const pose=q.stage===stage&&!q.result.held&&q.result.pose?.measured?q.result.pose:null;
  const directed=pose&&(q.right||q.resolvedEnds||pose.resolvedEnds||pose.source==='Marked axis'||
    q.hull?.solid&&q.hull.score>=.75&&q.hull.margin>=.07);
  const row={launch:true,stage,speed,alt,dp:f.dp,quality,angle:pose?.angle,
   directed:!!directed,scale:pose?.resolvedEnds?pose.scale:null};
  const valid=(a,b,dt)=>Math.abs(a.speed-b.speed)<=65*dt+35&&
   Math.abs(a.alt-b.alt)<=Math.max(a.speed,b.speed)*dt+(a.dp&&b.dp?140:1050);
  for(const sign of [-1,1]){
   for(let dt=1;dt<=5;dt++){
    const near=book.get(t+sign*dt);
    if(!near?.launch)continue;
    if(!valid(near,row,dt))return null;
    break;
   }
  }
  if(!old?.launch||quality>old.quality||quality===old.quality&&
    (finite(row.angle)&&!finite(old.angle)||row.directed&&!old.directed))
   memory.put(id,t,{...row,fix:old?.fix});
  // Fit altitude versus integrated speed over a short, continuous span.
  // Never treat a missing minute as if it were one frame of acceleration.
  const samples=[];
  let next=t;
  for(let s=t;s>0&&next-s<=5;s--){
   const r=book.get(s);
   if(r?.launch){samples.push({...r,t:s});next=s}
  }
  samples.reverse();
  const first=samples[0],late=first.t>25;
  if(!allowLate&&(samples.length<4||first.t>10&&!referenceAt))return null;
  if(late&&(samples.length<5||t-first.t<8))return null;
  const d=Math.PI/180,clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  let p=pad,bearing=110,path=90,previous=null,altitude=pad.alt,cue=false;
  let distance=0,firstIndex=0,assisted=false;
  for(let i=0;i<samples.length;i++){
   const a=samples[i],dt=a.t-(previous?.t??0);
   // Use the historical direction as a prior only where the gauges
   // support it. The new flight determines the distance traveled.
   const ref=referenceAt?.(a.t);
   const guide=ref?.fit&&Math.abs(a.alt-ref.alt)<Math.max(6500,.18*ref.alt)&&
    Math.abs(a.speed-ref.speed)<Math.max(370,.22*ref.speed)?ref:null;
   if(!previous&&late&&!allowLate&&!guide)return null;
   if(guide&&guide.velocity.horizontal>45){
    const error=(guide.velocity.bearing-bearing+540)%360-180;
    if(Math.abs(error)<20){
     bearing+=error*(previous?1-Math.exp(-dt/11):1);
     assisted=true;
    }
   }
   distance+=dt*(a.speed+(previous?.speed??0))/2;
   a.distance=distance;
   while(a.t-samples[firstIndex].t>(a.dp?12:18))firstIndex++;
   const start=samples[firstIndex],span=distance-start.distance;
   const reliable=span>=(a.dp?650:4500)&&a.t-start.t>=5;
   if(guide&&!reliable)path+=clamp(guide.fit.path-path,-3*dt,3*dt)*(previous?.resolved ? .1 : 1);
   if(reliable){
    // A least-squares slope reduces steps from rounded altitude digits.
    let x=0,y=0,xx=0,xy=0;
    for(let j=firstIndex;j<=i;j++){
     const dx=samples[j].distance-distance,dy=samples[j].alt-a.alt;
     x+=dx;y+=dy;xx+=dx*dx;xy+=dx*dy;
    }
    const n=i-firstIndex+1,slope=(n*xy-x*y)/(n*xx-x*x);
    const measured=Math.asin(clamp(slope,a.stage==='A'?0:-1,1))/d;
    path=late&&!previous?.resolved?measured:path+clamp(measured-path,-3*dt,3*dt)*(1-Math.exp(-dt/1.6));
   }
   a.resolved=reliable||previous?.resolved;
   // Only a directed icon consistent with the gauge fit can adjust yaw.
   if(a.t>10&&finite(a.angle)){
    const pitch=Attitude.iconPose(a.angle,null,bearing)?.pitch;
    if(!reliable&&pitch>=0&&Math.abs(pitch-path)<18)path+=clamp(pitch-path,-dt,dt)*.4;
    if(a.directed&&reliable&&a.speed*Math.cos(path*d)>100){
     const course=noseCourse(a.angle,path,bearing,a.scale);
     if(finite(course)){
      bearing+=clamp((course-bearing)*.08,-.2*dt,.2*dt);cue=true;
     }
    }
   }
   a.horizontal=a.speed*Math.cos(path*d);a.vz=a.speed*Math.sin(path*d);
   if(!previous){
    // A late connection has no speed history. Assume a linear ramp to
    // the first gauge and report the starting range as an approximation.
    const range=late?Math.sqrt(Math.max(0,distance**2-(a.alt-pad.alt)**2)):0;
    if(guide&&first.t>10){
     p={lat:guide.lat,lon:guide.lon};assisted=true;
    }else p=arcPoint(pad,range/(6371000+a.alt/2),bearing);
    altitude=Math.max(pad.alt,a.alt);
   }else{
    const travel=(a.horizontal+previous.horizontal)*dt/2;
    const nextPoint=arcPoint(p,travel/(6371000+(a.alt+previous.alt)/2),bearing);
    bearing+=(nextPoint.lon-p.lon)*Math.sin((p.lat+nextPoint.lat)*d/2);
    p=nextPoint;
    const band=a.dp?50:500;
    altitude=clamp(altitude+(a.vz+previous.vz)*dt/2,a.alt-band,a.alt+band);
   }
   previous=a;
  }
  if(late&&!previous.resolved)return null;
  const reference=assisted?'Flight 16 launch · Flight 15 reference':'Webcast · assumed launch course';
  const velocity={horizontal:previous.horizontal,vz:previous.vz,speed:previous.speed,bearing,path,reference};
  return {...p,id:'webcast-ascent',name:stage==='A'?'Stack · estimate':'Starship · estimate',met:t,
   alt:altitude,speed:previous.speed,estimated:true,assumed:true,fromPad:true,late,cue,assisted,fit:velocity,velocity,reference};
 }
 // Integrate only the common stack, never across staging or a source change.
 // The video supplies elapsed fractions of a second. The mission clock
 // bounds those fractions and remains the sole timeline/CSV timestamp.
 function ascent(){
  let prev=null;
  const reset=()=>{prev=null};
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const rad=Math.PI/180,wrap=x=>((x+540)%360)-180;
  function update(q,ref,media,source,pad,referenceAt){
   const t=q.seconds,f=q.fused.A;
   if(q.dual||!q.right||!finite(t)||t<0||t>=140||ref?.stale||ref?.held){
    reset();return null;
   }
   const prior=prev&&prev.source===source&&(!prev.id||!ref?.id||prev.id===ref.id)&&t>=prev.t&&t-prev.t<=2?prev:null;
   const timed=prior&&finite(media)&&finite(prior.media);
   const elapsed=timed?media-prior.media:0;
   const continuous=prior&&(!timed||elapsed>=0&&elapsed<=2&&Math.abs(elapsed-(t-prior.t))<=1.1);
   const p=continuous?prior:null;
   const time=p&&timed?clamp(p.time+elapsed,t,t+.999):t;
   // Integrate over frame time even when the integer clock ticks
   // a little early or late. Identical still frames have no elapsed time.
   const dt=p?(timed?elapsed:t-p.t):0;
   const gps=ref?.reference?.startsWith('Live')&&!ref.estimated;
   const fix=gps?(ref.fixMet??ref.met):null;
   const direct=gps&&p?.fix!==fix;
   const archive=source==='f15'||source==='plan';
   if(archive&&time>t&&referenceAt)ref=referenceAt(time)??ref;
   // A bridged fix may have inferred its slope from a single rounded
   // altitude difference. Prefer the independent, multi-sample HUD fit.
   const velocity=ref?.baseTime!=null?(q.result?.fit??(t<=25?null:f.fit)):f.fit;
   const speed=f.s/3.6;
   const hud=f.hs==='Webcast'&&finite(f.h)&&q.hasDecimal&&!(q.fields?.[3]?.quality<.78);
   if(!finite(f.s)||speed<0||speed>2800||f.ss==='Webcast'&&q.fields?.[2]?.quality<.78){
    reset();return null;
   }
   // A paused tab still emits frames. Do not count unchanged samples twice.
   if(p&&t===p.t&&!direct&&(dt<=0||speed===p.speed&&f.h===p.raw))return p.result;
   if(p&&!direct&&Math.abs(speed-p.speed)>20+55*dt){reset();return null}
   // Path angle describes velocity. Never use the webcast nose icon here.
   const recent=p&&t-p.resolved<=2;
   const path=finite(velocity?.path)?velocity.path:recent?p.fit.path:t<=25?90:null;
   if(!finite(path)||path<0||path>90){reset();return null}
   const bearing=finite(velocity?.bearing)?velocity.bearing:
     finite(ref?.velocity?.bearing)?ref.velocity.bearing:p?.fit.bearing??110;
   const vz=speed*Math.sin(path*rad),horizontal=speed*Math.cos(path*rad);
   const fit={...velocity,speed,path,vz,horizontal,bearing,
    reference:velocity?.reference||(finite(velocity?.path)?'Webcast path · assumed course':recent?'Recent path estimate':'Near-vertical estimate')};
   const east=horizontal*Math.sin(bearing*rad),north=horizontal*Math.cos(bearing*rad);
   const height=hud?f.h*1000:null;
   let alt=direct?ref.alt:height??ref?.alt;
   let lat=ref?.lat,lon=ref?.lon;
   if(!p||direct){
    if(!direct&&finite(height)&&finite(ref?.alt)&&Math.abs(ref.alt-height)<=50)alt=ref.alt;
    if(!direct&&t<=1&&speed<10)alt=pad.alt;
   }else{
    // Trapezoidal integration of up, east and north in the local tangent frame.
    alt=p.alt+(p.fit.vz+vz)*dt/2;
    const radius=6371000+(alt+p.alt)/2;
    if(finite(p.lat)&&finite(p.lon)){
     lat=p.lat+(p.north+north)*dt/(2*radius*rad);
     lon=wrap(p.lon+(p.east+east)*dt/(2*radius*rad*Math.cos((p.lat+lat)*rad/2)));
    }
    // A rounded 0.1 km gauge constrains a band. Correct drift outside it
    // gradually. A single bad digit must not move the vehicle by kilometers.
    const bound=dt*Math.min(40,Math.max(.5,.25*speed));
    if(finite(height)&&Math.abs(height-alt)<250){
     const error=height-alt;
     const outside=error-clamp(error,-50,50);
     alt+=clamp(outside*(1-Math.exp(-dt/.75)),-bound,bound);
    }
    if(archive&&finite(ref?.alt)&&finite(ref.lat)&&finite(ref.lon)){
     const k=1-Math.exp(-dt/4);
     // An interpolated GPS curve can be biased between sparse fixes.
     // Do not pull a good HUD reading outside its rounding interval.
     const anchor=finite(height)&&Math.abs(height-alt)<250?
      clamp(ref.alt,height-50,height+50):ref.alt;
     alt+=clamp((anchor-alt)*k,-bound*.4,bound*.4);
     if(finite(lat)&&finite(lon)){
      lat+=k*(ref.lat-lat);lon=wrap(lon+k*wrap(ref.lon-lon));
     }
    }
   }
   if(!finite(alt)||alt<0){reset();return null}
   const result=p&&!direct&&dt>0&&t>0&&speed>0?{alt,lat,lon,fit,time}:null;
   prev={source,id:ref?.id??p?.id,t,media,time,fit,east,north,lat,lon,alt,speed,raw:f.h,
    resolved:finite(velocity?.path)?t:p?.resolved??-Infinity,fix:fix??p?.fix,result};
   return result;
  }
  return {reset,update};
 }
 // A return to Starbase is a scenario, not a GPS fix. Work in the
 // original Ship 42 clock for the route, even for the retimed Flight 16.
 function returnWindow(q){
  return q.stage==='S'&&!q.diversion&&!q.right&&!q.dual&&!q.clock?.paused&&
   (q.observedFlight===15||q.observedFlight===16)&&finite(q.seconds)&&
   q.seconds>=79000&&q.seconds<=(q.observedFlight===15?Attitude.catchTime+30:Plan16.mapTime(Attitude.catchTime)+90);
 }
 const returnTime=(flight,t)=>flight===15?t-archiveDelay(t):Plan16.mapTime(t,true);
 function returnSample(rows,model,t){
  const {flight,shift,bias,contact}=model;
  const time=contact?Attitude.catchTime:Math.min(Attitude.catchTime,returnTime(flight,t)+shift);
  const p=recordedShip(rows,time,0);
  if(!p)return null;
  // Fade the offset from the last observed track to zero. A repeated
  // frame never restarts the fade or becomes a new location anchor.
  if(bias&&!contact){
   const k=bias.route?approachWeight(p):Math.max(0,1-(t-bias.t)/bias.span)**2;
   p.lat+=k*bias.lat;p.lon=wrap(p.lon+k*bias.lon);
  }
  return {id:'webcast-ship',lat:p.lat,lon:p.lon,alt:p.alt,velocity:p.velocity,speed:p.speed,time};
 }
 // Only for the optional, explicitly Starbase-specific approach model.
 // The inset can move by tens of km while the ship travels just a few.
 // Blend one residual per timestamp, with decreasing influence near contact.
 // This is a display assumption, never a new globe or GPS observation.
 // Interpolate the *displacement* in units of remaining ground range.
 // The zero derivatives at both ends avoid a step when the map cuts
 // out. Retain the last displacement through a short loss of the inset.
 function approachWeight(p){
  const r=111.195*Math.hypot(p.lat-25.996882,wrap(p.lon+97.158027)*Math.cos(p.lat*Math.PI/180));
  const u=V(r/950,0,1);
  return u*u*(3-2*u);
 }
 function approachCue(q,reading){
  const f=q.fused.S;
  return !!(reading?.globe&&(!reading.large||q.caught)&&!q.diversion&&returnWindow(q)&&
   (q.caught||f.hs==='Webcast'&&finite(f.h)&&f.h>=0&&f.h<56&&
     (q.arms||f.ss==='Webcast'&&finite(f.s)&&f.s>=0&&f.s<=17100)));
 }
 function starbaseReturn(q,rows,prev,reading=null){
  if(!returnWindow(q)||!rows.length)return null;
  const t=q.seconds,flight=q.observedFlight,f=q.fused.S;
  const h=f.hs==='Webcast'&&finite(f.h)?f.h*1000:null;
  const s=f.ss==='Webcast'&&finite(f.s)?f.s/3.6:null;
  const time=returnTime(flight,t),tower=(q.caught||q.arms)&&time>=Attitude.catchTime-50;
  if(h===null&&s===null&&!tower||h<0||h>150000||s<0||s>8500||
     h!==null&&q.fields?.[1]?.quality<.78||s!==null&&q.fields?.[0]?.quality<.78)return null;
  const terminal=approachCue(q,reading);
  const prior=prev?.returnModel,dt=t-prev?.met;
  const model={flight,shift:0,contact:!!(tower&&q.caught)};
  // Flight 15 is already synchronized. For Flight 16 allow the descent
  // to lead or lag the plan, constrained jointly by the gauges and MET.
  if(flight===16&&!model.contact){
   const tail=rows.slice(Math.max(0,rows.findLastIndex(p=>p.met<=78800)));
   let best=Infinity;
   function score(d){
    if(time+d>Attitude.catchTime)return;
    const p=recordedShip(tail,time+d,0);
    if(!p)return;
    // Any height inside the displayed rounding interval is a match.
    const dh=h===null?0:Math.max(0,Math.abs(p.alt-h)-(f.dp?50:500))/Math.max(150,p.alt*.008);
    const ds=s===null?0:(p.speed-s)/Math.max(25,p.speed*.012);
    const error=dh*dh+ds*ds+(d/65)**2;
    if(error<best){best=error;model.shift=d}
   }
   for(let d=-90;d<=90;d+=5)score(d);
   const center=model.shift;
   for(let d=center-4;d<=center+4;d++)if(Math.abs(d)<=90)score(d);
   if(prior&&dt>=0&&dt<=10){
    const change=(model.shift-prior.shift)*(1-Math.exp(-dt/14));
    model.shift=prior.shift+V(change,-.08*dt,.08*dt);
   }
  }
  // Preserve the last globe or GPS track at handover, but do not pull
  // an unrelated trajectory toward the tower. A seek resets the trail.
  // Compare each terminal inset with the route itself. Reusing the
  // last residual here would count the same displacement twice.
  const handover=!model.contact&&!terminal;
  if(handover&&prior)model.bias=prior.bias;
  else if(handover&&prev&&!prev.proxy&&!prev.fromPad&&dt>=0&&dt<=120){
   const anchor=returnSample(rows,model,prev.met);
   if(!anchor)return null;
   const lat=prev.lat-anchor.lat,lon=wrap(prev.lon-anchor.lon);
   const distance=Math.hypot(lat,lon*Math.cos(anchor.lat*Math.PI/180))*111195;
   if(distance>Math.max(3000,Math.min(300000,anchor.alt*4)))return null;
   const span=Math.max(1,Math.min(Attitude.catchTime-anchor.time,30+distance/1200));
   model.bias={t:prev.met,lat,lon,span};
  }
  const p=returnSample(rows,model,t);
  if(!p||p.alt>150000||h!==null&&Math.abs(h-p.alt)>Math.max(1200,p.alt*.15)||
     s!==null&&Math.abs(s-p.speed)>Math.max(100,p.speed*.2))return null;
  if(terminal&&!model.contact){
   const lat=reading.lat-p.lat,lon=wrap(reading.lon-p.lon);
   const km=111.195*Math.hypot(lat,lon*Math.cos(p.lat*Math.PI/180));
   const old=prior?.bias?.route&&dt>=0&&dt<=10?prior.bias:null;
   // Bridge a single outlying inset just like a missing observation.
   // Do not refresh its timestamp or keep the route if the conflict persists.
   if(!finite(km)||km>80){
    if(!old||t-old.t>3)return null;
    return starbaseReturn(q,rows,prev);
   }
   // Consecutive inset errors are correlated. Avoid reapplying a
   // correction on every decoded frame of the same mission second.
   const k=old?1-Math.exp(-dt/14):1;
   const y=old?old.lat+k*(lat-old.lat):lat,x=old?old.lon+k*wrap(lon-old.lon):lon;
   model.bias={route:true,lat:y,lon:x,t};
   model.inset=true;
   const weight=approachWeight(p);
   p.lat+=weight*y;p.lon=wrap(p.lon+weight*x);
  }
  const alt=h??p.alt,speed=s??p.speed;
  const slope=f.fit?.vz,nominalVz=p.speed>0?speed*p.velocity.vz/p.speed:0;
  const vz=finite(slope)&&s!==null&&Math.abs(slope)<=speed&&Math.abs(slope-nominalVz)<80?
   slope:nominalVz;
  const horizontal=Math.sqrt(Math.max(0,speed*speed-vz*vz));
  const velocity={speed,vz,horizontal,bearing:p.velocity.bearing,path:Math.atan2(vz,horizontal)*180/Math.PI,
   reference:'Webcast · Flight 15 return estimate'};
  return {id:p.id,name:'Starship',lat:p.lat,lon:p.lon,met:t,alt,speed,velocity,fit:velocity,
   estimated:true,returnModel:model,reference:'Starbase return · Flight 15 estimate'};
 }
 // Resolve the fractional part of an archived webcast clock for drawing.
 // Retain the original timestamp and gauge values in telemetry and logs.
 function entryFrame(t,media,prior,ref,fields,sample){
  if(!finite(media)||!finite(t)||t<1800||!ref||ref.stale||ref.alt>=150000&&t<77737)return null;
  const dt=media-prior?.media;
  const same=prior&&prior.id===ref.id&&t>=prior.t&&t-prior.t<=2&&dt>=0&&dt<=1.5;
  const time=same?Math.min(t+.999,Math.max(t,prior.time+dt)):t;
  if(same&&time===prior.time)return prior;
  const p=time===t?ref:sample(time);
  if(!p||p.id!==ref.id)return null;
  // Do not follow the steps in a rounded gauge. Smooth sustained offsets
  // from the archive separately from the underlying continuous descent.
  const diff=fields?.hs==='Webcast'?fields.h*1000-p.alt:0;
  const error=Math.abs(diff)>(fields?.dp?55:550)?diff:0;
  const bias=same?error+(prior.bias-error)*Math.exp(-dt/.65):error;
  return {id:p.id,t,media,time,bias,lat:p.lat,lon:p.lon,alt:Math.max(0,p.alt+bias)};
 }
 // This compares two estimates, never a fit against a measured position.
 // Require an independently resolved coast refreshed by this frame. A
 // GPS orbit solution outranks a webcast fit. A stale constant-course
 // extrapolation does not. These are conservative gates, not error bars.
 function preferOrbit(q,bridge,fit){
  if(q.phase?.id!=='orbit'||q.phase.burn||q.skipped||q.diversion||!bridge?.estimated||
     !(q.seconds-bridge.baseTime>=15)||bridge.reference==='GPS orbit fit'||
     !fit?.phaseFit||fit.modelCourse||fit.projected||fit.age!==0||!fit.velocity||
     !(fit.filtered&&fit.filterCount>=6||fit.orbitCurve&&q.learning?.span>=300))return false;
  const delta=Orbit.separationKm(bridge,fit);
  return delta<=50&&Math.abs(bridge.alt-fit.alt)<=3000;
 }
 return {select,position,ascent,climb,entryFrame,returnWindow,approachCue,starbaseReturn,returnSample,preferOrbit};
})();
