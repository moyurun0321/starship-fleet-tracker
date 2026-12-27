// Retrospective display solution. It never feeds the contributor, archived
// measurements, or live forecasts. Times and angles are in seconds and degrees.
const ReplayFit=(()=>{
 const rad=Math.PI/180,finite=Number.isFinite;
 const unit=(lat,lon)=>[Math.cos(lat*rad)*Math.cos(lon*rad),Math.cos(lat*rad)*Math.sin(lon*rad),Math.sin(lat*rad)];
 const geo=([x,y,z])=>({lat:Math.atan2(z,Math.hypot(x,y))/rad,lon:Math.atan2(y,x)/rad});
 function phase(flight,t,key){
  if(flight!==16)return key;
  return t<488?'launch':t<1556?'coast':t<1576?'powered':t<77727?'orbit':'entry';
 }
 // Average observations within a mission second. Prefer measured fixes
 // to extrapolated packets and prefer raw coordinates to a warming filter.
 function observations(rows,flight){
  const byTime=new Map(),held=[],breaks=[];
  for(const [t,lat,lon,alt,speed,age,key,rawLat,rawLon,candidate] of rows){
   if(phase(flight,t,key)!=='orbit')breaks.push(t);
   else if(lat===null&&lon===null&&Number.isInteger(t)&&alt>=120000&&alt<=450000&&speed>=6500&&speed<=8300&&
      Array.isArray(candidate)&&candidate.length===2&&candidate.every(finite)&&
      Math.abs(candidate[0])<=90&&Math.abs(candidate[1])<=180){
    held.push({t,lat:candidate[0],lon:candidate[1],alt,speed});
   }
   const raw=finite(rawLat)&&finite(rawLon);
   if(![t,lat,lon,alt,speed].every(finite)||!Number.isInteger(t))continue;
   const confidence=raw?3:!age?2:1;
   const p=byTime.get(t);
   if(p&&p.confidence>confidence)continue;
   const v=raw?unit(rawLat,rawLon):unit(lat,lon);
   if(p&&p.confidence===confidence){
    p.n++;for(let i=0;i<3;i++)p.v[i]+=(v[i]-p.v[i])/p.n;
   }else byTime.set(t,{t,v,alt,speed,n:1,confidence,key:phase(flight,t,key)});
  }
  if(held.length){
   // Only independent, raw fixes can confirm a held second. Never count
   // propagated positions, duplicates or another recovered point as evidence.
   const direct=new Map();
   for(const p of byTime.values())if(p.key==='orbit'&&p.confidence===3)
    direct.set(p.t,{...geo(p.v),alt:p.alt,speed:p.speed});
   const lookup=t=>direct.get(t),arc=Orbit.futureArc(lookup);
   breaks.sort((a,b)=>a-b);
   let i=0;
   for(const p of held.sort((a,b)=>a.t-b.t)){
    while(i<breaks.length&&breaks[i]<p.t)i++;
    if(byTime.get(p.t)?.confidence>=2)continue;
    const stop=breaks[i]??86400;
    if(Orbit.corroborate(p,lookup,stop)||arc(p,stop))
     byTime.set(p.t,{...p,key:'orbit',v:unit(p.lat,p.lon),confidence:2,n:1,recovered:true});
   }
  }
  return [...byTime.values()].sort((a,b)=>a.t-b.t);
 }
 // Local quadratic regression in Earth-fixed Cartesian coordinates. The
 // same neighborhood is available when playing forward, backward or seeking.
 function smooth(rows,t,width,first,last){
  let coef;
  for(let pass=0;pass<3;pass++){
   let a=0,b=0,c=0,d=0,e=0;
   const target=[0,0,0,0,0,0,0,0,0];
   for(let i=first;i<last;i++){
    const p=rows[i],u=(p.t-t)/width,z=u*u;
    let w=(1-z)**2*(p.confidence===1?.08:1);
    if(coef){
     let sq=0;
     for(let k=0;k<3;k++)sq+=(p.v[k]-coef[k]-coef[k+3]*u-coef[k+6]*z)**2;
     w/=1+sq*(6371/(p.alt<10000?1.5:12))**2;
    }
    a+=w;b+=w*u;c+=w*z;d+=w*u*z;e+=w*z*z;
    for(let k=0;k<3;k++){
     const m=w*p.v[k];
     target[k]+=m;target[k+3]+=m*u;target[k+6]+=m*z;
    }
   }
   const A=c*e-d*d,B=c*d-b*e,C=b*d-c*c,D=a*e-c*c,E=b*c-a*d,F=a*c-b*b;
   const det=a*A+b*B+c*C;
   if(det<1e-10)return null;
   coef=[];
   for(let k=0;k<3;k++){
    const x=target[k],y=target[k+3],z=target[k+6];
    coef[k]=(A*x+B*y+C*z)/det;coef[k+3]=(B*x+D*y+E*z)/det;coef[k+6]=(C*x+E*y+F*z)/det;
   }
  }
  return geo(coef);
 }
 // Fill only bounded outages. Great-circle interpolation follows the
 // surface curvature, including when the two fixes straddle the date line.
 function bridges(rows,fitted,flight){
  const missing=new Map();
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i],dt=b.t-a.t;
   if(dt<=1||a.key!==b.key||a.confidence===1||b.confidence===1)continue;
   const coast=a.key==='orbit'||a.key==='coast';
   const low=Math.min(a.alt,b.alt)<5000;
   if(dt>(coast?90:low?5:a.key==='entry'?20:10))continue;
   if(flight===16&&[138,140,488,1556,1576,77727,77737].some(t=>t>a.t&&t<=b.t))continue;
   const l=fitted.get(a.t)??geo(a.v),r=fitted.get(b.t)??geo(b.v);
   const angle=Orbit.groundAngle(l,r)*rad,km=angle*6371;
   const distance=dt*(a.speed+b.speed)/2000;
   if(km>distance*1.35+(low?.5:10)||coast&&km<.7*distance||
      Math.abs(b.alt-a.alt)>distance*1300+250)continue;
   const u=unit(l.lat,l.lon),v=unit(r.lat,r.lon);
   const bearing=(Math.atan2(Math.sin((r.lon-l.lon)*rad)*Math.cos(r.lat*rad),
    Math.cos(l.lat*rad)*Math.sin(r.lat*rad)-Math.sin(l.lat*rad)*Math.cos(r.lat*rad)*Math.cos((r.lon-l.lon)*rad))/rad+360)%360;
   for(let j=1;j<dt;j++){
    const k=j/dt,t=a.t+j;
    const s=angle<1e-8?1-k:Math.sin(angle*(1-k))/Math.sin(angle);
    const z=angle<1e-8?k:Math.sin(angle*k)/Math.sin(angle);
    const alt=a.alt+(b.alt-a.alt)*k,speed=a.speed+(b.speed-a.speed)*k;
    const position=geo(u.map((x,n)=>x*s+v[n]*z));
    missing.set(t,{...position,alt,speed,t,flight,phase:a.key,gapEstimate:true,reading:a.t,
     bearing:km>.01?bearing:null,vz:(b.alt-a.alt)/dt,age:null,inclination:null});
   }
  }
  return missing;
 }
 function solve(input,flight){
  const rows=observations(input,flight),fitted=new Map();
  let start=0;
  while(start<rows.length){
   let end=start+1;
   const key=rows[start].key;
   while(end<rows.length&&rows[end].key===key&&rows[end].t-rows[end-1].t<=30)end++;
   const block=rows.slice(start,end);start=end;
   if(block.length<7)continue;
   const coast=key==='orbit'||key==='coast';
   let model=null;
   if(coast&&block.at(-1).t-block[0].t>=300){
    // Bound the orbit solver cost. All independent seconds contribute
    // to the 10 s mean directions. Keep the measured altitude and speed.
    const bins=[];
    for(let i=0;i<block.length;){
     const t0=block[i].t,v=[0,0,0];let count=0,time=0,alt=0,speed=0;
     while(i<block.length&&block[i].t<t0+10){
      const p=block[i++];if(p.confidence===1)continue;
      count++;time+=p.t;alt+=p.alt;speed+=p.speed;
      for(let k=0;k<3;k++)v[k]+=p.v[k];
     }
     if(count)bins.push({...geo(v),t:time/count,alt:alt/count,speed:speed/count});
    }
    model=Orbit.fitWebcastArc(bins,{id:key,label:key,arc:[block[0].t,block.at(-1).t+1]});
   }
   let lo=0,hi=0;
   for(const p of block){
    const predicted=model?.at(p.t,p.alt,p.speed);
    if(predicted){fitted.set(p.t,predicted);continue}
    const width=coast?150:key==='entry'?Math.min(120,Math.max(5,p.alt/900)):key==='launch'?15:6;
    while(lo>0&&block[lo-1].t>p.t-width)lo--;
    while(lo<block.length&&block[lo].t<=p.t-width)lo++;
    while(hi>0&&block[hi-1].t>=p.t+width)hi--;
    while(hi<block.length&&block[hi].t<p.t+width)hi++;
    if(hi-lo<7)continue;
    const fix=smooth(block,p.t,width,lo,hi);
    if(fix&&[fix.lat,fix.lon].every(finite))fitted.set(p.t,fix);
   }
  }
  fitted.recovered=new Map();
  for(const p of rows)if(p.recovered){
   fitted.recovered.set(p.t,{lat:p.lat,lon:p.lon});
   if(!fitted.has(p.t))fitted.set(p.t,geo(p.v));
  }
  fitted.missing=bridges(rows,fitted,flight);
  return fitted;
 }
 async function load(read,first,last,flight){
  // Read compact positions from the entire recording, independently of
  // the small cache of detailed playback pages. Limit concurrent reads.
  const rows=[];
  let from=first;
  async function next(){
   while(from<=last){
    const start=from;from+=3600;
    const data=await read('&trajectory=1&from='+start+'&to='+Math.min(last,start+3599));
    if(!Array.isArray(data.positions))throw Error('No trajectory');
    for(const p of data.positions)rows.push(p);
   }
  }
  await Promise.all([next(),next(),next()]);
  return solve(rows,flight);
 }
 // Run the live Flight 16 estimators once in MET order. This local
 // history is independent of the reader, playback speed and seek order.
 function auto16(samples,reference,{launch=true,arrival=true}={}){
  const fixes=new Map(),book=new Map();
  const memory={book:()=>book,put:(_,t,value)=>book.set(t,value)};
  const guide=t=>Plan16.launchReference(reference,t);
  let previous=null;
  for(const p of samples){
   const t=p.met;
   if(p.flight!==16||p.diverted||p.gapEstimate||p.gpsFix)continue;
   const right=t<140,stage=right?'A':'S';
   const f={s:finite(p.speed)?p.speed*3.6:null,h:finite(p.alt)?p.alt/1000:null,
    dp:p.alt<100000?1:0,ss:'Webcast',hs:'Webcast',fit:p.velocity};
   const q={seconds:t,observedFlight:16,stage,right,fields:[],result:{},
    fused:{[stage]:f},caught:p.caught,arms:finite(p.arms)};
   const located=finite(p.lat)&&finite(p.lon);
   let fix;
   if(launch&&t>=0&&t<488&&finite(p.alt)&&finite(p.speed)){
    // Keep direct large-globe fixes and reject measurements inconsistent
    // with this trajectory. A short capture can start mid-ascent.
    const ref=guide(t);
    if(t===0&&p.alt<=300&&p.speed<15)fix=launchPad;
    else if(ref&&Math.abs(ref.alt-p.alt)<Math.max(6500,ref.alt*.18)&&
            Math.abs(ref.speed-p.speed)<Math.max(370,ref.speed*.22)){
     const ascent=Fusion.climb(q,memory,launchPad,true,guide);
     fix=ascent&&(!ascent.late||ascent.assisted)?ascent:ref;
    }
    if(located&&p.map===2&&!p.age)continue;
   }else if(arrival&&t>=79000&&Fusion.returnWindow(q)){
    const reading=located?{...p,globe:true,large:p.map===2}:null;
    if(previous&&t-previous.met>120)previous=null;
    if(!reading||Fusion.approachCue(q,reading))
     fix=Fusion.starbaseReturn(q,reference,previous,reading);
    previous=fix||reading||previous;
   }
   if(!fix)continue;
   const v=fix.velocity;
   const fields={lat:fix.lat,lon:fix.lon,autoReference:t<488?'ascent':'return'};
   if(v&&finite(v.bearing)&&finite(v.vz)&&finite(p.speed)){
    fields.bearing=v.bearing;
    fields.vz=v.horizontal||v.vz?p.speed*v.vz/Math.hypot(v.horizontal,v.vz):0;
   }
   fixes.set(t,fields);
  }
  return fixes;
 }
 return {load,solve,auto16};
})();
