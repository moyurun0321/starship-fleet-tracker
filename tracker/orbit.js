// WGS 84 geodetic positions, rotated into an inertial frame aligned at the fit epoch.
const Orbit = (() => {
  const mu = 3.986004418e14;
  const earth = 6378137;
  const flattening = 1 / 298.257223563;
  const e2 = flattening * (2 - flattening);
  const rotation = 7.292115e-5;
  const rad = Math.PI / 180;
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const scale = (a, k) => a.map(x => x * k);
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  const norm = a => Math.hypot(...a);
  const j2 = 1.08262668e-3;
  const forecastStep = 30;
  function acceleration([x, y, z]) {
    const radiusSquared = x*x + y*y + z*z;
    const base = -mu / (radiusSquared * Math.sqrt(radiusSquared));
    const shape = 1.5 * j2 * earth**2 / radiusSquared;
    const latitudeTerm = 5 * z*z / radiusSquared;
    return [
      base * x * (1 + shape * (1 - latitudeTerm)),
      base * y * (1 + shape * (1 - latitudeTerm)),
      base * z * (1 + shape * (3 - latitudeTerm)),
    ];
  }
  function rotate([x, y, z], angle) {
    return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle), z];
  }
  function position(sample, epoch) {
    const lat = sample.lat * rad, lon = sample.lon * rad;
    const n = earth / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    return rotate([
      (n + sample.alt) * Math.cos(lat) * Math.cos(lon),
      (n + sample.alt) * Math.cos(lat) * Math.sin(lon),
      (n * (1 - e2) + sample.alt) * Math.sin(lat),
    ], rotation * (sample.gps - epoch));
  }
  function geodetic(r, elapsed) {
    const [x, y, z] = rotate(r, -rotation * elapsed);
    const p = Math.hypot(x, y);
    let lat = Math.atan2(z, p * (1 - e2));
    for (let i = 0; i < 5; i++) {
      const n = earth / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
      lat = Math.atan2(z + e2 * n * Math.sin(lat), p);
    }
    const n = earth / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    return { lat: lat / rad, lon: Math.atan2(y, x) / rad, alt: p*Math.cos(lat)+z*Math.sin(lat)-earth*earth/n };
  }
  // Log interpolation of US Standard Atmosphere 1976, geometric altitude.
  // https://www.pdas.com/bigtables.html, Table 1, density in kg/m³.
  const air=[[0,1.225],[5,.73643],[10,.41351],[15,.19476],[20,.08891],[25,.040084],[30,.01841],[35,.0084634],[40,.0039957],[45,.0019663],[50,.0010269],[60,.00030968],[70,8.2829e-5],[80,1.8458e-5],[90,3.44e-6],[100,5.6044e-7],[110,9.6734e-8],[120,2.2199e-8],[130,8.1494e-9],[150,2.0752e-9],[170,7.8155e-10],[200,2.5407e-10],[250,6.0706e-11],[300,1.9159e-11],[400,2.8028e-12],[500,5.2148e-13],[600,1.1367e-13]];
  function density(height){
   const h=Math.max(0,height/1000);
   for(let i=1;i<air.length;i++){
    const [b,y]=air[i];
    if(h<=b){const [a,x]=air[i-1];return x*Math.pow(y/x,(h-a)/(b-a))}
   }
   return 0;
  }
  // Flight 15 effective beta (kg/m²) and vertical-plane lift / drag by
  // geometric height (m). Mid-entry estimates come from energy loss and
  // track curvature. The upper transition and terminal values are approximate.
  const entryKnots=[
    [0,480,0],[8000,480,0],[17000,400,0],[23000,430,.30],
    [30000,550,.54],[35000,630,.60],[70000,630,.60],
    [78000,500,.35],[86000,500,.27],[105000,3000,0]
  ];
  function blend(a,b,x){
    const f=Math.max(0,Math.min(1,(x-a)/(b-a)));
    return f*f*(3-2*f);
  }
  function entryProfile(height){
    for(let i=1;i<entryKnots.length;i++){
      const [h,b,l]=entryKnots[i];
      if(height<=h){
        const [h0,b0,l0]=entryKnots[i-1],f=blend(h0,h,height);
        return {beta:b0+(b-b0)*f,lift:l0+(l-l0)*f};
      }
    }
    return {beta:3000,lift:0};
  }
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const airVelocity=(r,v)=>[v[0]+rotation*r[1],v[1]-rotation*r[0],v[2]];
  // The local vertical projected perpendicular to the airflow and the
  // signed cross-track direction. Never invent a heading in vertical fall.
  function liftFrame(r,relative,speed){
    if(speed<50)return null;
    const flow=scale(relative,1/speed),side=cross(flow,r),length=norm(side);
    const horizontal=speed*length/norm(r);
    if(horizontal<50)return null;
    const right=scale(side,1/length);
    return {right,up:cross(right,flow),weight:blend(50,300,horizontal)};
  }
  // Three recent real fixes in one inertial frame. The curvature at
  // the middle fix tells us which way the ship was turning after removing
  // gravity. This estimates the lift direction, not the vehicle's roll.
  function entryMotion(a,b,c){
    const left=b.gps-a.gps,right=c.gps-b.gps;
    if(!(left>=8&&left<=45&&right>=8&&right<=45))return null;
    const ra=position(a,c.gps),rb=position(b,c.gps),rc=position(c,c.gps);
    const before=scale(add(rb,scale(ra,-1)),1/left);
    const after=scale(add(rc,scale(rb,-1)),1/right);
    const acc=scale(add(after,scale(before,-1)),2/(left+right));
    const aero=add(acc,scale(acceleration(rb),-1));
    const mid=airVelocity(rb,add(after,scale(acc,-right/2)));
    let v=add(after,scale(acc,right/2));
    const relative=airVelocity(rc,v),speed=norm(relative);
    if(!(speed>180&&speed<8500&&norm(aero)<40))return null;
    // A positive speed supplied at the last GPS epoch takes precedence.
    if(c.spd>0){
      if(Math.abs(c.spd-speed)>Math.max(120,.1*speed))return null;
      v=add(v,scale(relative,c.spd/speed-1));
    }
    const frame=liftFrame(rb,mid,norm(mid));
    const vertical=frame&&dot(aero,frame.up);
    const slope=vertical>.25?dot(aero,frame.right)/vertical:0;
    // Store the lateral / vertical-plane lift ratio (tangent of bank).
    const bank=Math.abs(slope)>.05?Math.max(-.85,Math.min(.85,slope)):0;
    return {v,bank};
  }
  function netForce(r,v,beta,entry,elapsed){
    const gravity=acceleration(r);
    if(!beta)return gravity;
    const relative=airVelocity(r,v),speed=norm(relative);
    const height=geodetic(r,0).alt,rho=density(height);
    const profile=entry&&height<105000?entryProfile(height):null;
    const drag=rho*speed/(2*(profile?.beta??beta));
    const result=add(gravity,scale(relative,-drag));
    if(!profile?.lift)return result;
    const frame=liftFrame(r,relative,speed);
    if(!frame)return result;
    // A measured turn is useful briefly. Do not assume it persists to
    // touchdown, prescribe a future reversal or steer towards a target.
    const turn=entry.bank*(1-blend(45,180,elapsed+entry.age));
    const normal=add(frame.up,scale(frame.right,turn));
    return add(result,scale(normal,drag*speed*profile.lift*frame.weight));
  }
  // RK4 advances position and velocity together under the same gravity model.
  function advance(r, v, seconds, maxStep = 10, beta = 0, entry=null, elapsed=0) {
    const steps = Math.max(1, Math.ceil(Math.abs(seconds) / maxStep));
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
      const t=elapsed+i*dt;
      const a1 = netForce(r,v,beta,entry,t);
      const v2 = add(v, scale(a1, dt / 2));
      const a2 = netForce(add(r, scale(v, dt / 2)),v2,beta,entry,t+dt/2);
      const v3 = add(v, scale(a2, dt / 2));
      const a3 = netForce(add(r, scale(v2, dt / 2)),v3,beta,entry,t+dt/2);
      const v4 = add(v, scale(a3, dt));
      const a4 = netForce(add(r, scale(v3, dt)),v4,beta,entry,t+dt);
      r = add(r, scale(add(add(v, v4), scale(add(v2, v3), 2)), dt / 6));
      v = add(v, scale(add(add(a1, a4), scale(add(a2, a3), 2)), dt / 6));
    }
    return { r, v };
  }
  function propagate(r, v, seconds) {
    return advance(r, v, seconds).r;
  }
  // Estimate a state without discarding a genuine suborbital trajectory.
  // Centered samples are allowed only for interpolation in recorded data.
  function solve(history, latest, centered=false, sparse=false, span=150) {
    if (!Number.isFinite(latest.gps) || !Number.isFinite(latest.alt) || latest.alt < 80000) return null;
    const samples = history.filter(p => (centered ? Math.abs(p.gps-latest.gps) > .2 : p.gps < latest.gps) && Math.abs(latest.gps - p.gps) <= span &&
      [p.gps, p.lat, p.lon, p.alt].every(Number.isFinite) && p.alt >= 80000).slice(centered?-12:span>150?-10:-5);
    if (samples.length < (sparse?1:3) || Math.max(...samples.map(p=>Math.abs(latest.gps-p.gps))) < (sparse?5:25))return null;

    const r = position(latest, latest.gps);
    const a = acceleration(r);
    let weighted = [0, 0, 0], weight = 0;
    const observations = samples.map(sample => ({ r: position(sample, latest.gps), dt: sample.gps - latest.gps }));
    for (const point of observations) {
      const displacement = add(point.r, scale(r, -1));
      weighted = add(weighted, scale(add(displacement, scale(a, -(point.dt ** 2) / 2)), point.dt));
      weight += point.dt ** 2;
    }
    let v = scale(weighted, 1 / weight);
    // Refine against the same gravity model used for the forecast.
    for (let i = 0; i < 2; i++) {
      let correction = [0, 0, 0];
      for (const point of observations) {
        const residual = add(point.r, scale(propagate(r, v, point.dt), -1));
        correction = add(correction, scale(residual, point.dt));
      }
      v = add(v, scale(correction, 1 / weight));
    }
    // An isolated timestamp outlier can give an otherwise circular orbit
    // a false impact. For replay, remove a common position offset and use
    // the median across long arcs to reject isolated bad samples.
    const robust=centered&&observations.length>=4;
    const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
    if(robust){
      for(let pass=0;pass<2;pass++){
        const residuals=observations.map(p=>add(p.r,scale(propagate(r,v,p.dt),-1)));
        const slopes=[];
        for(let i=0;i<observations.length;i++)for(let j=0;j<i;j++){
          const dt=observations[i].dt-observations[j].dt;
          if(dt>60)slopes.push(scale(add(residuals[i],scale(residuals[j],-1)),1/dt));
        }
        if(slopes.length)v=add(v,[0,1,2].map(k=>median(slopes.map(s=>s[k]))));
      }
    }
    const speed = norm(v), radius = norm(r);
    const energy = speed ** 2 / 2 - mu / radius;
    const h2 = radius ** 2 * speed ** 2 - dot(r, v) ** 2;
    const eccentricity = Math.sqrt(Math.max(0, 1 + 2 * energy * h2 / mu ** 2));
    const perigee = h2 / (mu * (1 + eccentricity)) - earth;
    const residuals=observations.map(p=>add(p.r,scale(propagate(r,v,p.dt),-1)));
    const bias=robust?[0,1,2].map(k=>median(residuals.map(p=>p[k]))):[0,0,0];
    const errors=residuals.map(p=>norm(add(p,scale(bias,-1)))).sort((a,b)=>a-b);
    // One mis-timed archive point can bias every residual almost equally.
    // Judge the velocity by the scatter, leaving the displayed fix untouched.
    if(robust&&errors.length>=6)errors.pop();
    const rms=Math.sqrt(errors.reduce((sum,error)=>sum+error**2,0)/errors.length);
    if(energy>=0||norm(bias)>15000||rms>3000||Math.max(...errors)>6000)return null;

    const semimajor = -mu / (2 * energy);
    const period = 2 * Math.PI * Math.sqrt(semimajor ** 3 / mu);
    if (!Number.isFinite(period) || period > 24 * 3600) return null;
    return {r,v,period,perigee,rms,speed};
  }
  function fit(history,latest){
    if(latest.alt<120000)return null;
    const solution=solve(history,latest);
    if(!solution||solution.perigee<100000)return null;
    const {r,v,period,rms,speed}=solution;
    const horizon = 4 * period;
    const points = [latest];
    let state = { r, v };
    for (let elapsed = forecastStep; elapsed < horizon + forecastStep; elapsed += forecastStep) {
      state = advance(state.r, state.v, forecastStep);
      points.push(geodetic(state.r, elapsed));
    }
    return { velocity: v, speed, points, rms, period, horizon };
  }
  const demoRadius = earth + 280000;
  const demoPeriod = 2 * Math.PI / Math.sqrt(mu / demoRadius ** 3);
  const demoStep = 5;
  const demoTruth = [];
  function demoPoint(seconds) {
    if (!demoTruth.length) {
      const phase = 0.65, inclination = 50 * rad;
      const rotatePlane = ([x, y]) => rotate([x, y * Math.cos(inclination), y * Math.sin(inclination)], 140 * rad);
      demoTruth.push({
        r: rotatePlane(scale([Math.cos(phase), Math.sin(phase)], demoRadius)),
        v: rotatePlane(scale([-Math.sin(phase), Math.cos(phase)], Math.sqrt(mu / demoRadius))),
      });
    }
    const index = Math.floor(Math.max(0, seconds) / demoStep);
    while (demoTruth.length <= index) {
      const previous = demoTruth.at(-1);
      demoTruth.push(advance(previous.r, previous.v, demoStep, demoStep));
    }
    const previous = demoTruth[index];
    return geodetic(propagate(previous.r, previous.v, seconds - index * demoStep), seconds);
  }
  function estimate(model, seconds) {
    const grid = Math.min(model.horizon, Math.max(0, seconds)) / forecastStep;
    const first = model.points[Math.floor(grid)];
    const second = model.points[Math.ceil(grid)];
    const fraction = grid % 1;
    const longitudeDelta = ((second.lon - first.lon + 540) % 360) - 180;
    return {
      lat: first.lat + (second.lat - first.lat) * fraction,
      lon: ((first.lon + longitudeDelta * fraction + 540) % 360) - 180,
      alt: first.alt + (second.alt - first.alt) * fraction,
    };
  }

  // Convert a local, Earth-relative measurement once. A fitted state already
  // includes rotation in the inertial frame aligned with the current fix.
  function velocityAt(q,velocity){
    if(velocity?.inertial?.length===3&&velocity.inertial.every(Number.isFinite))return velocity.inertial;
    if(!velocity)return null;
    const {horizontal,vz,bearing}=velocity;
    if(![horizontal,vz].every(Number.isFinite)||horizontal<0||
       Math.hypot(horizontal,vz)>11000||horizontal>=3&&!Number.isFinite(bearing))return null;
    const lat=q.lat*rad,lon=q.lon*rad,az=(bearing||0)*rad;
    const east=horizontal*Math.sin(az),north=horizontal*Math.cos(az);
    const xy=vz*Math.cos(lat)-north*Math.sin(lat);
    const r=position({...q,gps:0},0);
    return [xy*Math.cos(lon)-east*Math.sin(lon)-rotation*r[1],
      xy*Math.sin(lon)+east*Math.cos(lon)+rotation*r[0],
      vz*Math.sin(lat)+north*Math.cos(lat)];
  }
  // Re-express the integrated state in the local frame at its new epoch.
  // A live forecast must start with the new velocity as well as the new fix.
  function localMotion({r,v},p){
    const [x,y,z]=rotate(airVelocity(r,v),-rotation*p.dt);
    const a=p.lat*rad,l=p.lon*rad,plane=x*Math.cos(l)+y*Math.sin(l);
    const east=y*Math.cos(l)-x*Math.sin(l),north=z*Math.cos(a)-plane*Math.sin(a);
    const horizontal=Math.hypot(east,north),vz=plane*Math.cos(a)+z*Math.sin(a);
    return {horizontal,vz,speed:Math.hypot(horizontal,vz),path:Math.atan2(vz,horizontal)/rad,
      bearing:horizontal>=3?(Math.atan2(east,north)/rad+360)%360:null};
  }
  // The webcast gives Earth-relative speed but no velocity vector. Two
  // distant fixes on one unpowered arc constrain its direction. Rotate
  // both positions to the same epoch before finding the orbital plane.
  function webcastMotion(here,other,dt){
    const speed=here.speed;
    if(!(Math.abs(dt)>=90&&Math.abs(dt)<=1600&&speed>=6000&&speed<=8500))return null;
    const r=position({...here,gps:0},0),target=position({...other,gps:dt},0);
    const tangent=add(target,scale(r,-dot(target,r)/dot(r,r)));
    const length=norm(tangent);
    if(!(length>300000))return null;
    let bearing=localMotion({r,v:scale(tangent,Math.sign(dt)*Math.sqrt(mu/norm(r))/length)},{...here,dt:0}).bearing;
    let vz=(other.alt-here.alt)/dt;
    const sweep=dt*Math.sqrt(mu/norm(r)**3);
    const sensitivity=dt*Math.sin(sweep)/sweep;
    // Match the observed altitude and cross-track direction, keeping the
    // gauge speed fixed. Along-track disagreement is a validation check.
    for(let i=0;i<5;i++){
      if(!Number.isFinite(bearing)||!Number.isFinite(vz)||Math.abs(vz)>600)return null;
      const velocity={bearing,horizontal:Math.sqrt(speed*speed-vz*vz),vz,speed};
      const v=velocityAt(here,velocity);
      const end=advance(r,v,dt,30),p=geodetic(end.r,dt);
      const error=add(target,scale(end.r,-1));
      const cross=[r[1]*v[2]-r[2]*v[1],r[2]*v[0]-r[0]*v[2],r[0]*v[1]-r[1]*v[0]];
      const side=dot(error,cross)/norm(cross);
      if(i===4||Math.abs(p.alt-other.alt)<100&&Math.abs(side)<300){
        const residual=norm(error),endSpeed=norm(airVelocity(end.r,end.v));
        if(!Number.isFinite(residual)||residual>Math.min(200000,1400*Math.abs(dt))||
           Math.abs(p.alt-other.alt)>4000||Math.abs(other.speed-endSpeed)>175)return null;
        return {...velocity,path:Math.atan2(vz,velocity.horizontal)/rad};
      }
      bearing=(bearing-side/(speed*sensitivity)/rad+360)%360;
      vz+=(other.alt-p.alt)/sensitivity;
    }
  }
  // Display only. Undo Earth rotation and integrate the current estimate
  // backwards in the inertial frame. Smooth observation residuals, not
  // latitude/longitude or the orbit itself, so curvature survives the filter.
  function pastOrbit(p,rows,begin,turns,recorded=false){
    const end=p.met,v=velocityAt(p,p.velocity);
    if(!v||![p.lat,p.lon,p.alt,end,begin].every(Number.isFinite)||
       p.alt<120000||p.alt>450000||Math.abs(p.lat)>90||end<=begin)return null;
    const r=position({...p,gps:0},0),invA=2/norm(r)-dot(v,v)/mu;
    const period=p.period>=5100&&p.period<=5700?p.period:2*Math.PI/Math.sqrt(mu*invA**3);
    if(!(period>=5100&&period<=5700))return null;
    // Allow at most one estimated revolution without observations.
    // Longer selections require actual history from this coast.
    const oldest=rows.find(q=>q.met>=begin&&q.met<=end)?.met??end;
    const start=Math.max(begin,end-turns*period,recorded?oldest:Math.min(oldest,end-period));
    if(!(end-start>=15&&end-start<=86400))return null;
    const step=15,states=[r],velocities=[v];
    let state={r,v};
    for(let i=1;i<=Math.ceil((end-start)/step);i++){
      state=advance(state.r,state.v,-step,step);
      states.push(state.r);velocities.push(state.v);
    }
    // Subtract an interpolated reference at the observation's exact time.
    // Normalize the interpolated radius to avoid sag between RK4 samples.
    const residuals=[],gaps=[];
    let prior=null;
    for(const q of rows){
      if(q.met<start||q.met>end||![q.lat,q.lon,q.alt,q.met].every(Number.isFinite)||
         q.flight&&p.flight&&q.flight!==p.flight||q.dual||q.stale||q.held)continue;
      if(recorded&&prior&&q.gap)gaps.push([prior.met,q.met]);
      prior=q;
      const u=(end-q.met)/step,i=Math.floor(u),f=u-i;
      const a=states[i],b=states[i+1]||a;
      const ref=add(scale(a,1-f),scale(b,f));
      const expected=scale(ref,((1-f)*norm(a)+f*norm(b))/norm(ref));
      const delta=add(position({lat:q.lat,lon:q.lon,alt:q.alt,gps:q.met},end),scale(expected,-1));
      const error=norm(delta);
      if(error<120000)residuals.push({t:q.met,delta,w:1/(1+(error/40000)**2)});
    }
    // A compact, symmetric time window rejects isolated jumps. Taper
    // residuals into the current state for a continuous join at the icon.
    const line=[];
    let lo=0,g=0;
    for(let i=states.length-1;i>=0;i--){
      const met=Math.max(start,end-i*step);
      while(g<gaps.length&&met>=gaps[g][1])g++;
      if(g<gaps.length&&met>gaps[g][0])continue;
      const gap=g>0&&line.length&&line.at(-1).met<gaps[g-1][1];
      if(i===0){line.push({id:p.id,met,lat:p.lat,lon:p.lon,alt:p.alt,fitted:true,gap:!!gap});continue}
      let center=states[i];
      if(met===start&&met>end-i*step)center=advance(states[i-1],velocities[i-1],met-end+(i-1)*step,step).r;
      while(lo<residuals.length&&residuals[lo].t<met-120)lo++;
      let sum=0;
      const adjustment=[0,0,0];
      for(let j=lo;j<residuals.length&&residuals[j].t<met+120;j++){
        const {t,delta,w}=residuals[j];
        const weight=w*(1-((t-met)/120)**2)**3;
        sum+=weight;
        for(let k=0;k<3;k++)adjustment[k]+=weight*delta[k];
      }
      const fade=Math.min(1,(end-met)/120);
      const pos=add(center,scale(adjustment,fade*fade*(3-2*fade)/Math.max(2,sum)));
      const q=geodetic(pos,met-end);
      if(!(q.alt>=120000&&q.alt<=450000))return null;
      line.push({...q,id:p.id,met,fitted:true,gap:!!gap});
    }
    return line.length>1?line:null;
  }
  // Without a time limit, trace to the WGS 84 surface or the orbit horizon.
  function coast(q,velocity,limit=null,beta=0,orbits=4,entry=null){
    if(!q||q.stale||q.held||![q.lat,q.lon,q.alt,beta].every(Number.isFinite)||
       q.alt<=0||Math.abs(q.lat)>90||beta<0)return null;
    if(!beta)entry=null;
    const v=velocityAt(q,velocity);
    if(!v||norm(v)>12000)return null;
    const r=position({...q,gps:0},0);
    const invA=2/norm(r)-dot(v,v)/mu;
    const period=invA>0?2*Math.PI/Math.sqrt(mu*invA**3):Infinity;
    const count=Number.isFinite(orbits)?Math.min(4,Math.max(1,orbits)):4;
    const horizon=Math.min(limit??Infinity,period*count,86400);
    const points=[{lat:q.lat,lon:q.lon,alt:q.alt,dt:0}];
    let state={r,v},peak=points[0],impact=null,dt=0,last=points[0];
    while(dt<horizon){
      // Smaller steps through thick air and near the surface. Limit steps
      // by the local aerodynamic timescale during high-speed descent.
      let step=last.alt>120000?15:last.alt>60000?4:last.alt>20000?1:.5;
      if(beta&&last.alt<90000){
        const localBeta=entry?entryProfile(last.alt).beta:beta;
        step=Math.min(step,.3*localBeta/(density(last.alt)*(norm(state.v)+500)));
      }
      step=Math.min(step,horizon-dt,dt<60?60-dt:Infinity);
      if(!(step>0)||points.length>15000)return null;
      const next=advance(state.r,state.v,step,step,beta,entry,dt);
      let p={...geodetic(next.r,dt+step),dt:dt+step};
      if(![p.lat,p.lon,p.alt].every(Number.isFinite))return null;
      if(p.alt<=0){
        // Locate the first crossing, never draw an underground path.
        let lo=0,hi=step;
        for(let i=0;i<16;i++){
          const mid=(lo+hi)/2,at=advance(state.r,state.v,mid,mid,beta,entry,dt);
          if(geodetic(at.r,dt+mid).alt>0)lo=mid;else hi=mid;
        }
        const crossing=advance(state.r,state.v,hi,hi,beta,entry,dt);
        impact={...geodetic(crossing.r,dt+hi),dt:dt+hi,alt:0};
        points.push(impact);break;
      }
      if(p.alt>peak.alt)peak=p;
      dt=p.dt;state=next;last=p;
      if(dt===60||dt===horizon||dt-points.at(-1).dt>=(p.alt>100000?15:p.alt>10000?2:.5))points.push(p);
    }
    if(points.length<2)return null;
    const effectiveBeta=entry?entryProfile(q.alt).beta:beta;
    const relative=entry&&airVelocity(r,v);
    const lift=!!(entry&&q.alt>17000&&liftFrame(r,relative,norm(relative))&&points.some(p=>p.alt<105000));
    const endVelocity=!impact&&limit!=null?localMotion(state,last):null;
    return {points,peak,impact,period,apex:peak.dt>0&&peak.dt<points.at(-1).dt,
      beta:effectiveBeta,lift,banked:!!(lift&&entry.bank),endVelocity};
  }
  // Accumulate the angle swept around Earth in an inertial frame.
  // Keep a prefix table so seeking in either direction costs O(log n).
  function revolutions(samples, start, stop) {
    const knots=[];
    let last=null, turns=0, gap=false;
    for(const q of samples){
      const t=q.met;
      if(![t,q.lat,q.lon,q.alt].every(Number.isFinite)||q.held||q.stale||
         t<start-120||t>stop+120||q.alt<60000||q.alt>2000000||
         Math.abs(q.lat)>90||Math.abs(q.lon)>180||last&&t<=last.t)continue;
      const r=position({lat:q.lat,lon:q.lon,alt:q.alt,gps:t},start);
      const radius=norm(r), rate=Math.sqrt(mu/radius**3)/(2*Math.PI);
      if(!last){
        gap=t>start;
        turns=Math.max(0,t-start)*rate;
      }else{
        const dt=t-last.t, span=Math.max(0,t-Math.max(start,last.t));
        let step=Math.acos(Math.max(-1,Math.min(1,dot(last.r,r)/(last.radius*radius))))/(2*Math.PI);
        const expected=dt*(rate+last.rate)*.5;
        // For missing GPS arcs and implausible jumps, use a circular
        // period based only on this ship's radius. Retain uncertainty.
        if(dt>120||step>1.25*expected||step<.75*expected){
          step=expected;
          if(span>0)gap=true;
        }
        turns+=step*span/dt;
      }
      last={t,r,radius,rate};
      if(t>=start)knots.push({t,turns,gap,rate});
    }
    return function at(t){
      if(!Number.isFinite(t)||t<start||!knots.length)return null;
      const until=Math.min(t,stop);
      let lo=0,hi=knots.length;
      while(lo<hi){
        const mid=(lo+hi)>>1;
        if(knots[mid].t<=until)lo=mid+1;else hi=mid;
      }
      const a=knots[lo-1],b=knots[lo];
      if(!a&&b.t-start>120||!b&&until-a.t>40)return null;
      const from=a?.t??start,base=a?.turns??0;
      const progress=base+(until-from)*(b?(b.turns-base)/(b.t-from):a.rate);
      const completed=Math.floor(progress);
      return {completed,current:completed+1,percent:Math.floor(100*(progress-completed)),
        estimated:!!(a?.gap||until>from&&(!b||b.gap)),ended:t>=stop};
    };
  }
  // Fit a plane through the origin by orthogonal distances. Regressing
  // z against x and y makes the estimate singular at a polar crossing.
  // Jacobi rotations diagonalize the 3x3 weighted second moment. The
  // minimum-eigenvalue direction is the pole, up to its sign.
  function orbitalPole(rows){
    const m=[[0,0,0],[0,0,0],[0,0,0]],v=[[1,0,0],[0,1,0],[0,0,1]];
    let left=0,turn=[0,0,0],support=0;
    for(let k=0;k<rows.length;k++){
      const row=rows[k],u=row.r;
      for(let i=0;i<3;i++)for(let j=i;j<3;j++)m[i][j]+=row.w*u[i]*u[j];
      // Only use time-ordered chords safely shorter than half a turn.
      // Samples spaced by complete revolutions do not fix the direction.
      while(left<k&&row.dt-rows[left].dt>1500)left++;
      const prior=rows[left],dt=row.dt-prior.dt;
      if(dt>=60){
        const w=row.w*prior.w,axis=cross(prior.r,u);
        turn=add(turn,scale(axis,w));support+=w*norm(axis);
      }
    }
    if(!(support>0&&norm(turn)>.6*support))return null;
    for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)m[j][i]=m[i][j];
    for(let sweep=0;sweep<8;sweep++){
      let changed=false;
      for(let i=0;i<2;i++)for(let j=i+1;j<3;j++){
        if(Math.abs(m[i][j])<=1e-13*(m[i][i]+m[j][j]))continue;
        const angle=.5*Math.atan2(2*m[i][j],m[j][j]-m[i][i]);
        const c=Math.cos(angle),s=Math.sin(angle);
        const rotatePair=(row)=>{
          const a=row[i],b=row[j];
          row[i]=c*a-s*b;row[j]=s*a+c*b;
        };
        m.forEach(rotatePair);v.forEach(rotatePair);
        for(let k=0;k<3;k++){
          const a=m[i][k],b=m[j][k];
          m[i][k]=c*a-s*b;m[j][k]=s*a+c*b;
        }
        m[i][j]=m[j][i]=0;
        changed=true;
      }
      if(!changed)break;
    }
    const [a,b,c]=[0,1,2].sort((i,j)=>m[i][i]-m[j][j]);
    // Require two resolved in-plane axes and a distinct normal. A
    // stationary image or near-collinear observation book has neither.
    if(!(m[b][b]>.0005*m[c][c]&&m[a][a]<.25*m[b][b]))return null;
    const pole=v.map(row=>row[a]),sign=dot(pole,turn);
    if(!(Math.abs(sign)>.8*norm(turn)))return null;
    return scale(pole,Math.sign(sign)/norm(pole));
  }
  // The original arc stores the z component of a unit vector in the
  // x-z plane. Near the pole that vector can become indeterminate.
  // Encode the ascending node in turns plus 2 instead, outside [-1,1].
  // Old clients reject the new geometry without misreading its phase.
  function arcBasis(pole){
    if(Math.abs(pole[2])>=.4){
      const slope=-pole[0]/pole[2];
      const axis=scale([1,0,slope],1/Math.hypot(1,slope));
      return {axis,code:axis[2]};
    }
    const a=Math.atan2(pole[0],-pole[1]);
    return {axis:[Math.cos(a),Math.sin(a),0],code:2+a/(2*Math.PI)};
  }
  // Longitude and azimuth are undefined at a pole. Compare physical
  // distances and tangent directions in a common Earth-fixed frame.
  function groundAngle(a,b){
    const x=Math.sin((a.lat-b.lat)*rad/2);
    const y=Math.sin((a.lon-b.lon)*rad/2);
    return 2*Math.asin(Math.min(1,Math.sqrt(x*x+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*y*y)))/rad;
  }
  function courseVector(p,angle){
    const l=p.lon*rad,h=p.lat*rad,e=Math.sin(angle*rad),n=Math.cos(angle*rad);
    return [-e*Math.sin(l)-n*Math.sin(h)*Math.cos(l),
      e*Math.cos(l)-n*Math.sin(h)*Math.sin(l),n*Math.cos(h)];
  }
  function courseAgreement(a,az,b,bz){
    return dot(courseVector(a,az),courseVector(b,bz));
  }
  // Blend nearby relay positions and headings in Earth-fixed axes.
  // Averaging two opposing longitudes or bearings at a pole is ambiguous.
  function weightedCourse(pairs){
    let xyz=[0,0,0],v=[0,0,0];
    for(const [w,p] of pairs){
      xyz=add(xyz,scale(position({...p,gps:0},0),w));
      v=add(v,scale(courseVector(p,p.bearing),w));
    }
    const center=geodetic(xyz,0);
    const bearing=Math.atan2(dot(v,courseVector(center,90)),dot(v,courseVector(center,0)));
    return {lat:center.lat,lon:center.lon,bearing:(bearing/rad+360)%360};
  }
  // Apply a local horizontal correction while retaining the gauge altitude.
  function adjustPosition(p,to,from,weight){
    const at=q=>position({lat:q.lat,lon:q.lon,alt:p.alt,gps:0},0);
    const delta=add(at(to),scale(at(from),-1));
    const center=geodetic(add(at(p),scale(delta,weight)),0);
    p.lat=center.lat;p.lon=center.lon;
  }
  // A geometric plane still constrains the course when the phase clock
  // or height fit fails. Work in inertial coordinates, accounting for
  // nodal drift. The direction never comes from two adjacent pixels.
  function webcastPlane(samples){
    if(samples.length<10)return null;
    const epoch=samples[0].t,last=samples.at(-1).t;
    if(last-epoch<150)return null;
    let radius=0;
    const rows=samples.map(p=>{
      const r=position({...p,gps:p.t},epoch),length=norm(r);
      radius+=length/samples.length;
      return {dt:p.t-epoch,u:scale(r,1/length),w:1};
    });
    const drift=-1.5*j2*(earth/radius)**2*Math.sqrt(mu/radius**3);
    let rate=0,normal,good;
    for(let pass=0;pass<4;pass++){
      for(const p of rows)p.r=rotate(p.u,-rate*p.dt);
      normal=orbitalPole(rows);
      if(!normal)return null;
      good=0;
      for(const p of rows){
        const e=Math.abs(dot(normal,p.r));
        p.w=1/(1+(e/.004)**2);
        if(e<.012)good++;
      }
      if(pass<3)rate=drift*normal[2];
    }
    if(good<9||last-epoch<10800&&good<rows.length*.75)return null;
    const pole=t=>rotate(normal,rate*(t-epoch));
    function residual(p,t){
      const r=position({...p,gps:t},epoch);
      return Math.abs(dot(pole(t),r))/norm(r)/rad;
    }
    function motion(p,t){
      const r=position({...p,gps:0},0),v=p.speed;
      if(!(v>6500&&v<8300)||residual(p,t)>.9)return null;
      const tangent=cross(rotate(pole(t),-rotation*(t-epoch)),r);
      const u=scale(tangent,1/norm(tangent)),spin=[-rotation*r[1],rotation*r[0],0];
      const along=dot(u,spin)+Math.sqrt(v*v-dot(spin,spin)+dot(u,spin)**2);
      const bearing=localMotion({r,v:scale(u,along)},{...p,dt:0}).bearing;
      const vz=Math.abs(p.velocity?.vz)<150?p.velocity.vz:0;
      const horizontal=Math.sqrt(v*v-vz*vz);
      return {bearing,vz,horizontal,speed:v,path:Math.atan2(vz,horizontal)/rad,reference:'Webcast · orbital plane'};
    }
    return {motion,residual,inclination:Math.atan2(Math.hypot(normal[0],normal[1]),normal[2])/rad,count:good};
  }
  // Fit a single oriented plane and phase clock to one uninterrupted
  // mission arc. Input is direct globe observations by mission second,
  // never a forecast, the Flight 15 reference, or a previous solution.
  function fitWebcastArc(samples,phase){
    if(!phase?.arc||!['coast','orbit'].includes(phase.id))return null;
    const [start,stop]=phase.arc,initial=phase.id==='coast';
    const rows=samples.filter(p=>p.t>=start&&p.t<stop&&[p.lat,p.lon,p.alt,p.speed].every(Number.isFinite)&&
      Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180&&p.alt>=120000&&p.alt<=450000&&p.speed>=6500&&p.speed<=8300)
      .map(p=>({...p,w:1})).sort((a,b)=>a.t-b.t);
    if(rows.length<12)return null;
    const first=rows[0].t,last=rows.at(-1).t,span=last-first,mid=(last+first)/2;
    if(span<(initial?150:300))return null;
    const mean=fn=>rows.reduce((s,p)=>s+fn(p),0)/rows.length;
    const radius=earth+mean(p=>p.alt)-3000,n=Math.sqrt(mu/radius**3);
    const unit=a=>scale(a,1/norm(a));
    const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
    // Small weighted normal equations. Scale time to [-1,1] and reject
    // degenerate geometry instead of inventing a heading from one fix.
    function regress(design,value,ridge=[]){
      const k=design(rows[0]).length;
      const a=Array.from({length:k},(_,i)=>Array.from({length:k+1},(_,j)=>i===j?(ridge[i]||0):0));
      for(const p of rows){
        const x=design(p);x.push(value(p));
        for(let i=0;i<k;i++)for(let j=0;j<=k;j++)a[i][j]+=p.w*x[i]*x[j];
      }
      for(let i=0;i<k;i++){
        let m=i;
        for(let j=i+1;j<k;j++)if(Math.abs(a[j][i])>Math.abs(a[m][i]))m=j;
        [a[m],a[i]]=[a[i],a[m]];
        const d=a[i][i];
        if(!(Math.abs(d)>1e-7))return null;
        for(let j=i;j<=k;j++)a[i][j]/=d;
        for(let l=0;l<k;l++)if(l!==i){
          const f=a[l][i];
          for(let j=i;j<=k;j++)a[l][j]-=f*a[i][j];
        }
      }
      const c=a.map(r=>r[k]);
      return Object.assign(x=>c.reduce((s,v,j)=>s+v*x[j],0),{coeff:c});
    }
    for(const p of rows){
      p.dt=p.t-mid;
      p.u=unit(position({...p,gps:p.t},mid));
    }
    // Remove the secular nodal drift before fitting the shared plane.
    // Estimate cos(inclination) again from the observed plane each pass.
    const drift=-1.5*j2*(earth/radius)**2*n;
    let nodeRate=0,axis,side,code,timing,good,clock;
    const phaseBasis=dt=>{
      const x=2*dt/span;
      if(initial)return span>350?[1,x,x*x]:[1,x];
      // One mean motion for every revolution. A long baseline can also
      // resolve gradual drift and the periodic eccentricity terms.
      return span>=10500?[1,x,x*x,Math.sin(n*dt),Math.cos(n*dt)]:[1,x];
    };
    for(let iter=0;iter<4;iter++){
      for(const p of rows)p.r=rotate(p.u,-nodeRate*p.dt);
      const normal=orbitalPole(rows);
      if(!normal)return null;
      ({axis,code}=arcBasis(normal));
      side=cross(normal,axis);
      let s=0,c=0;
      for(const p of rows){
        p.angle=Math.atan2(dot(side,p.r),dot(axis,p.r))-n*p.dt;
        s+=p.w*Math.sin(p.angle);c+=p.w*Math.cos(p.angle);
      }
      const zero=Math.atan2(s,c);
      const residual=regress(p=>phaseBasis(p.dt),p=>wrap(p.angle-zero),[0,0,.05,.2,.2]);
      if(!residual)return null;
      clock=[zero+residual.coeff[0],...residual.coeff.slice(1)];
      timing=dt=>n*dt+zero+residual(phaseBasis(dt));
      good=[];
      for(const p of rows){
        p.error=Math.hypot(dot(normal,p.r),wrap(p.angle+n*p.dt-timing(p.dt)));
        p.w=1/(1+(p.error/.006)**2);
        if(p.error<.015)good.push(p);
      }
      if(iter<3)nodeRate=drift*normal[2];
    }
    if(good.length<10||(initial||span<10800)&&good.length<rows.length*.68)return null;
    const left=good[0].t,right=good.at(-1).t,coverage=right-left;
    const rate=(timing(right-mid)-timing(left-mid))/coverage;
    if(coverage<.7*span||!(rate>.94*n&&rate<1.06*n))return null;
    const rms=radius*Math.sqrt(good.reduce((s,p)=>s+p.error**2,0)/good.length);
    if(!Number.isFinite(rms)||(initial||span<10800)&&rms>=50000)return null;
    // Gauge heights constrain the vertical component independently of
    // pixel motion. The initial suborbital climb has its own curvature.
    const heightBasis=dt=>{
      const x=2*dt/span,a=timing(dt);
      return initial||span<3200?[1,x,x*x]:
        [1,x,Math.sin(a),Math.cos(a),Math.sin(2*a),Math.cos(2*a)];
    };
    const height=regress(p=>heightBasis(p.dt),p=>p.alt,[0,.001,.001,.005,.005,.005]);
    if(!height)return null;
    const meanSpeed=good.reduce((sum,p)=>sum+p.speed,0)/good.length;
    const place=dt=>{
      const u=timing(dt);
      const r=rotate(add(scale(axis,Math.cos(u)),scale(side,Math.sin(u))),nodeRate*dt);
      return geodetic(scale(r,earth+height(heightBasis(dt))),dt);
    };
    const horizon=Math.min(initial?400:5400,coverage*.45);
    function at(t,alt,speed){
      if(!(t>=start&&t<stop&&t>=left-horizon&&t<=right+horizon&&
        alt>=120000&&alt<=450000&&Math.abs(speed-meanSpeed)<180))return null;
      const dt=t-mid;
      const h=height(heightBasis(dt));
      if(!(Math.abs(h-alt)<(initial?8500:13000)))return null;
      const center=place(dt);
      const motion=curveMotion({place:x=>({...place(x),alt:height(heightBasis(x))})},dt);
      if(!motion||!Number.isFinite(motion.bearing)||Math.abs(motion.vz)>=350||
         Math.abs(motion.speed-speed)>=220)return null;
      const {bearing,vz}=motion;
      const horizontal=Math.sqrt(speed*speed-vz*vz);
      const velocity={bearing,vz,horizontal,speed,path:Math.atan2(vz,horizontal)/rad,
        reference:'Webcast · '+phase.label.toLowerCase()+' session fit'};
      return {lat:center.lat,lon:center.lon,alt,speed,velocity,fit:velocity};
    }
    // Pack only the final fit, never its observations. Require enough baseline
    // to separate the secular terms from the once-per-revolution terms.
    // Scatter is diagnostic. Only the temporal support, freshness and
    // physical validity of the fitted curve determine export eligibility.
    let arcStatus=initial||coverage<10800||good.length<100?1:right<last-300?3:0;
    const packed=arcStatus?null:[mid,span,right,n,nodeRate,code,...side,...clock,...height.coeff]
      .map(v=>+v.toPrecision(11));
    const arc=packed&&arcProjector(packed,last)?packed:null;
    if(packed&&!arc)arcStatus=4;
    return {at,arc,arcStatus,first:left,last:right,span:coverage,horizon,rms,count:good.length,
      period:!initial&&coverage>=5400?2*Math.PI/rate:null};
  }
  // Reconstruct the same inertial plane and phase function on either client.
  // Times are mission seconds. The observer's wall clock plays no role.
  function arcProjector(a,t){
    if(!Array.isArray(a)||a.length!==20||!a.every(Number.isFinite))return null;
    const [mid,span,right,n,nodeRate,z,bx,by,bz,c0,c1,c2,ss,cc,h0,h1,h2,h3,h4,h5]=a;
    if(!(span>=10800&&span<=86400&&mid-span/2>=0&&mid+span/2<=t&&
       right<=mid+span/2&&t-right<=5400&&n>.0011&&n<.00123&&Math.abs(nodeRate)<.000003&&
       (Math.abs(z)<.92||z>=1.5&&z<=2.5)&&Math.abs(norm([bx,by,bz])-1)<1e-6&&
       Math.abs(c0)<=7&&Math.abs(c1)<=2&&Math.abs(c2)<.04&&Math.hypot(ss,cc)<.035&&
       Math.abs(c1*2/span)<.00003&&a.slice(15).every(h=>Math.abs(h)<=80000)&&
       h0>150000&&h0<410000&&Math.abs(h1)*2/span<1))return null;
    const aNode=2*Math.PI*(z-2);
    const axis=z>=1.5?[Math.cos(aNode),Math.sin(aNode),0]:[Math.sqrt(1-z*z),0,z];
    const side=[bx,by,bz],pole=cross(axis,side);
    // Nodal drift changes sign for retrograde motion and vanishes for
    // a polar orbit. Check both sign and magnitude against the fit.
    const radius=Math.cbrt(mu/(n*n)),drift=-1.5*j2*(earth/radius)**2*n;
    if(Math.abs(dot(axis,side))>1e-6||Math.abs(nodeRate-drift*pole[2])>5e-8)return null;
    const end=2*(right+5400-mid)/span;
    function place(time){
      const dt=time-mid,x=2*dt/span,base=n*dt;
      // Continue at the tangent after one forecast revolution. A noisy
      // acceleration must not grow quadratically all the way to entry.
      const quadratic=x<=end?x*x:end*(2*x-end);
      const u=base+c0+c1*x+c2*quadratic+ss*Math.sin(base)+cc*Math.cos(base);
      const s=Math.sin(u),c=Math.cos(u);
      const alt=h0+h1*x+h2*s+h3*c+h4*2*s*c+h5*(c*c-s*s);
      if(!(alt>=120000&&alt<=450000))return null;
      const r=rotate(add(scale(axis,c),scale(side,s)),nodeRate*dt);
      const {lat,lon}=geodetic(scale(r,earth+alt),dt);
      return {lat,lon,alt};
    }
    const rate=n+2/span*(c1+2*c2*Math.min(end,2*(t-mid)/span));
    const period=2*Math.PI/rate;
    return period>=5100&&period<=5700?{place,period}:null;
  }
  // Back-test a held reading with independent, later mission seconds only.
  // Each caller supplies direct fixes from one flight and uninterrupted coast.
  // Fit Earth-fixed unit vectors so crossing the date line is continuous.
  function corroborate(p,lookup,stop){
    const samples=[];
    for(let t=p.t+1;t<=p.t+90&&t<stop;t++){
      const r=lookup(t);
      if(!r||Math.abs(r.alt-p.alt)>2500+120*(t-p.t)||Math.abs(r.speed-p.speed)>100)continue;
      const y=r.lat*rad,x=r.lon*rad;
      samples.push({dt:t-p.t,v:[Math.cos(y)*Math.cos(x),Math.cos(y)*Math.sin(x),Math.sin(y)]});
    }
    if(samples.length<6)return false;
    const span=samples.at(-1).dt-samples[0].dt;
    if(span<20||samples[0].dt>span)return false;
    const mean=samples.reduce((s,r)=>s+r.dt,0)/samples.length;
    const center=[0,0,0],slope=[0,0,0];
    let variance=0;
    for(const {dt,v} of samples){
      variance+=(dt-mean)**2;
      for(let k=0;k<3;k++){
        center[k]+=v[k]/samples.length;
        slope[k]+=(dt-mean)*v[k];
      }
    }
    const velocity=scale(slope,1/variance);
    // A frozen marker or an implausible rate cannot confirm an observation.
    const speed=norm(velocity)*(earth+p.alt);
    if(!(Math.abs(speed-p.speed)<1100))return false;
    const at=dt=>{
      const [x,y,z]=add(center,scale(velocity,dt-mean));
      return {lat:Math.atan2(z,Math.hypot(x,y))/rad,lon:Math.atan2(y,x)/rad};
    };
    let error=0;
    for(const {dt,v} of samples){
      const predicted=add(center,scale(velocity,dt-mean));
      const delta=add(v,scale(predicted,-1/norm(predicted)));
      error+=dot(delta,delta);
    }
    return Math.sqrt(error/samples.length)*earth<20000&&groundAngle(at(0),p)<.30;
  }
  // After a blackout, work backwards from a later orbit arc. Share one
  // fit per two-minute block, strictly excluding the entire block under test.
  function futureArc(lookup){
    const cache=new Map();
    return (p,stop)=>{
      const start=120*(Math.floor(p.t/120)+1),end=Math.min(start+1800,stop);
      if(end-start<300)return false;
      const key=start+':'+end;
      if(!cache.has(key)){
        const samples=[];
        for(let t=start;t<end;t++){
          const r=lookup(t);
          if(r){samples.push({...r,t});t+=4}
        }
        const model=samples.length>=24&&fitWebcastArc(samples,
          {id:'orbit',label:'Orbit',arc:[start-120,end]});
        cache.set(key,model&&model.count>=20&&model.rms<20000?model:null);
      }
      const expected=cache.get(key)?.at(p.t,p.alt,p.speed);
      return !!expected&&groundAngle(expected,p)<.30;
    };
  }
  function separationKm(a,b){
    if(!a||!b)return Infinity;
    const x=position({...a,gps:0},0),y=position({...b,gps:0},0);
    return norm(add(x,scale(y,-1)))/1000;
  }
  // The curves have different basis vectors and reference times. Blend
  // their Earth-fixed positions, then differentiate the same path for
  // velocity. This also works across the antimeridian.
  function combinedModel(parts,t){
    if(!Array.isArray(parts)||!parts.length||parts.length>8)return null;
    const models=[];
    let total=0,frequency=0;
    for(const pair of parts){
      if(!Array.isArray(pair)||pair.length!==2)return null;
      const [weight,curve]=pair,model=arcProjector(curve,t);
      if(!model||!(Number.isFinite(weight)&&weight>0&&weight<=1))return null;
      total+=weight;frequency+=weight/model.period;
      models.push({weight,model});
    }
    if(models.length===1)return models[0].model;
    function place(time){
      let xyz=[0,0,0],alt=0;
      for(const {weight,model} of models){
        const p=model.place(time);
        if(!p)return null;
        xyz=add(xyz,scale(position({...p,gps:0},0),weight/total));
        alt+=p.alt*weight/total;
      }
      const {lat,lon}=geodetic(xyz,0);
      return {lat,lon,alt};
    }
    return {place,period:total/frequency};
  }
  function curveMotion({place},time){
      const p=place(time),a=place(time-.5),b=place(time+.5);
      if(!p||!a||!b)return null;
      const vec=add(position({...b,gps:.5},0),scale(position({...a,gps:-.5},0),-1));
      const r=position({...p,gps:0},0);
      return localMotion({r,v:vec},{...p,dt:0});
  }
  function arcForecast(v,t,limit=null){
    if(!v?.orbitCurve||v.held||v.dual||v.stale||v.diverted||!v.velocity||
       (!v.orbitOnly&&!v.adaptive&&t>=(v.flight===15?77757:77727))||!Number.isFinite(t))return null;
    const model=v.models?combinedModel(v.models,t):arcProjector(v.orbitCurve,t);
    if(!model)return null;
    const {period,place}=model,start=place(t);
    if(!start||!(Math.abs(start.alt-v.alt)<6500&&
       groundAngle(start,v)<.1))return null;
    const motion=time=>curveMotion(model,time);
    const first=motion(t);
    if(!first||!(Math.abs(first.speed-v.velocity.speed)<90&&
       courseAgreement(start,first.bearing,v,v.velocity.bearing)>.999&&
       Math.abs(first.vz-v.velocity.vz)<40))return null;
    // Use the gauge at the marker, then smoothly relax its rounding error.
    const horizon=limit??4*period;
    if(!(horizon>0&&horizon<=86400))return null;
    // Short coasts resolve local changes well. Reduce their influence as
    // velocity errors accumulate, and limit the effect of a bad speed tick.
    // A short contributor can correct the current marker and heading.
    // Keep the original long-arc state for every point beyond 10 minutes.
    const base=v.longState;
    const origin=base?{...v,lat:base[0],lon:base[1]}:v;
    const vector=base?{...v.velocity,bearing:base[2]}:v.velocity;
    const near=coast(origin,vector,Math.min(horizon,2*period),3000);
    const assisted=base&&coast(v,v.velocity,Math.min(horizon,600),3000);
    if(near?.impact)return null;
    const points=[{lat:v.lat,lon:v.lon,alt:v.alt,dt:0}];
    let peak=points[0];
    for(let dt=0;dt<horizon;){
      dt=Math.min(dt+15,horizon);
      const p=place(t+dt);
      if(!p)return null;
      p.dt=dt;p.alt+=(v.alt-start.alt)*Math.max(0,1-dt/300);
      const turns=dt/period;
      if(near&&turns<2){
        const q=near.points[Math.ceil(dt/15)];
        if(q&&q.dt===dt){
          const km=6371*rad*groundAngle(p,q);
          const local=(1-blend(1,2,turns))/(1+4*turns**2)/Math.hypot(1,km/25);
          adjustPosition(p,q,p,local);
        }
      }
      if(assisted&&dt<600){
        const q=assisted.points[Math.ceil(dt/15)];
        const original=near?.points[Math.ceil(dt/15)];
        if(q?.dt===dt&&original?.dt===dt){
          const weight=1-blend(0,600,dt);
          adjustPosition(p,q,original,weight);
        }
      }
      if(p.alt>peak.alt)peak=p;
      points.push(p);
    }
    const endVelocity=motion(t+horizon);
    if(!endVelocity||!(endVelocity.speed>6500&&endVelocity.speed<8300&&Math.abs(endVelocity.vz)<160))return null;
    return {points,peak,period,impact:null,apex:peak.dt>0&&peak.dt<horizon,
      arcFit:true,endVelocity,lift:false,banked:false};
  }
  // A viewer may join long after insertion. Use the contributor's measured
  // mean period once a full revolution is covered. Otherwise use the same
  // circular-radius approximation as revolutions() for a missing GPS arc.
  function webcastProgress(p,t,period,start=1576,stop=77727){
    if(!p||!Number.isFinite(t)||t<start||!Number.isFinite(p.alt))return null;
    if(!(period>=5100&&period<=5700)){
      if(!(p.alt>=120000&&p.alt<=450000&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)))return null;
      const radius=norm(position({...p,gps:0},0));
      period=2*Math.PI*Math.sqrt(radius**3/mu);
    }
    const turns=(Math.min(stop,t)-start)/period,completed=Math.floor(turns);
    return {current:completed+1,completed,percent:Math.floor((turns-completed)*100),ended:t>=stop,estimated:true};
  }
  return { futureArc, corroborate, pastOrbit, groundAngle, courseAgreement, weightedCourse, separationKm, combinedModel, curveMotion, arcProjector, arcForecast, localMotion, webcastProgress, revolutions, density, coast, entryMotion, solve, fit, estimate, demoPoint, demoPeriod, forecastStep, geodetic, webcastMotion, webcastPlane, fitWebcastArc };
})();
