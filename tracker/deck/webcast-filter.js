// Causal webcast-only orbit estimate. The internal state is [geocentric
// radius, latitude, Earth-fixed longitude, radial speed, transverse inertial
// speed, inertial bearing], in km, seconds and radians. No planned trajectory.
// At high latitudes use the Earth-fixed x axis as the coordinate pole.
// Reproject all sigma points together rather than wrapping a singular
// longitude and bearing distribution over the geographic pole.
const WebcastFilter=(()=>{
 const A=6378.137,E2=.00669437999014,OMEGA=7.292115e-5,MU=398600.4418;
 const J2A=1.5*1.08262668e-3*A*A,DEG=Math.PI/180;
 const {sin,cos,sqrt,hypot,atan2,abs}=Math;
 const wrap=x=>x-2*Math.PI*Math.floor((x+Math.PI)/(2*Math.PI));
 const range=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
 const matrix=(n,fn)=>range(n,i=>range(n,j=>fn(i,j)));
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);

 // Position, and inertial velocity evaluated in axes aligned with Earth at
 // the current epoch. Rotate longitude once when converting the result back.
 function cart([r,p,l,w,v,b],tilt=false){
  const c=cos(p),s=sin(p),x=cos(l),y=sin(l),e=v*sin(b),n=v*cos(b),h=w*c-n*s;
  const pos=[r*c*x,r*c*y,r*s,h*x-e*y,h*y+e*x,w*s+n*c];
  return tilt?[pos[2],pos[0],pos[1],pos[5],pos[3],pos[4]]:pos;
 }
 function sphere(y,dt,tilt=false){
  let [x,b,z,vx,vy,vz]=y;
  if(tilt){
   const c=cos(OMEGA*dt),s=sin(OMEGA*dt);
   [x,b,z,vx,vy,vz]=[b*c-x*s,z,x*c+b*s,vy*c-vx*s,vz,vx*c+vy*s];
  }
  const rho=hypot(x,b),r=hypot(rho,z);
  const l=atan2(b,x),h=vx*cos(l)+vy*sin(l),n=(rho*vz-z*h)/r,e=vy*cos(l)-vx*sin(l);
  return [r,atan2(z,rho),wrap(l-(tilt?0:OMEGA*dt)),(rho*h+z*vz)/r,hypot(n,e),atan2(e,n)];
 }
 function observe(state,tilt=false){
  const [r,p,l,w,v,b]=tilt?sphere(cart(state,true),0):state;
  const rho=r*cos(p),z=r*sin(p);
  let lat=p;
  for(let i=0;i<5;i++){
   const s=sin(lat);
   lat=atan2(z+E2*A*s/sqrt(1-E2*s*s),rho);
  }
  const h=rho*cos(lat)+z*sin(lat)-A*sqrt(1-E2*sin(lat)**2);
  return [lat,wrap(l),h,hypot(w,v*cos(b),v*sin(b)-OMEGA*rho)];
 }
 // North/east angular offsets in the measurement tangent frame, also
 // defined for a longitude flip as the ground track crosses the pole.
 function offset(p,q){
  const [lat,lon]=p,[a,b]=q.z,d=lon-b;
  const up=sin(a)*sin(lat)+cos(a)*cos(lat)*cos(d);
  return [atan2(cos(a)*sin(lat)-sin(a)*cos(lat)*cos(d),up),atan2(cos(lat)*sin(d),up)];
 }
 function point({x,tilt},t){
  const [p,l,h,s]=observe(x,tilt);
  if(![p,l,h,s,...x].every(Number.isFinite)||abs(p)>90*DEG||h<110||h>470||s<6.4||s>8.4)return null;
  const y=cart(x,tilt),inertial=y.slice(3).map(a=>a*1000);
  const [vx,vy,vz]=inertial;
  const plane=vx*cos(l)+vy*sin(l);
  const east=vy*cos(l)-vx*sin(l)-OMEGA*hypot(y[0],y[1])*1000;
  const north=vz*cos(p)-plane*sin(p),up=plane*cos(p)+vz*sin(p);
  const horizontal=hypot(east,north),speed=s*1000;
  if(abs(up)>350)return null;
  const velocity={speed,horizontal,vz:up,bearing:(atan2(east,north)/DEG+360)%360,
   path:atan2(up,horizontal)/DEG,inertial,reference:'Webcast · orbital filter'};
  return {t,lat:p/DEG,lon:l/DEG,alt:h*1000,speed,velocity,fit:velocity};
 }

 // Fixed-step RK4 in the inertial frame, with WGS 84 zonal J2 gravity.
 // Reuse the stage arrays across steps to keep long seeks inexpensive.
 function rate(y,d){
  const [x,b,z]=y,r2=x*x+b*b+z*z,k=J2A/r2,j=1+k*(1-5*z*z/r2);
  const f=-MU/(r2*sqrt(r2));
  d[0]=y[3];d[1]=y[4];d[2]=y[5];
  d[3]=f*j*x;d[4]=f*j*b;d[5]=f*(j+2*k)*z;
 }
 function advance(y,dt){
  if(!dt)return;
  const n=Math.ceil(dt/10),h=dt/n;
  const a=[],b=[],c=[],d=[],u=[];
  for(let i=0;i<n;i++){
   rate(y,a);
   for(let j=0;j<6;j++)u[j]=y[j]+a[j]*h/2;
   rate(u,b);
   for(let j=0;j<6;j++)u[j]=y[j]+b[j]*h/2;
   rate(u,c);
   for(let j=0;j<6;j++)u[j]=y[j]+c[j]*h;
   rate(u,d);
   for(let j=0;j<6;j++)y[j]+=(a[j]+2*(b[j]+c[j])+d[j])*h/6;
  }
 }

 // Factor the covariance, rejecting nonpositive or nonfinite pivots.
 function cholesky(P){
  const L=matrix(6,()=>0);
  for(let i=0;i<6;i++)for(let j=0;j<=i;j++){
   let s=.5*(P[i][j]+P[j][i]);
   for(let k=0;k<j;k++)s-=L[i][k]*L[j][k];
   if(!Number.isFinite(s)||i===j&&s<=0)return null;
   L[i][j]=i===j?sqrt(s):s/L[j][j];
  }
  return L;
 }
 function solve(L,b){
  const x=b.slice();
  for(let i=0;i<6;i++){
   for(let j=0;j<i;j++)x[i]-=L[i][j]*x[j];
   x[i]/=L[i][i];
  }
  for(let i=5;i>=0;i--){
   for(let j=i+1;j<6;j++)x[i]-=L[j][i]*x[j];
   x[i]/=L[i][i];
  }
  return x;
 }

 // Scaled unscented transform (alpha=1, beta=2, kappa=0).
 function cloud({x,P}){
  const L=cholesky(P);
  if(!L)return null;
  const points=[x];
  for(const sign of [sqrt(6),-sqrt(6)])for(let j=0;j<6;j++){
   points.push(x.map((m,i)=>m+sign*L[i][j]));
  }
  return points;
 }
 function moments(rows,angles){
  // Always unwrap relative to the central sigma point, including on
  // date-line crossings and near zero bearing.
  for(const row of rows)for(const i of angles)row[i]=rows[0][i]+wrap(row[i]-rows[0][i]);
  const n=rows[0].length;
  const x=range(n,i=>{
   let sum=0;
   for(let j=1;j<13;j++)sum+=rows[j][i];
   return sum/12;
  });
  const diff=rows.map(row=>row.map((v,i)=>v-x[i]));
  const P=matrix(n,(i,j)=>diff.reduce((s,d,k)=>s+d[i]*d[j]*(k?1/12:2),0));
  return {x,P,diff};
 }
 function predict(state,dt){
  if(!dt)return state;
  const points=cloud(state);
  if(!points)return null;
  let tilt;
  const {x,P}=moments(points.map(v=>{
   const y=cart(v,state.tilt);
   advance(y,dt);
   tilt??=abs(y[2])>.94*hypot(y[0],y[1],y[2]);
   return sphere(y,dt,tilt);
  }),[2,5]);
  // Process noise allows for drag, unobserved maneuvers and clock scatter.
  const noise=[.2,1/A,2/A,.0003,.00025,.00015];
  for(let i=0;i<6;i++)P[i][i]+=noise[i]**2*dt/600;
  P[2][2]+=(.5e-7*dt*dt/A)**2;
  x[2]=wrap(x[2]);x[5]=wrap(x[5]);
  return {x,P,tilt};
 }
 function measurement(q){
  const lat=q.lat*DEG,lon=q.lon*DEG,s=(q.large?25:35)/A;
  const polar=abs(lat)>70*DEG;
  return {t:q.t,z:[lat,lon,q.alt/1000,q.speed/1000],polar,sd:[s,polar?s:s/cos(lat),.85,.004]};
 }
 function update(state,q,k){
  // Condition on the two gauges, then separately on the position.
  const X=cloud(state);
  if(!X)return null;
  const tangent=!k&&q.polar;
  const {x:z,P:S,diff}=moments(X.map(v=>{
   const p=observe(v,state.tilt);
   return tangent?offset(p,q):p.slice(k,k+2);
  }),k||tangent?[]:[1]);
  const a=S[0][0]+q.sd[k]**2,b=S[0][1],c=S[1][1]+q.sd[k+1]**2,det=a*c-b*b;
  if(!(det>0))return null;
  const u=tangent?-z[0]:q.z[k]-z[0],v=tangent?-z[1]:k?q.z[3]-z[1]:wrap(q.z[1]-z[1]);
  const nis=(c*u*u-2*b*u*v+a*v*v)/det;
  // Reject mismatched globe layouts, spurious readings and abrupt changes
  // incompatible with the propagated uncertainty. Do not commit a partial update.
  if(!(nis<=25)||k&&(abs(u)>16||abs(v)>.12)||
     !k&&hypot(u,tangent?v:v*cos(z[0]))*A>180)return null;
  const cross=range(6,i=>{
   let s=0,t=0;
   for(let j=1;j<13;j++){
    const d=(X[j][i]-state.x[i])/12;
    s+=d*diff[j][0];t+=d*diff[j][1];
   }
   return [s,t];
  });
  const gain=cross.map(([r,s])=>[(r*c-s*b)/det,(s*a-r*b)/det]);
  const x=state.x.map((y,i)=>y+gain[i][0]*u+gain[i][1]*v);
  x[2]=wrap(x[2]);x[5]=wrap(x[5]);
  const P=matrix(6,(i,j)=>state.P[i][j]-gain[i][0]*cross[j][0]-gain[i][1]*cross[j][1]);
  return {x,P,tilt:state.tilt};
 }

 // Six observations seed a weighted nonlinear least-squares fit. The initial
 // direction comes from the observed endpoint in the first inertial frame.
 function geocentric(q,tilt,dt){
  const [p,l,h]=q.z,N=A/sqrt(1-E2*sin(p)**2);
  const rho=(N+h)*cos(p),z=(N*(1-E2)+h)*sin(p);
  const lon=l+dt*OMEGA;
  if(tilt){
   const x=rho*cos(lon),y=rho*sin(lon);
   return [hypot(rho,z),atan2(x,hypot(y,z)),atan2(z,y)];
  }
  return [hypot(rho,z),atan2(z,rho),lon];
 }
 function initialize(rows){
  const epoch=rows[0].t,span=rows[5].t-epoch;
  const tilt=rows[0].polar;
  const [r,p,l]=geocentric(rows[0],tilt,0),[,last,end]=geocentric(rows[5],tilt,span);
  const dl=end-l;
  const e=cos(last)*sin(dl),n=sin(last)*cos(p)-cos(last)*sin(p)*cos(dl);
  let x=[r,p,l,0,sqrt(MU/r),atan2(e,n)];
  function residual(v){
   const y=cart(v,tilt),d=[];
   let prev=epoch;
   for(const q of rows){
    advance(y,q.t-prev);prev=q.t;
    const z=observe(sphere(y,q.t-epoch));
    if(q.polar){
     const [n,e]=offset(z,q);
     d.push(n/q.sd[0],e/q.sd[1]);
    }
    for(let j=q.polar?2:0;j<4;j++){
     const err=z[j]-q.z[j];
     d.push((j===1?wrap(err):err)/q.sd[j]);
    }
   }
   return d;
  }
  // Numerical Jacobian with per-column normalization for mixed units.
  function linearize(x,d){
   const jac=[.001,1e-7,1e-7,1e-6,1e-6,1e-7].map((h,j)=>{
    const plus=x.slice(),minus=x.slice();
    plus[j]+=h;minus[j]-=h;
    const a=residual(plus),b=residual(minus);
    return a.map((v,i)=>(v-b[i])/(2*h));
   });
   const scale=jac.map(col=>1/sqrt(dot(col,col)));
   const H=matrix(6,(i,j)=>dot(jac[i],jac[j])*scale[i]*scale[j]);
   const g=jac.map((col,i)=>-dot(col,d)*scale[i]);
   return {H,g,scale};
  }
  let d=residual(x);
  for(let iter=0;iter<10;iter++){
   const {H,g,scale}=linearize(x,d),L=cholesky(H);
   if(!L)return null;
   const dx=solve(L,g).map((v,j)=>v*scale[j]);
   let progress=false;
   const loss=dot(d,d);
   for(let w=1;w>=1/32;w*=.5){
    const next=x.map((v,i)=>v+w*dx[i]),trial=residual(next);
    if(dot(trial,trial)<loss){
     x=next;d=trial;progress=true;break;
    }
   }
   if(!progress||loss-dot(d,d)<1e-8)break;
  }
  if(!(dot(d,d)<100)||d.some(v=>abs(v)>5))return null;
  const {H,scale}=linearize(x,d),L=cholesky(H);
  if(!L)return null;
  const P=range(6,i=>solve(L,range(6,j=>i===j?1:0)).map((v,j)=>v*scale[i]*scale[j]));
  return predict({x,P,tilt},span);
 }

 function gauges(alt,speed){
  return Number.isFinite(alt)&&alt>=120000&&alt<=450000&&Number.isFinite(speed)&&speed>=6500&&speed<=8300;
 }
 function create(){
  let state=null,time=null,seed=[],generation=0,rejected=0,lastAttempt=null;
  function reset(){
   state=null;time=null;seed=[];generation++;rejected=0;lastAttempt=null;
  }
  function push(q){
   if(!q||!Number.isFinite(q.t)||q.t<0||!gauges(q.alt,q.speed)||
     !Number.isFinite(q.lat)||abs(q.lat)>90||!Number.isFinite(q.lon)||abs(q.lon)>180||
     lastAttempt!==null&&q.t<=lastAttempt)return null;
   if(state&&q.t-time>28800)reset();
   lastAttempt=q.t;
   const obs=measurement(q);
   if(!state){
    // A short cluster of HUD frames does not constrain a plane. Allow the
    // nearest pair to be adjacent as long as the full baseline is long enough.
    while(seed.length&&q.t-seed[0].t>2000)seed.shift();
    seed.push(obs);time=q.t;
    if(seed.length>6){
     let k=1;
     for(let i=2;i<6;i++)if(seed[i+1].t-seed[i-1].t<seed[k+1].t-seed[k-1].t)k=i;
     seed.splice(k,1);
    }
    if(seed.length<6||q.t-seed[0].t<150)return null;
    const init=initialize(seed);
    const answer=init&&cholesky(init.P)&&point(init,time);
    if(!answer){seed.shift();return null}
    state=init;seed=[];
    return answer;
   }
   const prior=predict(state,q.t-time);
   const partial=prior&&update(prior,obs,2);
   const next=partial&&update(partial,obs,0);
   const answer=next&&cholesky(next.P)&&point(next,q.t);
   if(!answer){
    if(++rejected>=3)reset();
    return null;
   }
   state=next;time=q.t;rejected=0;
   return answer;
  }
  function project(t,alt,speed){
   if(!state||!Number.isFinite(t)||t<time||t-time>120)return null;
   if(t===time)return point(state,time);
   const prior=predict(state,t-time);
   if(!prior)return null;
   if(alt===undefined&&speed===undefined)return point(prior,t);
   if(!gauges(alt,speed))return null;
   const next=update(prior,measurement({t,alt,speed,lat:0,lon:0}),2);
   return next&&point(next,t);
  }
  return {push,project,reset,get ready(){return !!state},get lastTime(){return time},get generation(){return generation}};
 }
 return {create};
})();
