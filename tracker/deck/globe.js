// All camera vectors use an Earth-fixed frame. The GPU and canvas share
// this basis so the coastline, tower, vehicle and flight path move together.
const FlightView=(()=>{
 const d=Math.PI/180;
 function frame(lat,lon,tilt=0,heading=0){
  const a=lat*d,l=lon*d,ca=Math.cos(a),sa=Math.sin(a),cl=Math.cos(l),sl=Math.sin(l);
  const e=[-sl,cl,0],n=[-sa*cl,-sa*sl,ca],u=[ca*cl,ca*sl,sa];
  const turn=(x,y,r)=>x.map((v,i)=>v*Math.cos(r)+y[i]*Math.sin(r));
  const right=turn(e,n,-heading),forward=turn(n,e,heading);
  return [right,turn(forward,u,tilt),turn(u,forward,-tilt)];
 }
 const dot=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
 // At high altitude the ground under the screen centre can be far from
 // the vehicle. Intersect the centre ray with the same sphere as the shader.
 function surfaceCenter(frame,r,x,y){
  const a=x/r,b=y/r,c=Math.sqrt(Math.max(0,1-a*a-b*b));
  const v=frame[0].map((n,i)=>a*n+b*frame[1][i]+c*frame[2][i]);
  return {lat:Math.atan2(v[2],Math.hypot(v[0],v[1]))/d,lon:Math.atan2(v[1],v[0])/d};
 }
 function pan(lat,lon,tilt,heading,r,dx,dy){
  const x=-dx/r,y=dy/(r*Math.max(.2,Math.cos(tilt)));
  const east=x*Math.cos(heading)+y*Math.sin(heading);
  const north=-x*Math.sin(heading)+y*Math.cos(heading);
  return {lat:Math.max(-89.98,Math.min(89.98,lat+north/d)),
    lon:wrap(lon+east/(d*Math.max(.015,Math.cos(lat*d))))};
 }
 // Return a right-handed frame all the way to WebGL. Only the
 // Canvas 2D overlay has a downward-positive pixel axis.
 function modelBasis(lat,lon,camera){
  return frame(lat,lon).map(v=>camera.map(axis=>dot(v,axis)));
 }
 // Turn the viewing basis around the planetary centre, never around
 // the vehicle. Transport the screen right vector across the poles.
 function rotateEarth(lat,lon,heading,r,dx,dy){
  const [right,up,front]=frame(lat,lon,0,heading);
  const dist=Math.hypot(dx,dy);
  if(!dist||r<=0)return {lat,lon,heading};
  const a=-dx/dist,b=dy/dist,t=dist/r,c=Math.cos(t),s=Math.sin(t);
  const along=right.map((v,i)=>a*v+b*up[i]);
  const normal=front.map((v,i)=>c*v+s*along[i]);
  const east=right.map((v,i)=>v+a*((c-1)*along[i]-s*front[i]));
  const la=Math.atan2(normal[2],Math.hypot(normal[0],normal[1]))/d;
  const lo=Math.atan2(normal[1],normal[0])/d;
  const enu=frame(la,lo);
  return {lat:la,lon:lo,heading:Math.atan2(-dot(east,enu[1]),dot(east,enu[0]))};
 }
 function viewPose(follow,tilt,height,zoom){
  // Manual cameras pivot at sea level. Only chase uses vehicle altitude.
  const blend=Math.max(0,Math.min(1,(zoom-1.1)/1.7));
  const gain=follow?1+Math.max(0,height)/6371000:1;
  const angle=Math.min(tilt*blend*blend*(3-2*blend),Math.asin(.985/gain));
  return {angle,offset:Math.sin(angle)*gain};
 }
 // The point under the mouse is a ray/sphere intersection. Solve for
 // the new centre in the local ENU frame rather than adding degrees.
 function groundAt(lat,lon,heading,pose,r,x,y){
  const yc=r*pose.offset-y;
  if(!(r>0)||x*x+yc*yc>=r*r)return null;
  return surfaceCenter(frame(lat,lon,pose.angle,heading),r,x,yc);
 }
 function anchorCenter(point,heading,pose,r,x,y){
  if(!point||!(r>0))return null;
  const a=x/r,b=pose.offset-y/r,depth=1-a*a-b*b;
  if(depth<=0)return null;
  const z=Math.sqrt(depth),c=Math.cos(pose.angle),s=Math.sin(pose.angle);
  const f=b*c-z*s,u=b*s+z*c;
  const e=a*Math.cos(heading)+f*Math.sin(heading);
  const n=f*Math.cos(heading)-a*Math.sin(heading);
  const ratio=Math.sin(point.lat*d)/Math.hypot(u,n);
  if(Math.abs(ratio)>1)return null;
  const latitude=Math.asin(ratio)-Math.atan2(n,u);
  if(Math.abs(latitude)>Math.PI/2)return null;
  const delta=Math.atan2(e,u*Math.cos(latitude)-n*Math.sin(latitude));
  return {lat:latitude/d,lon:wrap(point.lon-delta/d)};
 }
 // Pick a clear rectangle for the Earth disc. The background is still
 // full bleed. Leave room for the glow and for a low orbital track.
 function hudFrame(w,h,boxes,controlsRight=0){
  if(!boxes.length)return null;
  const edge=Math.min(36,Math.max(18,w*.024));
  const left=w<=700&&!controlsRight?edge:Math.max(controlsRight+14,Math.min(86,w*.086));
  const top=Math.min(90,h*.09),bottom=h-Math.min(120,h*.113);
  const fit=(x0,y0,x1,y1)=>{
   const radius=Math.min(x1-x0,y1-y0)/2;
   return {cx:(x0+x1)/2,cy:(y0+y1)/2,limit:radius};
  };
  // A wide screen can keep Earth centered if there is already room.
  const right=Math.min(...boxes.map(b=>b.x))-edge;
  const side=fit(left,top,right,bottom);
  const base=Math.min(w*.441,h*.448);
  side.cx=Math.min(w/2,Math.max(side.cx,right-Math.min(base,side.limit)-edge));
  side.limit=Math.min(side.limit,right-side.cx);
  if(h<=w&&side.limit>0)return side;
  // In portrait, use the gap between the upper and lower instruments
  // when that makes better use of the available width.
  let y0=top,y1=bottom;
  for(const box of boxes){
   if(box.y+box.h/2<h/2)y0=Math.max(y0,box.y+box.h+edge);
   else y1=Math.min(y1,box.y-edge);
  }
  const middle=fit(left,y0,w-edge,y1);
  return middle.limit>side.limit&&middle.limit>0?middle:side.limit>0?side:null;
 }
 function hudProjection(w,h,unit,z,frame){
  const radius=unit*z;
  if(!frame)return {x:w/2,y:h/2,r:radius};
  // Preserve the original close-up scale and anchor. Blend continuously
  // so wheel/pinch can cross from orbital view to the surface.
  const overview=Math.max(unit,h*6371000/16500000);
  const t=Math.max(0,Math.min(1,(radius/overview-1)/1.7));
  const mix=1-t*t*(3-2*t);
  return {x:w/2+(frame.cx-w/2)*mix,y:h/2+(frame.cy-h/2)*mix,
   r:radius*(1-mix*Math.max(0,1-frame.limit/overview))};
 }
 return {hudFrame,hudProjection,dot,pan,frame,surfaceCenter,modelBasis,rotateEarth,viewPose,groundAt,anchorCenter};
})();
const Globe=(()=>{
 const el=$('world'),c=el.getContext('2d'),base=document.createElement('canvas'),tex=document.createElement('canvas');
 // The browser composites these three layers. Never read back the globe
 // or recreate a full-size 2D canvas while the pointer is moving.
 const sky=document.createElement('canvas');
 for(const layer of [sky,base]){
  layer.className='earthLayer';layer.setAttribute('aria-hidden','true');el.before(layer);
 }
 const gl=base.getContext('webgl2',{alpha:true,antialias:false,depth:false});
 const pi=Math.PI,d=pi/180;
 const uniforms=new Map();
 function uniform(name){
  if(!uniforms.has(name))uniforms.set(name,gl.getUniformLocation(shader,name));
  return uniforms.get(name);
 }
 let lon=-96,lat=24,zoom=1,follow=true,dirty=true,W,H,X,Y,r,scale=1,shown=null,request=0,tiles,shader,drawable=false;
 let axes=FlightView.frame(lat,lon),heading=0,orbitDrag=false;
 const dot=FlightView.dot;
 const pad={lat:25.99683,lon:-97.158038,alt:93,name:'Starbase',met:-60};
 // The resting ship axis is several metres from the launch reference.
 // Keep the structure fixed as the ship approaches it.
 const shipTower={...pad,lat:25.996882,lon:-97.158027};
 // This pin marks the launch site throughout the flight. The return
 // targets belong to the trajectory model and may be on a different coast.
 let pinSite;
 function referenceSite(){
  if(typeof MissionPlan==='undefined')return;
  const flight=shown?.current;
  const id=MissionTimeline.current()||(!Cast.linked()&&MissionPlan.flightFor(flight))||null;
  const plan=MissionPlan.get(id);
  const next=launchStandby?launchStandby.site:plan?.launch||null;
  if(next===pinSite)return;
  const pin=$('starbasePin'),home=$('starbaseHome');
  const moved=next&&(next.lat!==pinSite?.lat||next.lon!==pinSite?.lon);
  pinSite=next;
  pin.hidden=home.hidden=!next;
  const name=next?.id==='lc-39a'?'LC-39A':
   /^starbase-[12]$/.test(next?.id)?'Starbase':next?.name||'Launch site';
  pin.querySelector('span').textContent=name;
  pin.title=home.title='Center on '+name;
  pin.setAttribute('aria-label',name);home.setAttribute('aria-label',home.title);
  if(moved&&follow&&!sight&&!flight){lat=next.lat;lon=next.lon;dirty=true}
  $('padCredit').hidden=next?.id!=='lc-39a';
 }
 let chase=null,automatic=true,manualScale=1,tilt=0,focusHeight=0,frameTime=0;
 let viewingImpact=false;
 let sight=null,priorView=null,solar=[1,0,0],lit=true,solarBin=null;
 function observe(obs,center=false){
  if(!obs){
   if(priorView){({lat,lon,zoom,tilt,heading,focusHeight,automatic,follow}=priorView);priorView=null}
   sight=null;$('layout').classList.remove('sighting');
   $('autoCam').setAttribute('aria-pressed',String(automatic));
   $('focus').classList.toggle('active',follow);
  }else{
   if(!priorView){priorView={lat,lon,zoom,tilt,heading,focusHeight,automatic,follow};center=true}
   sight=obs;$('layout').classList.add('sighting');
   heading=tilt=focusHeight=0;
   if(center){const aim=obs.site||obs.current||pad;lat=aim.lat;lon=aim.lon;zoom=obs.site&&obs.current?2.65:1.28}
   $('skyMapName').textContent=obs.name;
   $('skyMapDetails').textContent=obs.caption;
  }
  dirty=true;paint()
 }
 // The observing site outlives the Sky view camera, within this tab only.
 let observingSite=null;
 function setObserver(site){
  observingSite=site;
  $('observerHome').hidden=!site;
  $('observerPin').hidden=true;
  paint();
 }
 function observerPin(){
  const pin=$('observerPin');
  if(!observingSite||sight||launchStandby&&!launchStandby.mission){if(!pin.hidden)pin.hidden=true;return}
  const [x,y,visible]=project(observingSite);
  const hide=!visible||x<5||x>W-5||y<5||y>H-5;
  if(pin.hidden!==hide)pin.hidden=hide;
  if(hide)return;
  const move='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
  if(pin.style.transform!==move)pin.style.transform=move;
  pin.classList.toggle('west',x>W-154);
  pin.classList.toggle('above',y>H-106);
 }
 $('observerHome').onclick=()=>{
  if(!observingSite||sight)return;
  detach();turnMode(false);tilt=heading=0;
  lat=observingSite.lat;lon=observingSite.lon;zoom=1.5;
  dirty=true;paint();
 };
 function drawSight(){
  const o=sight;
  if(!o.site){
   if(o.current){visibility(o.current);marker(o.current,true)}
   $('mapMessage').textContent='';return
  }
  const [x,y,vis]=project(o.site);
  if(o.current){
   visibility(o.current);
   if(o.route?.length&&$('past').getAttribute('aria-pressed')==='true'){
    path(o.route,'#102330');path(o.route,'#75dace');
    for(const [i,label] of [[0,'Start'],[o.route.length-1,'End']]){
     const a=o.route[i],[sx,sy,visible]=project(a,a.alt);
     if(visible){c.save();c.fillStyle='#effdff';c.shadowColor='#000';c.shadowBlur=5;c.font='13px system-ui';c.fillText(label,sx+6,sy-6);c.restore()}
    }
   }
   const [u,v,front]=project(o.current,o.current.alt);
   if(vis&&front){
    c.save();c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle='#06171daa';c.lineWidth=4;c.stroke();
    c.strokeStyle='#ffcd7a';c.lineWidth=1.8;c.setLineDash([6,4]);c.stroke();c.restore()
   }
   marker(o.current,true);
  }
  if(vis){
   c.save();c.shadowColor='#061621';c.shadowBlur=5;
   c.beginPath();c.arc(x,y,7,0,2*pi);c.fillStyle='#ffca70';c.fill();c.strokeStyle='#fff4cf';c.lineWidth=2;c.stroke();
   c.font='600 14px system-ui';c.fillStyle='#ffe8ba';c.textAlign='center';c.fillText('Observer',x,y+26);c.restore()
  }
  $('mapMessage').textContent=vis?'':'Use the target control to recenter';
 }
 function sunState(){
  const dated=sight?.utc??missionUnix(null);
  const now=!finite(dated)&&Cast.linked();
  const t=now?Date.now()/1000:dated;
  const prev=solarBin;
  solarBin=finite(t)?Math.floor(t/10):null;
  if(solarBin!==prev)dirty=true;
  if(finite(t))solar=Sun.vector(t);
  lit=finite(t)&&$('sunToggle').getAttribute('aria-pressed')==='true';
  const clockText=finite(t)?(now?'Now · ':'')+stamp(t*1000):'Select a dated source for sunlight';
  if($('mapClock').textContent!==clockText)$('mapClock').textContent=clockText;
  const aim=sight?sight.current:shown?.current&&(chase?.target||shown.current);
  const light=aim&&finite(t)?Sun.light(aim,solar):NaN;
  $('solarState').hidden=!finite(light);
  if(finite(light)){
   const label=light>=.999?'Sunlit':light<=.001?'In Earth’s shadow':'Partial sunlight · '+fmt(light*100)+'%';
   if($('solarState').textContent!==label)$('solarState').textContent=label;
  }
 }
 // Night shading applies only to the surface, before drawing telemetry.
 const nightTint=[10,17,26],nightGain=.40,nightColor=.45;
 $('sunToggle').onclick=()=>{
  const b=$('sunToggle');
  b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));dirty=true;paint()
 };
 // Sample solar incidence on a small grid. The canvas renderer needs
 // the same soft terminator as the shader, even at very high zoom.
 let shadeCanvas,shadeData;
 function shadeFallback(c){
  if(!lit)return;
  const fx=dot(axes[0],solar),fy=dot(axes[1],solar),front=dot(axes[2],solar);
  const w=Math.ceil(W/6),h=Math.ceil(H/6);
  if(!w||!h)return;
  shadeCanvas??=document.createElement('canvas');
  const ctx=shadeCanvas.getContext('2d');
  if(!shadeData||shadeCanvas.width!==w||shadeCanvas.height!==h){
   shadeCanvas.width=w;shadeCanvas.height=h;shadeData=ctx.createImageData(w,h);
  }
  const data=shadeData.data;
  for(let j=0,k=0;j<h;j++){
   const y=(Y-(j+.5)*H/h)/r;
   for(let i=0;i<w;i++,k+=4){
    const x=((i+.5)*W/w-X)/r;
    const sun=x*fx+y*fy+front*Math.sqrt(Math.max(0,1-x*x-y*y));
    const f=Math.max(0,Math.min(1,.5-sun/.21));
    data[k]=data[k+1]=data[k+2]=128;
    data[k+3]=255*f*f*(3-2*f);
   }
  }
  ctx.putImageData(shadeData,0,0);
  c.save();c.beginPath();c.arc(X,Y,r,0,2*pi);c.clip();
  // Neutral color blend preserves luminance without reading back satellite pixels.
  c.globalCompositeOperation='color';c.globalAlpha=1-nightColor;
  c.drawImage(shadeCanvas,0,0,W,H);
  ctx.globalCompositeOperation='source-in';
  ctx.fillStyle='rgb('+nightTint.join(',')+')';ctx.fillRect(0,0,w,h);
  ctx.globalCompositeOperation='source-over';
  c.globalCompositeOperation='source-over';c.globalAlpha=1-nightGain;
  c.drawImage(shadeCanvas,0,0,W,H);c.restore();
 }
 function viewFor(q,t){
  const h=Math.max(0,(q.alt||0)-93),s=Math.max(0,t);
  // After the split the booster reverses while the ship continues
  // downrange. Stop widening with mission time and frame the local
  // descent without tying zoom to the landing-burn pose switch.
  if(q.dual&&Number.isFinite(chase.range)){
   const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
   const mix=smooth((s-155)/80);
   const local=smooth((h-3000)/17000);
   const range=Math.max(0,chase.range);
   const approach=245+(3.3-.85*local)*h+
    range*Math.max(2.1-.45*local,2.5*H/W);
   const span=ascentSpan()*(1-mix)+Math.min(16500000,approach)*mix;
   const tilt=66-36*Math.min(1,Math.sqrt(span/15500000));
   return {span,angle:((63-33*Math.sqrt(span/15500000))*(1-mix)+tilt*mix)*d,
    groundBias:.4*mix*local};
  }
  if(chase.entry){
   const range=q.entryRange??chase.range;
   // Altitude sets the field of view, even far from the tower.
   // At the pad preserve the close catch shot and a margin for drift.
   const near=245+3.3*h+range*2.1+(h/100000)**3*15000000;
   // Widen the entry view on portrait screens to keep downrange
   // tracks readable. Fade that correction away for the final approach.
   const lateral=1+Math.min(1.3,Math.max(0,1.5*H/W-1))*Math.min(1,h/45000);
   const wide=Math.min(16500000,near,245+3.3*h+830000*lateral*(h/57000)**2.08);
   // On the last coastal approach, frame the ship and its ground
   // projection together. Blend back into the tower shot below 6 km.
   const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
   const blend=ease((46000-h)/24000)*ease((h-1500)/4500)*ease((180000-range)/110000);
   const close=Math.min(wide,245+2.25*h+1.35*range);
   let span=wide+(close-wide)*blend,groundBias=.52*blend;
   // Blend the existing approach into a two-subject shot. Leave room
   // above the nose and beneath the tower for the flight instruments.
   if(chase.returning&&!q.dual&&q.alt<5000&&range<9500){
    const mix=ease((5000-q.alt)/3700)*ease((9500-range)/6500);
    const top=Math.max(160,q.alt+27);
    const shot=top*(W<620?2.12:1.87)+range*Math.max(1.4,1.8*H/W);
    const center=top*.5-shot*(W<620?.012:.045);
    const bias=Math.max(0,Math.min(.8,1-center/Math.max(1,q.alt)));
    groundBias+=(bias-groundBias)*mix;
    span+=(shot-span)*mix;
   }
   return {span,angle:(66-36*Math.sqrt(span/16500000))*d,groundBias};
  }
  if(chase.returning){
   const span=Math.min(16500000,245+3.3*h+chase.range*2.1+Math.pow(h/100000,3)*15000000);
   return {span,angle:(66-36*Math.min(1,Math.sqrt(span/15500000)))*d};
  }
  // Orthographic vertical field in meters, from the pad to a full Earth.
  function ascentSpan(){return Math.min(16500000,420+h*3.6+Math.pow(s/145,2.65)*110000)}
  const span=ascentSpan();
  return {span,angle:(63-33*Math.min(1,Math.sqrt(span/15500000)))*d};
 }
 let instrumentFrame=null,gaugeInset=0,gaugeLeft=Infinity;
 function projection(z=zoom){
  return FlightView.hudProjection(W,H,unitRadius(),z,instrumentFrame);
 }
 function unitRadius(){return Math.min(W*(W<620?.415:.441),H*(W<620?.384:.448))}
 // Express the close limit in surface metres so desktop and mobile
 // reach the same scale. Keep the numerical guard out of normal use.
 function maxZoom(){return baseZoom({span:4})}
 function baseZoom(view){return 6371000*H/(unitRadius()*view.span)}
 // Keep presentation time separate from GPS, webcast and forecast time.
 // Interpolate received points only. New measurements replace the target
 // immediately, while the visible track catches up from its current pose.
 function launchFrames(){
  let start,goal,since=0,duration=0,lastArrival=0,channel,correction=false;
  // Keep a short queue for entry. Sampling the previous arrival interval
  // directly used to freeze motion whenever the next update was later.
  let queue=[],delay=0;
  function at(now){
   if(queue.length>1){
    const clock=now-delay;
    while(queue.length>2&&queue[1].at<=clock)queue.shift();
    const [a,b]=queue,k=Math.max(0,Math.min(1,(clock-a.at)/(b.at-a.at)));
    const mix=key=>a.p[key]+k*(b.p[key]-a.p[key]);
    return {...goal,lat:mix('lat'),lon:wrap(a.p.lon+k*wrap(b.p.lon-a.p.lon)),
     alt:mix('alt'),ascentTime:mix('ascentTime')};
   }
   if(!duration||now>=since+duration)return goal;
   const f=Math.max(0,(now-since)/duration),k=correction?f*f*(3-2*f):f;
   return {...goal,lat:start.lat+k*(goal.lat-start.lat),
    lon:wrap(start.lon+k*wrap(goal.lon-start.lon)),alt:start.alt+k*(goal.alt-start.alt),
    ascentTime:start.ascentTime+k*(goal.ascentTime-start.ascentTime)};
  }
  function add(target,now,source='cast',speed=1,entry=false){
   if(!entry||!Number.isFinite(target?.ascentTime))queue=[];
   if(!Number.isFinite(target?.ascentTime)){goal=start=null;duration=0;return}
   const same=goal&&source===channel&&target.id===goal.id&&!!target.dual===!!goal.dual;
   const gap=now-lastArrival,dt=target.ascentTime-goal?.ascentTime;
   if(entry&&same&&dt===0&&queue.length){
    // A second gauge reading at the same instant is not a new motion sample.
    queue.at(-1).p=goal=target;return;
   }
   if(same&&dt===0&&target.lat===goal.lat&&target.lon===goal.lon&&target.alt===goal.alt){
    goal=target;return;
   }
   const live=source==='live',replay=source==='plan'||source==='replay'||source==='webcastReplay';
   const initial=live&&goal?.ascentTime<=0&&target.ascentTime>0&&target.ascentTime<=45;
   const limit=replay?Math.max(.25,speed*gap*.002+0.1):live?45:2.5;
   const contiguous=same&&gap>=0&&(initial||dt>=0&&dt<=limit&&gap<(replay?500:2000));
   start=contiguous?at(now):null;
   // Measure corrections against the motion over the sample interval.
   // This also catches a lateral GPS correction at constant altitude.
   const distance=contiguous?Math.hypot(target.alt-goal.alt,(target.lat-goal.lat)*111195,
     wrap(target.lon-goal.lon)*111195*Math.cos(target.lat*Math.PI/180)):0;
   correction=!!(contiguous&&(live||source==='cast')&&
    (dt>2||distance>Math.max(60,1.7*dt*(goal.speed||goal.spd||0))));
   duration=contiguous?(correction?1450:Math.min(replay?120:1050,Math.max(50,gap))):0;
   if(entry){
    const lag=replay?135:source==='cast'&&target.frameTimed?450:1350;
    if(!contiguous||correction||delay!==lag||gap>lag||gap<=0)queue=[];
    delay=lag;
    if(!queue.length&&contiguous){
     // Resume from the currently displayed position after a late packet.
     queue.push({at:now-delay,p:start});
    }
    queue.push({at:now,p:target});
    duration=contiguous?delay:0;
   }
   since=lastArrival=now;goal=target;channel=source;
  }
  return {add,at,active:now=>duration>0&&now<since+duration};
 }
 function fly(now,target=chase?.target){
  if(!automatic||!follow||!target)return;
  const dt=V((now-frameTime)/1000,0,.12);frameTime=now;
  const f=1-Math.exp(-dt*6);
  const view=viewFor(target,target.ascentTime??chase.t);
  const goal=V(baseZoom(view)*manualScale,.62,maxZoom());
  const delta=wrap(target.lon-lon),dy=target.lat-lat;
  // Keep manual zoom centered on the vehicle, even at very high magnification.
  const bias=(view.groundBias||0)/Math.max(1,manualScale);
  const dh=target.alt*(1-bias)-focusHeight;
  const close=Math.abs(delta)+Math.abs(dy)<.0000003&&Math.abs(dh)<.08&&Math.abs(Math.log(goal/zoom))<.0005&&Math.abs(view.angle-tilt)<.0001;
  const k=close?1:f;
  if(zoom!==goal||tilt!==view.angle)dirty=true;
  // At close range even one fix of lag can put a moving vehicle off-screen.
  // The replay already interpolates the vehicle between packets. Follow
  // that exact point each frame. A second position filter here creates
  // a sawtooth offset at high time warp, even with a perfect orbit.
  const tracking=mode==='webcastReplay'||mode==='replay'||goal>12||manualScale>1.05?1:k;
  lon=wrap(lon+delta*tracking);lat+=dy*tracking;focusHeight+=dh*tracking;
  zoom*=Math.exp(Math.log(goal/zoom)*k);tilt+=(view.angle-tilt)*k;
  if(!close||delta||dy||dh||goal!==zoom||tilt!==view.angle)dirty=true;
  if(!close)paint();
 }
 // Project local east, north and up into the same orthographic camera as Earth.
 let lastNose=null;
 function scene(q){
  const anchor=q===pad&&chase?.returning&&!chase.offshore&&!chase.target.dual?shipTower:q;
  const [x,y,visible]=project(anchor,anchor.alt);
  const unit=r/6371000,margin=Math.max(100,unit*(q===pad?155:75));
  if(!visible||x< -margin||y< -margin||x>W+margin||y>H+margin)return;
  const basis=FlightView.modelBasis(anchor.lat,anchor.lon,axes);
  const xyz=(e,n,u)=>[x+unit*(e*basis[0][0]+n*basis[1][0]+u*basis[2][0]),y-unit*(e*basis[0][1]+n*basis[1][1]+u*basis[2][1])];
  function face(vertices,fill,stroke){
   c.beginPath();for(const p of vertices)c.lineTo(...xyz(...p));c.closePath();
   if(fill){c.fillStyle=fill;c.fill()}if(stroke){c.lineWidth=1;c.strokeStyle=stroke;c.stroke()}
  }
  if(q===pad){
   if(unit>.035)return Tower.draw(c,basis,x,y,unit,chase,interacting,paint);
   return;
  }
  const t=q.ascentTime??chase.t,split=chase.split;
  const boost=q.dual,ship=split!=null&&!boost;
  const scope=ship?'S':boost?'B':'A';
  const attitude=Model.attitude(scope);
  let pitch=V(attitude?.pitch??(boost&&finite(q.pose)?90-Math.abs(q.pose):chase.returning?chase.pitch:(q.fit?.path??chase.pitch??(t<5?90:0))),-90,90)*d;
  let bearing=attitude?.bearing??q.velocity?.bearing??q.fit?.bearing??110;
  // Filter the 3D nose vector, never the azimuth on its own. Close to
  // vertical the same nose can have two almost opposite headings.
  const now=performance.now(),dt=now-lastNose?.time;
  const e=Math.cos(pitch)*Math.sin(bearing*d),n=Math.cos(pitch)*Math.cos(bearing*d);
  let v=[e,n,Math.sin(pitch)];
  if(lastNose?.scope===scope&&lastNose.id===q.id&&lastNose.mode===mode&&
     dt>=0&&dt<500&&Math.abs(t-lastNose.t)<Math.max(3,dt*.002*rate)){
   const k=1-Math.exp(-dt/100);
   const blend=v.map((x,i)=>lastNose.v[i]+k*(x-lastNose.v[i]));
   const norm=Math.hypot(...blend);
   if(norm>.4&&dot(v,lastNose.v)>.25&&dot(v,lastNose.v)<.9999999){
    v=blend.map(x=>x/norm);paint();
    pitch=Math.atan2(v[2],Math.hypot(v[0],v[1]));
    bearing=Math.atan2(v[0],v[1])/d;
   }
  }
  lastNose={scope,mode,id:q.id,t,v,time:now};
  const miniature=ship&&chase.webcastPose&&zoom<3.5;
  const size=Math.max(1,(miniature?24:ship?32:boost?42:56)/(unit*(ship?52:boost?72:124)));
  const detail=tab==='flight'?Model.sprite(basis,scope,bearing,90-pitch/d,interacting):null;
  const nose=xyz(Math.cos(pitch)*Math.sin(bearing*d),Math.cos(pitch)*Math.cos(bearing*d),Math.sin(pitch));
  const label={azimuth:attitude?.bearing,elevation:attitude?.pitch??(finite(q.fit?.path)||chase.returning||t<=0?pitch/d:null),
    dx:(nose[0]-x)/unit,dy:(nose[1]-y)/unit,source:attitude?.source};
  if(detail){
   const length=ship?52.1:boost?72.3:124.4;
   const pixels=Math.max(miniature?44:ship?84:112,unit*length);
   const w=detail.size*pixels/length,h=w;
   c.save();c.translate(x,y);c.rotate(detail.turn);
   if(!interacting&&w<2*W){c.shadowColor='rgba(0,6,17,.9)';c.shadowBlur=7}
   c.drawImage(detail.canvas,-w/2,-h/2,w,h);
   if(!interacting&&w<2*W){c.shadowColor='rgba(175,225,245,.7)';c.shadowBlur=2.5;
   c.drawImage(detail.canvas,-w/2,-h/2,w,h)}
   c.restore();return label;
  }
  const profile=ship?[[ -26,4.5],[6,4.5],[15,3.8],[22,2],[26,0]]:boost?[[-36,4.5],[36,4.5]]:[[-62,4.5],[10,4.5],[11,4.25],[12,4.5],[42,4.5],[52,3.6],[59,1.8],[62,0]];
  const point=([z,radius],a)=>{
   const side=radius*Math.cos(a),b=radius*Math.sin(a);
   const forward=z*Math.cos(pitch)+side*Math.sin(pitch);
   return [size*(forward*Math.sin(bearing*d)-b*Math.cos(bearing*d)),
    size*(forward*Math.cos(bearing*d)+b*Math.sin(bearing*d)),size*(z*Math.sin(pitch)-side*Math.cos(pitch))];
  };
  if(!boost){
   const base=ship?-26:10;
   for(const a of [0,pi]){
    for(const [z,len,w] of [[base,16,10],[base+34,9,7.5]]){
     face([point([z,3],a),point([z+1,w],a),point([z+len*.45,w],a),point([z+len,3],a)],'#8296a5','#cddde5');
    }
   }
  }
  for(let i=1;i<profile.length;i++)for(let j=0;j<16;j++){
   const a=j*pi/8,b=a+pi/8;
   const side=Math.cos((a+b)/2),back=Math.sin((a+b)/2);
   const along=basis[0][2]*Math.sin(bearing*d)+basis[1][2]*Math.cos(bearing*d);
   const cross=-basis[0][2]*Math.cos(bearing*d)+basis[1][2]*Math.sin(bearing*d);
   if(back*cross+side*(Math.sin(pitch)*along-Math.cos(pitch)*basis[2][2])<0)continue;
   const k=85+Math.round(158*Math.pow(Math.max(0,Math.cos(a-4.1)),2));
   face([point(profile[i-1],a),point(profile[i-1],b),point(profile[i],b),point(profile[i],a)],'rgb('+k+','+(k+8)+','+(k+13)+')');
  }
  return label;
 }
 function project(q,alt=0){
   const a=q.lat*d,l=q.lon*d,ca=Math.cos(a);
   const v=[ca*Math.cos(l),ca*Math.sin(l),Math.sin(a)];
   const z=dot(axes[2],v),m=1+Math.max(0,alt||0)/6371000;
   return [X+r*m*dot(axes[0],v),Y-r*m*dot(axes[1],v),z>=0||m*m*(1-z*z)>1.00001,z]
 }
// Keep a global base texture. At higher magnification render a cropped
// geographic texture centered on the visible hemisphere, with a pan margin.
let features=null,fineTex=null,patch=null,pending=0,loading=false,retryAt=0;
const local=document.createElement('canvas');
function geographicWindow(){
 const corner=Math.hypot(W,H)*(tilt?1.7:1)+focusHeight*r/6371000;
 const arc=Math.asin(Math.min(1,corner/r));
 const dx=arc+Math.abs(lat*d)>=pi/2?180:Math.asin(Math.min(1,Math.sin(arc)/Math.cos(lat*d)))/d;
 const dy=arc/d;
 return {dx,dy,south:Math.max(-90,lat-dy),north:Math.min(90,lat+dy)}
}
function scheduleDetail(){
 if(zoom<1.9||interacting)return;
 if(!features){
  if(loading||Date.now()<retryAt)return;
  loading=true;
  fetch('/map-land-detail.json').then(res=>{if(!res.ok)throw Error();return res.json()}).then(fc=>{
   features=fc.features.filter(f=>f.geometry.type==='Polygon').sort((a,b)=>+a.properties.water- +b.properties.water);
   dirty=true;paint();
  }).catch(()=>{retryAt=Date.now()+30000}).finally(()=>{loading=false});
  return;
 }
 if(!drawable||pending)return;
 const v=geographicWindow();
 if(patch&&(patch.w===360||Math.abs(wrap(lon-patch.lon))+v.dx<=patch.w*.49)&&v.north<=patch.north+.001&&v.south>=patch.south-.001&&r*scale<patch.radius*1.36)return;
 pending=setTimeout(()=>{
  pending=0;if(zoom<1.9||!drawable||interacting)return;
  const a=geographicWindow(),w=Math.min(360,2.86*a.dx),h=Math.min(180,2.86*a.dy);
  const cy=V(lat,-90+h/2,90-h/2),north=cy+h/2,south=cy-h/2;
  const west=lon-w/2,east=lon+w/2,radius=r*scale;
  const size=n=>Math.min(3072,gl.getParameter(gl.MAX_TEXTURE_SIZE),Math.max(256,64*Math.ceil(n/64)));
  local.width=size(w*d*radius*1.08*Math.cos(Math.max(0,Math.abs(cy)-h/2)*d));
  local.height=size(h*d*radius*1.08);
  const sx=local.width/w,sy=local.height/h,g=local.getContext('2d',{alpha:false});
  g.fillStyle='#000';g.fillRect(0,0,local.width,local.height);
  g.lineWidth=Math.max(1,Math.min(2.2,scale));g.strokeStyle='#53df69';g.lineJoin='round';
  for(const f of features){
   const [left,bottom,right,top]=f.bbox;
   if(bottom>north||top<south)continue;
   for(let i=Math.ceil((west-right)/360);i<=Math.floor((east-left)/360);i++){
    const x0=i*360-west;
    g.beginPath();
    for(let ring of f.geometry.coordinates){
     for(let j=0;j<ring.length;j++){
      const x=(ring[j][0]+x0)*sx,y=(north-ring[j][1])*sy;
      if(!j)g.moveTo(x,y);else g.lineTo(x,y);
     }
     g.closePath();
    }
    g.fillStyle=f.properties.water?'#000':'#f00';g.fill('evenodd');g.stroke();
   }
  }
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,fineTex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,w===360?gl.REPEAT:gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,local);gl.activeTexture(gl.TEXTURE0);
  patch={lon:wrap(lon),w,h,north,south,radius,sx,sy};
  dirty=true;paint()
 },85)
}
const layers=[.105,.009].map((width,i)=>({width,i,asset:i?4:0}));
let fadePending=false;
function fadeIn(time,duration=420){
 const t=V((performance.now()-time)/duration,0,1);
 if(t<1)fadePending=true;
 return t*t*(3-2*t);
}
// Assemble the visible Web Mercator tiles offscreen. Keep the previous
// complete image until its replacement can be swapped in one upload.
// Longitudes stay continuous around the camera. Wrap only at the tile
// service boundary, so crossing 180 degrees never requests the whole world.
let regionTex,oldTex,region=null,previous=null,inFlight=null,waitRegion=0,failedUntil=0;
let worldStart=0;
let gulfTex,gulf=null,gulfBusy=false,gulfRetry=0;
// NASA Black Marble 2016, 0.1 degree grid. Only the bright red-channel
// signal is retained so the composite cannot replace terrain or tint oceans.
let lightTex,lightPhoto,lightStart,lightBusy=false,lightRetry=0;
async function loadLights(){
 if(lightBusy||performance.now()<lightRetry)return;
 lightBusy=true;
 try{
  const img=await loadPhoto('/lights.jpg');
  if(!img)return;
  const buf=document.createElement('canvas');
  buf.width=img.width;buf.height=img.height;
  buf.getContext('2d').drawImage(img,0,0);
  lightPhoto=uploadPhoto(buf,gl?.TEXTURE9,lightTex);
  lightStart=performance.now();dirty=true;paint();
 }finally{lightBusy=false;lightRetry=performance.now()+30000}
}
function lightStrength(){
 if(!lit||r>=4200)return 0;
 if(!lightPhoto){if(!gl||drawable)loadLights();return 0}
 const t=V((4200-r)/2600,0,1);
 return fadeIn(lightStart,650)*t*t*(3-2*t);
}
let worldTex,worldPhoto=null,worldBusy=false,worldRetry=0;
let capTex,capPhoto=null,capSide=0,capBusy=false,capRetry=0;
let ground={lon,lat};
const imageryCache=new Map();
function regionWindow(lat,lon,r,W,H,tilt,footprint=null){
 const m=Math.max(.086,Math.cos(lat*d));
 const starbase=Math.abs(lat-25.99683)<.13&&Math.abs(lon+97.158038)<.15;
 let z=V(Math.round(Math.log2(2*pi*r*m/256)),2,starbase?19:17);
 if(footprint){
  const {west,east,north,south}=footprint;
  // Keep one tile of motion margin. Limit memory even at high latitudes
  // or when a very wide display includes the limb of Earth.
  // Keep the extra detail level on wide, near-ground views. Bound
  // texture area separately to avoid 4K or oblique-view allocation spikes.
  const wide=W>=1600&&r>12000;
  const span=Math.max(east-west,south-north);
  while(z>2&&(span*2**z>(wide?10:6)||
   ((east-west)*2**z+3)*((south-north)*2**z+3)>120))z--;
  const n=2**z,x=Math.floor(west*n)-1,y=Math.floor(north*n)-1;
  const w=Math.ceil(east*n)-x+1,h=Math.ceil(south*n)-y+1;
  return {x,y,w,h,z,n,footprint,cx:(east+west)*n/2,cy:(south+north)*n/2};
 }
 const n=2**z,px=2*pi*r*m/n;
 const cx=(lon/360+.5)*n,cy=mercatorY(lat)*n;
 const half=Math.max(W,H)/px;
 const w=V(Math.ceil(half)+3,4,9),h=V(Math.ceil(Math.max(H,Math.min(W,1.4*H))/(px*Math.max(.36,Math.cos(tilt))))+3,4,9);
 const x=Math.round(cx-w/2),y=Math.round(cy-h/2);
 return {x,y,w,h,z,n,cx,cy};
}
function mercatorY(lat){
 return V(.5-Math.asinh(Math.tan(V(lat,-85.05112878,85.05112878)*d))/(2*pi),0,1);
}
function nearX(u,center){return u+Math.round(center-u)}
function tileKey(z,x,y){
 const n=2**z;
 return z+'/'+V(y,0,n-1)+'/'+((x%n+n)%n);
}
function regionalImage(z,x,y){
 const key=tileKey(z,x,y);
 if(imageryCache.has(key)){
  const hit=imageryCache.get(key);
  imageryCache.delete(key);imageryCache.set(key,hit);
  return hit;
 }
 const promise=loadPhoto('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+key+'?blankTile=false',4500)
  .then(image=>{if(!image)imageryCache.delete(key);return image});
 imageryCache.set(key,promise);
 if(imageryCache.size>144)imageryCache.delete(imageryCache.keys().next().value);
 return promise;
}
function loadPhoto(url,timeout=8500){
 return new Promise(resolve=>{
  const image=new Image();image.crossOrigin='anonymous';image.decoding='async';
  image.referrerPolicy='no-referrer';
  const timer=setTimeout(()=>{image.src='';resolve(null)},timeout);
  image.onload=()=>{clearTimeout(timer);resolve(image)};
  image.onerror=()=>{clearTimeout(timer);resolve(null)};
  image.src=url;
 });
}
function viewport(){
 let west=Infinity,east=-Infinity,north=1,south=0;
 const center=ground.lon/360+.5;
 // Include the center even if all four corners are above the horizon.
 for(let i=0;i<=8;i++)for(let j=0;j<=8;j++){
  if(i&&i<8&&j&&j<8&&i!==4&&j!==4)continue;
  const x=W*i/8-X,y=Y-H*j/8;
  if(x*x+y*y>=r*r)continue;
  const q=FlightView.surfaceCenter(axes,r,x,y);
  const u=nearX(q.lon/360+.5,center),v=mercatorY(q.lat);
  west=Math.min(west,u);east=Math.max(east,u);north=Math.min(north,v);south=Math.max(south,v);
 }
 return east>west&&south>north?{west,east,north,south}:null;
}
function neededRegion(){
 return regionWindow(ground.lat,ground.lon,r,W,H,tilt,viewport());
}
function covers(a,b){
 if(!a||a.z!==b.z)return false;
 const shift=Math.round((a.cx-b.cx)/b.n)*b.n;
 if(!b.footprint)return a.x===b.x+shift&&a.y===b.y&&a.w===b.w&&a.h===b.h;
 const {west,east,north,south}=b.footprint;
 return west*a.n+shift-a.x>=.55&&a.x+a.w-east*a.n-shift>=.55&&north*a.n-a.y>=.55&&a.y+a.h-south*a.n>=.55;
}
function uploadPhoto(canvas,unit,texture){
 if(!drawable){
  const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  return {pixels:new Uint32Array(pixels.buffer),w:canvas.width,h:canvas.height};
 }
 gl.activeTexture(unit);gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
 gl.generateMipmap(gl.TEXTURE_2D);gl.activeTexture(gl.TEXTURE0);
 return true;
}
// Draw the area under the camera first. Group child tiles by their
// coarser parents for a fast, geographically registered first pass.
function previewWindow(a){
 const scale=2**Math.min(2,a.z-2);
 const x=Math.floor(a.x/scale),y=Math.floor(a.y/scale);
 return {x,y,w:Math.ceil((a.x+a.w)/scale)-x,h:Math.ceil((a.y+a.h)/scale)-y,
  n:a.n/scale,z:a.z-Math.log2(scale),cx:a.cx/scale,cy:a.cy/scale,preview:true};
}
function tileOrder(a){
 const cx=(a.cx??a.x+a.w/2)-a.x-.5,cy=(a.cy??a.y+a.h/2)-a.y-.5;
 const dist=k=>(k%a.w-cx)**2+(Math.floor(k/a.w)-cy)**2;
 return Array.from({length:a.w*a.h},(_,i)=>i).sort((i,j)=>dist(i)-dist(j));
}
// The Esri Gulf strip at z12, row 1742 has opaque black/white bands
// even in its z13 children. Use the clean water of its z11 parent.
// This is an offshore coverage exception, not a land/sea color test.
function tileSources(z,x,y){
 const n=2**z,dx=((x%n)+n)%n,scale=n/4096;
 const offshore=z>=12&&Math.floor(dx/(2*scale))===472&&Math.floor(y/scale)===1742;
 const start=offshore?z-11:0;
 const levels=[];
 for(let l=start;l<=Math.min(z-2,start+2);l++){
  const f=2**l,tx=Math.floor(dx/f),ty=Math.floor(y/f),size=256/f;
  levels.push({z:z-l,tx,ty,sx:(dx-tx*f)*size,sy:(y-ty*f)*size,size});
 }
 return levels;
}
// Feather adjacent offshore tiles into the same parent. Coordinates are
// in the z12 grid so boundaries remain stationary during zooms and pans.
async function blendGulfWater(ctx,z,x,y,i,j){
 if(z<12)return;
 const scale=2**(z-12),tx=((x%2**z)+2**z)%2**z,u=tx/scale,v=y/scale;
 if(u>=947||u+1/scale<=943||v>=1744||v+1/scale<=1741||
    u>=944&&u<946&&v>=1742&&v<1743)return;
 const f=scale*2,px=Math.floor(tx/f),py=Math.floor(y/f);
 const parent=await regionalImage(11,px,py);
 if(!parent)return;
 const buf=document.createElement('canvas');buf.width=buf.height=256;
 const g=buf.getContext('2d'),size=256/f;
 g.drawImage(parent,(tx%f)*size,(y%f)*size,size,size,0,0,256,256);
 g.globalCompositeOperation='destination-in';
 for(const [start,end,axis] of [[943,947,u],[1741,1744,v]]){
  const horiz=start===943;
  const ramp=g.createLinearGradient(0,0,horiz?256:0,horiz?0:256);
  for(let k=0;k<=8;k++){
   const t=axis+k/(8*scale),a=V(Math.min(t-start,end-t),0,1);
   ramp.addColorStop(k/8,'rgba(0,0,0,'+a*a*(3-2*a)+')');
  }
  g.fillStyle=ramp;g.fillRect(0,0,256,256);
 }
 ctx.drawImage(buf,i*256,j*256);
}
async function buildMosaic(a,unit,texture,job=null){
 const buf=document.createElement('canvas');buf.width=a.w*256;buf.height=a.h*256;
 const ctx=buf.getContext('2d'),order=tileOrder(a);
 // A margin timeout must not hold up an already complete viewport.
 const inner=k=>k%a.w>0&&k%a.w<a.w-1&&k>=a.w&&k<a.w*(a.h-1);
 const core=order.filter(inner).length;
 if(!a.preview)order.sort((i,j)=>Number(inner(j))-Number(inner(i)));
 let coreReady=0,reveal=0;
 let next=0,stale=false,loaded=0;
 const current=()=>!job||inFlight===job&&!job.done&&inRegion()&&covers(job,neededRegion());
 // A fast pan should not queue hundreds of obsolete requests. Missing
 // high-resolution tiles can borrow the matching quadrant of a parent.
 async function read(){
  while(next<a.w*a.h&&!stale){
   if(interacting)await afterGesture();
   if(!current()){stale=true;return}
   const k=order[next++],i=k%a.w,j=Math.floor(k/a.w);
   const x=a.x+i,y=V(a.y+j,0,a.n-1);
   for(const {z,tx,ty,sx,sy,size} of tileSources(a.z,x,y)){
    const image=await regionalImage(z,tx,ty);
    if(stale)return;
    if(!image){
     if(!current()){stale=true;return}
     if(a.preview)break;
     continue;
    }
    ctx.drawImage(image,sx,sy,size,size,i*256,j*256,256,256);
    if(a.z>=12&&z>11)await blendGulfWater(ctx,a.z,x,y,i,j);
    loaded++;
    if(!a.preview&&job&&inner(k)&&++coreReady===core){
     reveal=setTimeout(()=>{
      if(current()&&!interacting)commit({...a,partial:true});
     },125);
    }
    break;
   }
  }
 }
 try{await Promise.all(Array.from({length:a.preview?4:job?8:3},read))}
 finally{clearTimeout(reveal)}
 if(interacting)await afterGesture();
 if(stale||!current())return false;
 if(a.preview&&region?.partial&&region.z===job?.z)return false;
 if(!loaded||job&&!a.preview&&coreReady<core)throw Error('Incomplete imagery for this view');
 commit(a);
 return true;
 function commit(a){
  if(job){
   // Swap the backing textures only after decoding. The outgoing map
   // stays anchored to its original geographic bounds during the fade.
   if(drawable){
    [oldTex,regionTex]=[regionTex,oldTex];
    gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,oldTex);
    gl.activeTexture(gl.TEXTURE0);
   }
   a.photo=uploadPhoto(buf,gl?.TEXTURE6,regionTex);
   previous=region;region=a;
   // Do not restart a fade when only the outer margin has changed.
   if(previous?.partial&&previous.x===a.x&&previous.y===a.y&&previous.z===a.z)
    a.readyAt=previous.readyAt;
  }else a.photo=uploadPhoto(buf,unit,texture);
  a.readyAt??=performance.now();
  dirty=true;paint();
 }
}
// An equirectangular backdrop also covers the polar caps outside Web Mercator.
async function worldBackdrop(){
 if(worldPhoto||worldBusy||performance.now()<worldRetry)return;
 worldBusy=true;
 try{
  const url='https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&STYLES=&FORMAT=image/jpeg&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=2048&HEIGHT=1024';
  const hd=url.replace('2048&HEIGHT=1024','4096&HEIGHT=2048');
  // Show the smaller cached Earth as soon as possible. Upgrade in place
  // without fading back to the silhouette when the larger texture arrives.
  const full=loadPhoto('/earth-hd.jpg',4700).then(img=>img||loadPhoto(hd,5500));
  const basic=loadPhoto('/earth-base.jpg',3500).then(img=>img||loadPhoto(url));
  const first=await Promise.race([full,basic]);
  if(first&&first.naturalWidth<4096){
   const bg=document.createElement('canvas');bg.width=first.naturalWidth;bg.height=first.naturalHeight;
   bg.getContext('2d').drawImage(first,0,0);
   worldPhoto=uploadPhoto(bg,gl?.TEXTURE4,worldTex);worldStart=performance.now();dirty=true;paint();
  }
  const image=await full||(!worldPhoto&&await basic);
  if(!image&&worldPhoto)return;
  if(!image)throw Error('No global backdrop');
  const buf=document.createElement('canvas');buf.width=image.naturalWidth;buf.height=image.naturalHeight;
  buf.getContext('2d').drawImage(image,0,0);
  if(!worldPhoto)worldStart=performance.now();
  worldPhoto=uploadPhoto(buf,gl?.TEXTURE4,worldTex);
 }catch{worldRetry=performance.now()+30000}
 finally{worldBusy=false;dirty=true;paint()}
}
// EPSG:3413 (north) and EPSG:3031 (south). Project directly from
// the Earth normal, avoiding undefined longitude at the pole.
function polarUV(x,y,z){
 const north=z>=0,s=Math.abs(z),e=.081819190843;
 const k=(north?12330389.1844:12367396.2185)/((north?3600000:5600000)*(1+s))*
  Math.pow((1+e*s)/(1-e*s),e/2);
 return north?[.5+k*(x+y)*Math.SQRT1_2,.5+k*(x-y)*Math.SQRT1_2]:[.5+k*y,.5-k*x];
}
function capStrength(){return V((Math.abs(ground.lat)-38)/24,0,1)}
async function polarBackdrop(side){
 if(capBusy||capSide===side||performance.now()<capRetry)return;
 capBusy=true;
 try{
  const crs=side>0?3413:3031,extent=side>0?1800000:2800000;
  const url='https://gibs.earthdata.nasa.gov/wms/epsg'+crs+'/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&STYLES=&FORMAT=image/jpeg&CRS=EPSG:'+crs+'&BBOX='+[-extent,-extent,extent,extent].join(',')+'&WIDTH=1536&HEIGHT=1536';
  const image=await loadPhoto(url);
  if(!image)throw Error('No polar imagery');
  const buf=document.createElement('canvas');buf.width=buf.height=1536;
  buf.getContext('2d').drawImage(image,0,0);
  capPhoto=uploadPhoto(buf,gl?.TEXTURE5,capTex);capSide=side;
 }catch{capRetry=performance.now()+30000}
 finally{capBusy=false;dirty=true;paint()}
}
// The launch corridor needs much finer detail than a stretched global
// texture. One georeferenced image spans Texas, Mexico and the Caribbean
// and remains stable even when a replay changes tile level every second.
async function gulfBackdrop(){
 if(gulf||gulfBusy||performance.now()<gulfRetry)return;
 gulfBusy=true;
 try{
  const image=await loadPhoto('/earth-gulf.jpg',5500)||await loadPhoto("https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_ShadedRelief_Bathymetry&STYLES=&FORMAT=image/jpeg&CRS=EPSG:4326&BBOX=0,-123,48,-51&WIDTH=3072&HEIGHT=2048");
  if(!image)throw Error('No Gulf backdrop');
  const buf=document.createElement('canvas');buf.width=3072;buf.height=2048;
  buf.getContext('2d').drawImage(image,0,0,buf.width,buf.height);
  gulf={photo:uploadPhoto(buf,gl?.TEXTURE7,gulfTex),readyAt:performance.now()};
 }catch{gulfRetry=performance.now()+30000}
 finally{gulfBusy=false;dirty=true;paint()}
}
function gulfMix(){
 return gulf?fadeIn(gulf.readyAt)*V((zoom-1.05)/1.05,0,1):0;
}
function sampleWindow(a){
 if(!a)return null;
 const x=nearX(.5+ground.lon/360,a.cx/a.n)*a.n-a.x;
 const y=mercatorY(ground.lat)*a.n-a.y;
 return x>=0&&x<=a.w&&y>=0&&y<=a.h?[x/a.w,y/a.h]:null;
}
async function refreshRegion(){
 waitRegion=0;
 if(interacting||inFlight||!inRegion())return;
 const a=neededRegion();
 if(!region?.partial&&covers(region,a))return;
 inFlight=a;
 if(a.z>4&&(!sampleWindow(region)||Math.abs(region.z-a.z)>2)){
  buildMosaic(previewWindow(a),null,null,a).catch(()=>{});
 }
 try{
  await buildMosaic(a,null,null,a);
 }catch{if(a===inFlight){
  failedUntil=performance.now()+5000;
  setTimeout(()=>{dirty=true;paint()},5100);
 }}
 finally{
  a.done=true;
  if(inFlight===a)inFlight=null;
  dirty=true;paint();
 }
}
function inRegion(){
 return zoom>3&&Math.abs(ground.lat)<85.05112878;
}
function worldMix(){
 return worldPhoto?fadeIn(worldStart,600)*(.76+.24*V((zoom-1)/3,0,1)):0;
}
function regional(){
 if(!worldPhoto)worldBackdrop();
 if(!interacting&&ground.lon> -130&&ground.lon< -44&&ground.lat> -8&&ground.lat<56&&
   (zoom>1.3||chase||Math.abs(ground.lon-pad.lon)<10))gulfBackdrop();
 if(!interacting&&Math.abs(ground.lat)>45)polarBackdrop(Math.sign(ground.lat));
 let weight=0,oldWeight=0;
 if(inRegion()){
  const a=neededRegion();
  if(inFlight&&!covers(inFlight,a))inFlight=null;
  if((region?.partial||!covers(region,a))&&!interacting&&!inFlight&&!waitRegion&&performance.now()>failedUntil)
   waitRegion=setTimeout(refreshRegion,45);
 }
 const extent=V((zoom-2.25)/2.5,0,1);
 const at=sampleWindow(region),prior=sampleWindow(previous);
 if(at&&extent){
  const mix=fadeIn(region.readyAt);
  weight=extent*mix;
  if(prior&&mix<1)oldWeight=extent;
  if(drawable){
   gl.uniform2f(uniform('tileCenter'),...at);
   gl.uniform4f(uniform('regionUV'),region.x,region.y,region.n/region.w,region.n/region.h);
   gl.uniform1f(uniform('tileCount'),region.n);
   if(oldWeight){
    gl.uniform1f(uniform('oldCount'),previous.n);
    gl.uniform2f(uniform('oldCenter'),...prior);
    gl.uniform4f(uniform('oldUV'),previous.x/previous.n,previous.y/previous.n,
     previous.n/previous.w,previous.n/previous.h);
   }
  }
 }
 if(drawable){
  gl.uniform1f(uniform('oldWeight'),oldWeight);
  gl.uniform1f(uniform('satWeight'),weight);
  gl.uniform1f(uniform('worldWeight'),worldMix());
  gl.uniform1f(uniform('capSide'),capSide);
  gl.uniform1f(uniform('capWeight'),capStrength());
 }
 return weight;
}
function credits(sat,us){
 $('mapPanel').classList.toggle('polarView',Math.abs(ground.lat)>54);
 const names=[];
 if(sat)names.push('Esri · Vantor · Earthstar Geographics · GIS User Community');
 if(us)names.push('USGS / USDA · The National Map');
 if(worldPhoto||gulf||capSide&&capStrength())names.push('NASA GIBS');
 if(lightPhoto&&lit&&r<4200)names.push('NASA Black Marble 2016');
 const credit=$('imageCredit'),label=names.join(' · ');
 credit.hidden=!label;
 if(credit.textContent!==label)credit.textContent=label;
}
function requestPad(nearby,padDistance,warm=false){
 if(nearby&&!interacting){
  const span=Math.max(W,H)/r/d*1.5;

  for(const layer of layers){
   if(layer.requested||performance.now()<layer.retry)continue;
   if(!warm&&(padDistance>layer.width||span>layer.width*6))continue;
   layer.requested=true;
   const img=new Image();
   const src='/starbase-'+layer.asset+'.jpg?r=4';
   img.onerror=()=>{
    if(!img.src.includes('base=1'))img.src=src+'&base=1';
    else{layer.requested=false;layer.retry=performance.now()+30000}
   };
   img.decoding="async";img.fetchPriority=layer.i===1?"high":"auto";
   img.onload=async()=>{
    if(interacting)await afterGesture();
    if(!img.src.includes('base=1')){
     const tile=document.createElement('canvas');tile.width=tile.height=8;
     const ctx=tile.getContext('2d');ctx.drawImage(img,0,0,8,8);
     const px=ctx.getImageData(0,0,8,8).data;
     if(px.filter((v,i)=>i%4!==3&&v>5&&v<250).length<15){img.onerror();return}
    }
    layer.readyAt=performance.now();
    if(!drawable){layer.image=maskedPhoto(img);layer.ready=true;dirty=true;paint();return}
    gl.activeTexture(gl.TEXTURE2+layer.i);
    gl.bindTexture(gl.TEXTURE_2D,layer.tex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.generateMipmap(gl.TEXTURE_2D);gl.activeTexture(gl.TEXTURE0);
    layer.ready=true;dirty=true;paint()
   };
   img.src=src;
  }
 }
}
function raster(){
 ground=FlightView.surfaceCenter(axes,r,W/2-X,Y-H/2);
 // Subtract the texture origins in double precision before sending
 // offsets to the GPU. At metre scales Earth coordinates exceed float resolution.
 const enu=FlightView.frame(ground.lat,ground.lon),cosine=dot(axes[2],enu[2]);
 if(zoom>500&&cosine>.15&&Math.abs(ground.lat)<85.052){
  gl.uniform4f(uniform('localCenter'),ground.lon-pad.lon,pad.lat-ground.lat,dot(axes[1],enu[2]),cosine);
  gl.uniform4f(uniform('localAxes'),dot(axes[0],enu[0]),-dot(axes[0],enu[1]),1/Math.cos(ground.lat*d),Math.tan(ground.lat*d));
  gl.uniform2f(uniform('screenCenter'),base.width*.5,base.height*.5);
 }else gl.uniform4f(uniform('localCenter'),0,0,0,0);
 const padDistance=Math.hypot(ground.lat-pad.lat,wrap(ground.lon-pad.lon));
 gl.uniform1f(uniform('gulfWeight'),gulfMix());
 const sat=regional();
 const nearby=padDistance<.17&&zoom>65;
 const warm=follow&&automatic&&chase&&!chase.target.dual&&
   (chase.t>=-60&&chase.t<=60||chase.returning&&chase.range<95000);
 requestPad(nearby||warm,padDistance,warm);
 if(warm)Tower.preload(paint);
 credits(sat,nearby&&layers.some(l=>l.ready&&(!sat||l.i<2&&padDistance<l.width*.5)));
 gl.uniform2fv(uniform('rasterWeight'),layers.map(l=>nearby&&l.ready?fadeIn(l.readyAt)*V((zoom-65)/60,0,1):0));
 if((!sat&&!nearby)||zoom<9)scheduleDetail();
}
function detailUniforms(){
 raster();
 const put=n=>uniform(n);
 const grid=[.1,.25,.5,1,2,5,10,15,30,45,90].find(v=>v*d*r>=78)||90;
 gl.uniform1f(put('stepRad'),grid*d);
 let blend=0;
 if(patch){
  gl.uniform4f(put('bounds'),patch.lon,patch.north,patch.w,patch.h);
  blend=V(Math.min((zoom-1.9)/.65,(patch.sy-10)/4,(patch.sx/Math.max(.12,Math.cos(lat*d))-10)/4),0,1);
 }
 gl.uniform1f(put('detailWeight'),blend);
}
 // The ground footprint is a spherical cap. Its rim is tangent to the
 // sightline from the vehicle. Clip the back of the rim at Earth's limb.
 function visibility(v){
  const el=$('visibilityRange'),button=$('visibility');
  const enabled=button.getAttribute('aria-pressed')==='true';
  if(!enabled||!v||!finite(v.alt)||v.alt<=0){
   el.textContent=enabled&&v?'Visibility requires positive altitude':'';
   return;
  }
  const earth=6371000,alpha=Math.acos(earth/(earth+v.alt)),km=earth*alpha/1000;
  const message=(v.stale?'Held · ':'')+fmt(km,km<100?1:0)+' km visibility radius';
  if(el.textContent!==message)el.textContent=message;
  el.classList.toggle('held',!!v.stale);
  const [px,py,,z]=project(v);
  const rho=Math.hypot(px-X,py-Y)/r,rot=Math.atan2(py-Y,px-X);
  const sa=Math.sin(alpha),ca=Math.cos(alpha);
  // A close-up can be completely inside the footprint. Do not rasterize
  // an enormous offscreen ellipse when its edge cannot enter the view.
  if(z>0&&r*sa>Math.max(W,H)){
   let inside=true;
   for(const x of [-X,W-X])for(const y of [-Y,H-Y]){
    const z2=1-(x*x+y*y)/(r*r);
    if(z2<0||((px-X)*x+(py-Y)*y)/(r*r)+z*Math.sqrt(z2)<ca)inside=false;
   }
   if(inside){
    c.save();c.fillStyle=v.stale?'rgba(255,182,107,.025)':'rgba(133,239,174,.025)';
    c.fillRect(0,0,W,H);c.restore();return;
   }
  }
  const limit=z*ca/Math.max(1e-14,rho*sa);
  if(limit<=-1)return;
  const begin=Math.acos(Math.min(1,limit)),end=2*pi-begin;
  c.save();c.translate(X,Y);c.rotate(rot);
  const edge=new Path2D();
  const xy=t=>[r*(rho*ca+z*sa*Math.cos(t)),r*sa*Math.sin(t)];
  const n=Math.max(80,Math.min(660,Math.ceil(r*sa*.7)));
  for(let j=0;j<=n;j++){
   const p=xy(begin+(end-begin)*j/n);
   if(j)edge.lineTo(...p);else edge.moveTo(...p);
  }
  const area=new Path2D(edge);
  if(begin>0){const [x,y]=xy(begin),b=Math.atan2(y,x);area.arc(0,0,r,-b,b)}
  area.closePath();
  const rgb=v.stale?'255,182,107':'133,239,174';
  c.fillStyle='rgba('+rgb+','+(r*sa>2*W?.025:.105)+')';c.fill(area);
  c.strokeStyle='rgba('+rgb+',.95)';c.lineWidth=1.45;if(v.stale)c.setLineDash([5,4]);c.stroke(edge);
  c.restore()
 }
 function dialClearance(){
  if(!layout.classList.contains('immersive')||!layout.classList.contains('airborne')||layout.classList.contains('hudOff'))return 0;
  const open=layout.classList.contains('hudDetails');
  const diam=open?Math.min(208,Math.max(98,W*.094)):Math.min(176,Math.max(88,W*.07292));
  return gaugeInset||diam+(open?94:17)+28;
 }
 function scaleBar(){
  if(zoom<1.55||W<400)return;
  const target=6371*Math.asin(Math.min(.9,100/r)),power=10**Math.floor(Math.log10(target));
  const km=power*[5,2,1].find(x=>x*power<=target),length=r*Math.sin(km/6371);
  const full=$('layout').classList.contains('immersive');
  // Leave the broadcast clock and both instrument dials unobstructed.
  if(full&&W<880)return;
  c.save();c.translate(full?W-length-30:W-25-length,full?H-Math.max(171,dialClearance()+14):H-71);c.shadowColor='#020c17';c.shadowBlur=3;c.strokeStyle='#b8cfde';c.fillStyle='#d4e5ef';c.lineWidth=1;
  c.font='12px Segoe UI, sans-serif';c.textAlign='center';c.fillText(km>=1?km+' km':km>=.001?Math.round(km*1000)+' m':Math.round(km*100000)+' cm',length/2,-7);
  c.beginPath();c.moveTo(0,-4);c.lineTo(0,0);c.lineTo(length,0);c.lineTo(length,-4);c.stroke();c.restore()
 }
 function prepGPU(){
  shader=gl.createProgram();
  for(let [type,code] of [[gl.VERTEX_SHADER,`#version 300 es
   void main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}`],[gl.FRAGMENT_SHADER,`#version 300 es
   precision highp float;
   uniform vec4 dims,localCenter,localAxes;
   uniform vec2 screenCenter,tileCenter;
   uniform mat3 cameraBasis;
   uniform vec3 toSun;
   uniform float daylight,lights;
   uniform highp sampler2D lightMap;
   uniform vec4 night;
   uniform sampler2D earth;
   uniform highp sampler2D area0,area1;
   uniform vec2 rasterWeight;
   uniform highp sampler2D regionMap,gulfMap,worldMap;
   uniform highp sampler2D capMap,oldMap;
   uniform vec4 oldUV;
   uniform vec2 oldCenter;
   uniform float oldWeight,oldCount;
   uniform float worldWeight,capSide,capWeight;

   uniform float gulfWeight;
   uniform vec4 regionUV;
   uniform float tileCount,satWeight;
   vec3 layer(vec3 base,highp sampler2D aerial,vec2 diff,float width,float opacity){
    vec2 p=.5+diff/width;
    // Continuous radial blend instead of rectangular texture boundaries.
    float w=opacity*(1.-smoothstep(.28,.49,length(p-.5)));
    if(w<.0001)return base;
    // One continuous mip level across the field. Never infer derivatives
    // from quads on different sides of a branch or a texture boundary.
    float texels=float(textureSize(aerial,0).x);
    float lod=log2(max(1.,texels/(radians(width)*dims.z)));
    vec3 photo=textureLod(aerial,p,lod).rgb;
    float peak=max(photo.r,max(photo.g,photo.b));
    float valid=smoothstep(.008,.06,peak)*(1.-smoothstep(.96,1.,min(photo.r,min(photo.g,photo.b))));
    vec3 film=pow(photo,vec3(.92))*vec3(.84,.94,1.01)+vec3(.008,.035,.06);
    float sea=smoothstep(.055,.24,photo.b-photo.g)*smoothstep(.055,.22,photo.g-photo.r);
    film=mix(film,vec3(.036,.172,.255)+photo*.1,sea*.85);
    return mix(base,film,w*valid);
   }
   uniform sampler2D closeCoast;
   uniform vec4 bounds;
   uniform float detailWeight;
   uniform float stepRad;
   out vec4 outColor;
   float grid(float a,float px){return 1.-smoothstep(.0,px,abs(fract(a+.5)-.5));}
   void main(){
    vec2 q=(gl_FragCoord.xy-dims.xy)/dims.z;
    float rr=length(q);
    if(rr>1.){outColor=vec4(0);return;}
    vec3 n=vec3(q,sqrt(max(0.,1.-rr*rr)));
    vec3 groundNormal=cameraBasis*n;
    float rho=length(groundNormal.xy);
    float l=rho<1.e-7?0.:atan(groundNormal.y,groundNormal.x);
    float a=atan(groundNormal.z,rho);
    vec2 uv=vec2(l/6.2831853+.5,.5-a/3.1415927);
    vec3 mask=textureGrad(earth,uv,clamp(dFdx(uv),vec2(-.01),vec2(.01)),clamp(dFdy(uv),vec2(-.01),vec2(.01))).rgb;
    if(detailWeight>0.){
     vec2 loc=vec2(.5+(mod(degrees(l)-bounds.x+180.,360.)-180.)/bounds.z,(bounds.y-degrees(a))/bounds.w);
     vec2 edge=min(loc,1.-loc);
     if(bounds.z>=359.99)edge.x=1.;
     if((bounds.y>=89.999&&loc.y<.5)||(bounds.y-bounds.w<=-89.999&&loc.y>.5))edge.y=1.;
     float weight=detailWeight*smoothstep(0.,.016,min(edge.x,edge.y));
     mask=mix(mask,texture(closeCoast,loc).rgb,weight);
    }
    float key=max(.0,dot(n,normalize(vec3(-.46,.61,.78))));
    float fres=pow(1.-n.z,3.);
    vec3 ocean=mix(vec3(.011,.036,.081),vec3(.018,.125,.208),key);
    vec3 ground=mix(vec3(.065,.141,.183),vec3(.175,.331,.403),key);
    // Suppress the artificial polygon closure through Antarctica.
    if(a< -1.485)mask=vec3(1.,0.,0.);
    if(a< -1.37&&abs(l)>3.138)mask.g=0.;
    if(a>1.485)mask=vec3(0.);
    vec3 color=mix(ocean,ground,mask.r);
    color+=mask.g*vec3(.20,.34,.41)*(.45+.55*key);
    float gx=l/stepRad,gy=a/stepRad;
    float width=clamp(1.14*dims.w/(dims.z*stepRad),.0005,.046);
    float meridian=grid(gx,width/max(.36,rho))*smoothstep(.07,.38,rho);
    float lines=max(meridian,grid(gy,width)*smoothstep(.01,.08,rho));
    color+=vec3(.055,.124,.157)*lines*(.36+.61*n.z);
    vec2 diff=vec2(degrees(l)+97.158038,25.99683-degrees(a));

    vec2 tileDelta=vec2(0.);
    if(localCenter.w>0.){
     // Ray/sphere depth difference, rationalized to retain small changes.
     vec2 ds=(gl_FragCoord.xy-screenCenter)/dims.z;
     float dz=-(dot(ds,ds)+2.*localCenter.z*ds.y)/(n.z+localCenter.w);
     float forward=ds.y*localCenter.w-dz*localCenter.z;
     float east=ds.x*localAxes.x+forward*localAxes.y;
     float north=forward*localAxes.x-ds.x*localAxes.y;
     vec2 delta=vec2(east*localAxes.z*(1.+north*localAxes.w),-north+.5*east*east*localAxes.w);
     diff=localCenter.xy+degrees(delta);
     tileDelta=vec2(delta.x,delta.y*localAxes.z*(1.-.5*delta.y*localAxes.w))/6.28318530718;
    }
    vec2 uvTile=vec2(.5+l/6.28318530718,.5-asinh(tan(clamp(a,-1.48442223,1.48442223)))/6.28318530718);
    vec2 gt=vec2((degrees(l)+123.)/72.,(48.-degrees(a))/48.);
    vec2 ge=min(gt,1.-gt);
    float baseWeight=gulfWeight*smoothstep(.0,.14,min(ge.x,ge.y));
    vec3 tone=vec3(.91,.96,1.);
    vec3 tint=vec3(.0,.012,.024);
    if(worldWeight>0.){
     vec3 basePhoto=textureGrad(worldMap,uv,clamp(dFdx(uv),vec2(-.01),vec2(.01)),clamp(dFdy(uv),vec2(-.01),vec2(.01))).rgb;
     color=mix(color,basePhoto*tone+tint,worldWeight);
    }
    color=mix(color,texture(gulfMap,gt).rgb*tone+tint,baseWeight);
    // Only use a lower-resolution source where detailed imagery is
    // absent. Never classify land or water using a line across the Gulf.
    if(oldWeight>0.){
     vec2 deltaUV=uvTile-oldUV.xy;
     deltaUV.x-=round(deltaUV.x-.5/oldUV.z);
     vec2 p=localCenter.w>0.?oldCenter+tileDelta*oldUV.zw:deltaUV*oldUV.zw;
     vec2 edge=min(p,1.-p);
     vec4 old=texture(oldMap,p);
     color=mix(color,old.rgb*tone+tint,old.a*oldWeight*smoothstep(0.,.08,min(edge.x,edge.y))*(1.-baseWeight*(1.-smoothstep(32.,96.,oldCount))));
    }
    float imagery=0.;
    if(satWeight>0.){
     vec2 offset=uvTile-regionUV.xy/tileCount;
     offset.x-=round(offset.x-.5/regionUV.z);
     vec2 t=localCenter.w>0.?tileCenter+tileDelta*regionUV.zw:offset*regionUV.zw;
     vec2 edge=min(t,1.-t);
     imagery=satWeight*smoothstep(0.,.08,min(edge.x,edge.y))*(1.-baseWeight*(1.-smoothstep(32.,96.,tileCount)));
     vec4 photo=texture(regionMap,t);
     imagery*=photo.a*(1.-smoothstep(1.477,1.48442223,abs(a)));
     color=mix(color,photo.rgb*tone+tint,imagery);
    }
    // Blend on a ring of constant latitude, never on a tile edge.
    if(capSide*groundNormal.z>.92&&capWeight>0.){
     float s=abs(groundNormal.z);
     float k=(capSide>0.?3.4251081:2.2084636)/(1.+s)*pow((1.+.08181919*s)/(1.-.08181919*s),.040909595);
     vec2 p=groundNormal.xy;
     vec2 st=.5+k*(capSide>0.?vec2(p.x+p.y,p.x-p.y)*.70710678:vec2(p.y,-p.x));
     float blend=smoothstep(capSide>0.?1.332:1.17,capSide>0.?1.45:1.275,abs(a))*capWeight;
     vec3 ice=texture(capMap,st).rgb*tone+tint;
     color=mix(color,ice,mix(.48,1.,worldWeight)*blend);
    }
    // Reserve the pad imagery for land. Its flight strips end at
    // different distances into the surf. Keep one base over open water.
    float shoreFade=1.-smoothstep(.0008,.0044,diff.x+max(0.,-diff.y)*.19);
    float padFade=1.-smoothstep(.009,.027,length(diff));
    float southFade=1.-smoothstep(.003,.037,diff.y);
    color=layer(color,area0,diff,.105,rasterWeight.x*shoreFade*southFade*padFade*(1.-imagery*smoothstep(32768.,65536.,tileCount)));
    color=layer(color,area1,diff,.009,rasterWeight.y*shoreFade);
    // Geometric solar elevation at this surface point, in ECEF.
    vec3 normal=vec3(cos(a)*cos(l),cos(a)*sin(l),sin(a));
    float mu=dot(toSun,normal);
    float day=smoothstep(-.105,.105,mu);
    float twilight=1.-smoothstep(.0,.165,abs(mu+.035));
    // Retain muted terrain and ocean hues. Fade out the generalized coastline
    // before close satellite views where the survey is more precise.
    float gray=dot(color,vec3(.299,.587,.114));
    float regional=1.-smoothstep(5000.,24000.,dims.z/dims.w);
    vec3 relief=mix(vec3(gray),color,${nightColor})+regional*(.155*mask.r+.18*mask.g);
    vec3 dark=mix(night.rgb,min(vec3(1.),relief),night.a);
    vec3 sunColor=color*(.80+.32*sqrt(max(mu,0.)));
    vec3 skyLight=mix(dark,sunColor,day)+twilight*vec3(.105,.062,.038);
    // Fade through civil twilight and suppress low-level JPEG noise.
    vec2 dxLight=clamp(dFdx(uv),vec2(-.01),vec2(.01));
    vec2 dyLight=clamp(dFdy(uv),vec2(-.01),vec2(.01));
    if(lights>0. && mu<0.){
     float city=textureGrad(lightMap,uv,dxLight,dyLight).r;
     float glow=textureGrad(lightMap,uv,dxLight*4.,dyLight*4.).r;
     float strength=lights*smoothstep(0.,.14,-mu);
     skyLight+=strength*(max(city-.022,0.)*vec3(.98,.79,.49)+max(glow-.012,0.)*vec3(.36,.19,.065));
    }
    color=mix(color,skyLight,daylight);
    color+=fres*vec3(.025,.233,.39)+pow(1.-n.z,14.)*vec3(.27,.55,.66);
    color+=(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.067,.00584))))-.5)*.016;
    outColor=vec4(color,1.);
   }`]]){
    const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(shader,s)
  }
  gl.linkProgram(shader);if(!gl.getProgramParameter(shader,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(shader));
  gl.useProgram(shader);
  const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,tex);gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  fineTex=gl.createTexture();gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,fineTex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.uniform1i(uniform('closeCoast'),1);gl.activeTexture(gl.TEXTURE0);
  for(const layer of layers){
    gl.activeTexture(gl.TEXTURE2+layer.i);layer.tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,layer.tex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.uniform1i(uniform('area'+layer.i),2+layer.i);
  }
  gl.activeTexture(gl.TEXTURE0);
  worldTex=gl.createTexture();gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,worldTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniform('worldMap'),4);
  capTex=gl.createTexture();gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,capTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniform('capMap'),5);
  regionTex=gl.createTexture();gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,regionTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniform('regionMap'),6);gl.activeTexture(gl.TEXTURE0);
  gulfTex=gl.createTexture();gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,gulfTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniform('gulfMap'),7);gl.activeTexture(gl.TEXTURE0);
  oldTex=gl.createTexture();gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,oldTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniform('oldMap'),8);gl.activeTexture(gl.TEXTURE0);
  lightTex=gl.createTexture();gl.activeTexture(gl.TEXTURE9);gl.bindTexture(gl.TEXTURE_2D,lightTex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.uniform1i(uniform('lightMap'),9);gl.activeTexture(gl.TEXTURE0);
  drawable=true
 }
 async function surface(){
  const res=await fetch('/earth-land.json');if(!res.ok)throw Error('Coastlines unavailable');
  tiles=(await res.json()).coordinates;
  if(typeof WebcastGlobe!=='undefined')WebcastGlobe.setCoast?.(tiles);
  if(gl){
    let g=tex.getContext('2d');tex.width=4096;tex.height=2048;g.fillStyle='#000';g.fillRect(0,0,4096,2048);
    g.fillStyle='#f00';g.strokeStyle='#3dff7e';g.lineWidth=1.55;
    for(let poly of tiles){
     g.beginPath();
     for(let ring of poly){
       for(let i=0;i<ring.length;i++){let [x,y]=ring[i];g[i?'lineTo':'moveTo']((x+180)*4096/360,(90-y)*2048/180)}g.closePath()
     }
     g.fill('evenodd');g.stroke()
    }
    prepGPU()
  }
  dirty=true;paint()
 }
 // Use the same aerial source on devices with no WebGL 2. Reproject
 // only when the camera or lighting changes, independently of telemetry.
 function maskedPhoto(img){
  // The survey has white and black no-data margins over the Gulf.
  // Build the coverage mask just once, separately from the full-size photo.
  const mask=document.createElement('canvas'),size=512;
  mask.width=mask.height=size;
  const g=mask.getContext('2d');
  g.drawImage(img,0,0,size,size);
  const pixels=g.getImageData(0,0,size,size),data=pixels.data;
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i+=4){
   const low=Math.min(data[i],data[i+1],data[i+2]),high=Math.max(data[i],data[i+1],data[i+2]);
   const edge=Math.min(x,y,size-1-x,size-1-y);
   const valid=V(Math.min((250-low)/44,(high-5)/22,edge/26),0,1);
   data[i+3]=Math.round(255*valid*valid*(3-2*valid));
  }
  g.putImageData(pixels,0,0);
  const softened=document.createElement('canvas');
  softened.width=softened.height=size;
  const brush=softened.getContext('2d');
  brush.filter='blur(1.6px)';brush.drawImage(mask,0,0);
  const photo=document.createElement('canvas');
  photo.width=img.naturalWidth;photo.height=img.naturalHeight;
  const ctx=photo.getContext('2d');
  ctx.drawImage(img,0,0);
  ctx.globalCompositeOperation='destination-in';
  ctx.drawImage(softened,0,0,photo.width,photo.height);
  return photo;
 }
 // Canvas fallback for systems without WebGL 2. Sample the same mosaics
 // in small scanline runs and cap work while panning or zooming.
 const flatPhoto=document.createElement('canvas');
 let flatPixels=null,refineFrame=0;
 function mixPixel(a,b,t){
  const n=Math.round(256*t),m=256-n;
  return 0xff000000|((((a&0xff00ff)*m+(b&0xff00ff)*n)>>>8)&0xff00ff)|
   ((((a&0xff00)*m+(b&0xff00)*n)>>>8)&0xff00);
 }
 function smoothSample(photo,x,y){
  const u=V(x*photo.w-.5,0,photo.w-1.001),v=V(y*photo.h-.5,0,photo.h-1.001);
  const i=Math.floor(u),j=Math.floor(v),k=j*photo.w+i,p=photo.pixels,h=k+photo.w;
  return mixPixel(mixPixel(p[k],p[k+1],u-i),mixPixel(p[h],p[h+1],u-i),v-j);
 }
 function drawWorldPhoto(ctx,lights=0){
  ground=FlightView.surfaceCenter(axes,r,W/2-X,Y-H/2);
  const weight=regional(),polar=capStrength(),back=worldPhoto,gulfAlpha=gulfMix();
  if(!lights&&!weight&&!back&&!gulfAlpha&&!(capPhoto&&polar))return false;
  const photo=weight?region.photo:null;
  const moving=sharedMoving||launchMotion.active(performance.now())||fadePending;
  // Spend the high-resolution pass once, when the camera settles.
  if(moving||interacting){
   clearTimeout(refineFrame);
   refineFrame=setTimeout(()=>{refineFrame=0;dirty=true;paint()},180);
  }
  const budget=interacting?260000:moving||refineFrame?550000:2450000;
  const ratio=Math.min(1,Math.sqrt(budget/(W*H)));
  const w=Math.ceil(W*ratio),h=Math.ceil(H*ratio);
  const g=flatPhoto.getContext('2d');
  if(!flatPixels||flatPhoto.width!==w||flatPhoto.height!==h){
   flatPhoto.width=w;flatPhoto.height=h;
   const data=g.createImageData(w,h);
   flatPixels={data,pixels:new Uint32Array(data.data.buffer)};
  }
  const out=flatPixels.pixels;
  const sunX=dot(axes[0],solar),sunY=dot(axes[1],solar),sunZ=dot(axes[2],solar);
  const center=photo?region.cx/region.n:ground.lon/360+.5;
  function coord(i,y){
   const x=(i+.5)*W/w-X;
   if(x*x+y*y>r*r)return null;
   const q=FlightView.surfaceCenter(axes,r,x,y);
   return [nearX(q.lon/360+.5,center),q.lat,photo?mercatorY(q.lat):0];
  }
  for(let j=0;j<h;j++){
   const y=Y-(j+.5)*H/h;
   let a=coord(0,y);
   for(let i=0;i<w;i+=12){
    const end=Math.min(w,i+12),b=coord(end,y);
    const linear=a&&b&&Math.abs(a[0]-b[0])<.08;
    for(let k=i;k<end;k++){
     const t=(k-i)/(end-i),v=linear?null:coord(k,y);
     if(!linear&&!v){out[j*w+k]=0;continue}
     const u=linear?a[0]+(b[0]-a[0])*t:v[0];
     const la=linear?a[1]+(b[1]-a[1])*t:v[1];
     if(lights){
      const sx=((k+.5)*W/w-X)/r,sy=y/r;
      const mu=sx*sunX+sy*sunY+Math.sqrt(Math.max(0,1-sx*sx-sy*sy))*sunZ;
      const f=V(-mu/.14,0,1);
      const city=f?(smoothSample(lightPhoto,u-Math.floor(u),.5-la/180)&255):0;
      const intensity=Math.round(Math.max(0,city-6)*f*f*(3-2*f));
      out[j*w+k]=(intensity<<24)|0x7dc9fa;
      continue;
     }
     let color=0;
     if(photo&&Math.abs(la)<85.05112878){
      const x=Math.floor((u*region.n-region.x)*256);
      const tileY=linear?a[2]+(b[2]-a[2])*t:v[2];
      const row=Math.floor((tileY*region.n-region.y)*256);
      if(x>=0&&x<photo.w&&row>=0&&row<photo.h)color=photo.pixels[row*photo.w+x];
     }
     // Skip both lower-resolution lookups under opaque regional imagery.
     if(color&&weight===1&&region.z>5&&!polar){out[j*w+k]=color;continue}
     if(back){
      const world=smoothSample(back,u-Math.floor(u),.5-la/180);
      color=color?mixPixel(world,color,weight):world;
     }
     if(gulfAlpha){
      const gu=((u-Math.floor(u))*360-57)/72,gv=(48-la)/48;
      const edge=Math.min(gu,gv,1-gu,1-gv);
      if(edge>0){
       const f=V(edge/.14,0,1),sample=smoothSample(gulf.photo,gu,gv);
       const opacity=gulfAlpha*f*f*(3-2*f)*(photo&&region.z>5?1-weight:1);
       color=color?mixPixel(color,sample,opacity):((sample&0xffffff)|(Math.round(255*f*f*(3-2*f))<<24));
      }
     }
     if(capPhoto&&capSide*la>(capSide>0?76.3:67)&&polar){
      const l=(u-.5)*2*pi,c=Math.cos(la*d);
      const uv=polarUV(c*Math.cos(l),c*Math.sin(l),Math.sin(la*d));
      const t=V(capSide>0?(la-76.3)/6.8:(-la-67)/6,0,1);
      const sample=smoothSample(capPhoto,uv[0],uv[1]);
      color=color?mixPixel(color,sample,t*t*(3-2*t)*polar):sample;
     }
     out[j*w+k]=color;
    }
    a=b;
   }
  }
  g.putImageData(flatPixels.data,0,0);
  ctx.save();if(lights)ctx.globalCompositeOperation="lighter";
  ctx.globalAlpha=lights||Math.max(gulfAlpha,weight,capPhoto ? .59*polar : 0,worldMix());
  ctx.drawImage(flatPhoto,0,0,W,H);ctx.restore();
  return !!photo;
 }
 function drawPadPhoto(c){
  const p=FlightView.surfaceCenter(axes,r,W/2-X,Y-H/2);
  const distance=Math.hypot(p.lat-pad.lat,wrap(p.lon-pad.lon));
  const nearby=distance<.17&&zoom>65;
  requestPad(nearby,distance,false);
  let drawn=false;
  if(nearby){
   const [east,north]=FlightView.frame(p.lat,p.lon);
   const sx=r*d*Math.cos(p.lat*d),sy=r*d;
   const dx=wrap(p.lon-pad.lon),dy=pad.lat-p.lat;
   // A local tangent plane is sufficient for the two pad photographs.
   for(const {image,width,readyAt} of layers){
    if(!image||distance>width*.72)continue;
    c.save();
    c.globalAlpha=fadeIn(readyAt);c.translate(W/2,H/2);
    c.transform(dot(axes[0],east),-dot(axes[1],east),-dot(axes[0],north),dot(axes[1],north),0,0);
    c.drawImage(image,(-width/2-dx)*sx,(-width/2-dy)*sy,width*sx,width*sy);
    c.restore();drawn=true;
   }
  }
  return drawn;
 }
 function flatFallback(c){
  c.save();
  const covered=r>Math.hypot(Math.max(X,W-X),Math.max(Y,H-Y));
  c.fillStyle='#0b263f';
  if(covered)c.fillRect(0,0,W,H);
  else{c.beginPath();c.arc(X,Y,r,0,pi*2);c.fill();c.clip()}
  ground=FlightView.surfaceCenter(axes,r,W/2-X,Y-H/2);
  const detail=zoom>2?features:null;
  const bounds=detail?viewport():null;
  const west=bounds?360*(bounds.west-.5):-180,east=bounds?360*(bounds.east-.5):180;
  const latitude=y=>Math.atan(Math.sinh(pi*(1-2*y)))/d;
  const south=bounds?latitude(bounds.south):-90,north=bounds?latitude(bounds.north):90;
  if((tiles||detail)&&!(worldPhoto&&capStrength()===1))for(let item of detail||tiles){
   if(detail&&(item.bbox[1]>north||item.bbox[3]<south||Math.ceil((west-item.bbox[2])/360)>Math.floor((east-item.bbox[0])/360)))continue;
   const part=detail?item.geometry.coordinates:item;
   c.beginPath();
   for(let ring of part){
    let visible=false;
    for(let [lon,lat] of ring){
     const [x,y,vis]=project({lat,lon});
     // Antarctica is closed along the date line for planar maps.
     // Suppress only that stroke, preserving the true coast.
     const edge=lat< -65&&(Math.abs(lon)>179.999||lat< -89.99);
     if(vis&&!edge)c[visible?'lineTo':'moveTo'](x,y);
     visible=vis&&!edge;
    }
   }
   if(covered&&detail){c.fillStyle=item.properties.water?'#0b263f':'#215364';c.fill('evenodd')}
   c.strokeStyle='#4e8198';c.lineWidth=1;c.stroke()
  }
  const satellite=drawWorldPhoto(c);
  credits(satellite,drawPadPhoto(c));c.restore()
 }
 let skyShape='';
 function drawSky(){
  const covered=r>Math.hypot(Math.max(X,W-X),Math.max(Y,H-Y));
  if(covered){sky.hidden=true;return}
  sky.hidden=false;
  const shape=[W,H,scale,Math.round(X),Math.round(Y),Math.round(r)].join('/');
  if(shape===skyShape)return;
  skyShape=shape;
  if(sky.width!==el.width||sky.height!==el.height){sky.width=el.width;sky.height=el.height}
  const g=sky.getContext('2d');
  g.setTransform(scale,0,0,scale,0,0);g.clearRect(0,0,W,H);
  let seed=72;function rng(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  for(let i=0;i<(W*H)/710;i++){let x=W*rng(),y=H*rng(),b=rng();g.fillStyle='rgba(189,214,238,'+(.08+Math.pow(b,3)*.62)+')';g.fillRect(x,y,.6+b*.64,.6+b*.64)}
  const halo=g.createRadialGradient(X,Y,r*.994,X,Y,r+Math.min(130,r*.36));
  halo.addColorStop(0,'#228ed57f');halo.addColorStop(.07,'#2d91da44');halo.addColorStop(.35,'#286aaf17');halo.addColorStop(1,'#2467b400');
  g.fillStyle=halo;g.fillRect(0,0,W,H);
 }
 function renderSurface(){
   fadePending=false;drawSky();
   if(drawable){
    const pixelScale=interacting?Math.min(1,Math.sqrt(1350000/(W*H))):scale;
    const w=Math.round(W*pixelScale),h=Math.round(H*pixelScale);
    if(base.width!==w||base.height!==h){base.width=w;base.height=h}
    gl.viewport(0,0,w,h);gl.uniform4f(uniform('dims'),X*pixelScale,(H-Y)*pixelScale,r*pixelScale,pixelScale);
    gl.uniformMatrix3fv(uniform('cameraBasis'),false,axes.flat());
    gl.uniform3fv(uniform('toSun'),solar);
    gl.uniform1f(uniform('daylight'),lit?1:0);gl.uniform1f(uniform('lights'),lightStrength());
    gl.uniform4f(uniform('night'),nightTint[0]/255,nightTint[1]/255,nightTint[2]/255,nightGain);
    detailUniforms();gl.drawArrays(gl.TRIANGLES,0,3);
   }else{
    scheduleDetail();
    const ratio=interacting?Math.min(1,Math.sqrt(1300000/(W*H))):Math.min(scale,Math.sqrt(4200000/(W*H)));
    const w=Math.round(W*ratio),h=Math.round(H*ratio);
    if(base.width!==w||base.height!==h){base.width=w;base.height=h}
    const ctx=base.getContext('2d');
    if(ctx){
     ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,W,H);
     flatFallback(ctx);shadeFallback(ctx);
     const lights=lightStrength();if(lights)drawWorldPhoto(ctx,lights)
    }
   }
   dirty=fadePending;if(fadePending)paint();
 }
 // Clip before sending segments to Canvas. At pad zoom an unclipped
 // dashed orbit can span millions of pixels outside the viewport.
 function clipSegment(x,y,u,v,w,h){
  const dx=u-x,dy=v-y;
  let a=0,b=1;
  if(dx===0){if(x<0||x>w)return null}
  else{
   const l=-x/dx,r=(w-x)/dx;
   a=Math.max(a,Math.min(l,r));b=Math.min(b,Math.max(l,r));
  }
  if(dy===0){if(y<0||y>h)return null}
  else{
   const t=-y/dy,d=(h-y)/dy;
   a=Math.max(a,Math.min(t,d));b=Math.min(b,Math.max(t,d));
  }
  if(a>b)return null;
  return [x+dx*a,y+dy*a,x+dx*b,y+dy*b];
 }
 function trace(line,col,dash,width){
  c.strokeStyle=col;c.lineWidth=width;c.beginPath();c.setLineDash(dash);
  let prev=null,pen=false;
  const max2=(r*.24)**2;
  for(const p of line){
   if(!p[2]){prev=null;pen=false;continue}
   const x=p[0],y=p[1];
   if(prev&&!p[3]){
    const a=prev[0],b=prev[1];
    if((x-a)**2+(y-b)**2<max2&&!(x<0&&a<0||x>W&&a>W||y<0&&b<0||y>H&&b>H)){
     if(x>=0&&x<=W&&y>=0&&y<=H&&a>=0&&a<=W&&b>=0&&b<=H){
      if(!pen)c.moveTo(a,b);c.lineTo(x,y);pen=true;
     }else{
      const z=clipSegment(a,b,x,y,W,H);
      if(z){if(!pen)c.moveTo(z[0],z[1]);c.lineTo(z[2],z[3])}
      pen=!!z&&x>=0&&x<=W&&y>=0&&y<=H;
     }
    }else pen=false;
   }else pen=false;
   prev=p;
  }
  c.stroke();c.setLineDash([]);
 }
 function path(arr,col,dash=[],width=1.8){
  if(!arr?.length)return;
  trace(arr.map(q=>{const p=project(q,q.alt);p[3]=q.gap;return p}),col,dash,width);
 }
 // Orthogonal projection onto the same spherical surface as the map.
 // Reuse the clipper so offscreen dashes never span millions of pixels.
 function drawGround(aim,route,trail){
  // Fade the whole projection by current altitude (meters), including old low-altitude samples.
  const alpha=route?.groundCrossing&&!aim?.stale&&Number.isFinite(aim?.alt)
   ? Math.max(0,Math.min(1,(100000-aim.alt)/50000)) : 0;
  const control=$('groundTrack');
  if(control.hidden!==(alpha===0))control.hidden=alpha===0;
  if(!alpha||control.getAttribute('aria-pressed')!=='true')return;
  const surface=p=>{const xy=project(p,0);xy[3]=!!p.gap;return xy};
  const current=surface(aim),air=project(aim,aim.alt);
  const past=trail.slice(-300).map(surface);
  past.push(current);
  const coast=route.points.map(surface);
  if(aim.ascentTime!=null&&coast.length)coast[0]=current;
  c.save();
  c.globalAlpha*=alpha;
  c.lineCap='round';
  for(const [line,dashes] of [[past,[]],[coast,[6,5]]]){
   trace(line,'rgba(3,24,63,.65)',dashes,3.7);
   trace(line,'#50a2ff',dashes,1.95);
  }
  if(current[2]&&air[2]){
   const [x,y]=current;
   const link=clipSegment(air[0],air[1],x,y,W,H);
   if(link){
    c.beginPath();c.moveTo(link[0],link[1]);c.lineTo(link[2],link[3]);
    c.strokeStyle='#08244599';c.lineWidth=3.2;c.stroke();
    c.strokeStyle='#76bbff';c.lineWidth=1.5;c.stroke();
   }
   if(x>=0&&x<W&&y>=0&&y<H){
    c.beginPath();c.arc(x,y,5,0,2*pi);c.fillStyle='#287ae0';c.fill();
    c.lineWidth=1.6;c.strokeStyle='#caf0ff';c.stroke();
   }
  }
  c.restore()
 }
 let cachedRoute=null,arcData=[],badgeAt=[];
 function projectArcs(route){
  if(cachedRoute!==route){
   const arcs=splitForecast(route);
   if(cachedRoute?.origin!==route.origin)badgeAt=[];
   badgeAt.length=Math.min(badgeAt.length,arcs.length);
   cachedRoute=route;
   arcData=arcs.map(a=>{
    const vectors=new Float64Array(a.length*4);
    const screen=a.map((p,i)=>{
     const m=1+Math.max(0,p.alt)/6371000,lat=p.lat*d,lon=p.lon*d,xy=m*Math.cos(lat),k=i*4;
     vectors[k]=xy*Math.cos(lon);vectors[k+1]=xy*Math.sin(lon);
     vectors[k+2]=m*Math.sin(lat);vectors[k+3]=m*m;
     return [0,0,false,!!p.gap];
    });
    return {vectors,screen,arc:a};
   });
  }
  const [u,v,z]=axes;
  for(const {vectors:a,screen} of arcData){
   for(let i=0;i<screen.length;i++){
    const p=screen[i],k=i*4,x=a[k],y=a[k+1],h=a[k+2],depth=x*z[0]+y*z[1]+h*z[2];
    p[2]=depth>=0||a[k+3]-depth*depth>1.00001;
    if(!p[2])continue;
    p[0]=X+r*(x*u[0]+y*u[1]+h*u[2]);
    p[1]=Y-r*(x*v[0]+y*v[1]+h*v[2]);
   }
  }
  return arcData;
 }
 // Periods count forward from the current fix. Never extend a partial
 // final arc past the first surface crossing.
 const arcColors=['#ff7f89','#ffbb67','#d296ff','#829fff'];
 let highlight=-1;
 const keys=arcColors.map((color,i)=>{
  const b=$('orbit'+(i+1));b.style.setProperty('--arc',color);
  b.onclick=()=>{highlight=highlight===i?-1:i;paint()};
  return b;
 });
 function splitForecast(route){
  const arcs=[[]];
  for(const p of route.points){
   let last=arcs.at(-1);
   if(last.length&&arcs.length<4&&route.period>0&&p.dt>route.period*arcs.length+1e-5){
    last=[last.at(-1)];arcs.push(last);
   }
   last.push(p);
  }
  return arcs;
 }
 // A route starts at "now", so a point index moves with the ship.
 // Keep a fixed Earth-frame position and match it to the refreshed arc.
 // Segment interpolation avoids stepping between samples, even at ±180°.
 function anchoredBadge(anchor,arc){
  if(!anchor)return null;
  if(arc.anchor!==anchor){
   const a=arc.vectors;
   let best=Infinity,match=null;
   for(let j=1;j<arc.screen.length;j++){
    if(arc.screen[j][3])continue;
    const k=4*(j-1);
    const x=a[k],y=a[k+1],z=a[k+2];
    const dx=a[k+4]-x,dy=a[k+5]-y,dz=a[k+6]-z;
    const u=anchor[0]-x,v=anchor[1]-y,w=anchor[2]-z;
    const length2=dx*dx+dy*dy+dz*dz;
    if(!length2)continue;
    const t=Math.max(0,Math.min(1,(u*dx+v*dy+w*dz)/length2));
    const dist=(u-t*dx)**2+(v-t*dy)**2+(w-t*dz)**2;
    if(dist<best){best=dist;match=[j,t]}
   }
   arc.anchor=anchor;
   // A rolling orbit can drop its old anchor beyond either end.
   arc.match=best<.025**2?match:null;
  }
  if(!arc.match)return null;
  const [j,t]=arc.match,a=arc.screen[j-1],b=arc.screen[j];
  if(!a[2]||!b[2])return null;
  const x=a[0]+t*(b[0]-a[0]),y=a[1]+t*(b[1]-a[1]);
  const fixedX=X+r*dot(axes[0],anchor),fixedY=Y-r*dot(axes[1],anchor);
  // Suppress tiny GPS-fit changes while the path still crosses the badge.
  return Math.hypot(x-fixedX,y-fixedY)<=3?[fixedX,fixedY,true]:[x,y,true];
 }
 function drawForecast(route,aim){
  const fresh=cachedRoute!==route;
  const projected=projectArcs(route),tracks=projected.map(a=>a.screen);
  const arcs=projected.map(a=>a.arc),count=arcs.length;
  $('orbitKey').hidden=count<2;
  if(highlight>=count||count<2)highlight=-1;
  if(count===1){
   if(aim?.ascentTime!=null&&tracks[0].length)tracks[0][0]=project(aim,aim.alt);
   trace(tracks[0],'#ff6579',[7,5],1.8);return}
  keys.forEach((b,i)=>{
   if(b.hidden!==(i>=count))b.hidden=i>=count;
   if(b.getAttribute('aria-pressed')!==String(i===highlight))b.setAttribute('aria-pressed',String(i===highlight));
   if(fresh&&!b.hidden)b.title='Orbit '+(i+1)+' · +'+Cutoff.duration(arcs[i][0].dt)+' to +'+Cutoff.duration(arcs[i].at(-1).dt);
  });
  const shownIndices=arcs.map((_,i)=>i).reverse();
  if(highlight>=0)shownIndices.sort((a,b)=>(a===highlight)-(b===highlight));
  c.save();c.lineCap='round';
  for(const i of shownIndices){
   const active=highlight===i;
   c.globalAlpha=highlight<0?[1,.91,.8,.72][i]:active?1:.16;
   trace(tracks[i],arcColors[i],[6,6],active?2.6:i?1.65:2);
  }
  c.restore();
  // Reserve all usable anchors first, so one displaced label cannot
  // push the others around. Score line crossings only for new placements.
  const occupied=[aim,pinSite,route.impact,observingSite].filter(Boolean).map(p=>project(p,p.alt));
  // Reserve the adjacent nameplates as well as the marker dots. Use map
  // coordinates to avoid forcing a DOM layout on every camera frame.
  const names=[];
  if(aim&&occupied[0][2]){
   c.save();c.font='600 14px Segoe UI, sans-serif';
   const [x,y]=occupied[0],w=c.measureText(aim.name||'Starship').width+24;
   c.restore();
   names.push([x+(x+w+55>W-40?-1:1)*(39+w/2),y-29,w/2+13,29]);
  }
  for(const [id,site] of [['starbasePin',pinSite],['observerPin',observingSite]]){
   const pin=$(id);
   if(!site||pin.hidden||pin.classList.contains('compact'))continue;
   const [x,y,visible]=project(site);
   if(visible)names.push([x+(pin.classList.contains('west')?-53:53),y+(pin.classList.contains('above')?-22:22),51,26]);
  }
  const badges=[];
  function available(p,margin){
   if(!p||!p[2])return false;
   const [x,y]=p;
   if(x<18||x>W-76||y<28||y>H-80||x<290&&(y<154||y>H-287))return false;
   if(occupied.some(([a,b,on])=>on&&Math.hypot(x-a,y-b)<margin))return false;
   if(names.some(([a,b,w,h])=>Math.abs(x-a)<w&&Math.abs(y-b)<h))return false;
   return !badges.some(q=>q&&Math.hypot(x-q[0],y-q[1])<margin);
  }
  for(let i=0;i<count;i++){
   if(highlight>=0&&i!==highlight)continue;
   const saved=anchoredBadge(badgeAt[i],projected[i]);
   if(available(saved,32))badges[i]=saved;
  }
  for(let i=0;i<count;i++){
   if(badges[i]||interacting||highlight>=0&&i!==highlight)continue;
   const line=tracks[i];
   let score=-Infinity,index=-1;
   for(let j=3;j<line.length-1;j+=4){
    if(!available(line[j],55))continue;
    const [x,y]=line[j];
    let clearance=60;
    for(let k=0;k<count;k++)if(k!==i){
     const track=tracks[k];
     for(let m=0;m<track.length;m+=3){
      const p=track[m];
      if(p[2]&&Math.abs(p[0]-x)<clearance)clearance=Math.min(clearance,Math.hypot(x-p[0],y-p[1]));
     }
    }
    const distance=Math.hypot(x-X,y-Y)/r;
    const quality=clearance-42*Math.abs(distance-.72)-.06*Math.abs(x-W*(.64+.035*i));
    if(clearance>=16&&quality>score){score=quality;index=j}
   }
   if(index<0)continue;
   badgeAt[i]=projected[i].vectors.slice(index*4,index*4+3);
   badges[i]=line[index];
  }
  for(let i=0;i<count;i++){
   if(!badges[i])continue;
   const [x,y]=badges[i];
   c.save();c.translate(x,y);c.fillStyle='#08131f';c.strokeStyle=arcColors[i];c.lineWidth=1.7;
   c.beginPath();c.arc(0,0,10.5,0,2*pi);c.fill();c.stroke();
   c.font='bold 13px system-ui';c.textAlign='center';c.textBaseline='middle';
   c.fillStyle=arcColors[i];c.fillText(String(i+1),0,.3);c.restore();
  }
 }
 function marker(v,main){
    const [x,y,visible]=project(v,v.alt);if(!visible||x< -120||x>W+120||y< -60||y>H+60)return false;
    const hue=v.stale?'#ffb477':main?'#69faff':'#fff1c4';
    // The tracked vehicle's drop line belongs to the fading ground layer.
    const p=project(v);if((!main||sight)&&p[2]&&Math.hypot(x-p[0],y-p[1])>3){c.beginPath();c.moveTo(x,y);c.lineTo(p[0],p[1]);c.strokeStyle=hue;c.lineWidth=1;c.stroke()}
    c.fillStyle=hue+'20';c.strokeStyle=hue+'99';c.beginPath();c.arc(x,y,14,0,pi*2);c.fill();c.stroke();
    c.beginPath();c.arc(x,y,5,0,pi*2);c.fillStyle=hue;c.fill();c.strokeStyle='#fff';c.lineWidth=1.5;c.stroke();
    if(!main&&!v.secondary)return true;
    const compact=W<=700&&!sight;
    const t=v.name;c.font=compact?'600 12px Segoe UI, sans-serif':'600 14px Segoe UI, sans-serif';
    const w=c.measureText(t).width+24,s=x+w+55>W-(compact?6:40)?-1:1,l=x+s*29;
    const above=compact&&$('coastPanel').open&&H>520;
    let m=y+(v.secondary?(above||y>H-(compact&&H>520?200:76)?-60:58):-29);
    let a=compact?V(s===1?l+10:l-w-10,6,W-w-6):s===1?l+10:l-w-10;
    if(v.secondary&&!sight){
     const panel=$('coastPanel'),edge=panel.offsetLeft+panel.offsetWidth+10;
     if(!panel.hidden&&a<edge&&m+15>panel.offsetTop&&m-15<panel.offsetTop+panel.offsetHeight){
      if(s>0&&edge+w<W-10)a=edge;
      else m=Math.max(20,Math.min(y-60,panel.offsetTop-25));
     }
    }
    c.strokeStyle=hue;c.lineWidth=1;c.beginPath();c.moveTo(x+s*7,y-7);c.lineTo(l,m);c.lineTo(V(l,a,a+w),m);c.stroke();
    c.beginPath();c.roundRect(a,m-15,w,30,6);c.fillStyle='#0a131ef5';c.fill();c.strokeStyle=hue+'9a';c.stroke();c.fillStyle='#f6fbff';c.fillText(t,a+12,m+5);
    return x>0&&x<W&&y>0&&y<H
 }
 function besidePad(x,y,sx,sy){
  return Math.hypot(x-sx,y-sy)<32&&x+122<W&&y+53<H;
 }
 function starbasePin(){
  if(!pinSite)return;
  const [x,y,visible]=project(pinSite);
  const pin=$('starbasePin');
  const hidden=!visible||x<0||y<0||x>W||y>H;
  if(pin.hidden!==hidden)pin.hidden=hidden;
  if(hidden)return;
  const transform='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0) translate(-50%,-50%)';
  if(pin.style.transform!==transform)pin.style.transform=transform;
  // Keep the label inland on the north-up view. Pick another corner
  // when the impact estimate or vehicle would be hidden by the label.
  const blockers=[shown?.current,shown?.cutoff?.impact,shown?.boosterRoute?.impact].filter(Boolean).map(p=>project(p,p.alt));
  // Also reserve the label at the end of the impact leader line.
  const hit=(shown?.cutoff||shown?.boosterRoute)?.impact;
  if(hit&&$('future').getAttribute('aria-pressed')==='true'){
   const [a,b,on]=project(hit);
   if(on&&besidePad(a,b,x,y))blockers.push([a+74,b+37,true,90]);
  }
  const places=[[-1,1],[-1,-1],[1,1],[1,-1]];
  const rank=([sx,sy])=>{
   const u=x+sx*54,v=y+sy*22;
   let cost=u<45||v<20||u>W-45||v>H-20?100:0;
   if(u<285&&(v<145||v>H-232))cost+=20;
   if(W<555&&(v>H-93||u>W-94&&Math.abs(v-H*.46)<154))cost+=70;
   if(W<555&&u<258&&v>H-($('coastPanel').open?220:154)&&!$('coastPanel').hidden)cost+=70;
   if(u>W-80&&Math.abs(v-H/2)<150)cost+=15;
   for(const [a,b,on,clearance=49] of blockers)if(on&&Math.abs(u-a)<clearance&&Math.abs(v-b)<26)cost+=40;
   return cost;
  };
  places.sort((a,b)=>rank(a)-rank(b));
  // Leave the pin and its tooltip accessible when there is no space for text.
  pin.classList.toggle('compact',W<555&&rank(places[0])>=70);
  pin.classList.toggle('west',places[0][0]<0);
  pin.classList.toggle('above',places[0][1]<0);
 }
 const launchMotion=launchFrames();
 let sharedMoving=false;
 let panelSource,panelEnabled;
 function mapMessage(value){
  const msg=$('mapMessage');
  const show=!!value&&finite(chase?.armAngle)&&chase.target.alt<=2000;
  if(!show){
   if(msg.textContent!==value||msg.firstElementChild)msg.textContent=value;
   return;
  }
  // Keep the two independent cues together, outside the flight path.
  if(!msg.firstElementChild){
   msg.innerHTML='<span class="armDial"><svg aria-hidden="true" viewBox="-17 -15 34 21"><path d="M-4 -12V-2L0 2L4 -2V-12"/><circle cx="0" cy="-5.5" r="2.45" stroke="white" stroke-width="1.5" visibility="hidden"/></svg><b></b></span><span></span>';
  }
  const arm=msg.firstElementChild,svg=arm.firstElementChild;
  const deg=Math.round(chase.armAngle);
  const caption=value.replace('Tower approach · illustrative pose','Illustrative pose').replace('Tower approach · webcast pose','Webcast pose');
  if(msg.lastElementChild.textContent!==caption)msg.lastElementChild.textContent=caption;
  const key=deg+chase.armSource+!!chase.caught;
  if(arm.dataset.reading!==key){
   const a=deg*d,c=Math.cos(a),s=Math.sin(a);
   const point=(side,length)=>(side*(4*c+length*s)).toFixed(2)+' '+(2+4*s-length*c).toFixed(2);
   svg.firstElementChild.setAttribute('d','M'+point(-1,14)+'L'+point(-1,4)+'L0 2L'+point(1,4)+'L'+point(1,14));
   svg.lastElementChild.setAttribute('visibility',chase.caught?'visible':'hidden');
   arm.lastElementChild.textContent='≈ '+deg+'°';
   arm.setAttribute('aria-label',chase.armSource+' catch arm opening, '+deg+' degrees per arm');
   arm.dataset.reading=key;
  }
 }
 function render(now=performance.now()){
   request=0;if(el.clientWidth<2||el.clientHeight<2){dirty=true;return}
   // Keep the globe sharp at Retina density without oversampling a 4K surface.
   const w=el.clientWidth,h=el.clientHeight;
   const next=Math.min(2,Math.max(devicePixelRatio,1.4),Math.sqrt(8400000/(w*h)),8192/Math.max(w,h));
   if(W!==w||H!==h||scale!==next){
    W=w;H=h;scale=next;
    el.width=Math.round(W*scale);el.height=Math.round(H*scale);dirty=true;
   }
   referenceSite();
   if(viewingImpact&&!sight){
    const hit=(shown?.cutoff||shown?.boosterRoute)?.impact;
    if(hit&&$('future').getAttribute('aria-pressed')==='true'){
     if(lat!==hit.lat||lon!==hit.lon){lat=hit.lat;lon=hit.lon;dirty=true}
    }else $('focus').onclick();
   }
   const action=viewingImpact?'Follow vehicle':'View impact';
   if($('viewImpact').textContent!==action)$('viewImpact').textContent=action;
   const stack=!sight&&chase&&launchMotion.active(now)?launchMotion.at(now):null;
   const shared=!sight&&shown?.current?.id==='community-ship'&&typeof Community!=='undefined'?
    Community.frame(shown.current,now):null;
   sharedMoving=!!shared?.moving;
   if(sharedMoving)paint();
   if(shared&&(!automatic||!chase)&&follow&&!viewingImpact&&(lat!==shared.lat||lon!==shared.lon)){
    lat=shared.lat;lon=shared.lon;dirty=true;
   }
   // Dock return and entry captions from the first illustrative pose,
   // independent of the altitude or distance at which the tower appears.
   const landing=!!(!sight&&automatic&&follow&&chase?.note&&!chase.target.dual&&
     (chase.entry||chase.returning));
   $('mapPanel').classList.toggle('landing',landing);
   if(stack){
    if(chase.entry)stack.entryRange=chase.target.adaptive?chase.range:Math.hypot((stack.lat-pad.lat)*111195,(stack.lon-pad.lon)*99940);
    paint();
   }
   const band=shown?.envelope;
   if(!sight&&band&&follow&&automatic&&H&&W){
    const span=Math.max(15000,band.outerKm*2850*Math.max(1,H/W));
    const z=Math.max(1,Math.min(1800,manualScale*baseZoom({span})));
    if(lat!==band.center.lat||lon!==band.center.lon||zoom!==z||tilt!==0){
     lat=band.center.lat;lon=band.center.lon;zoom=z;tilt=focusHeight=0;dirty=true;
    }
   }else if(!sight)fly(now,shared||stack||chase?.target);
   sunState();
   const screen=projection();
   r=screen.r;
   const poseView=FlightView.viewPose(follow&&!sight,sight?0:tilt,focusHeight,zoom);
   X=screen.x;Y=screen.y+r*poseView.offset;
   axes=FlightView.frame(lat,lon,poseView.angle,heading);

   c.setTransform(scale,0,0,scale,0,0);c.clearRect(0,0,W,H);
   if(dirty)renderSurface();
   starbasePin();observerPin();
   const panelRoute=sight?null:shown?.cutoff||shown?.boosterRoute,enabled=$('future').getAttribute('aria-pressed');
   if(panelRoute!==panelSource||enabled!==panelEnabled){
    Cutoff.display(panelRoute);panelSource=panelRoute;panelEnabled=enabled;
   }
   if(sight){drawSight();return}
   if(launchStandby){visibility(null);mapMessage('');scaleBar();return}
   if(shown){drawFlight(stack,shared);scaleBar()}
 }
 // Monotone cubic interpolation of the path in geographic coordinates.
 // Draw through each observation, staying inside each pair of bounds.
 // Never interpolate across missing data, changes of stage or a seek.
 function curvedTrail(points){
  const line=[];
  const time=p=>p?.ascentTime??p?.met;
  const interval=(a,b)=>{
   const dt=time(b)-time(a);
   return dt>0&&dt<=42&&!b.gap&&a.id===b.id&&!!a.dual===!!b.dual?dt:0;
  };
  for(let i=0;i<points.length;i++){
   const p=points[i-1],a=points[i],b=points[i+1],q=points[i+2];
   line.push(a);
   const dt=interval(a,b);
   if(dt<2)continue;
   const left=interval(p,a),right=interval(b,q);
   const count=Math.min(16,Math.ceil(dt/2.5));
   const slope=(l,h)=>l*h>0?2*l*h/(l+h):0;
   function cubic(key){
    const diff=(a,b)=>key==='lon'?wrap(b.lon-a.lon):b[key]-a[key];
    const delta=diff(a,b),m=left?slope(diff(p,a)*dt/left,delta):delta;
    const n=right?slope(delta,diff(b,q)*dt/right):delta;
    return u=>a[key]+u*(m+u*(3*delta-2*m-n+u*(m+n-2*delta)));
   }
   const lat=cubic('lat'),lon=cubic('lon'),alt=cubic('alt');
   for(let j=1;j<count;j++){
    const u=j/count;
    line.push({met:time(a)+u*dt,lat:lat(u),lon:wrap(lon(u)),alt:alt(u)});
   }
  }
  return line;
 }
 function drawBand(band){
  if(!band||!finite(band.outerKm))return;
  const at=(km,bearing)=>({...arcPoint(band.center,km/6371,bearing),alt:0});
  c.save();
  const [low,high]=band.sector||[0,360],steps=Math.ceil((high-low)/2.5);
  for(const distance of [band.innerKm,band.outerKm]){
   if(distance<=0)continue;
   path(Array.from({length:steps+1},(_,i)=>at(distance,low+i*(high-low)/steps)),'#ffd18b',[5,5],1.6);
  }
  for(const boundary of band.sector||[])path([at(band.innerKm,boundary),at(band.outerKm,boundary)],'#ffd18b',[5,5],1.6);
  for(const bearing of band.bearings)path([at(band.innerKm,bearing),at(band.outerKm,bearing)],'#ffe1a5',[],4);
  c.restore();
 }
 function drawBoosterImpact(route){
  path(route.points,'#ffbe6b',[5,4],1.6);
  const [x,y,on]=project(route.impact);
  if(!on||x<0||x>W||y<0||y>H)return;
  c.save();c.lineWidth=1.8;c.strokeStyle='#ffbe6b';c.fillStyle='#502e12';
  c.beginPath();c.arc(x,y,5.5,0,2*pi);c.fill();c.stroke();
  c.fillStyle='#fff';c.beginPath();c.arc(x,y,2,0,2*pi);c.fill();
  // At world scale the pad, booster and impact can be a few pixels
  // apart. Lead the estimate away from the vehicle and the ship trail.
  const label='Booster impact est.';
  c.font='600 12px Segoe UI, sans-serif';c.textAlign='left';
  const width=c.measureText(label).width+16,side=x>width+42?-1:1;
  const edge=x+side*30,top=y<63?y+40:y-44;
  const left=V(side<0?edge-width:edge,5,W-width-5);
  c.lineWidth=1.2;c.beginPath();c.moveTo(x+side*4,y+(top<y?-4:4));
  c.lineTo(edge-side*9,top);c.lineTo(V(edge,left,left+width),top);c.stroke();
  c.fillStyle='#121820ee';c.beginPath();c.roundRect(left,top-12,width,24,5);c.fill();
  c.fillStyle='#ffd294';c.fillText(label,left+8,top+4);
  c.restore();
 }
 function drawFlight(stack,shared){
    if(shown.boosterRoute?.impact&&$('future').getAttribute('aria-pressed')==='true')drawBoosterImpact(shown.boosterRoute);
    if(shown.envelope){visibility(null);drawBand(shown.envelope);mapMessage(shown.envelope.sector?'Possible range · awaiting heading':'Heading unresolved · possible range');return}
    if(shown.current?.scenario&&shown.current.uncertaintyKm>0)
      drawBand({center:shown.current,innerKm:0,outerKm:shown.current.uncertaintyKm,bearings:[]});
    const flight=automatic&&chase;
    const aim=shared||stack||(flight?chase.target:shown.current);
    let trail=shown.trail;
    if(r>11000&&trail.length>1){
     // Reuse the tessellation across animation frames. Keep only the
     // recent arc dense to bound projection work after long missions.
     if(!shown.curve){
      const n=Math.max(0,trail.length-48);
      shown.curve=trail.slice(0,n).concat(curvedTrail(trail.slice(n)));
     }
     trail=shown.curve;
    }
    // A projection's numeric gap is elapsed time, not a break in its path.
    if(shared&&trail.at(-1)?.met===shown.current.met)
     trail=[...trail.slice(0,-1),{...shared,gap:!!trail.at(-1).gap}];
    if(stack&&trail.at(-1)?.met===stack.met){
     let i=trail.length-1;
     while(i>0&&(trail[i-1].ascentTime??trail[i-1].met)>=stack.ascentTime)i--;
     trail=[...trail.slice(0,i),{...stack,gap:trail.slice(i).some(p=>p.gap)}];
    }
    visibility(aim);
    drawGround(aim,shown.cutoff,trail);
    const showTower=(pinSite===pad||pinSite?.id==='starbase-2')&&automatic&&r>6371000*.035&&(!follow||flight&&!chase.offshore&&
      (chase.t<150||chase.returning&&chase.range<10000));
    const foreground=showTower?scene(pad):null;
    if($('past').getAttribute('aria-pressed')==='true')path(trail,'#6ae7ef');
    if($('past').getAttribute('aria-pressed')==='true')path(shown.secondary,'#ffe29c');
    if(shown.cutoff&&$('future').getAttribute('aria-pressed')==='true'){
     const route=shown.cutoff;
     drawForecast(route,aim);
     if(route.impact){
      const [x,y,visible]=project(route.impact);
      if(visible&&x>0&&x<W&&y>0&&y<H){
       c.save();c.lineWidth=2;c.strokeStyle='#ff8591';c.fillStyle='#5b1629';
       c.beginPath();c.arc(x,y,6,0,2*pi);c.fill();c.stroke();
       c.fillStyle='#fff';c.beginPath();c.arc(x,y,2,0,2*pi);c.fill();
       c.font='600 13px Segoe UI, sans-serif';c.shadowColor='#000';c.shadowBlur=4;
       // Keep the actual estimate at its geographic anchor. When it
       // falls under the instruments, lead the caption into open space.
       const inset=dialClearance(),left=Number.isFinite(gaugeLeft)?gaugeLeft:W-247-W*.023;
       const obstructed=W>=880&&inset>0&&x+92>left&&y+20>H-inset;
       const [sx,sy]=pinSite?project(pinSite):[-999,-999];
       if(besidePad(x,y,sx,sy)){
        c.beginPath();c.moveTo(x+4,y+5);c.lineTo(x+24,y+37);c.lineTo(x+32,y+37);c.stroke();
        c.fillStyle='#071421e8';c.beginPath();c.roundRect(x+32,y+25,85,24,5);c.fill();
        c.fillStyle='#ffb5ba';c.fillText('Impact est.',x+39,y+42);
       }else if(obstructed){
        const tx=Math.min(x,left-16),ty=Math.min(y,H-inset-8);
        c.lineWidth=1;c.beginPath();c.moveTo(x,y);c.lineTo(tx,ty);c.lineTo(tx-10,ty);c.stroke();
        c.fillStyle='#ffb5ba';c.fillText('Impact est.',tx-87,ty+4);
       }else{
        c.fillStyle='#ffb5ba';c.fillText('Impact est.',x>W-105?x-86:x+11,y+17);
       }
       c.restore()
      }
     }
    }
    // Both stages use their own geographic anchors from the first split
    // sample. Never add a synthetic falling object behind the ship.
    for(const s of shown.others)if(s!==aim)marker(s,false);
    if(flight){
     if(!stack&&!shared&&shown.current&&shown.current!==aim&&!shown.current.stale&&chase.split!=null)marker(shown.current,false);
     // A small marker stays legible at planetary scale, even when
     // looking directly at the nose. Keep full 3D in the model pane.
     // Webcast poses carry a resolved 3D orientation even at world zoom.
     // Keep the normal dot when no attitude accompanies the fix.
     if(chase.noAttitude||zoom<3.5&&!aim.splash&&!(chase.webcastPose&&Model.attitude('S'))){
      marker(aim,true);
      mapMessage(follow?chase.note||'':'');return;
     }
     if(aim.splash)marker(aim,true);
     // A caught ship rests between the two arms. Keep the measured
     // position intact for the trail, telemetry and observation math.
     let body=aim;
     if(!aim.adaptive&&!aim.dual&&chase.caught){
      body={...aim,lat:shipTower.lat,lon:shipTower.lon,alt:Attitude.restCenter};
     }else if(!aim.adaptive&&!aim.dual&&chase.returning&&(chase.replayApproach||chase.armSource==='Webcast'&&chase.range<50)&&aim.alt<301){
      const u=V((264-aim.alt)/105,0,1),blend=u*u*(3-2*u);
      body={...aim,lat:aim.lat+(shipTower.lat-aim.lat)*blend,
       lon:aim.lon+(shipTower.lon-aim.lon)*blend,alt:Attitude.towerCenter(aim.alt)};
     }
     const pose=!body.splash&&!body.stale?scene(body):null;
     if(pose&&foreground)foreground();
     const [x,y,vis]=project(body,body.alt);
     if(!aim.splash&&vis&&x>0&&x<W&&y>0&&y<H){
      // Put the annotation opposite the nose and the forecast line.
      // Anchor the world-view label outside the entire rotating sprite.
      // A noisy heading must never swap sides or jump between rows.
      const locked=follow&&automatic&&zoom<3.5;
      const side=W<430&&x>120?-1:x<148?1:x>W-152?-1:locked?1:(pose?.dx||0)>.12?-1:1;
      // The pitch already accompanies the model on narrow screens.
      const compact=W<=700&&layout.classList.contains('immersive')&&!layout.classList.contains('hudOff');
      const hasAngle=!compact&&finite(pose?.elevation),h=hasAngle?41:25;
      const angle=hasAngle?(pose.source==='Level'?'Pitch ≈ 0':pose.source==='Compass'?'Az ≈ '+fmt(pose.azimuth,1):'Nose ≈ '+fmt(pose.elevation,1))+'°':'';
      c.save();c.font='600 13px Segoe UI, sans-serif';
      const width=16+Math.max(c.measureText(chase.title).width,c.measureText(angle).width,locked&&hasAngle?84:0);
      const gap=locked?44:V(28+Math.abs(pose?.dx||0)*41,28,73);
      const lx=V(x+(side>0?gap:-width-gap),6,W-width-(W<430?55:6));
      const ly=V(y-(locked||Math.abs(pose?.dx||0)>.68?h+18:h*.5),6,H-h-6);
      c.fillStyle='#06121ee0';c.strokeStyle='#65969c99';c.lineWidth=1;
      c.beginPath();c.roundRect(lx,ly,width,h,6);c.fill();c.stroke();
      c.fillStyle='#bff9ff';c.fillText(chase.title,lx+8,ly+17);
      if(hasAngle){c.fillStyle='#edf5ff';c.font='12px Segoe UI, sans-serif';c.fillText(angle,lx+8,ly+33)}
      c.restore();
     }
     mapMessage(follow?chase.note||'':'');return;
    }
    const vis=shown.current&&marker(shared||shown.current,true);$('mapMessage').textContent=shown.current?vis?'':'Out of view · use the target control':shown.others.some(v=>v.illustrative)?'No ship position · booster illustrative':'No coordinates available'
 }
 function paint(){if(!request)request=requestAnimationFrame(render)}
 let interacting=false,settleTimer=0;
 const settled=[];
 function afterGesture(){return new Promise(resolve=>settled.push(resolve))}
 function interact(){
  interacting=true;
  clearTimeout(settleTimer);
  settleTimer=setTimeout(()=>{
   interacting=false;dirty=true;paint();
   for(const done of settled.splice(0))done();
  },145);
 }
 function setFollow(y){follow=y;$('focus').classList.toggle('active',y);if(y&&shown?.current){lon=shown.current.lon;lat=shown.current.lat;dirty=true}paint()}
 function turnMode(on){
  orbitDrag=on;$('orbitDrag').setAttribute('aria-pressed',String(on));
 }
 function detach(){
  if(follow){
   // Match the existing camera at the surface, including its tilt.
   // Sliding the pivot down the view ray prevents a snap on first drag.
   const pose=FlightView.viewPose(true,tilt,focusHeight,zoom);
   const old=FlightView.frame(lat,lon,pose.angle,heading);
   const center=FlightView.surfaceCenter(old,1,0,pose.offset);
   lat=center.lat;lon=center.lon;
   const enu=FlightView.frame(lat,lon);
   heading=Math.atan2(-FlightView.dot(old[0],enu[1]),FlightView.dot(old[0],enu[0]));
   const blend=FlightView.viewPose(false,1,0,zoom).angle;
   if(blend>0)tilt=V(Math.asin(pose.offset)/blend,0,78*d);
   setFollow(false);
  }
  focusHeight=0;viewingImpact=false;dirty=true;
 }
 function flat(){
  detach();automatic=false;turnMode(false);heading=tilt=focusHeight=0;
  $('autoCam').setAttribute('aria-pressed','false');dirty=true;paint();
 }
 function retarget(){
  if(sight||!follow||!chase)return;
  lat=chase.target.lat;lon=chase.target.lon;focusHeight=chase.target.alt;
  dirty=true;paint();
 }
 function resume(){
  viewingImpact=false;automatic=true;manualScale=1;heading=0;turnMode(false);
  $('autoCam').setAttribute('aria-pressed','true');setFollow(true);
  if(chase){
   lat=chase.target.lat;lon=chase.target.lon;focusHeight=chase.target.alt;
   tilt=viewFor(chase.target,chase.t).angle;
  }else{zoom=1;tilt=focusHeight=0}
  dirty=true;paint();
 }
 $('starbasePin').onclick=$('starbaseHome').onclick=()=>{
  if(!sight)detach();
  automatic=true;turnMode(false);heading=focusHeight=0;tilt=sight?0:48*d;
  if(!pinSite)return;
  lat=pinSite.lat;lon=pinSite.lon;focusHeight=0;zoom=baseZoom({span:1550});
  $('autoCam').setAttribute('aria-pressed','true');dirty=true;paint()
 };
 $('viewImpact').onclick=()=>{
  if(viewingImpact){resume();return}
  const hit=(shown?.cutoff||shown?.boosterRoute)?.impact;
  if(!hit||sight)return;
  highlight=-1;flat();viewingImpact=true;zoom=1.7;lat=hit.lat;lon=hit.lon;dirty=true;paint();
 };
 function enable3D(){
  detach();automatic=true;
  if(tilt<.01)tilt=48*d;
  $('autoCam').setAttribute('aria-pressed','true');paint()
 }
 $('autoCam').onclick=()=>{
  if(automatic)flat();else enable3D()
 };
 $('orbitDrag').onclick=()=>{
  if(!sight){if(!automatic)enable3D();else detach()}
  turnMode(!orbitDrag);paint();
 };
 function cursorPoint(x,y){
  const rect=el.getBoundingClientRect();
  const screen=projection();
  return {x:x-rect.left-screen.x,y:y-rect.top-screen.y};
 }
 function holdGround(from,to,f=1){
  const old=FlightView.viewPose(false,tilt,0,zoom);
  const before=projection(),radius=before.r;
  const anchor=FlightView.groundAt(lat,lon,heading,old,radius,from.x,from.y);
  zoom=V(zoom*f,.62,maxZoom());
  const pose=FlightView.viewPose(false,tilt,0,zoom);
  const after=projection();
  const center=FlightView.anchorCenter(anchor,heading,pose,after.r,
    to.x+before.x-after.x,to.y+before.y-after.y);
  if(center){lat=center.lat;lon=center.lon}
  else if(from.x!==to.x||from.y!==to.y){
   ({lat,lon}=FlightView.pan(lat,lon,old.angle,heading,radius,to.x-from.x,to.y-from.y));
  }
 }
 function changeScale(f,from=null,to=from){
  if(!finite(f)||f<=0)return;
  interact();
  if(from){
   if(!sight)detach();holdGround(from,to,f);
  }else if(!sight&&chase&&automatic&&follow){
   const base=baseZoom(viewFor(chase.target,chase.t));
   manualScale=V(base*manualScale*f,.62,maxZoom())/base;
   zoom=base*manualScale;
  }else zoom=V(zoom*f,.62,maxZoom());
  dirty=true;paint();
 }
 function drag(x,y,turn=false,from={x:0,y:0}){
  if(!r||(!x&&!y))return;
  interact();
  if(!sight)detach();
  if(turn&&!sight){
   if(!automatic)enable3D();
   // The pivot is the centre ground point, independent of vehicle and zoom.
   heading=(heading+x*.0055)%(2*pi);
   tilt=V(tilt-y*.005,0,78*d);
  }else holdGround(from,{x:from.x+x,y:from.y+y});
  dirty=true;paint()
 }
 const cursors=new Map();
 let gesture=null;
 // Recompute from both original contact points. Treating each finger
 // event as its own gesture causes zoom and roll on parallel swipes.
 function touchPair(){
  const [a,b]=cursors.values();
  const x=b.x-a.x,y=b.y-a.y;
  return {mid:cursorPoint((a.x+b.x)/2,(a.y+b.y)/2),dist:Math.hypot(x,y),
    angle:Math.atan2(y,x),ay:a.y,by:b.y};
 }
 function touchMove(){
  const start=gesture,p=touchPair();
  if(!start||p.dist<6||start.dist<6)return;
  interact();
  const da=p.ay-start.ay,db=p.by-start.by;
  const turn=Math.atan2(Math.sin(p.angle-start.angle),Math.cos(p.angle-start.angle));
  const tiltGesture=!sight&&da*db>0&&Math.min(Math.abs(da),Math.abs(db))>5&&
    Math.abs(p.dist-start.dist)<Math.max(14,start.dist*.10)&&Math.abs(turn)<.13;
  if(tiltGesture){
   automatic=true;$('autoCam').setAttribute('aria-pressed','true');
   zoom=start.zoom;lat=start.lat;lon=start.lon;heading=start.heading;
   tilt=V(start.tilt-(da+db)*.0035,0,78*d);
  }else{
   heading=sight?0:start.heading-turn;
   const before=projection();
   tilt=start.tilt;zoom=V(start.zoom*p.dist/start.dist,.62,maxZoom());
   const after=projection();
   const center=FlightView.anchorCenter(start.anchor,heading,FlightView.viewPose(false,tilt,0,zoom),
      after.r,p.mid.x+before.x-after.x,p.mid.y+before.y-after.y);
   if(center){lat=center.lat;lon=center.lon}
  }
  dirty=true;paint()
 }
 el.oncontextmenu=e=>e.preventDefault();
 el.onpointerdown=e=>{
  if(e.button!==0&&e.button!==2)return;
  el.setPointerCapture(e.pointerId);
  cursors.set(e.pointerId,{x:e.clientX,y:e.clientY,right:e.button===2});
  if(cursors.size===2){
   if(!sight)detach();
   const p=touchPair();
   gesture={...p,lat,lon,tilt,heading,zoom,anchor:FlightView.groundAt(lat,lon,heading,
    FlightView.viewPose(false,tilt,0,zoom),projection().r,p.mid.x,p.mid.y)};
  }
 };
 el.onpointermove=e=>{
  const prev=cursors.get(e.pointerId);if(!prev)return;
  const x=e.clientX,y=e.clientY,dx=x-prev.x,dy=y-prev.y;
  if(cursors.size===2){
   prev.x=x;prev.y=y;touchMove();
  }else if(cursors.size===1)drag(dx,dy,orbitDrag||prev.right||e.shiftKey,cursorPoint(prev.x,prev.y));
  prev.x=x;prev.y=y
 };
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{cursors.delete(e.pointerId);if(cursors.size<2)gesture=null};
 for(const surface of [el,$('starbasePin')])surface.addEventListener('wheel',e=>{
  e.preventDefault();
  const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?H:1);
  const point=cursorPoint(e.clientX,e.clientY);
  // Wheel events arrive at integer coordinates. Use the precise centre
  // of the marker when hovering it so repeated zooms cannot amplify rounding.
  if(surface!==el&&surface.getBoundingClientRect){
   const rect=surface.getBoundingClientRect();
   if(rect.width&&rect.height)Object.assign(point,cursorPoint(rect.left+rect.width/2,rect.top+rect.height/2));
  }
  changeScale(Math.exp(V(-pixels*.0024,-1.2,1.2)),point);
 },{passive:false});
 $('zoomIn').onclick=()=>changeScale(1.6);$('zoomOut').onclick=()=>changeScale(1/1.6);
 $('focus').onclick=()=>{if(sight)observe(sight,true);else resume()};el.ondblclick=$('focus').onclick;
 function moveKeys(x,y,shift){
  if(!r||!W||!H)return;
  if(!sight&&(shift||orbitDrag)){
   drag(x*230,y*205,true);
  }else{
   // A rightward camera pan moves the Earth left. Keep the perceived
   // speed similar at every zoom and cap angular speed at globe scale.
   const pace=Math.min(Math.min(W,H)*.7,projection().r*.93);
   drag(-x*pace,-y*pace);
  }
 }
 el.onkeydown=e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
  if(['+','=','-'].includes(e.key)){e.preventDefault();changeScale(e.key==='-'?1/1.6:1.6)}
 };
 for(let key of ['past','future','visibility','groundTrack'])$(key).onclick=()=>{$(key).setAttribute('aria-pressed',String($(key).getAttribute('aria-pressed')!=='true'));paint()};
 // Measure only when the viewport or HUD changes. Never force a layout
 // read in the camera animation loop. All coordinates are CSS pixels.
 const layout=$('layout'),instruments=[$('viewer'),$('readout')];
 const controls=$('zoomIn').parentElement;
 function fitInstruments(){
  const boxes=[];
  const gauge=$('hudGauges');
  gaugeInset=gauge.offsetHeight?gauge.offsetHeight+Math.max(28,$('hudRibbon').offsetHeight-gauge.offsetTop-gauge.offsetHeight):0;
  gaugeLeft=gaugeInset?gauge.offsetLeft:Infinity;
  if(layout.classList.contains('immersive')&&!layout.classList.contains('hudOff')){
   for(const card of instruments){
    if(!card.offsetWidth||!card.offsetHeight)continue;
    boxes.push({x:card.offsetLeft,y:card.offsetTop,h:card.offsetHeight});
   }
  }
  // The phone's camera strip lives above the map. Opening it must
  // never change the globe projection or consume a side gutter.
  const phone=$('cameraTools').offsetWidth>0;
  if(phone&&boxes.length&&el.clientWidth<=700&&el.clientHeight>520){
   // Reserve the center gap between the two top instruments and
   // the stage/gauge strip, even while the camera menu is closed.
   const summary=$('mapTitle').parentElement;
   boxes.push({x:summary.offsetLeft,y:summary.offsetTop,h:summary.offsetHeight});
   if(layout.classList.contains('airborne')){
    // Keep the orbital framing steady when the mobile controls sit lower.
    const h=Math.min(el.clientHeight*.38,gaugeInset+65);
    boxes.push({x:0,y:el.clientHeight-h,h});
   }
  }
  const rail=boxes.length&&!phone?controls.offsetLeft+controls.offsetWidth:0;
  instrumentFrame=FlightView.hudFrame(el.clientWidth,el.clientHeight,boxes,rail);
  dirty=true;paint();
 }
 const resize=new ResizeObserver(fitInstruments);
 for(const element of [el,controls,...instruments])resize.observe(element);
 resize.observe($('hudGauges'),{box:'border-box'});
 resize.observe($('mapTitle').parentElement,{box:'border-box'});
 new MutationObserver(fitInstruments).observe(layout,{attributes:true,attributeFilter:['class']});
 surface().catch(e=>{$('mapMessage').textContent=e.message;console.error(e)});
 setFollow(true);
 return {paint,observe,setObserver,moveKeys,tick(){if(!sight&&Math.floor((missionUnix()||0)/10)!==solarBin)paint()},resume,retarget,entryView(){
    resume();
    if(chase){zoom=baseZoom(viewFor(chase.target,chase.t));dirty=true;paint()}
   },update(current,trail,forecast,others,focus=false,secondary=[],camera=null,cutoff=null,envelope=null,boosterRoute=null){
    const target=camera?.target;
    const moving=!sight&&target&&target.id!=='community-ship'&&!target.stale&&!target.splash&&
      (mode==='live'||mode==='cast'||playing);
    launchMotion.add(moving?{...target,id:target.id??current?.id,ascentTime:target.ascentTime??camera.t}:null,
      performance.now(),mode,rate,mode==='webcastReplay'||camera?.entry||target?.globe);
    if(sight){shown={current,trail,forecast,others,secondary,cutoff,envelope,boosterRoute};chase=camera;return}
    if(camera&&!chase&&follow){frameTime=performance.now();if(automatic){lon=camera.target.lon;lat=camera.target.lat}}
    // A missing fix freezes the framing. Do not send the camera home
    // or reset the operator's zoom when the next position arrives.
    chase=camera;
    shown={current,trail,forecast,others,secondary,cutoff,envelope,boosterRoute};
    if(follow&&!(chase&&automatic)&&current&&(focus||(Math.abs(wrap(lon-current.lon))+Math.abs(lat-current.lat))>.06/zoom))setFollow(true);
    paint()
 }}
})();
