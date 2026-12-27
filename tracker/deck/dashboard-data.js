// Read-only analysis. Never insert display scenarios or predictions in a dataset.
const FlightData=(()=>{
 const f=Number.isFinite,d=Math.PI/180,mu=398600.4418,spin=7.292115e-5;
 const metrics={
  height:['Altitude','km'],speed:['Speed','km/h'],vertical:['Vertical rate','m/s'],horizontal:['Horizontal speed','m/s'],
  accel:['Speed change','m/s²'],path:['Flight path','°'],heading:['Heading','°'],down:['From launch pad','km'],
  distance:['Ground distance','km'],slant:['Slant to pad','km'],cross:['Cross-range','km'],interval:['Sample interval','s'],
  lat:['Latitude','°'],lon:['Longitude','°'],q:['Dynamic pressure','kPa'],mach:['Mach',''],rho:['Air density','kg/m³'],
  temp:['Air temperature','K'],pressure:['Static pressure','Pa'],sound:['Speed of sound','m/s'],cone:['Mach angle','°'],
  heat:['Heating proxy','W/cm²'],load:['Heat integral','kJ/cm²'],energy:['Specific energy','MJ/kg'],inclination:['Inclination','°'],
  perigee:['Perigee','km'],apogee:['Apogee','km'],sma:['Semi-major axis','km'],ecc:['Eccentricity',''],period:['Period','min'],
  inertial:['Inertial speed','km/h'],momentum:['Angular momentum','km²/s'],x:['ECEF X','km'],y:['ECEF Y','km'],z:['ECEF Z','km'],
  vx:['ECEF Vx','m/s'],vy:['ECEF Vy','m/s'],vz:['ECEF Vz','m/s'],axis:['Screen angle','°'],pitch:['Pitch','°'],nose:['Nose heading','°'],
  shipRing:['Ship propellant','%'],boosterRing:['Booster propellant','%'],shipEngines:['Ship lit',''],boosterEngines:['Booster lit',''],
  arms:['Tower arms','°'],az:['Observer bearing','°'],el:['Elevation','°'],range:['Observer distance','km'],sun:['Sunlit fraction','%']
 };
 const groups={Flight:['height','speed','vertical','horizontal','accel','path','heading','interval'],
  Geometry:['down','slant','distance','cross','lat','lon','heading','path'],
  Atmosphere:['q','mach','heat','load','rho','pressure','temp','sound','cone'],
  Orbit:['apogee','perigee','energy','inclination','period','sma','ecc','inertial','momentum'],
  Vector:['x','y','z','vx','vy','vz','inertial','speed'],Vehicle:['pitch','axis','nose','shipRing','boosterRing','shipEngines','boosterEngines','arms'],
  Observer:['el','az','range','sun']};
 function air(h,v){
  if(!f(h)||h<-.5||h>600)return {};
  const rho=Orbit.density(h*1000),out={rho};
  // Linear interpolation of 1976 standard temperatures, lower atmosphere only.
  const layers=[[0,288.15],[11,216.65],[20,216.65],[32,228.65],[47,270.65],[51,270.65],[71,214.65],[84.852,186.946]];
  const z=Math.max(0,h)*6356.766/(6356.766+Math.max(0,h)),i=layers.findIndex(([b],i)=>i&&z<=b);
  if(i>0){
   const [a,x]=layers[i-1],[b,y]=layers[i];
   out.temp=x+(y-x)*(z-a)/(b-a);out.pressure=rho*287.05287*out.temp;out.sound=Math.sqrt(1.4*287.05287*out.temp);
   if(f(v)){out.mach=v/out.sound;if(out.mach>1)out.cone=Math.asin(1/out.mach)/d}
  }
  if(f(v)&&v>=0){
   out.q=.0005*rho*v*v;
   // Sutton-Graves Earth coefficient with a reference radius of one metre.
   if(h<=120)out.heat=1.74153e-8*Math.sqrt(rho)*v**3;
  }
  return out;
 }
 const angle=(a,b)=>Math.atan2(Math.sin((b.lon-a.lon)*d)*Math.cos(b.lat*d),
   Math.cos(a.lat*d)*Math.sin(b.lat*d)-Math.sin(a.lat*d)*Math.cos(b.lat*d)*Math.cos((b.lon-a.lon)*d));
 function vector(p,v,heading,vertical){
  const [x,y,z]=toECEF({lat:p.lat,lon:p.lon,alt:p.height*1000}).map(n=>n/1000);
  const out={x,y,z};
  if(![v,vertical,heading].every(f)||v<2||Math.abs(vertical)>v)return out;
  const a=p.lat*d,b=p.lon*d,h=Math.sqrt(v*v-vertical*vertical);
  const e=h*Math.sin(heading*d),n=h*Math.cos(heading*d),r=vertical*Math.cos(a)-n*Math.sin(a);
  out.vx=r*Math.cos(b)-e*Math.sin(b);out.vy=r*Math.sin(b)+e*Math.cos(b);out.vz=vertical*Math.sin(a)+n*Math.cos(a);
  const u=out.vx/1000-y*spin,w=out.vy/1000+x*spin,k=out.vz/1000;
  const speed=Math.hypot(u,w,k),radius=Math.hypot(x,y,z),energy=speed**2/2-mu/radius;
  const j=x*w-y*u,momentum=Math.hypot(y*k-z*w,z*u-x*k,j);
  Object.assign(out,{inertial:speed*3600,energy,momentum});
  if(momentum>1)out.inclination=Math.acos(V(j/momentum,-1,1))/d;
  if(energy<0&&momentum>1){
   const sma=-mu/(2*energy),ecc=Math.sqrt(Math.max(0,1+2*energy*(momentum/mu)**2));
   Object.assign(out,{sma,ecc,perigee:sma*(1-ecc)-6371,apogee:sma*(1+ecc)-6371,period:2*Math.PI*Math.sqrt(sma**3/mu)/60});
  }
  return out;
 }
 function build(input,{pad,epoch,course,observer,webcast=false}={}){
  const rows=[];
  for(const p of input){
   if(!p||p.illustrative||p.scenario||p.modelOnly||p.projection||p.proxy||p.catchEstimate||p.interpolated||p.held||p.predicted)continue;
   const t=p.met??p.t;
   if(!f(t)||t<=(rows.at(-1)?.t??-Infinity)||!f(p.alt)&&!f(p.speed))continue;
   const prev=rows.at(-1),interval=prev?t-prev.t:null;
   const gap=!prev||p.gap||interval>95||webcast&&((p.binStart??t)-prev.end>4);
   const r={t,interval,gap:!!gap,end:p.binEnd??t};
   if(f(p.alt))r.height=p.alt/1000;
   const raw=p.received||p;
   if(f(raw.lat)&&f(raw.lon)&&Math.abs(raw.lat)<=90&&Math.abs(raw.lon)<=180&&
      !p.gapEstimate&&!p.modelPosition&&!p.autoReference&&!p.recoveredGlobe&&!(p.age>0)&&!p.mapFit&&p.map!==3){
    r.lat=raw.lat;r.lon=raw.lon;
   }
   for(const key of ['axis','nose','pitch','shipRing','boosterRing','arms'])if(f(p[key])&&!(['axis','nose','pitch'].includes(key)&&p.heldPose))r[key]=p[key];
   for(const key of ['ship','booster'])if(f(p[key+'Lit'])&&p[key+'Known']===(key==='ship'?63:2**33-1))
    r[key+'Engines']=p[key+'Lit'].toString(2).replace(/0/g,'').length;
   const speed=p.speed??p.spd;
   if(f(speed)&&speed>=0&&speed<=13500&&(webcast||speed>0))r.speed=speed*3.6;
   if(!p.retrospective&&!p.autoReference&&!p.gapEstimate&&!(p.age>0)){
    if(f(p.vz))r.vertical=p.vz;
    if(f(p.bearing)&&f(r.lat))r.heading=p.bearing;
   }
   rows.push(r);
  }
  let ground=0,load=0;
  for(let i=0;i<rows.length;i++){
   const p=rows[i],prev=rows[i-1],next=rows[i+1],pos=f(p.lat);
   const left=!p.gap&&f(prev?.lat)&&f(prev.height)?prev:p;
   const right=next&&(p.t>=0||next.t<0)&&!next.gap&&f(next.lat)&&f(next.height)&&next.t-left.t<=95?next:p;
   if(pos&&f(p.height)&&right!==left){
    const asFix=r=>({...r,gps:r.t,alt:r.height*1000});
    const m=direction(asFix(left),asFix(right));
    if(m){if(!webcast)p.speed??=m.speed*3.6;p.vertical??=m.vz;p.heading??=m.bearing}
   }
   if(!p.gap){
    if(f(p.height)&&f(prev.height))p.vertical??=(p.height-prev.height)*1000/p.interval;
    if(f(p.speed)&&f(prev.speed))p.accel=(p.speed-prev.speed)/3.6/p.interval;
   }
   const v=f(p.speed)?p.speed/3.6:null;
   if(f(v)&&f(p.vertical)&&v>=Math.abs(p.vertical)){
    p.horizontal=Math.sqrt(v*v-p.vertical*p.vertical);
    if(v>.5)p.path=Math.asin(p.vertical/v)/d;
   }
   Object.assign(p,air(p.height,v));
   if(f(p.heat)){
    if(!p.gap&&f(prev.heat))load+=(prev.heat+p.heat)*.0005*p.interval;
    p.load=load;
   }
   if(!pos)continue;
   if(!p.gap&&f(prev?.lat)){
    const km=Orbit.groundAngle(prev,p)*d*6371;
    if(km<=p.interval*13){ground+=km;p.distance=ground}
    else p.positionGap=true;
   }else if(!i)p.distance=0;
   if(pad){
    const rad=Orbit.groundAngle(pad,p)*d;
    p.down=6371*rad;
    if(f(course))p.cross=6371*Math.asin(Math.sin(rad)*Math.sin(angle(pad,p)-course*d));
    if(f(p.height))p.slant=SkyMath.look(pad,{...p,alt:p.height*1000}).km;
   }
   if(!f(p.height))continue;
   Object.assign(p,vector(p,v,p.heading,p.vertical));
   const loc={lat:p.lat,lon:p.lon,alt:p.height*1000};
   if(observer){
    const l=SkyMath.look(observer,loc);Object.assign(p,{az:l.az,el:l.el,range:l.km});
   }
   if(f(epoch))p.sun=100*Sun.light(loc,Sun.vector(epoch+p.t));
  }
  return rows;
 }
 function closest(rows,t){
  let l=0,r=rows.length;
  while(l<r){const i=(l+r)>>1;if(rows[i].t<t)l=i+1;else r=i}
  const before=rows[l-1],after=rows[l];
  if(!before&&!after)return null;
  if(after?.t===t)return after;
  if(!after||!before)return Math.abs((after||before).t-t)<.51?after||before:null;
  if(after.gap&&Math.min(t-before.t,after.t-t)>.51)return null;
  return t-before.t<=after.t-t?before:after;
 }
 function offset(data,key){
  if(key==='start')return data.rows[0]?.t;
  if(key==='lift')return 0;
  if(key==='peak'){
   let best=null;
   for(const p of data.rows)if(p.t>=0&&p.t<=200&&f(p.q)&&(!best||p.q>best.q))best=p;
   return best?.t;
  }
  const re={entry:/atmospheric entry|re[ -]?entry|entry interface/i,landing:/ship catch|ship landing burn shutdown|ship splashdown|starship (?:landing|catch|splashdown)|arms closed/i,split:/stage sep|hot[ -]?stag/i,cutoff:/ship engine cutoff|seco|ship engine shut/i}[key];
  return data.marks.find(m=>m.seconds>0&&re?.test(m.label)&&!/booster|super heavy|check|opportunity/i.test(m.label))?.seconds;
 }
 function delta(key,value,ref){
  if(![value,ref].every(f))return null;
  return ['heading','az','lon','nose','axis'].includes(key)?wrap(value-ref):value-ref;
 }
 // Only named columns with known units. Never use the reset-prone onboard MET.
 function csv(text){
  const lines=text.trim().split(/\r?\n/).filter(l=>l&&!l.startsWith('#'));
  const names=lines.shift()?.replace(/"/g,'').toLowerCase().split(',').map(s=>s.trim())||[];
  const pick=(...keys)=>names.findIndex(k=>keys.includes(k));
  const ti=pick('met_sched','met_sched_s','met_s','t_s','mission_seconds'),ai=pick('alt','alt_m','altitude_m','altitude'),ki=pick('alt_km','altitude_km','height_km');
  const yi=pick('lat','lat_deg','latitude','latitude_deg'),xi=pick('lon','lon_deg','longitude','longitude_deg');
  const rows=[],source=pick('source');
  const si=pick('speed_kmh','speed_km_h'),vi=pick('speed_m_s','speed_mps');
  let series;
  for(const line of lines){
   const cells=line.split(','),get=i=>cells[i]?.replace(/"/g,'').trim()?Number(cells[i].replace(/"/g,'')):null;
   const met=get(ti),lat=get(yi),lon=get(xi),alt=ai>=0?get(ai):f(get(ki))?get(ki)*1000:null;
   if(![met,alt].every(f)||alt< -1000||alt>2000000||Math.abs(met)>604800)continue;
   const p={met,alt,lat,lon};
   if(source>=0){
    series??=cells[source];
    if(cells[source]!==series)throw Error('Import one source at a time.');
   }
   const s=get(si),v=get(vi);
   if(f(s)||f(v))p.speed=f(s)?s/3.6:v;
   if(rows.at(-1)?.met>=met)throw Error('Sample times must increase.');
   rows.push(p);
  }
  if(rows.length<2)throw Error('Expected met_sched, alt in metres, lat and lon or tracker CSV.');
  return rows;
 }
 // Direction of the rear camera in the earth's east, north, up frame.
 // https://www.w3.org/TR/orientation-event/#worked-example
 function aim(e){
  if(![e.beta,e.gamma].every(f)||!(e.absolute&&f(e.alpha)||f(e.webkitCompassHeading)))return null;
  const a=(e.absolute&&f(e.alpha)?e.alpha:-e.webkitCompassHeading)*d,b=e.beta*d,g=e.gamma*d;
  const east=-Math.cos(a)*Math.sin(g)-Math.sin(a)*Math.sin(b)*Math.cos(g);
  const north=-Math.sin(a)*Math.sin(g)+Math.cos(a)*Math.sin(b)*Math.cos(g);
  if(Math.hypot(east,north)<.001)return null;
  return {az:(360+Math.atan2(east,north)/d)%360,el:Math.asin(V(-Math.cos(b)*Math.cos(g),-1,1))/d};
 }
 return {build,air,vector,closest,offset,delta,csv,metrics,groups,aim};
})();
