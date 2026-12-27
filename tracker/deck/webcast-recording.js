// Read-only historical source. Each recording owns its clock and cache,
// independently of the live community polling and GPS replay buffers.
const WebcastRecording=(()=>{
 const finite=Number.isFinite,windowSize=1200,maxGap=4,maxWindows=6;
 const located=p=>finite(p.lat)&&finite(p.lon);
 const wrap=v=>((v+180)%360+360)%360-180;
 const radians=Math.PI/180;
 function lowerBound(rows,t){
  let lo=0,hi=rows.length;
  while(lo<hi){
   const mid=(lo+hi)>>1;
   if(rows[mid].met<t)lo=mid+1;else hi=mid;
  }
  return lo;
 }
 function velocity(p){
  if(!located(p)||!finite(p.bearing)||!finite(p.vz)||Math.abs(p.vz)>p.speed)return null;
  const {bearing,vz,speed}=p,horizontal=Math.sqrt(Math.max(0,speed*speed-vz*vz));
  return {bearing,vz,speed,horizontal,path:speed>.5?Math.atan2(vz,horizontal)/radians:null};
 }
 // When zoomed out a sample can be anywhere in its bin. Judge data
 // outages by actual coverage at both edges, not the bin width alone.
 function breaks(a,b){
  return (b.binStart??b.met)-(a.binEnd??a.met)>maxGap;
 }
 function position(a,b,u){
  if(!located(a)||!located(b))return {lat:null,lon:null};
  // Spherical interpolation follows the short arc even at the date line.
  const y=a.lat*radians,z=b.lat*radians,x=wrap(b.lon-a.lon)*radians;
  const h=Math.sin((z-y)/2)**2+Math.cos(y)*Math.cos(z)*Math.sin(x/2)**2;
  const d=2*Math.asin(Math.min(1,Math.sqrt(h)));
  if(d<1e-8)return {lat:a.lat+(b.lat-a.lat)*u,lon:wrap(a.lon+x*u/radians)};
  const m=Math.sin((1-u)*d),n=Math.sin(u*d);
  const east=n*Math.cos(z)*Math.sin(x),north=m*Math.sin(y)+n*Math.sin(z);
  const along=m*Math.cos(y)+n*Math.cos(z)*Math.cos(x);
  return {lat:Math.atan2(north,Math.hypot(east,along))/radians,lon:wrap(a.lon+Math.atan2(east,along)/radians)};
 }
 // Estimate the offset inside each 100 m rounding bin using both sides
 // of the recording. Integrate vertical velocity, never total speed or
 // vehicle pitch. Limit the window to the overlap shared by detail pages.
 function integrateHeights(rows){
  const usable=p=>p&&finite(p.alt)&&p.alt>=0&&p.alt<100000&&p.alt%100===0&&
   !p.gapEstimate&&!p.gpsFix&&!p.caught&&finite(p.vz)&&finite(p.speed)&&Math.abs(p.vz)<=p.speed;
  for(let i=0;i<rows.length;i++){
   const p=rows[i];
   if(!usable(p))continue;
   let low=Math.max(0,p.alt-50),high=p.alt+50,sum=p.alt,count=1;
   for(const sign of [-1,1]){
    let a=p,rise=0;
    for(let j=i+sign;Math.abs(j-i)<=maxGap;j+=sign){
     const b=rows[j];
     if(!usable(b)||b.met-a.met!==sign||a.flight!==b.flight||
        a.phase!==b.phase||a.flight===16&&(a.met<140)!==(b.met<140))break;
     rise+=sign*(a.vz+b.vz)/2;
     const h=b.alt-rise;
     if(Math.abs(h-p.alt)>120)break;
     low=Math.max(low,h-50);high=Math.min(high,h+50);
     count++;sum+=h;a=b;
    }
   }
   if(count>=2)p.integratedAlt=low<=high?(low+high)/2:
    Math.max(0,p.alt-50,Math.min(p.alt+50,sum/count));
  }
 }
 function sample(rows,t,coarse){
  const i=lowerBound(rows,t),a=rows[i-1],b=rows[i];
  if(b?.met===t)return b;
  if(!a||!b||b.gap)return null;
  const u=(t-a.met)/(b.met-a.met);
  const p={...a,met:t,t,reading:a.met,gap:false,coarse,interpolated:true,
   gps:a.gps==null?null:a.gps+t-a.met,utc:a.utc==null?null:a.utc+t-a.met,...position(a,b,u)};
  for(const k of ['alt','speed','vz','inclination','pitch','arms']){
   p[k]=finite(a[k])&&finite(b[k])?a[k]+(b[k]-a[k])*u:null;
  }
  // Preserve the raw gauge separately for graphs and comparisons.
  delete p.integratedAlt;
  if(!coarse&&b.met-a.met===1&&finite(a.integratedAlt)&&finite(b.integratedAlt)&&
     a.phase===b.phase&&!(a.flight===16&&b.met===140))
   p.integratedAlt=Math.max(0,a.integratedAlt+(b.integratedAlt-a.integratedAlt)*u+
    (a.vz-b.vz)*u*(1-u)/2);
  for(const k of ['bearing','axis','face','nose']){
   const angle=finite(a[k])&&finite(b[k])?wrap(a[k]+wrap(b[k]-a[k])*u):null;
   p[k]=angle!==null&&(k==='bearing'||k==='nose')?(angle+360)%360:angle;
  }
  // Engine changes and the catch circle are discrete events. Never
  // carry them over a missing second or interpolate an engine mask.
  for(const k of ['shipLit','shipKnown','shipRing','boosterLit','boosterKnown','boosterRing','caught'])delete p[k];
  if(!coarse&&b.met-a.met===1)for(const k of ['shipLit','shipKnown','shipRing','boosterLit','boosterKnown','boosterRing','caught']){
   if(finite(a[k]))p[k]=a[k];
  }
  // A decimated overview cannot resolve a flip or an arm movement.
  if(b.met-a.met>1||a.poseMode!==b.poseMode){
   p.axis=p.face=p.nose=p.pitch=p.poseMode=p.heldPose=p.ambiguous=p.arms=null;
  }
  p.gapEstimate=!!(a.gapEstimate||b.gapEstimate);
  if(!located(p))p.bearing=p.vz=p.map=p.age=p.inclination=null;
  p.velocity=velocity(p);
  return p;
 }
 async function open(flight,{signal,onChange,pastOnly=false,auto=null}={}){
  if(!Number.isInteger(flight)||flight<1||flight>999)throw Error('Invalid flight number.');
  const requests=new Set(),cache=new Map(),inFlight=new Set(),failures=new Map();
  let closed=false,timer,scheduled,active=0,rate=0,combined=null,firstPosition=null;
  function dispose(){
   closed=true;clearTimeout(timer);
   signal?.removeEventListener('abort',dispose);
   for(const c of requests)c.abort();
   cache.clear();combined=null;
  }
  if(signal?.aborted)throw signal.reason;
  signal?.addEventListener('abort',dispose,{once:true});
  async function read(query=''){
   const c=new AbortController();
   requests.add(c);
   const timeout=setTimeout(()=>c.abort(),15000);
   try{
    const response=await fetch('/archive/data?flight='+flight+query,{cache:'no-store',signal:c.signal});
    if(!response.ok)throw Error('Webcast recording unavailable.');
    const data=await response.json();
    if(closed||c.signal.aborted)throw new DOMException('Cancelled','AbortError');
    if(data?.flight!==flight)throw Error('Recording does not match this flight.');
    return data;
   }finally{clearTimeout(timeout);requests.delete(c)}
  }
  try{
   const {first,last,readings,epoch,relativeClock,past}=await read();
   if(pastOnly&&past!==true)throw Error('This flight is not yet available for replay.');
   if(!Number.isInteger(readings)||readings<1)throw Error('No recorded readings for this flight.');
   if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||first>last||last>=86400||
      epoch!==null&&!finite(epoch))throw Error('Invalid recording clock.');
   // Never split a decimated bin between a detailed region and the
   // overview. Its best reading could be on either side of the split,
   // leaving the other side apparently empty even on a continuous feed.
   const span=last-first+1;
   let step=span<=1500?1:Math.ceil(span/1100);
   while(windowSize%step)step++;
   let trajectory=null,fitUnavailable=false;
   if(flight!==15&&typeof ReplayFit!=='undefined'){
    try{trajectory=await ReplayFit.load(read,first,last,flight)}
    catch(e){if(closed||signal?.aborted)throw e;fitUnavailable=true}
   }
   const index=t=>step===1?0:Math.floor((t-first)/windowSize);
   const end=index(last);
   let assisted=null,ascent=[];
   // Keep the aligned Ship 42 model separate from the archive and chart.
   // Fill only missing launch positions, never invent instrument readings.
   function launchLayer(head){
    const layer=[];
    for(let t=first;t<=Math.min(last,487);t++){
     const p=sample(head,t,false);
     if(p&&(located(p)||p.diverted||p.gpsFix)){layer.push(p);continue}
     const ref=t===0?{...launchPad,speed:0,velocity:{bearing:0,vz:0}}:Plan16.launchReference(recording,t);
     if(!ref?.velocity)continue;
     const utc=epoch==null?null:epoch+t;
     const q={flight,met:t,t,id:'webcast-replay-16',name:'Ship 43',estimated:true,adaptive:false,
      utc,gps:utc==null?null:utc-315964782,relativeClock:!!relativeClock,skyKind:'Ship 42 ascent estimate',
      ...p,lat:ref.lat,lon:ref.lon,alt:p?.alt??ref.alt,speed:p?.speed??ref.speed,
      autoReference:'ascent',modelOnly:!p,modelPosition:true,gap:false};
     q.bearing=ref.velocity.bearing;
     q.vz=ref.speed?q.speed*ref.velocity.vz/ref.speed:0;
     q.velocity=velocity(q);
     layer.push(q);
    }
    return layer;
   }
   function applyAuto(p){
    const fix=assisted?.get(p.met);
    if(!fix)return;
    if(located(p))p.received??={lat:p.lat,lon:p.lon};
    Object.assign(p,fix);
    p.velocity=velocity(p);
   }
   async function points(from,to,stride){
    const data=await read('&replay=1&detail=1&from='+from+'&to='+to+'&step='+stride);
    if(!Array.isArray(data.points)||data.points.length>1500)throw Error('Invalid recording data.');
    const list=[],source=data.points;
    const missing=trajectory?.missing;
    if(missing?.size&&stride===1){
     const times=new Set(source.map(p=>p.t));
     for(let t=from;t<=to;t++){
      const estimate=missing.get(t);
      if(estimate&&!times.has(t))source.push(estimate);
     }
     source.sort((a,b)=>a.t-b.t);
    }
    for(const p of source){
     const t=p?.t,prev=list.at(-1);
     if(!Number.isInteger(t)||t<from||t>to||prev&&t<=prev.met||p.flight!==flight||
        !(finite(p.alt)||p.alt===null&&p.shipKnown&&p.boosterKnown)||!(finite(p.speed)||p.speed===null&&finite(p.arms))||p.alt<0||p.speed<0||
        !(p.lat===null&&p.lon===null||located(p)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180)){
      throw Error('Invalid recorded sample.');
     }
     const utc=epoch==null?null:epoch+t;
     const q={...p,met:t,utc,gps:utc==null?null:utc-315964782,relativeClock:!!relativeClock,
      id:'webcast-replay-'+flight,name:flight===16?'Ship 43':'Starship',adaptive:flight!==16,
      skyKind:'Community webcast replay',estimated:true,velocity:velocity(p),coarse:false,interpolated:false};
     const recovered=trajectory?.recovered?.get(t);
     if(recovered){
      q.lat=recovered.lat;q.lon=recovered.lon;q.recoveredGlobe=true;
      q.age=0;q.velocity=null;q.bearing=q.vz=null;
     }
     if(!located(q)&&missing?.has(t)){
      // Preserve any gauges and real engine changes in a map-only outage.
      const estimate=missing.get(t);
      q.lat=estimate.lat;q.lon=estimate.lon;q.gapEstimate=true;
      q.bearing=estimate.bearing;q.vz=estimate.vz;q.velocity=velocity(q);
     }
     const fix=trajectory?.get(t);
     if(fix&&located(q)){
      q.received={lat:q.lat,lon:q.lon};
      q.lat=fix.lat;q.lon=fix.lon;q.retrospective=true;
      if(fix.velocity){q.velocity=fix.velocity;q.bearing=fix.velocity.bearing;q.vz=fix.velocity.vz}
     }
     applyAuto(q);
     q.gap=!!prev&&breaks(prev,q);
     list.push(q);
    }
    const start=list.find(located)?.met;
    if(start!=null&&(firstPosition==null||start<firstPosition))firstPosition=start;
    return list;
   }
   async function load(i){
    const start=first+i*windowSize;
    // Overlap by the interpolation limit so the path remains continuous
    // across page boundaries, even before the next page has arrived.
    const block=await points(Math.max(first,start-maxGap),step===1?last:Math.min(last,start+windowSize-1+maxGap),1);
    if(closed)return;
    integrateHeights(block);
    cache.set(i,block);combined=null;failures.delete(i);
    if(cache.size>maxWindows)cache.delete(cache.keys().next().value);
    return block;
   }
   const [head,tail,overview]=await Promise.all([load(0),end?load(end):null,end>1?points(first,last,step):null]);
   if(closed)throw new DOMException('Cancelled','AbortError');
   if(head[0]?.met!==first||(tail||head).at(-1)?.met!==last)throw Error('Incomplete recording.');
   if(flight===16&&auto&&(auto.launch&&first<488||auto.arrival&&last>=79000&&first<=81219)){
    try{
     if(!recording.length)await loadRecording();
     const inputs=head.filter(p=>p.met<488);
     // At most three detail pages cover the return window. Reuse pages
     // already fetched, including the tail when it starts mid-approach.
     if(auto.arrival)for(let i=index(Math.max(first,79000));i<=index(Math.min(last,81219));i++){
      const page=cache.get(i)||await load(i);
      if(page)for(const p of page)if(index(p.met)===i&&p.met>=79000&&p.met<=81219)inputs.push(p);
     }
     assisted=ReplayFit.auto16(inputs,recording,auto);
     for(const list of [...cache.values(),overview||[]])for(const p of list)applyAuto(p);
     for(const list of cache.values())integrateHeights(list);
     if(auto.launch&&first<488)ascent=launchLayer(head);
     for(const t of assisted.keys())if(firstPosition==null||t<firstPosition)firstPosition=t;
    }catch(e){
     if(closed||signal?.aborted)throw e;
     // The original fitted trajectory remains usable without the reference.
     fitUnavailable=true;
    }
   }
   // Retain both endpoints exactly. Include dense samples around the start
   // and final descent, where the compact overview could omit short events.
   const headEnd=first+step*Math.ceil(60/step);
   const tailStart=first+Math.max(end*windowSize,step*Math.ceil((span-300)/step));
   const rows=overview?[
    ...head.filter(p=>p.met<headEnd),
    ...overview.filter(p=>p.met>=headEnd&&p.met<tailStart),
    ...tail.filter(p=>p.met>=tailStart)
   ]:tail?[...head.filter(p=>index(p.met)===0),...tail.filter(p=>index(p.met)===end)]:head;
   for(let i=1;i<rows.length;i++)rows[i]={...rows[i],gap:breaks(rows[i-1],rows[i])};
   const failed=i=>(failures.get(i)??0)>Date.now();
   function request(i,delay=0){
    if(closed||i>end||cache.has(i)||inFlight.has(i)||failed(i)||scheduled===i)return;
    failures.delete(i);
    clearTimeout(timer);
    scheduled=i;
    timer=setTimeout(async()=>{
     scheduled=null;
     if(closed||cache.has(i)||inFlight.size>=2)return;
     inFlight.add(i);
     try{await load(i)}
     catch{if(!closed)failures.set(i,Date.now()+5000)}
     finally{inFlight.delete(i)}
     if(closed)return;
     if(i===active)onChange?.();
     else if(rate<=300&&!cache.has(active))request(active,rate===0?100:0);
    },delay);
   }
   function resolve(t,speed){
    if(ascent.length&&t<488){
     const p=sample(ascent,t,false);
     if(p){
      if(!Number.isInteger(t)){
       const i=lowerBound(ascent,t);
       if(ascent[i]?.modelPosition||ascent[i-1]?.modelPosition){
        p.modelPosition=true;p.modelOnly=!!(ascent[i]?.modelOnly||ascent[i-1]?.modelOnly);
        p.autoReference='ascent';
        if(p.modelOnly)for(const k of ['shipLit','shipKnown','shipRing','boosterLit','boosterKnown','boosterRing','caught'])delete p[k];
       }
      }
      return p;
     }
    }
    const i=index(t),block=cache.get(i);
    if(block)return sample(block,t,false);
    // A neighboring block can already contain this precise second in
    // its overlap, even if we have not yet fetched the whole page.
    const offset=t-first-i*windowSize;
    const nearby=offset<maxGap?cache.get(i-1):offset>=windowSize-maxGap?cache.get(i+1):null;
    const exact=nearby&&sample(nearby,t,false);
    if(exact)return exact;
    const point=sample(rows,t,true);
    // At ordinary speed and when seeking to a specific second, wait for
    // detail rather than showing a coarse estimate in a possible outage.
    return speed<=1&&point?.coarse&&!failures.has(i)?null:point;
   }
   function nextPosition(t){
    if(closed||!finite(t)||t>=last)return null;
    let best=Infinity;
    // Search all exact observations, including the edges of prefetched
    // chunks. A sampled overview can skip the first fix after a dropout.
    for(const list of [rows,...cache.values()]){
     for(let j=lowerBound(list,Math.floor(t)+1);j<list.length&&list[j].met<best;j++){
      if(located(list[j])){best=list[j].met;break}
     }
    }
    return finite(best)?best:null;
   }
   function at(t,speed=1){
    if(closed||!finite(t)||t<first||t>last)return null;
    active=index(t);rate=speed;
    if(scheduled!=null&&(scheduled!==active&&!(scheduled===active+1&&rate>0)||rate>300)){clearTimeout(timer);scheduled=null}
    const block=cache.get(active);
    if(block){
     // Touch this block before prefetching the next one.
     cache.delete(active);cache.set(active,block);
     if(rate>0&&rate<=300&&first+(active+1)*windowSize-t<Math.max(15,rate*3))request(active+1);
    }else if(rate<=300)request(active,rate===0?100:0);
    // At 1200x a whole detailed page goes by in a second. Use the
    // overview while fast forwarding and refine on pause or slow down.
    return resolve(t,rate);
   }
   function trail(t,seconds=5400,received=false){
    if(closed||!finite(t)||t<first)return [];
    if(!combined){
     combined=rows.filter(p=>!cache.has(index(p.met)));
     for(const [i,block] of cache)for(const p of block)if(index(p.met)===i)combined.push(p);
     if(ascent.length)combined=ascent.concat(combined.filter(p=>p.met>=488));
     combined.sort((a,b)=>a.met-b.met);
    }
    const result=[],start=Math.max(first,t-seconds),stride=Math.max(1,(t-start)/850);
    let prev,gap=false;
    for(let i=lowerBound(combined,start);i<combined.length&&combined[i].met<=t;i++){
     const p=combined[i];
     if(!located(p)||received&&(p.interpolated||p.gapEstimate||p.autoReference&&!p.received)){gap=true;continue}
     gap=gap||!!prev&&breaks(prev,p);
     prev=p;
     if(!gap&&result.length&&t-p.met>120&&p.met-result.at(-1).met<stride)continue;
     result.push(p.gap===gap?p:{...p,gap});gap=false;
    }
    const tip=resolve(t,rate);
    if(tip&&located(tip)&&!received&&result.at(-1)?.met!==t)result.push({...tip,gap:gap||!!prev&&breaks(prev,tip)});
    return received?result.map(q=>q.received&&!q.interpolated?{...q,...q.received}:q):result;
   }
   return {flight,first,last,epoch,fitUnavailable,relativeClock:!!relativeClock,readings,rows,step,at,trail,nextPosition,dispose,
    get firstPosition(){return firstPosition},
    get loading(){return !closed&&rate<=300&&!cache.has(active)&&!failures.has(active)},
    get detailError(){return !closed&&failures.has(active)}};
  }catch(e){dispose();throw e}
 }
 return {open};
})();
