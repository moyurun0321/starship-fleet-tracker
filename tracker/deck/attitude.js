// Signed angles in the image are clockwise from up. A flight-path angle is
// measured above the local horizontal. It does not measure the body attitude.
const Attitude=(()=>{
 const D=180/Math.PI, finite=Number.isFinite;
 const wrap=x=>((x+180)%360+360)%360-180;
 // Natural cubic smoothing spline for irregular observations. Solve
 // (R + lambda Q'Q) m = Q'y for interior second derivatives. The argument
 // is a short trailing window, never a fit across a gap or separation.
 function spline(t,y,lambda){
  const n=t.length,k=n-2;
  const h=t.slice(1).map((x,i)=>x-t[i]);
  const q=Array.from({length:k},(_,i)=>{
   const r=new Float64Array(n);
   r[i]=1/h[i];r[i+2]=1/h[i+1];r[i+1]=-r[i]-r[i+2];return r;
  });
  function dot(a,b){let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s}
  const a=q.map((r,i)=>{
   const row=new Float64Array(k+1);
   row[k]=dot(r,y);
   for(let j=Math.max(0,i-2);j<=Math.min(k-1,i+2);j++)
    row[j]=lambda*dot(r,q[j])+(i===j?(h[i]+h[i+1])/3:Math.abs(i-j)===1?h[Math.max(i,j)]/6:0);
   return row;
  });
  for(let i=0;i<k;i++)for(let j=i+1;j<=Math.min(i+2,k-1);j++){
   const factor=a[j][i]/a[i][i];
   for(let l=i;l<=k;l++)a[j][l]-=factor*a[i][l];
  }
  const m=new Float64Array(n),z=y.slice();
  for(let i=k-1;i>=0;i--){
   let s=a[i][k];for(let j=i+1;j<k;j++)s-=a[i][j]*m[j+1];
   m[i+1]=s/a[i][i];
   for(let j=i;j<=i+2;j++)z[j]-=lambda*q[i][j]*m[i+1];
  }
  let dt=h.at(-1);
  return {value:z.at(-1),derivative:(z.at(-1)-z.at(-2))/dt+dt*m.at(-2)/6};
 }
 function estimate(rows){
  if(rows.length<5)return null;
  const t=rows.map(r=>r.t),v=rows.map(r=>r.v),h=rows.map(r=>r.h);
  const span=t.at(-1)-t[0],res=rows.at(-1).res;
  if(span<4||t.some((x,i)=>i&&(x<=t[i-1]||x-t[i-1]>5)))return null;
  // Fit dh/ds over traveled distance, so increasing speed does not
  // bias a trailing vertical rate divided by the latest speed.
  const distance=[0];
  for(let i=1;i<t.length;i++)distance.push(distance[i-1]+(v[i]+v[i-1])*.5*(t[i]-t[i-1]));
  const length=distance.at(-1);
  if(span<7||length<Math.max(8*res,900))return null;
  const slopes=[];
  for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){
   const dx=distance[j]-distance[i];
   if(dx>=length*.45)slopes.push((h[j]-h[i])/dx);
  }
  slopes.sort((a,b)=>a-b);
  const ratio=slopes[Math.floor(slopes.length/2)];
  const speed=spline(t,v,2).value;
  if(!finite(speed)||speed<18||!finite(ratio)||Math.abs(ratio)>1||
     slopes[Math.floor(.8*slopes.length)]-slopes[Math.floor(.2*slopes.length)]>.22)return null;
  const vz=ratio*speed,horizontal=speed*Math.sqrt(1-ratio*ratio);
  return {speed,vz,horizontal,path:D*Math.asin(ratio),span};
 }
 // Camera read from the HUD's N position and projected equator in the
 // supplied Flight 15 frames. The camera is an estimate, not attitude data.
 function iconCamera(turn=0,elevation=0){
  const a=26/D+turn,b=22/D+elevation;
  const sa=Math.sin(a),ca=Math.cos(a),sb=Math.sin(b),cb=Math.cos(b);
  // Rows are screen right, screen up and toward the viewer in local ENU.
  return [[ca,-sa,0],[sa*sb,ca*sb,cb],[-sa*cb,-ca*cb,sb]];
 }
 function iconPose(angle,scale,course,depthSign=1){
  if(!finite(angle))return null;
  const [x,y,z]=iconCamera(),s=Math.sin(angle/D),c=Math.cos(angle/D);
  const along=(row,b)=>row[0]*Math.sin(b)+row[1]*Math.cos(b);
  let depth,length;
  if(finite(scale)&&scale>0&&scale<=1.1){
   // The silhouette gives projected length but leaves two possible depths.
   length=Math.min(1,scale);depth=depthSign*Math.sqrt(1-length*length);
  }else{
   if(!finite(course))return null;
   const b=course/D;
   // Intersect the image ray with the vertical plane of travel.
   const dx=along(x,b),dy=along(y,b),dz=along(z,b);
   if(Math.abs(dx)<.08)return null;
   const horizontal=s/dx,vertical=(c-horizontal*dy)/y[2];
   const ratio=horizontal*dz+vertical*z[2];
   length=1/Math.hypot(1,ratio);depth=ratio*length;
  }
  const nose=x.map((v,i)=>length*(s*v+c*y[i])+depth*z[i]);
  const pitch=Math.asin(Math.max(-1,Math.min(1,nose[2])))*D;
  const bearing=(Math.atan2(nose[0],nose[1])*D+360)%360;
  return {nose,pitch,bearing,length,fromLength:finite(scale)};
 }
 // The orbital HUD is a tilted compass. Intersect its screen axis
 // with the local horizontal plane, independently of the velocity.
 // One icon alone cannot resolve both yaw and pitch. Keep the
 // level assumption explicit and never report it as measured pitch.
 // A unit horizontal circle projects to an ellipse of semiaxes
 // 1 and |sin(camera elevation)|. A ship lying on that plane shortens
 // by the ellipse radius along the measured screen axis.
 const equatorRatio=Math.abs(iconCamera()[2][2]);
 function levelLength(angle){
  return 1/Math.hypot(Math.sin(angle/D),Math.cos(angle/D)/equatorRatio);
 }
 function compassPose(angle){
  if(!finite(angle))return null;
  const [x,y]=iconCamera();
  const u=Math.sin(angle/D),v=Math.cos(angle/D);
  const east=u*y[1]-v*x[1],north=v*x[0]-u*y[0];
  const norm=Math.hypot(east,north);
  return {bearing:(Math.atan2(east,north)*D+360)%360,pitch:0,
   nose:[east/norm,north/norm,0],level:true};
 }
 // Flight 15 webcast, seconds relative to T+22:32:00. These are
 // clockwise *image* angles and per-arm icon openings, not IMU values.
 // The bright side of the ship moves out of view halfway through the flip.
 // First sustained inner circle on the Flight 15 webcast.
 const catchTime=81147.2;
 // Visual calibration in local tower coordinates. With the roof at
 // ~155 m, the rail is about 0.24 ship lengths below it. A caught
 // ship's midpoint is another 12.87 m below the rail. These offsets
 // are independent of the GPS antenna and the rounded altitude dial.
 const railHeight=142.4,restCenter=railHeight-(38.917-52.1/2);
 const approachCenters=[[105.1,restCenter],[137,134],[165,143],[187.5,149],
  [210,170],[234,199],[264,239],[301,301],[350,350]];
 function towerCenter(h){
  return h>=301?h:curve(approachCenters,h);
 }
 const axes=[[-20,111],[-17,111],[-12,105],[-8,107],[-4,115],[0,119],
  [4,114],[7,111],[10,113],[11.5,111],[12,105],[12.5,95],[13,77],
  [13.5,53],[14,30],[14.5,11],[15,0],[16,-13],[17.5,-18],[18.5,-17],
  [20,-13],[21,-7],[22,-3],[22.5,0],[24,4],[25.5,4],[26.5,3],[27.2,0],[28,0]];
 const openings=[[18,48],[19,46],[20,42],[21,35],[22,25],[23,17],[24,8],[25,2],[25.75,0]];
 // Shape-preserving cubic tangents avoid overshooting closed arms or
 // stalling at each sample. Sampling by time also works in reverse.
 function curve(points,t){
  const i=points.findIndex(p=>p[0]>=t);
  if(i<=0)return points[i<0?points.length-1:0][1];
  const slope=j=>(points[j][1]-points[j-1][1])/(points[j][0]-points[j-1][0]);
  const tangent=j=>{
   if(!j||j===points.length-1)return 0;
   const a=slope(j),b=slope(j+1);
   return a*b>0?2*a*b/(a+b):0;
  };
  const [x,y]=points[i-1],dt=points[i][0]-x,k=(t-x)/dt;
  return y+(points[i][1]-y)*k*k*(3-2*k)+dt*k*(1-k)*((1-k)*tangent(i-1)-k*tangent(i));
 }
 // A near-level ship can look diagonal on the tilted compass. Infer the
 // flip plane from the level approach; preserve signed lean past vertical.
 function landingPose(angle){
  if(!finite(angle))return null;
  const plane=compassPose(Math.max(112,angle)).bearing;
  const [x,y]=iconCamera(),b=plane/D,d=angle/D;
  const along=row=>row[0]*Math.sin(b)+row[1]*Math.cos(b);
  const turn=Math.atan2(Math.cos(d)*along(x)-Math.sin(d)*along(y),Math.sin(d)*y[2])*D;
  const lean=90-Math.max(0,turn);
  return {landing:true,angle,plane,lean,bearing:(plane+(lean<0?180:0))%360,pitch:90-Math.abs(lean)};
 }
 // Playback follows the clip clock. A future live flight has no such
 // clock alignment. Use a height-based approximation only without an icon.
 const fall=[[0,28],[105,28],[145,26],[175,23],[250,21],[350,19],[440,17],
  [600,15],[680,14],[760,13],[910,11.5],[1200,8],[2100,0],[3900,-18],[5000,-20]];
 function landing(height,met){
  if(!finite(height)||height<0||height>5000)return null;
  const t=finite(met)?met-81120:curve(fall,height);
  const angle=curve(axes,t);
  return {space:landingPose(angle),arms:curve(openings,t)};
 }
 function entryPitch(height,elapsed=600){
  const ease=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)};
  if(!finite(height))return null;
  return height<=5000?landing(height).space.pitch:40*ease(elapsed/120)*ease((height-20000)/36000);
 }
 function entryPose(angle,scale,heading,prior,previous,hull){
  // Compare the actual pixels under the level hypothesis first. An
  // entry prior must not select a steep depth branch for an equally
  // good level silhouette. Allow a little hysteresis on noisy frames.
  const level=hull?.level;
  if(level&&hull.solid&&level.score>=.73&&
     hull.score-level.score<=(previous?.levelFit ? .04 : .028)&&
     Math.abs(level.length-hull.scale)<=.21){
   return {...compassPose(angle),length:levelLength(angle),fromLength:true,
    levelFit:true,endsKnown:!!hull.endsKnown};
  }
  // Both depth branches reproject onto the same measured silhouette.
  // Prefer continuity, using pitch and ground track only as weak priors.
  const options=[1,-1].map(sign=>iconPose(angle,scale,heading,sign));
  const cost=p=>{
   const continuity=previous?.nose?1-p.nose.reduce((sum,v,i)=>sum+v*previous.nose[i],0):0;
   const bearing=finite(heading)?1-Math.cos((p.bearing-heading)/D):0;
   return 3*continuity+.25*bearing+Math.abs(p.pitch-(prior??0))/65;
  };
  return options[1]&&(!options[0]||cost(options[1])<cost(options[0]))?options[1]:options[0];
 }
 function tracker(){
  let vehicles={},clock=null;
  function clear(){vehicles={};clock=null}
  function sample(key,t,kmh,km,decimal){
   const s=vehicles[key]??={samples:[],pose:null,fit:null};
   if(![t,kmh,km].every(finite)||t<0)return;
   const current={t,v:kmh/3.6,h:km*1000,res:decimal?100:1000};
   const last=s.samples.at(-1);
   if(last&&t-last.t>5)s.samples=[];
   let p=s.samples.at(-1);
   if(p&&p.t===t)p=s.samples.at(-2);
   if(p){
    const dt=t-p.t;
    if(dt<=0||Math.abs(p.v-current.v)>140*dt+25||
     Math.abs(p.h-current.h)>Math.max(p.v,current.v)*dt+Math.max(p.res,current.res)+40)return;
   }
   if(s.samples.at(-1)?.t===t)s.samples.pop();
   s.samples.push(current);
   while(t-s.samples[0].t>(decimal?12:24))s.samples.shift();
   if(last?.t!==t)s.prior=s.fit;
  s.fit=estimate(s.samples);
  if(s.fit&&s.prior&&last&&t-last.t<=2){
   const path=.72*s.prior.path+.28*s.fit.path;
   s.fit={...s.fit,path,vz:s.fit.speed*Math.sin(path/D),horizontal:s.fit.speed*Math.cos(path/D)};
  }
  }
  function update(q,key,observed,method){
   const t=q.seconds;
   if(finite(t)){
    if(finite(clock)&&t<clock-1)clear();
    // A dropout invalidates a derivative, not the last known orientation.
    if(finite(clock)&&t>clock+5)for(const s of Object.values(vehicles)){s.samples=[];s.fit=null}
    clock=t;
   }
   if(q.dual){sample('B',t,q.speed,q.alt,q.hasDecimal);sample('S',t,q.rs,q.rh,q.rhDecimal)}
   else sample(q.right?'A':q.right===false?'S':key,t,q.speed,q.alt,q.hasDecimal);
   const s=vehicles[key]??={samples:[],pose:null,fit:null};
   // Both stages share the last stack orientation until they can be resolved.
   const stack=vehicles.A?.pose;
   if(q.dual&&key!=='A'&&!s.pose&&stack&&stack.source!=='Vertical assumption'&&finite(stack.t)&&finite(t)&&t-stack.t<=8)
    s.pose={...stack,source:'Stack at separation'};
   const returning=key==='S'&&(q.postBurn||t>1000&&finite(q.alt)&&q.alt<100);
   if(returning&&s.pose&&t-s.pose.t>2)s.pose=null;
   const last=s.pose;
   const fit=finite(t)&&s.samples.at(-1)?.t===t&&!(q.dual&&key==='A')&&(q.dual||q.right==null||key===(q.right?'A':'S'))&&
     (q.dual&&key==='S'?finite(q.rs)&&finite(q.rh):finite(q.speed)&&finite(q.alt))?s.fit:null;
   let pose;
   if(key==='A'&&!q.dual&&method!=='Marked axis'){
    // The stack icon is an axis. Resolve its two possible directions
    // against the upright launch configuration, then track continuously.
    if(finite(t)&&t<=10&&t>=-120){
     observed=null;
     pose={angle:0,source:'Vertical assumption'};
    }else if(finite(observed)){
     observed=wrap(observed);
     if(Math.abs(observed)>90)observed=wrap(observed+180);
     const dt=last&&finite(last.t)&&finite(t)?t-last.t:Infinity;
     if(last&&dt>=0&&dt<=5&&Math.abs(observed-last.angle)>10+4*dt)observed=null;
     else if(last&&dt>=0&&dt<=3)observed=last.angle+.45*(observed-last.angle);
    }
   }
   if(key==='S'&&q.landingAxis&&finite(observed)&&method!=='Marked axis'){
    // The body crosses vertical twice. Keep the signed screen angle
    // and filter only small changes so the rapid flip is not delayed.
    if(last?.space?.landing&&last.measured&&t>=last.t&&t-last.t<=1){
     const delta=observed-last.angle;
     if(Math.abs(delta)<5)observed=last.angle+delta*.56;
    }
    // After capture the icon can still drift a few pixels.
    // Suppress only that small residual tilt once the ship is supported.
    if(q.caught&&Math.abs(observed)<=5)observed=0;
    method='Webcast · landing axis';
   }
   if(key==='S'&&q.projectedAxis&&finite(observed)&&method!=='Marked axis'){
    const dt=t-last?.t,near=last?.measured&&dt>=0&&dt<=2;
    observed=wrap(observed);
    // Do not force a resolved nose into the top half of a tilted compass.
    // For an unresolved axis keep the last direction across the horizon.
    if(!q.resolvedEnds){
     const reference=near?last.angle:0;
     if(Math.abs(wrap(observed-reference))>90)observed=wrap(observed+180);
    }
    if(near){
     const delta=wrap(observed-last.angle);
     if(Math.abs(delta)>85+dt*15){
      const candidate=s.opposite;
      if(!q.resolvedEnds||!candidate||t<=candidate.t||t-candidate.t>2||
         Math.abs(wrap(candidate.angle-observed))>18){
       if(q.resolvedEnds)s.opposite={angle:observed,t};
       observed=null;
      }else s.opposite=null;
     }else{
      s.opposite=null;observed=wrap(last.angle+.72*delta);
     }
    }
    method=q.resolvedEnds?'Webcast hull · 3D est.':near?'Icon axis · tracked':'Icon axis · inferred';
   }
   if(key==='S'&&method==='Webcast icon'&&finite(observed)&&!q.projectedAxis&&
      last?.source==='Webcast icon'&&finite(t)&&t>=last.t&&t-last.t<=2){
    // Never let a weak single frame swap the engine and nose ends.
    const delta=wrap(observed-last.angle);
    if(Math.abs(delta)>130){
     const prev=s.opposite;
     const confirmed=prev&&t>=prev.t&&t-prev.t<=1&&Math.abs(wrap(observed-prev.angle))<20;
     s.opposite={angle:observed,t};
     if(!confirmed)observed=null;
    }else{
     s.opposite=null;
     if(Math.abs(delta)<20)observed=last.angle+delta*.55;
    }
   }
   if(finite(observed)){
    pose={angle:wrap(observed),source:method};
    if(q.landingAxis&&key==='S'&&method!=='Marked axis')pose.space=landingPose(pose.angle);
    if(key==='S'&&!q.projectedAxis&&method==='Webcast icon'&&q.alt>=100){
     const recent=finite(last?.face)&&t>=last.faceTime&&t-last.faceTime<=2;
     if(finite(q.face)){
      pose.face=recent?last.face+.35*wrap(q.face-last.face):q.face;
      pose.faceTime=t;
     }else if(recent){
      pose.face=last.face;pose.faceTime=last.faceTime;
     }
    }
    if(q.projectedAxis&&finite(q.axisScale)&&method!=='Marked axis'){
     pose.resolvedEnds=!!q.resolvedEnds;
     if(pose.resolvedEnds&&finite(q.face)){
      pose.face=finite(last?.face)&&t>=last.t&&t-last.t<=2?
       last.face+.35*wrap(q.face-last.face):q.face;
      pose.faceTime=t;
     }
     const prev=last?.scale;
     pose.scale=finite(prev)&&t>=last.t&&t-last.t<3?.6*prev+.4*q.axisScale:q.axisScale;
    }
   }else if(!pose&&finite(t)&&t>=-60&&t<=20&&!last?.measured){
    pose={angle:0,source:'Vertical assumption'};
   }else if(!pose&&t<500&&!(key==="A"&&last?.measured)&&fit&&fit.path>=0&&t>0&&(!last?.measured||t-last.t>3)){
    // Only use velocity as a pose proxy during ascent. It cannot resolve a
    // flip, a tail-first landing, or a sideways attitude in orbit.
    const sign=last&&Math.abs(last.angle)>5?Math.sign(last.angle):1;
    const target=sign*(90-fit.path);
    const step=key==='A'&&last?Math.min(5,Math.max(0,t-last.t)*2):Infinity;
    if(fit.path>1||!last)pose={angle:last?last.angle+Math.max(-step,Math.min(step,target-last.angle)):target,source:'Path estimate'};
   }
   if(pose)s.pose={...pose,t,measured:finite(observed)};
   const booster=vehicles[q.dual?'B':'A'];
   return {key,fit,pose:s.pose,held:!pose&&!!s.pose,boosterFit:booster?.samples.at(-1)?.t===t?booster?.fit:null};
  }
  return {update,clear,previous:key=>vehicles[key]?.pose||null};
 }
 return {tracker,spline,estimate,wrap,iconCamera,iconPose,compassPose,levelLength,entryPose,entryPitch,landingPose,landing,catchTime,railHeight,restCenter,towerCenter};
})();

// A single heading is a scenario, never a geographical fix. The pad and
// initial bearing are approximations from the bundled Flight 15 positions.
function boosterTrack(){
 const R=6371000,d=Math.PI/180,lat0=25.99683*d,lon0=-97.158038*d;
 let points=[],lastTime,turn=null;
 function reset(){points=[];lastTime=turn=null}
 function project(range,alt){
  const a=range/R,b=110*d;
  const lat=Math.asin(Math.sin(lat0)*Math.cos(a)+Math.cos(lat0)*Math.sin(a)*Math.cos(b));
  const lon=lon0+Math.atan2(Math.sin(b)*Math.sin(a)*Math.cos(lat0),Math.cos(a)-Math.sin(lat0)*Math.sin(lat));
  return {lat:lat/d,lon:lon/d,alt};
 }
 function anchor(fix){
  const {lat,lon,alt,met,speed,fit}=fix;
  const range=R*Math.hypot((lat-lat0/d)*d,(lon-lon0/d)*d*Math.cos(lat0));
  const vx=fit?.horizontal||0;
  const item={...fix,id:'booster-estimate',name:'Stack est.',dual:false,range,vx,ratio:speed?vx/speed:0,valid:met,step:0};
  if(points.at(-1)?.met===met)points.pop();
  points.push(item);lastTime=met;return item;
 }
 function push(q){
  const t=q.seconds;
  if(!Number.isFinite(t)||t< -120)return;
  if(t<lastTime-2)reset();
  if(t<lastTime)return;
  lastTime=t;
  if(q.anchor&&!q.dual)return anchor(q.anchor);
  if(!points.length&&q.seed){anchor(q.seed);lastTime=t}
  if(!(q.dual||q.right)||!Number.isFinite(q.speed)||!Number.isFinite(q.alt))return;
  const speed=q.speed/3.6,h=q.alt*1000;
  if(!points.length&&(q.dual||t>25||h>1500||speed>180))return;
  const repeat=points.at(-1)?.met===t;
  const p=points.at(repeat?-2:-1);
  if(p?.dual&&!q.dual)return;
  const dt=p?t-p.met:0;
  if(dt>95||p&&(Math.abs(speed-p.speed)>65*dt+35||Math.abs(h-p.alt)>Math.max(speed,p.speed)*dt+200))return;
  const fit=q.result.boosterFit;
  // Carry the last resolved horizontal fraction only briefly over separation.
  const valid=fit?t:p?.valid;
  const ratio=fit?fit.horizontal/fit.speed:t<=30?0:t-valid<=10?p.ratio:null;
  if(ratio===null||dt>6&&!fit)return;
  const vx=ratio*speed;
  const step=p?dt*(p.vx+vx)*.5*R/(R+(p.alt+h)*.5):0;
  if(repeat)points.pop();
  const item={gap:dt>6,bridged:dt>6||!!p?.bridged,met:t,gps:t,dual:q.dual,speed,alt:h,vx,ratio,valid,fit,step,
    name:q.dual?'Booster est.':'Stack est.',id:'booster-estimate'};
  points.push(item);
  // A possible boostback reversal requires a sustained rise after a
  // resolved horizontal minimum. Scalar gauges cannot prove reversal.
  if(q.dual&&fit&&!turn){
   const recent=points.slice(-45).filter(x=>x.dual&&x.fit);
   const min=recent.reduce((a,b)=>a.vx<b.vx?a:b);
   if(min.vx<300&&t-min.met>=4&&vx>min.vx+100&&recent.some(x=>x.met<min.met&&x.vx>min.vx+250))turn=min.met;
  }
  item.origin=p?.reference?p:p?.origin;
  function locate(x){
   const base=x.origin;
   if(!base)return project(x.range,x.alt);
   const pos=project(x.range,x.alt),start=project(base.range,0);
   return {...pos,lat:pos.lat+base.lat-start.lat,lon:pos.lon+base.lon-start.lon};
  }
  if(turn&&turn<t){
   let range=0;
   for(const x of points){if(x.reference){range=x.range;continue}range+=x.met>turn?-x.step:x.step;x.range=range;Object.assign(x,locate(x))}
  }else{item.range=(p?.range||0)+step;Object.assign(item,locate(item))}
  return item;
 }
 function forecast(){
  const p=points.at(-1),out=[];
  if(!p?.fit||p.met!==lastTime)return out;
  for(let i=0;i<=10;i++){
   const h=p.alt+p.fit.vz*i;
   if(h<0)break;
   const start=project(p.range,p.alt),pos=project(p.range+(turn?-1:1)*p.vx*i*R/(R+p.alt),h);
   out.push({...pos,lat:p.lat+pos.lat-start.lat,lon:p.lon+pos.lon-start.lon});
  }
  return out;
 }
 return {push,reset,forecast,get points(){return points},get turn(){return turn},get time(){return lastTime}};
}

// Hermite interpolation in local latitude, longitude and altitude for
// short ascent segments. Limit slopes to avoid inventing extrema.
function recordedShip(rows,t,offset=3){
 if(!Number.isFinite(t)||t<0||t>rows.at(-1)?.met)return null;
 // Empirical 3 s alignment of Flight 15 ascent HUD and the archive.
 const mission=t;
 t=Math.max(0,t-offset);
 const i=rows.findIndex(x=>x.met>=t);
 if(i<1)return null;
 const a=rows[i-1].met<0?{...rows[i-1],met:0}:rows[i-1],b=rows[i],dt=b.met-a.met;
 if(dt<=0||dt>42)return null;
 const f=(t-a.met)/dt;
 function field(k){
  const rate=(x,y)=>(k==="lon"?((y[k]-x[k]+540)%360)-180:y[k]-x[k])/(y.met-x.met);
  const slope=j=>{
   if(rows[j].met<0)return 0;
   const p=j===i?a:rows[j-1],q=rows[j],r=rows[j+1];
   if(!p||!r)return rate(a,b);
   const l=rate(p,q),h=rate(q,r);
   return l*h>0?2*l*h/(l+h):0;
  };
  const m=slope(i-1),n=slope(i),u=rate(a,b);
  const c=3*u-2*m-n,e=m+n-2*u;
  return [a[k]+dt*f*(m+f*(c+f*e)),m+f*(2*c+3*f*e)];
 }
 const [lat,n]=field('lat'),[lon,e]=field('lon'),[alt,vz]=field('alt');
 const horizontal=(6371000+alt)*Math.PI/180*Math.hypot(n,e*Math.cos(lat*Math.PI/180));
 const speed=Math.hypot(horizontal,vz);
 const bearing=(Math.atan2(e*Math.cos(lat*Math.PI/180),n)*180/Math.PI+360)%360;
 return {catchEstimate:!!(a.catchEstimate||b.catchEstimate),velocity:{horizontal,vz,bearing},lat,lon:(lon+540)%360-180,alt,met:mission,gps:mission,name:'Ship 42 · replay',speed,reference:'Flight 15 GPS interpolation',
  fit:speed>25&&t>=25?{speed,vz,horizontal,bearing,path:Math.atan2(vz,horizontal)*180/Math.PI,reference:'Flight 15 GPS interpolation'}:null};
}
