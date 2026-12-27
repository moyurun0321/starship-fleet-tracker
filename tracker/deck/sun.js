// USNO approximate solar coordinates and sidereal rotation.
// https://aa.usno.navy.mil/faq/sun_approx
// https://aa.usno.navy.mil/faq/GAST
const Sun=(()=>{
 const rad=Math.PI/180,earth=6371000,au=149597870700;
 const clamp=x=>Math.max(-1,Math.min(1,x));
 const distances=new WeakMap();

 // UTC approximates UT1. ECEF x points to 0° longitude, y to 90° E, z north.
 function vector(unixSeconds){
  const days=(unixSeconds-946728000)/86400;
  const g=(357.529+.98560028*days)*rad;
  const lambda=(280.459+.98564736*days+1.915*Math.sin(g)+.020*Math.sin(2*g))*rad;
  const e=(23.439-.00000036*days)*rad;
  const sidereal=((18.697375+24.065709824279*days)%24)*15*rad;
  const x=Math.cos(lambda),y=Math.cos(e)*Math.sin(lambda);
  const c=Math.cos(sidereal),s=Math.sin(sidereal);
  const v=[c*x+s*y,c*y-s*x,Math.sin(e)*Math.sin(lambda)];
  distances.set(v,1.00014-.01671*Math.cos(g)-.00014*Math.cos(2*g));
  return v;
 }

 function dot({lat,lon},v){
  const p=lat*rad,l=lon*rad;
  return Math.cos(p)*(v[0]*Math.cos(l)+v[1]*Math.sin(l))+v[2]*Math.sin(p);
 }
 // Geometric elevation of the Sun's center, without refraction.
 function elevation(site,v){
  return Math.asin(clamp(dot(site,v)))/rad;
 }

 // Visible solar disk fraction at the vehicle. Spherical Earth matches
 // the geometric footprint. No atmospheric attenuation or limb darkening.
 function light(point,v){
  if(!Number.isFinite(point.alt))return NaN;
  const r=earth+Math.max(0,point.alt);
  const range=distances.get(v)??1;
  const ratio=r/(range*au),cosine=clamp(dot(point,v));
  const parallax=Math.sqrt(1-2*ratio*cosine+ratio*ratio);
  const a=.2666*rad/(range*parallax);
  const b=Math.asin(earth/r);
  const d=Math.acos(clamp((ratio-cosine)/parallax));
  if(d>=a+b)return 1;
  if(d<=b-a)return 0;
  if(d<=a-b)return 1-(b/a)**2;
  // Angular disk overlap, expressed as two circular segments.
  const x=(d*d+a*a-b*b)/(2*d);
  const alpha=Math.acos(clamp(x/a)),beta=Math.acos(clamp((d-x)/b));
  const segment=t=>t-Math.sin(t)*Math.cos(t);
  const covered=(segment(alpha)+(b/a)**2*segment(beta))/Math.PI;
  return Math.min(1,Math.max(0,1-covered));
 }
 // The observer's twilight is geometric. Ship twilight describes a
 // partially occulted solar disk, independent of the local ground phase.
 function visibility(elev,fraction){
  if(!Number.isFinite(elev)||!Number.isFinite(fraction))
   return {ground:'unknown',ship:'unknown',visible:false,label:'Lighting unknown'};
  const ground=elev>=0?'daylight':elev>=-18?'twilight':'night';
  const ship=fraction>=1?'daylight':fraction>0?'twilight':'night';
  const visible=ground!=='daylight'&&ship!=='night';
  return {ground,ship,visible,label:visible?'Visible':'Not visible'};
 }
 function sight(site,position,unixSeconds){
  const sun=vector(unixSeconds),elev=elevation(site,sun),fraction=light(position,sun);
  return {elev,fraction,...visibility(elev,fraction)};
 }
 // Only call within an above-threshold pass. Sample both light conditions
 // together and refine each transition before rounding the display times.
 function intervals(start,end,at){
  const ranges=[];
  let previous=at(start),open=previous.visible?start:null;
  let daylight=previous.ground==='daylight',shadow=previous.ship==='night';
  const n=Math.max(1,Math.ceil((end-start)*2));
  let last=start;
  for(let i=1;i<=n;i++){
   const t=start+(end-start)*i/n,now=at(t);
   daylight=daylight&&now.ground==='daylight';
   shadow=shadow&&now.ship==='night';
   if(now.visible!==previous.visible){
    let lo=last,hi=t;
    for(let j=0;j<10;j++){
     const mid=(lo+hi)/2;
     if(at(mid).visible===now.visible)hi=mid;else lo=mid;
    }
    const boundary=(lo+hi)/2;
    if(now.visible)open=boundary;
    else{if(open!==null&&boundary>open)ranges.push([open,boundary]);open=null}
   }
   previous=now;last=t;
  }
  if(open!==null&&end>open)ranges.push([open,end]);
  const reason=ranges.length?'':daylight?'Daylight at the observer throughout':shadow?'Ship in shadow throughout':'No sunlight on the ship while the ground is dark';
  return {ranges,reason,visible:ranges.length>0};
 }
 return {vector,elevation,light,visibility,sight,intervals};
})();
