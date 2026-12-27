// Locate the center of each north-up webcast globe independently
// of the planned track. Use only the coastlines used to render Earth.
const WebcastGlobe=(()=>{
 const rad=Math.PI/180,scale=__COAST_SCALE__,width=360*scale,radius=69;
 const wrap=x=>(x%360+540)%360-180;
 let land,coastal;
 function loadLand(){
  const edges=__COAST_EDGES__,grid=new Uint8Array(width*width/2);
  for(let i=0;i<edges.length;i+=2)grid.fill(1,edges[i],edges[i+1]);
  return grid;
 }
 // Require both a compact white center and the surrounding thin ring.
 // This slot is also used by gauges and can have unrelated video behind it.
 function marker(a,q){
  if(q.clock?.paused||q.dual||q.right||q.fields[2]||q.fields[3]||q.arms||q.boosterArms)return null;
  const clock=q.clock?.small?null:q.clock;
  const x0=(clock?.x??850)+917,y0=(clock?.y??988)+1;
  let x=0,y=0,w=0;
  for(let j=y0-13;j<=y0+13;j++)for(let i=x0-24;i<=x0+24;i++){
   const b=Math.max(0,a[j*1920+i]-165);x+=b*i;y+=b*j;w+=b;
  }
  if(w<750||w>5200)return null;
  x/=w;y/=w;
  const ring=r=>{
   let total=0;
   for(let i=0;i<24;i++){
    const t=i*Math.PI/12;
    total+=a[Math.round(y+r*Math.sin(t))*1920+Math.round(x+r*Math.cos(t))];
   }
   return total/24;
  };
  const core=ring(2),inner=ring(5.3),rim=ring(7.4),outer=ring(10);
  if(core<165||rim<outer+16)return null;
  // Downsampling blends the small white dot into its outline. Accept a
  // shoulder only in the expected HUD slot with a strong coastline match.
  const blurred=rim<inner+10;
  if(blurred&&(!clock||core<205||rim<inner-18||rim<outer+23||core<rim+65))return null;
  return {x,y,radius,blurred};
 }
 // The broadcast shades the disk vertically. Normalize the sea and land
 // brightness at ten-pixel intervals before matching the continental shapes.
 const sea=[154,98,62,41,29,21,15,10,6,3,1];
 const terrain=[228,200,166,131,104,82,64,48,34,23,14];
 const mix=(a,t)=>a[Math.floor(t)]+(t%1)*(a[Math.floor(t)+1]-a[Math.floor(t)]);
 function sample(a,center,step,light=0){
  const x=[],y=[],z=[],brightness=[];
  const cx=center.x,cy=center.y;
  const patch=a.detail?.bottom||a.detail?.all;
  const dataIn=patch?.data||a,stride=patch?.width||1920;
  const d=patch?2:1,px=patch?(cx-patch.x)*2+.5:cx,py=patch?(cy-patch.y)*2+.5:cy;
  const dx=px%1,dy=py%1;
  for(let j=-56;j<=36;j+=step){
   // Bright video bleeds through the translucent lower half of the disk.
   const offset=light*Math.min(1,Math.max(0,(j+40)/40));
   const low=mix(sea,6+j/10)+offset,high=mix(terrain,6+j/10)+.7*offset;
   for(let i=-60;i<=60;i+=step){
    // Invert the weak perspective of the small globe. Skip the limb,
    // the center marker and the bottom where the HUD fades into black.
    const u=i/radius,v=-j/radius,r2=u*u+v*v;
    if(r2>.81||r2<.025)continue;
    const k=.04,depth=(r2*k+Math.sqrt(1-r2)*(1-k*k))/(1-k*k+r2*k*k);
    const f=(1-depth*k)/Math.sqrt(1-k*k);
    const p=Math.floor(px+i*d)+Math.floor(py+j*d)*stride;
    const l=(1-dy)*((1-dx)*dataIn[p]+dx*dataIn[p+1])+dy*((1-dx)*dataIn[p+stride]+dx*dataIn[p+stride+1]);
    x.push(u*f);y.push(v*f);z.push(depth);
    // In glare the lower rim can have almost no usable contrast. Avoid
    // amplifying compression noise or reversing the land/sea classes.
    brightness.push(Math.max(0,Math.min(1,(l-low)/Math.max(7,high-low))));
   }
  }
  const mean=brightness.reduce((a,b)=>a+b,0)/brightness.length;
  const data=Float32Array.from(brightness,b=>b-mean);
  const variance=data.reduce((a,b)=>a+b*b,0);
  if(variance<data.length*.025)return null;
  return {x,y,z,data,variance};
 }
 // Projection depends on latitude only. Each longitude is just a
 // horizontal offset in the raster, including across the date line.
 function search(s,lat0,lat1,lon0,lon1,step,peaks){
  if(!s)return null;
  const {x,y,z,data,variance}=s,n=data.length;
  const row=new Int32Array(n),col=new Int32Array(n);
  let best=null;
  for(let lat=lat0;lat<=lat1;lat+=step){
   const c=Math.cos(lat*rad),b=Math.sin(lat*rad);
   for(let i=0;i<n;i++){
    row[i]=Math.min(width/2-1,Math.floor((Math.asin(y[i]*c+z[i]*b)/rad+90)*scale))*width;
    col[i]=Math.floor(Math.atan2(x[i],z[i]*c-y[i]*b)/rad*scale+width)%width;
   }
   for(let lon=lon0;lon<=lon1;lon+=step){
    const offset=Math.round((wrap(lon)+180)*scale);
    let count=0,cov=0;
    for(let i=0;i<n;i++){
     const p=col[i]+offset;
     if(land[row[i]+(p>=width?p-width:p)]){count++;cov+=data[i]}
    }
    if(count<n*.03||count>n*.97)continue;
    const score=cov/Math.sqrt(variance*count*(1-count/n));
    if(peaks&&score>.55)peaks.push({lat,lon,score});
    if(!best||score>best.score)best={lat,lon:wrap(lon),score};
   }
  }
  return best;
 }
 // A fractional shift moves different samples across coastline cells at
 // different times. Apply it BEFORE rounding each sample's map coordinates.
 // Only refine accepted matches. The global ambiguity checks still apply.
 function refine(s,seed){
  const {x,y,z,data,variance}=s,n=data.length;
  if(!coastal){
   // Mark horizontal runs that can change class within three columns.
   coastal=new Uint8Array(land.length);
   for(let r=0;r<land.length;r+=width)for(let i=0;i<width;i++){
    if(land[r+i]===land[r+(i+1)%width])continue;
    for(let j=-2;j<=3;j++)coastal[r+(i+j+width)%width]=1;
   }
  }
  const active=[],c=Math.cos(seed.lat*rad),b=Math.sin(seed.lat*rad);
  let fixedCount=0,fixedCov=0;
  // All refinements stay within +/-0.25 degrees. Below 60 degrees of
  // absolute sample latitude this reaches at most one row and three
  // columns (longitude drift from tilt is bounded by tan(latitude)).
  for(let i=0;i<n;i++){
   const v=y[i]*c+z[i]*b;
   if(Math.abs(v)>=.866){active.push(i);continue}
   const row=Math.floor((Math.asin(v)/rad+90)*scale)*width;
   const col=Math.floor((Math.atan2(x[i],z[i]*c-y[i]*b)/rad+seed.lon+540)*scale)%width;
   const p=row+col;
   if(coastal[p]||coastal[p-width]||coastal[p+width]||
      land[p]!==land[p-width]||land[p]!==land[p+width])active.push(i);
   else if(land[p]){fixedCount++;fixedCov+=data[i]}
  }
  let best=seed;
  const counts=new Int32Array(9),cov=new Float64Array(9);
  for(const step of [5,1]){
   const lat0=Math.round(best.lat*100),lon0=Math.round(best.lon*100);
   for(let j=-4;j<=4;j++){
    const lat=(lat0+j*step)/100;
    if(Math.abs(lat)>89)continue;
    const cos=Math.cos(lat*rad),sin=Math.sin(lat*rad);
    counts.fill(fixedCount);cov.fill(fixedCov);
    for(let k=0;k<active.length;k++){
     const i=active[k];
     const row=Math.min(width/2-1,Math.floor((Math.asin(y[i]*cos+z[i]*sin)/rad+90)*scale))*width;
     const col=(Math.atan2(x[i],z[i]*cos-y[i]*sin)/rad+540+lon0/100)*scale;
     for(let h=0;h<9;h++){
      if(land[row+Math.floor(col+(h-4)*step*scale/100)%width]){
       counts[h]++;cov[h]+=data[i];
      }
     }
    }
    for(let h=0;h<9;h++){
     const count=counts[h];
     if(count<n*.03||count>n*.97)continue;
     const score=cov[h]/Math.sqrt(variance*count*(1-count/n));
     if(score>best.score+1e-10)best={lat,lon:wrap((lon0+(h-4)*step)/100),score};
    }
   }
  }
  // The binary map gives a staircase score. Find where samples actually
  // cross a coastline, then try the middle of the best interval. Keep the
  // original correlation and acceptance rules, even on ambiguous plateaus.
  const scoreFor=(count,sum)=>count<n*.03||count>n*.97 ? -Infinity :
   sum/Math.sqrt(variance*count*(1-count/n));
  function sweep(tilt){
   const angle=best.lat*rad,cos=Math.cos(angle),sin=Math.sin(angle);
   const offset=tilt?best.lat-seed.lat:wrap(best.lon-seed.lon);
   // Stay inside the one-row envelope of the active sample list.
   const lo=Math.max(-.012,-.25-offset,tilt?-89-best.lat:-Infinity);
   const hi=Math.min(.012,.25-offset,tilt?89-best.lat:Infinity);
   let count=fixedCount,sum=fixedCov;
   const changes=[];
   for(const i of active){
    const v=y[i]*cos+z[i]*sin,w=z[i]*cos-y[i]*sin;
    const row=(Math.asin(v)/rad+90)*scale;
    const col=(Math.atan2(x[i],w)/rad+540+best.lon)*scale;
    // Linearize only to propose crossings. The final score uses the
    // exact spherical projection, including near the poles and date line.
    const h2=w*w+x[i]*x[i];
    if(tilt&&h2<1e-10)return;
    const dr=tilt?scale*w/Math.sqrt(h2):0;
    const dc=tilt?scale*x[i]*v/h2:scale;
    const r0=Math.min(width/2-1,Math.max(0,Math.floor(row+lo*dr)));
    const r1=Math.min(width/2-1,Math.max(0,Math.floor(row+hi*dr)));
    const c0=Math.floor(col+lo*dc),c1=Math.floor(col+hi*dc);
    if(Math.abs(c1-c0)>1)return;
    let value=land[r0*width+c0%width];
    if(value){count++;sum+=data[i]}
    if(r0===r1&&c0===c1)continue;
    const rt=r0===r1?Infinity:(Math.max(r0,r1)-row)/dr;
    const ct=c0===c1?Infinity:(Math.max(c0,c1)-col)/dc;
    const add=(at,r,c)=>{
     const next=land[r*width+c%width];
     if(next!==value)changes.push({at,delta:next-value,i});
     value=next;
    };
    if(rt<ct)add(rt,r1,c0);
    if(ct<rt)add(ct,r0,c1);
    if(Number.isFinite(Math.max(rt,ct)))add(Math.max(rt,ct),r1,c1);
   }
   if(!changes.length)return;
   changes.sort((a,b)=>a.at-b.at);
   let top=best.score,shift=0,start=lo;
   for(let j=0;j<=changes.length;j++){
    const change=changes[j],end=change?.at??hi;
    const score=scoreFor(count,sum);
    if(end>start&&score>top+1e-10){top=score;shift=(start+end)/2}
    if(!change)break;
    count+=change.delta;sum+=change.delta*data[change.i];start=end;
   }
   if(!shift)return;
   const lat=best.lat+(tilt?shift:0),lon=wrap(best.lon+(tilt?0:shift));
   const c=Math.cos(lat*rad),b=Math.sin(lat*rad);
   count=fixedCount;sum=fixedCov;
   for(const i of active){
    const row=Math.min(width/2-1,Math.floor((Math.asin(y[i]*c+z[i]*b)/rad+90)*scale));
    const col=Math.floor((Math.atan2(x[i],z[i]*c-y[i]*b)/rad+540+lon)*scale)%width;
    if(land[row*width+col]){count++;sum+=data[i]}
   }
   const score=scoreFor(count,sum);
   if(score>best.score+1e-10)best={lat,lon,score};
  }
  for(let pass=0;pass<3;pass++){
   const before=best;
   sweep(true);sweep(false);
   if(before===best)break;
  }
  return best;
 }
 function distance(a,b){
  const d=Math.sin((a.lat-b.lat)*rad/2),l=Math.sin((a.lon-b.lon)*rad/2);
  return 2*Math.asin(Math.min(1,Math.sqrt(d*d+l*l*Math.cos(a.lat*rad)*Math.cos(b.lat*rad))))/rad;
 }

 // Both large globe layouts follow the ship. Its outline often vanishes
 // over land, so look for the narrow upright body on the central patch.
 // Work in native pixels when available, independent of clock alignment.
 function largeMarker(a,q,split){
  if(q.clock?.small||q.clock?.paused||Number.isFinite(q.seconds)&&q.seconds<=0||
     q.dual||q.right||q.arms||q.boosterArms||q.caught)return null;
  const cx=split?1440:960,size=split ? .5:1;
  const patch=(split?a.detail?.splitShip:a.detail?.ship)||a.detail?.all,d=patch?2:1;
  const pixels=patch?.data||a,stride=patch?.width||1920;
  const origin=((540-(patch?.y||0))*stride+cx-(patch?.x||0))*d;
  let best=null;
  for(let i=-32*d*size;i<=32*d*size;i++){
   let start=0,end=0,n=0,sum=0;
   for(let j=-Math.ceil(55*d*size);j<=55*d*size;j++){
    const p=origin+i+j*stride;
    const core=(pixels[p-d]+2*pixels[p]+pixels[p+d])/4;
    const side=Math.max(pixels[p-10*d*size],pixels[p+10*d*size]);
    if(core>=155&&core-side>=26){
     if(!n)start=j;
     end=j;n++;sum+=core-side;
    }else if(n&&j-end>2*d*size){
     const h=(end-start+1)/d,dx=i/d,dy=(start+end)/(2*d);
     if(h>=17*size&&h<=43*size&&n>=.78*h*d&&Math.hypot(dx,dy)<=32*size){
      const score=sum/(1+Math.abs(h/size-30)/20)-Math.abs(dx)*d;
      if(!best||score>best.score)best={dx,dy,score};
     }
     n=sum=0;
    }
   }
  }
  if(!best)return null;
  // A few pixels of framing error are common. A larger icon offset
  // should not shift all the coastlines used to solve the camera center.
  const centered=Math.hypot(best.dx,best.dy)<=6*size;
  return {x:cx+(centered?Math.round(best.dx):0),y:540+(centered?Math.round(best.dy):0),
          radius:split?222:450,large:true,split};
 }
 // Check for a circular limb against dark space on several sides of
 // the frame. Skip the bottom timeline. This also works over open ocean.
 function diskVisible(a,{x,y,radius:r}){
  let dark=0,edge=0;
  const quadrants=[0,0,0,0];
  for(let i=0;i<64;i++){
   if(Math.abs(i-16)<=5)continue;
   const u=Math.cos(i*Math.PI/32),v=Math.sin(i*Math.PI/32);
   const at=dr=>a[Math.round(y+(r+dr)*v)*1920+Math.round(x+(r+dr)*u)];
   const outer=Math.max(at(12),at(23));
   if(outer>20)continue;
   dark++;
   if(Math.max(at(-20),at(-10))>=outer+4){
    edge++;quadrants[i>>4]++;
   }
  }
  return dark>=36&&edge>=22&&quadrants.filter(n=>n>=4).length>=3;
 }
 function fullView(a,q,loadFrame,checked){
  for(const split of [false,true]){
   const body=largeMarker(a,q,split);
   if(!body)continue;
   if(checked&&checked.split===split)return checked;
   loadFrame?.(body);
   if(diskVisible(a,body))return body;
  }
  return null;
 }
 // Unlike the HUD inset, this view uses perspective and a nearly black
 // ocean. Ignore the vehicle, its white trail and the lower timeline.
 function bigSample(a,center,step,k=.31){
  const x=[],y=[],z=[],light=[],r=center.radius;
  const patch=a.detail?.map||a.detail?.all;
  const pixels=patch?.data||a,stride=patch?.width||1920,d=patch?2:1;
  const origin=((center.y-(patch?.y||0))*stride+center.x-(patch?.x||0))*d;
  // Densify the final local search, leaving the global sweep inexpensive.
  const fine=step===5;
  if(center.split)step=Math.floor(step/2);
  if(fine)step/=d;
  for(let j=-r+6;j<r;j+=step)for(let i=-r+6;i<r;i+=step){
   const u=i/r,v=-j/r,r2=u*u+v*v;
   if(r2>.97||r2<.005||i>0&&Math.abs(j)<(center.split?18:36)||j>365&&Math.abs(j-390-i*i/3450)<10)continue;
   const depth=(r2*k+Math.sqrt(1-r2)*(1-k*k))/(1-k*k+r2*k*k);
   const f=(1-depth*k)/Math.sqrt(1-k*k);
   const b=pixels[origin+(i+j*stride)*d];
   x.push(u*f);y.push(v*f);z.push(depth);
   light.push(Math.max(0,Math.min(1,(b-22)/25)));
  }
  const mean=light.reduce((a,b)=>a+b,0)/light.length;
  const data=Float32Array.from(light,b=>b-mean);
  const variance=data.reduce((a,b)=>a+b*b,0);
  return variance<data.length*.012?null:{x,y,z,data,variance};
 }
 // Reuse the model's existing land geometry. Work in unit vectors so a
 // coastline crossing the date line remains continuous. Prepare it only
 // once and only when a full globe has actually passed the global test.
 let polygons,lines,frameCache,coastScratch;
 function setCoast(tiles){polygons=tiles;lines=coastScratch=null}
 function shoreline(){
  if(lines)return lines;
  if(!polygons)return null;
  const xyz=(l,p)=>[Math.cos(l)*Math.cos(p),Math.sin(l)*Math.cos(p),Math.sin(p)];
  const points=[];
  for(const poly of polygons)for(const ring of poly){
   if(!ring.length)continue;
   let [lon,lat]=ring[0],last=xyz(lon*rad,lat*rad);
   for(let j=1;j<ring.length;j++){
    const [x,y]=ring[j],dl=wrap(x-lon),dp=y-lat;
    const n=Math.ceil(Math.hypot(dl*Math.cos((lat+y)*rad/2),dp)/.12);
    for(let i=1;i<=n;i++){
     const next=xyz((lon+dl*i/n)*rad,(lat+dp*i/n)*rad);
     for(let h=0;h<3;h++)points.push((last[h]+next[h])/2);
     for(let h=0;h<3;h++)points.push(next[h]-last[h]);
     last=next;
    }
    lon=x;lat=y;
   }
  }
  return lines=Float32Array.from(points);
 }
 const cropSize=944;
 // Approximate the two Gaussian scales with separable running sums.
 // Transpose after each axis to keep row access sequential.
 function smooth(src,tmp,out,r){
  const w=cropSize,den=1/(2*r+1);
  for(let pass=0;pass<2;pass++){
   const input=pass?tmp:src,dst=pass?out:tmp;
   for(let y=0;y<w;y++){
    const j=y*w;let sum=0;
    for(let i=0;i<2*r+1;i++)sum+=input[j+i];
    for(let i=r;i<w-r;i++){
     dst[i*w+y]=sum*den;
     if(i<w-r-1)sum+=input[j+i+r+1]-input[j+i-r];
    }
   }
  }
 }
 function cameraImages(a){
  const w=cropSize,ox=960-w/2,oy=540-w/2;
  const patch=a.detail?.map||a.detail?.all,d=patch?2:1;
  const pixels=patch?.data||a,stride=patch?.width||1920;
  const x0=(ox-(patch?.x||0))*d,y0=(oy-(patch?.y||0))*d;
  if(x0<0||x0+w*d>stride||y0<0||(y0+w*d)*stride>pixels.length)return null;
  const cache=frameCache??=Array.from({length:4},()=>new Float32Array(w*w));
  const [raw,tmp,fine,soft]=cache;
  let sx=0,sum=0;
  for(let j=(w/2-20)*d;j<(w/2+20)*d;j++)for(let i=(w/2-10)*d;i<(w/2+10)*d;i++){
   const b=Math.min(60,Math.max(0,pixels[(y0+j)*stride+x0+i]-185));
   sx+=i*b;sum+=b;
  }
  if(sum<=150)return null;
  const cx=(sx/sum+.5)/d-.5,cy=(w-1)/2;
  if(Math.abs(cx-cy)>5)return null;
  for(let j=0;j<w;j++)for(let i=0,p=(y0+j*d)*stride+x0;i<w;i++,p+=d){
   const level=d===1?pixels[p]:(pixels[p]+pixels[p+1]+pixels[p+stride]+pixels[p+stride+1])/4;
   raw[j*w+i]=Math.max(0,Math.min(1,(level-16)/55));
  }
  smooth(raw,tmp,soft,1);smooth(soft,tmp,fine,1);
  smooth(fine,tmp,raw,2);smooth(raw,tmp,soft,2);smooth(soft,tmp,raw,1);
  return {cx,cy,soft:raw,fine};
 }
 function basis(lat,lon){
  const sl=Math.sin(lon),cl=Math.cos(lon),s=Math.sin(lat),c=Math.cos(lat);
  return {sl,cl,s,c};
 }
 // Four-parameter camera fit. The Jacobian includes both the camera
 // perspective and the viewing angle, to distinguish a scale error
 // from a geographic shift. q units are 10 km, 10 km, 1 px, and .005.
 function cameraFix(a,seed){
  if(Math.abs(seed.lat)>70)return null;
  const geo=shoreline();
  if(!geo)return null;
  const image=cameraImages(a);
  if(!image)return null;
  const {cx,cy}=image,w=cropSize,kLat=10/6371,kLon=kLat/Math.cos(seed.lat*rad);
  const params=q=>({
   ...basis(seed.lat*rad+q[0]*kLat,seed.lon*rad+q[1]*kLon),
   r:450+q[2],k:.31+q[3]*.005,
  });
  const bound=[7,7,5,5];
  let q=[0,0,0,0],score=0;
  const list=coastScratch??=new Float32Array(geo.length);
  for(const sigma of [2.6,1.1]){
   const {sl,cl,s,c,r,k}=params(q);
   const scale=r*Math.sqrt(1-k*k);
   const pix=sigma>2?image.soft:image.fine;
   let n=0,total=0;
   for(let i=0;i<geo.length;i+=6){
    const X=geo[i],Y=geo[i+1],Z=geo[i+2];
    const m=cl*X+sl*Y,z=c*m+s*Z;
    if(z<.38||z>.997)continue;
    const x=cl*Y-sl*X,y=s*m-c*Z,f=scale/(1-k*z);
    const px=x*f,py=y*f;
    if(px*px+py*py<42*42||py>=385)continue;
    const U=geo[i+3],V=geo[i+4],W=geo[i+5],m2=cl*U+sl*V;
    const h=k*(c*m2+s*W)/(1-k*z);
    const dx=(cl*V-sl*U+x*h)*f,dy=(s*m2-c*W+y*h)*f,L=Math.sqrt(dx*dx+dy*dy);
    if(L<1e-9)continue;
    const weight=L*Math.min(1,(z-.38)/.22)*Math.min(1,(385-py)/28)*(px>0&&Math.abs(py)<36 ? .1:1);
    const shift=sigma*1.5/L;
    list[n++]=X;list[n++]=Y;list[n++]=Z;
    list[n++]=-dy*shift;list[n++]=dx*shift;list[n++]=weight;
    total+=weight;
   }
   if(total<120)return null;
   function evaluate(q){
    const {sl,cl,s,c,r,k}=params(q);
    const scale=r*Math.sqrt(1-k*k),offset=k/(1-k*k);
    let cost=0,g0=0,g1=0,g2=0,g3=0;
    for(let i=0;i<n;i+=6){
     const X=list[i],Y=list[i+1],Z=list[i+2],m=cl*X+sl*Y;
     const x=cl*Y-sl*X,y=s*m-c*Z,z=c*m+s*Z;
     const inv=1/(1-k*z),f=scale*inv;
     const u=cx+x*f,v=cy+y*f;
     let gx=0,gy=0;
     for(let sign=-1;sign<=1;sign+=2){
      const a=u+sign*list[i+3],b=v+sign*list[i+4];
      const col=a|0,row=b|0,index=row*w+col,ux=a-col,vy=b-row;
      const p=pix[index],h=pix[index+1]-p,j=pix[index+w]-p,mix=pix[index+w+1]-p-h-j;
      const wt=sign*list[i+5];
      cost+=wt*(p+ux*h+vy*(j+ux*mix));
      gx+=wt*(h+mix*vy);gy+=wt*(j+mix*ux);
     }
     const dot=gx*x+gy*y,gz=dot*k*inv;
     g0+=f*(gy*z-gz*y);
     g1+=f*(-gx*m+gy*s*x+gz*c*x);
     g2+=f*dot/r;
     g3+=f*dot*(z*inv-offset);
    }
    return {score:cost/total-.00025*(q[2]**2+q[3]**2),
     grad:[kLat*g0/total,kLon*g1/total,g2/total-.0005*q[2],.005*g3/total-.0005*q[3]]};
   }
   // BFGS with a bounded, backtracked step. Refuse uninformative fits.
   let state=evaluate(q);
   const H=Array.from({length:4},(_,i)=>[0,1,2,3].map(j=>i===j?(sigma>2?180:55):0));
   const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3];
   const mul=g=>H.map(row=>dot(row,g));
   for(let iter=0;iter<16;iter++){
    const dir=mul(state.grad);
    let step=1,next,point;
    for(;step>=1/64;step/=2){
     point=q.map((x,i)=>Math.max(-bound[i],Math.min(bound[i],x+step*dir[i])));
     next=evaluate(point);
     if(next.score>state.score+1e-8)break;
    }
    if(step<1/64)break;
    const dx=point.map((x,i)=>x-q[i]),dg=state.grad.map((g,i)=>g-next.grad[i]);
    const d=dot(dx,dg),v=mul(dg);
    if(d>1e-10){
     const b=(1+dot(dg,v)/d)/d;
     for(let i=0;i<4;i++)for(let j=0;j<4;j++)H[i][j]+=b*dx[i]*dx[j]-(v[i]*dx[j]+dx[i]*v[j])/d;
    }
    q=point;state=next;
    if(dot(dx,dx)<1e-6)break;
   }
   score=state.score;
  }
  if(!(score>.1)||q.some((v,i)=>!Number.isFinite(v)||Math.abs(v)>=bound[i]-.01))return null;
  return {...seed,lat:seed.lat+q[0]*kLat/rad,lon:wrap(seed.lon+q[1]*kLon/rad),kind:'coastline',contrast:score};
 }
 function largeFix(a,center,q){
  land??=loadLand();
  const peaks=[];
  const seed=search(bigSample(a,center,25),-88,88,-180,176,4,peaks);
  if(!seed||seed.score<.56)return null;
  // The Flight 16 split camera shows a slightly narrower swath of
  // Earth. Compare perspectives on identical pixels before refining.
  // Keep the original model for older broadcasts and ambiguous frames.
  const local=k=>search(bigSample(a,center,11,k),Math.max(-89,seed.lat-5),Math.min(89,seed.lat+5),seed.lon-5,seed.lon+5,1);
  const original=local(.31),alternate=center.split?local(.33):null;
  const corrected=alternate&&(!original||alternate.score>original.score+.004);
  const near=corrected?alternate:original;
  if(!near||near.score<.65)return null;
  const fine=bigSample(a,center,5,corrected ? .33 : .31);
  const best=search(fine,near.lat-1,near.lat+1,near.lon-1,near.lon+1,.25);
  if(!best||best.score<.73||peaks.some(p=>distance(p,best)>10&&p.score>best.score-.09))return null;
  if(!center.split&&orbital(q)){
   const refined=cameraFix(a,best);
   if(refined)return {...refined,large:true};
  }
  return {...refine(fine,best),large:true};
 }
 // The calibration was measured during coast only. Retain the raw fix
 // on other layouts, during burns or on an uncertain mission clock.
 function orbital(q){
  const f=q?.fused?.S;
  return q?.phase?.id==='orbit'&&!q.phase.burn&&!q.diversion&&Number.isFinite(q.seconds)&&
    (q.alt??f?.h)>=120&&(q.alt??f?.h)<=450&&(q.speed??f?.s)>=23400&&(q.speed??f?.s)<=29880;
 }
 // Shift the observed pixels, then detect the centroid again. Moving the
 // center while leaving the coastlines fixed would introduce a false bias.
 const kernels=[-1,0,1].map(step=>{
  const weights=[];
  for(let i=-2;i<=2;i++){
   const t=Math.abs(i+step/3);
   const w=t<=1?1-2.5*t*t+1.5*t*t*t:t<2?-.5*t*t*t+2.5*t*t-4*t+2:0;
   if(w)weights.push([i,w]);
  }
  return weights;
 });
 let variant;
 // A new HUD may move the overlay. Require evidence for its radius on
 // both halves of the bright upper rim before using the calibrated model.
 function sameInset(a,c){
  if(c.x<85||c.x>=1835||c.y<85||c.y>=1015)return false;
  let left=0,right=0;
  for(let n=0;n<20;n++){
   const angle=(n+.5)*Math.PI/20,x=Math.cos(angle),y=-Math.sin(angle);
   const at=r=>a[Math.round(c.y+r*y)*1920+Math.round(c.x+r*x)];
   let max=10,edge=0;
   for(let r=50;r<=81;r++){
    const contrast=Math.abs(at(r+3)-at(r));
    if(contrast>max){max=contrast;edge=r+1.5}
   }
   if(Math.abs(edge-radius)<4)n<10?right++:left++;
  }
  return left>=2&&right>=2&&left+right>=8;
 }
 function resample(a,dx,dy,center){
  const out=variant??=new Uint8Array(1920*1080);
  const ix=kernels[dx+1],iy=kernels[dy+1];
  // Only cover the small overlay, including the range of the HUD marker search.
  // Normalized input is also used to find the initial marker on 2160p.
  const x=Math.round(center.x),y=Math.round(center.y);
  for(let j=y-61;j<=y+42;j++)for(let p=j*1920+x-65,end=p+131;p<end;p++){
   let val=0;
   for(let v=0;v<iy.length;v++){
    let line=0,off=p+1920*iy[v][0];
    for(let u=0;u<ix.length;u++)line+=a[off+ix[u][0]]*ix[u][1];
    val+=line*iy[v][1];
   }
   out[p]=Math.max(0,Math.min(255,Math.round(val)));
  }
  return out;
 }
 function calibratedInset(a,center,q,base){
  if(!orbital(q)||!base||base.score<.8||Math.abs(base.lat)>70||
     !sameInset(a,center))return base;
  // Share one global ambiguity test. Refit the nine resamplings locally.
  // These are correlated measurements of a single map at one time.
  const readings=[base],lat0=Math.round(base.lat*4)/4,lon0=Math.round(base.lon*4)/4;
  const hd=!!(a.detail?.bottom||a.detail?.all);
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
   if(!i&&!j)continue;
   const b=resample(a,i,j,center),c=marker(b,q);
   if(!c||Math.hypot(c.x-center.x-i/3,c.y-center.y-j/3)>.55)continue;
   // At native resolution, map the redetected center into the original
   // high-resolution patch without interpolating it back to 1080p.
   if(hd){c.x-=i/3;c.y-=j/3}
   const detail=sample(hd?a:b,c,1,base.light||0);
   const best=search(detail,lat0-.75,lat0+.75,lon0-.75,lon0+.75,.25);
   if(!best||best.score<Math.max(.77,base.score-.08))continue;
   const r=refine(detail,best);
   if(distance(r,base)<.8)readings.push(r);
  }
  if(readings.length<6)return base;
  let x=0,y=0,z=0;
  for(const r of readings){
   const lat=r.lat*rad,lon=r.lon*rad;
   x+=Math.cos(lat)*Math.cos(lon);y+=Math.cos(lat)*Math.sin(lon);z+=Math.sin(lat);
  }
  const p=Math.atan2(z,Math.hypot(x,y)),l=Math.atan2(y,x);
  if(q.independent)return {...base,lat:p/rad,lon:wrap(l/rad),kind:'inset9',samples:readings.length};
  // Mean correction on 13 high-altitude F13/F14 fixes, measured from
  // inset to GPS at the displayed epoch. Never apply a separate clock lag.
  const north=-18.86582861/6371,east=23.56677169/6371;
  const s=Math.hypot(north,east),f=Math.sin(s)/s;
  const lat=Math.asin(Math.sin(p)*Math.cos(s)+Math.cos(p)*north*f);
  const lon=l+Math.atan2(east*f*Math.cos(p),Math.cos(s)-Math.sin(p)*Math.sin(lat));
  return {...base,lat:lat/rad,lon:wrap(lon/rad),kind:'inset9',samples:readings.length};
 }
 function locate(a,center,q){
  return calibratedInset(a,center,q,insetFix(a,center));
 }
 function insetFix(a,center){
  if(!center)return null;
  land??=loadLand();
  const normal=matchDisk(a,center,0);
  if(normal?.score>=.85)return normal;
  // Measure a robust ocean floor across three strips of the translucent
  // inset. A bright exhaust plume can raise it well above 32 gray levels.
  const floors=[15,23,31].map(j=>{
   const strip=[];
   for(let i=-44;i<=44;i+=4)strip.push(a[Math.round(center.y+j)*1920+Math.round(center.x+i)]);
   return strip.sort((a,b)=>a-b)[3];
  });
  const floor=floors.sort((a,b)=>a-b)[1];
  const bright=floor>13?matchDisk(a,center,Math.min(90,floor-4)):null;
  return bright&&(!normal||bright.score>normal.score)?bright:normal;
 }
 function matchDisk(a,center,light){
  const peaks=[];
  const seed=search(sample(a,center,7,light),-88,88,-180,176,4,peaks);
  if(!seed||seed.score<.62)return null;
  const fine=sample(a,center,3,light);
  const near=search(fine,Math.max(-89,seed.lat-5),Math.min(89,seed.lat+5),seed.lon-5,seed.lon+5,1);
  if(!near||near.score<.75)return null;
  const detail=sample(a,center,1,light);
  const best=search(detail,near.lat-1,near.lat+1,near.lon-1,near.lon+1,.25);
  if(!best||best.score<(center.blurred ? .83 : .77)||peaks.some(p=>distance(p,best)>10&&p.score>best.score-.07))return null;
  const place=refine(detail,best);if(light)place.light=light;return place;
 }
 // One quarter degree on the disk can represent several seconds of
 // flight. Fit a direction over a moving baseline of independent fixes.
 // Work in the tangent plane at the current position, even at ±180°.
 function course(rows,alt,at=rows.at(-1)){
  const span=rows.at(-1).t-rows[0].t;
  if(rows.length<6||span<12)return null;
  const y=at.lat*rad,s=Math.sin(y),c=Math.cos(y);
  // Distance from the gauges fixes the scale of the fit. At each fix
  // the predicted tangent-plane offset is sin(arc) times a unit vector.
  const mean=rows.reduce((a,p)=>a+Math.sin(p.arc-at.arc),0)/rows.length;
  let xx=0,xe=0,xn=0,e=0,n=0,rr=0,changes=0;
  for(const [i,p] of rows.entries()){
   const x=Math.sin(p.arc-at.arc)-mean,phi=p.lat*rad,dl=wrap(p.lon-at.lon)*rad;
   const east=Math.cos(phi)*Math.sin(dl);
   const north=c*Math.sin(phi)-s*Math.cos(phi)*Math.cos(dl);
   xx+=x*x;xe+=x*east;xn+=x*north;e+=east;n+=north;rr+=east*east+north*north;
   if(i&&distance(rows[i-1],p)>.01)changes++;
  }
  const length=Math.hypot(xe,xn),scale=length/xx;
  const scatter=Math.sqrt(Math.max(0,(rr-(e*e+n*n)/rows.length-scale*scale*xx)/rows.length));
  const arc=rows.at(-1).arc-rows[0].arc;
  // Reject stationary graphics, jumps and fits dominated by quantization.
  if(changes<2||!(scale>=.55&&scale<=1.5)||
     arc*scale<Math.max(65000/(6371000+alt),4*scatter))return null;
  // Project the fitted endpoint back onto the sphere. The endpoint, not
  // the latest noisy pixel, guides the subsequent position correction.
  e=e/rows.length-mean*xe/length;
  n=n/rows.length-mean*xn/length;
  const up=Math.sqrt(1-e*e-n*n);
  return {bearing:(Math.atan2(xe,xn)/rad+360)%360,
   lat:Math.asin(s*up+c*n)/rad,lon:wrap(at.lon+Math.atan2(e,c*up-s*n)/rad)};
 }
 // A 1 km tick is a boundary crossing, not a sudden change in altitude.
 // Fit the times of those crossings to reduce quantization of the slope.
 function coarseSlope(rows){
  const steps=[];
  for(let i=1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i];
   if(a.alt!==b.alt)steps.push({t:(a.t+b.t)/2,h:(a.alt+b.alt)/2});
  }
  if(steps.length<2)return 0;
  const mean=steps.reduce((a,p)=>a+p.t,0)/steps.length;
  let xx=0,xh=0;
  for(const p of steps){xx+=(p.t-mean)**2;xh+=(p.t-mean)*(p.h-steps[0].h)}
  return xh/xx;
 }
 // Only direct observations are stored. One record per flight and mission
 // second keeps replays idempotent, without decimating older revolutions.
 function observationBook(namespace=''){
  const holds=new Map(),books=new Map(),key='webcast-observations-v1'+namespace,pending=new Map();
  let db=null,status='Opening browser storage',dirty=false;
  function book(id){
   if(!books.has(id))books.set(id,new Map());
   return books.get(id);
  }
  // Same persistence key, separate in-memory index. Nothing downstream
  // (including the filter revision counter) sees an unverified coordinate.
  function held(id){
   if(!holds.has(id))holds.set(id,new Map());
   return holds.get(id);
  }
  function insert(id,t,r){
   const data=book(id);
   if(r.heldFix){if(!data.has(t))held(id).set(t,r);return}
   holds.get(id)?.delete(t);
   data.set(t,r);data.lastWrite=t;data.revision=(data.revision||0)+1;
  }
  // Video-only mode has a separate, transient book for the current file or tab.
  if(namespace==='-video-v3')return {book,held,put:(id,t,r)=>{
   if(Number.isInteger(t)&&t>=0&&t<86400)insert(id,t,r);
  },status:'This capture only',forgetUnknown:()=>{books.delete(null);books.delete(0)}};
  function valid(id,t,r){
   const pos=r?.fix??r?.heldFix;
   return FlightProfiles.named(id)&&Number.isInteger(t)&&t>=0&&t<86400&&
    r&&[r.alt,r.speed].every(Number.isFinite)&&!(r.fix&&r.heldFix)&&(!pos||
    [pos.lat,pos.lon,pos.score].every(Number.isFinite)&&
    Math.abs(pos.lat)<=90&&Math.abs(pos.lon)<=180);
  }
  function fallback(){
   db?.close();db=null;status='Tab only';dirty=true;pending.clear();
  }
  function flush(){
   if(!db||!pending.size)return;
   try{
    const tx=db.transaction('seconds','readwrite'),store=tx.objectStore('seconds');
    tx.onabort=fallback;
    for(const [k,record] of pending){
     store.put(record);
     pending.delete(k);
    }
    tx.oncomplete=()=>{if(db)status='Saved in browser'};
   }catch{fallback()}
  }
  function queue(id,t,r){
   if(status!=='Tab only')pending.set(id+':'+t,{id,t,r});
  }
  // Import observations from the previous tab-only tracker once. Never
  // replace a newer local reading with an older asynchronous restore.
  try{
   for(const [id,rows] of JSON.parse(sessionStorage.getItem(key)||'[]')){
    for(const [t,r] of rows)if(valid(id,t,r)){insert(id,t,r);queue(id,t,r)}
   }
  }catch{}
  try{
   const request=indexedDB.open('starship-webcast'+namespace,1);
   request.onupgradeneeded=()=>request.result.createObjectStore('seconds',{keyPath:['id','t']});
   request.onerror=request.onblocked=fallback;
   request.onsuccess=()=>{
    const connection=request.result;
    if(status==='Tab only'){connection.close();return}
    connection.onversionchange=fallback;
    const read=connection.transaction('seconds').objectStore('seconds').getAll();
    read.onerror=fallback;
    read.onsuccess=()=>{
     for(const {id,t,r} of read.result){
      if(!valid(id,t,r))continue;
      const prev=book(id).get(t);
      const upgrade=r.fix&&prev?.fix&&!r.fix.recovered&&(prev.fix.recovered||
       r.fix.large&&!prev.fix.large||r.fix.large===prev.fix.large&&r.fix.reader===2&&prev.fix.reader!==2);
      if(!prev&&(!r.heldFix||!holds.get(id)?.has(t))||upgrade){
       insert(id,t,r);pending.delete(id+':'+t);
      }
     }
     db=connection;status='Saved in browser';flush();
    };
   };
  }catch{fallback()}
  // A bounded session backup also covers restricted/private browsers and
  // a refresh before the first IndexedDB transaction finishes.
  function save(){
   if(!dirty)return;
   try{
    const data=[];
    for(const [id,rows] of books)if(FlightProfiles.named(id)){
     const all=holds.get(id)?.size?[...rows,...holds.get(id)]:Array.from(rows);
     const stride=Math.max(1,Math.ceil(all.length/6500));
     let i=0;
     data.push([id,all.filter(([t])=>t<=1590||i++%stride===0)]);
    }
    sessionStorage.setItem(key,JSON.stringify(data));dirty=false;
   }catch{}
  }
  if(typeof window!=='undefined')window.addEventListener('pagehide',save);
  function put(id,t,row){
   if(!Number.isInteger(t)||t<0||t>=86400||row.heldFix&&book(id).has(t))return;
   insert(id,t,row);
   if(!valid(id,t,row))return;
   dirty=true;queue(id,t,row);flush();
  }
  return {book,held,put,get status(){return status},forgetUnknown:()=>{books.delete(null);books.delete(0)}};
 }
 function tracker(namespace=''){
  const memory=observationBook(namespace);
  let last=null,checked=null,fix=null,prev=null,heading=null,flight=null;
  let largeChecked=false,smallChecked=false,remote,projection;
  // Rendering copies are never used as globe observations or written
  // to storage. Keep them available while the raw fix is in this tab.
  const shown=new WeakMap();
  function earlier(id,t){
   const rows=[];
   for(const [s,row] of memory.book(id)){
    if(s>=t||!row.fix&&!row.launch)continue;
    const position=shown.get(row)||row.display||row.fix;
    rows.push({met:s,gps:s,alt:row.alt,stage:row.stage||'S',
     ...(position?{lat:position.lat,lon:position.lon,globe:true,estimated:true,
       fitted:true,id:'webcast-ship',name:'Starship'}:{})});
   }
   return rows.sort((a,b)=>a.met-b.met);
  }
  // Find a separate observed segment, in either playback direction.
  // A burn or entry between the two clocks invalidates a coast fit.
  function distant(data,t,id,phase,independent){
   if(typeof Cutoff==='undefined'||!Cutoff.arc||typeof Orbit==='undefined')return null;
   const bounds=(independent||phase?.inferred||FlightProfiles.adaptive(id))?phase?.arc:Cutoff.arc(t,id===15);
   if(!bounds||!Number.isFinite(bounds[1]))return null;
   const [start,end]=bounds;
   for(let span=1600;span>=90;span--)for(const sign of [-1,1]){
    const s=t+sign*span;
    if(s<start||s>=end||phase?.inferred&&s>t)continue;
    const ref=data.get(s);
    if(!ref?.fix||ref.alt<120000||ref.speed<6000||phase?.inferred&&ref.segment!==start)continue;
    let n=0,time=0,lat=0,lon=0,alt=0,speed=0;
    for(let i=0;i<=30&&span-i>=90;i++){
     const stamp=s-sign*i,r=data.get(stamp);
     if(!r?.fix||phase?.inferred&&r.segment!==start||Math.abs(r.speed-ref.speed)>400||distance(ref.fix,r.fix)>1.5+i*.1)continue;
     n++;time+=stamp;alt+=r.alt;speed+=r.speed;
     lat+=r.fix.lat;lon+=wrap(r.fix.lon-ref.fix.lon);
    }
    return {t:time/n,alt:alt/n,speed:speed/n,lat:lat/n,lon:wrap(ref.fix.lon+lon/n),start,end};
   }
   return null;
  }
  // On a forward seek, a previously resolved coast can give a provisional
  // direction even over featureless water. The clock and both new gauges
  // must agree. A projection is never saved as a fix or used as a seed.
  function afterSeek(data,q,id,fields){
   const t=q.seconds;
   if(q.jumped&&typeof Cutoff!=='undefined'&&Cutoff.arc){
    const bounds=(q.independent||q.phase?.inferred||FlightProfiles.adaptive(id))?q.phase?.arc:Cutoff.arc(t,id===15);
    if(bounds&&Number.isFinite(bounds[1])){
     for(let s=t-90;s>=Math.max(bounds[0],t-1600);s--){
      const point=shown.get(data.get(s));
      if(!point?.resolved||point.alt<120000)continue;
      projection={point,start:t,stop:Math.min(t+40,bounds[1]-1,s+1600)};
      break;
     }
    }
   }
   if(!projection||t<projection.start||t>projection.stop||fields.hs!=='Webcast'||fields.ss!=='Webcast')return null;
   const {point}=projection,age=t-point.t,alt=fields.h*1000,speed=fields.s/3.6;
   if(!(alt>=120000&&speed>=6000&&speed<=8500))return null;
   const route=Orbit.coast(point,point.velocity,age);
   const v=route?.endVelocity,end=route?.points.at(-1);
   if(!v||end.dt!==age||Math.abs(end.alt-alt)>35000||Math.abs(v.speed-speed)>120||
      route.points.some(p=>p.alt<100000))return null;
   const adjusted=Orbit.webcastMotion({...end,alt,speed},point,-age);
   if(!adjusted)return null;
   const velocity={...adjusted,reference:'Webcast · projected across seek'};
   return {t,lat:end.lat,lon:end.lon,alt,speed,velocity,fit:velocity,age,revisited:true,acrossSeek:true};
  }
  const fixes=[],gauges=[];
  function reset(){
   last=checked=fix=prev=heading=flight=trusted=null;
   largeChecked=smallChecked=false;remote=projection=undefined;
   fixes.length=gauges.length=0;
  }
  function read(a,q,loadFrame){
   // A missing timer can still give a map location, but no time-tagged
   // sample. Use a separate cache key for these frames.
   const timed=Number.isFinite(q.seconds);
   const t=timed?q.seconds:Math.floor(performance.now()/1000);
   if(last&&(last.timed!==timed||t<last.t))reset();
   // Expire only the pixel-to-pixel gate after a camera cut. The mission
   // clock and gauges may still support a valid long-arc prediction.
   if(last&&t-last.t>40)last=null;
   // A cut to the large view can occur within an integer HUD second.
   // Upgrade that second in place, never count both icons as two fixes.
   if(checked!==t){checked=t;fix=null;largeChecked=smallChecked=false}
   q.largeView=fullView(a,q,loadFrame,largeChecked);
   const center=marker(a,q);
   if(!center&&!q.largeView)return null;
   const plausible=p=>p&&(!last||last.t===t||distance(last,p)<=1.5+.10*(t-last.t));
   if(q.largeView&&q.largeView!==largeChecked){
    largeChecked=q.largeView;
    const full=largeFix(a,q.largeView,q);
    // A previous inset reading may itself have been wrong.
    if(plausible(full)||full&&!last?.large)fix=full;
   }
   if(!fix&&center&&!smallChecked){
    smallChecked=true;
    const small=locate(a,center,q);
    if(plausible(small))fix=small;
   }
   if(fix)last={...fix,t,timed};
   const box=fix?.large?q.largeView:center;
   return fix&&box?{...fix,center:box}:null;
  }
  // Neither the filtered position nor a propagated frame is an observation.
  // Use the clock, never frame count, so duplicate frames cannot build a fit.
  // Keep one fit for each flight and coast. Rendering resets on seeks,
  // while the models and the raw, deduplicated observations survive.
  const models=new WeakMap();
  // Score frozen forecasts against later direct globe readings, including
  // large disagreements. Never compare a forecast with its own refit.
  const checks=new WeakMap();
  function audit(data,t,raw){
   let state=checks.get(data);
   if(!state){
    state={last:-1,pending:new Map(),errors:[[],[],[]],summary:[]};
    checks.set(data,state);
   }
   if(t<=state.last)return state.summary;
   state.last=t;
   const {pending,errors}=state;
   for(const time of pending.keys()){
    if(time>=t-5405)break;
    pending.delete(time);
   }
   if(raw){
    for(const [i,lead] of [60,600,5400].entries()){
     let snapshot;
     for(let back=0;back<=5&&!snapshot;back++)snapshot=pending.get(t-lead-back);
     const expected=snapshot&&Orbit.arcForecast(snapshot,snapshot.t,t-snapshot.t)?.points.at(-1);
     if(!expected)continue;
     const a=Math.sin((raw.lat-expected.lat)*rad/2)**2+Math.cos(raw.lat*rad)*
       Math.cos(expected.lat*rad)*Math.sin((raw.lon-expected.lon)*rad/2)**2;
     const km=12742*Math.asin(Math.sqrt(Math.min(1,a)));
     if(!Number.isFinite(km))continue;
     const list=errors[i];list.push(km);
     if(list.length>120)list.shift();
    }
    state.summary=errors.flatMap(list=>{
     const x=list.slice().sort((a,b)=>a-b),n=x.length;
     return [n,n?+((x[(n-1)>>1]+x[n>>1])/2).toFixed(2):0];
    });
   }
   return state.summary;
  }
  function learn(data,phase,t,jumped,promoted){
   if(!models.has(data))models.set(data,{});
   const cache=models.get(data);
   // Inferred coasts may end at an unscheduled burn. On rewind,
   // discard any cached fit that has already seen later observations.
   if(cache[phase.id]?.start!==phase.arc[0]||phase.inferred&&cache[phase.id]?.t>t)delete cache[phase.id];
   const old=cache[phase.id];
   if(old&&old.revision===data.revision&&(!phase.inferred||t===old.t))return old;
   // Fit individual seconds. Throttle recomputation on long recordings
   // without merging samples, including across gaps and repeated seeks.
   const cadence=Math.min(15,1+Math.floor(data.size/1500));
   if(old&&!promoted&&!jumped&&t>old.t&&t-old.t<cadence)return old;
   const samples=[],[start,end]=phase.arc;
   for(const [time,r] of data){
    if(time<start||time>=end||phase.inferred&&(time>t||r.segment!==start)||!r.fix||r.launch||r.speed<6500||r.speed>8300||
       r.alt<120000||r.alt>450000)continue;
    samples.push({t:time,lat:r.fix.lat,lon:r.fix.lon,alt:r.alt,speed:r.speed});
   }
   samples.sort((a,b)=>a.t-b.t);
   const orbital=phase.id==='orbit';
   // One isolated reading far from a frozen screenshot must not make
   // a brief segment appear to cover multiple orbits.
   let support=0;
   for(let i=1;i<samples.length;i++)support+=Math.min(15,samples[i].t-samples[i-1].t);
   let plane=orbital&&support>=150?Orbit.webcastPlane(samples):null;
   // A single refit cannot rotate a well-established orbital plane.
   if(old?.plane&&(!plane||Math.abs(old.plane.inclination-plane.inclination)>1&&
      old.plane.count>=100&&plane.count<old.plane.count*1.25))plane=old.plane;
   // The short pre-insertion coast needs observations across the arc,
   // rather than a single dense burst followed by a far-away seek.
   const coverage=orbital?support>=150:new Set(samples.map(p=>Math.floor((p.t-start)/10))).size>=12;
   let model=coverage?Orbit.fitWebcastArc(samples,phase):null;
   // The previous solution retains its original time and gauge limits.
   if(!model&&orbital&&old?.model)model=old.model;
   // Compare two fits at equal epochs, never two adjacent globe pixels.
   // Retain a baseline across refits so tiny incremental changes accumulate.
   let baseline=old?.baseline,changeKm=null;
   if(orbital&&model?.arc){
    const time=model.last;
    if(!baseline||time<baseline.time||time-baseline.time>1800){
     const past=Orbit.fitWebcastArc(samples.filter(p=>p.t<=time-300),phase);
     baseline=past?.arc&&time-past.last<=1800?{time:past.last,curve:past.arc}:null;
    }
    if(baseline&&time-baseline.time>=60){
     const a=Orbit.arcProjector(baseline.curve,time),b=Orbit.arcProjector(model.arc,time);
     if(a&&b){
      const leads=[0,600,5400].map(dt=>Math.min(time+dt,end-1));
      changeKm=Math.max(...leads.map(s=>Orbit.separationKm(a.place(s),b.place(s))));
     }
    }else if(baseline)changeKm=old?.changeKm??null;
    if(!baseline||time-baseline.time>=300)baseline={time,curve:model.arc};
   }
   return cache[phase.id]={start,revision:data.revision,t,count:samples.length,model,plane,baseline,changeKm};
  }
  const phaseAt=(id,t)=>typeof Cutoff!=='undefined'&&Cutoff.phase&&(id===16||id===15)?
    Cutoff.phase(t,id===15):null;
  let trusted=null;
  function holdPosition(id,t,phase,q,match,reason,degrees){
   const f=q.fused.S;
   q.skipped='Globe position';
   q.globeCheck=reason+' · '+Math.round(degrees*rad*6371)+' km';
   if(!Number.isInteger(t)||!Number.isInteger(id)||id<=0||!match||match.reused||phase.burn||
      ![match.lat,match.lon,match.score].every(Number.isFinite)||Math.abs(match.lat)>90||Math.abs(match.lon)>180||
      f.hs!=='Webcast'||f.ss!=='Webcast'||!(f.h>=120&&f.h<=450&&f.s>=23400&&f.s<=29880)||
      !(q.fields?.[0]?.quality>=.78&&q.fields?.[1]?.quality>=.78))return;
   const heldFix={lat:match.lat,lon:match.lon,score:match.score,large:!!match.large,
    kind:match.kind,reader:2,reason,degrees};
   q.heldGlobe=[match.lat,match.lon];
   const old=memory.held(id).get(t)?.heldFix;
   if(memory.book(id).has(t)||old&&(old.large&&!match.large||old.large===!!match.large&&old.score>=match.score))return;
   memory.put(id,t,{heldFix,alt:f.h*1000,speed:f.s/3.6,dp:f.dp,segment:phase.arc[0]});
  }
  const reviewed=new WeakMap(),arcReviewed=new WeakMap();
  function review(id,t,phase,q){
   const held=memory.held(id),data=memory.book(id);
   if(!held.size||!data.get(t)?.fix||phase.burn||!Orbit.corroborate)return;
   const last=reviewed.get(data);
   if(last!=null&&t>=last&&t-last<5)return;
   reviewed.set(data,t);
   const [start,end]=phase.arc;
   const direct=s=>{
    const r=data.get(s);
    if(!r?.fix||r.fix.recovered||phase.inferred&&r.segment!==start)return null;
    return {lat:r.fix.lat,lon:r.fix.lon,alt:r.alt,speed:r.speed};
   };
   const prior=arcReviewed.get(data);
   const arc=prior==null||t<prior||t-prior>=120?Orbit.futureArc(direct):null;
   if(arc)arcReviewed.set(data,t);
   const stop=Math.min(end,t+1);
   for(let s=Math.max(start,t-(arc?1200:95));s<=t-20;s++){
    const row=held.get(s);
    if(!row||row.segment!==start)continue;
    const candidate={t:s,...row.heldFix,alt:row.alt,speed:row.speed};
    if(!Orbit.corroborate(candidate,direct,stop)&&!arc?.(candidate,stop))continue;
    const {heldFix,...rest}=row;
    memory.put(id,s,{...rest,fix:{...heldFix,recovered:true}});
    q.recoveredGlobe=(q.recoveredGlobe||0)+1;
   }
  }
  function track(match,q,base,optical){
   const result=classicTrack(match,q,base,optical);
   const id=q.observedFlight??q.flight??q.mission??null;
   if(typeof WebcastSolution==='undefined'||typeof Orbit==='undefined')return result;
   const data=memory.book(id),t=q.seconds;
   const next=WebcastSolution.select(result,q,data,q.phase||(q.independent?null:phaseAt(id,t)),match,base);
   if(next?.filtered){
    if(trusted&&trusted.point===result)trusted.filtered=next;
    if(next.age===0&&data.has(t))shown.set(data.get(t),{...next,resolved:true});
    const frozen=checks.get(data)?.pending.get(t);
    if(frozen)Object.assign(frozen,{lat:next.lat,lon:next.lon,alt:next.alt,velocity:next.velocity});
   }
   return next;
  }
  function classicTrack(match,q,base,optical){
   const t=q.seconds,id=q.observedFlight??q.flight??q.mission??null;
   const phase=q.phase||(q.independent?null:phaseAt(id,t));
   const orbit=phase?.id==='orbit'&&phase.arc&&!q.diversion&&!q.dual&&!q.right&&!q.caught&&
    !q.arms&&!q.clock?.paused&&typeof Orbit!=='undefined'&&Orbit.webcastPlane;
   if(!orbit||q.jumped||trusted&&(trusted.id!==id||t<trusted.point.t||trusted.point.t<phase.arc[0]))trusted=null;
   const data=memory.book(id),f=q.fused.S;
   // Score before applying the previous solution's rejection thresholds.
   const score=orbit&&!q.jumped&&Number.isInteger(t);
   const checksNow=score&&audit(data,t,match&&!match.reused?match:null);
   // Rebuild the saved orbit before testing the first post-refresh fix.
   const current=models.get(data)?.orbit;
   const prior=orbit&&current?.start===phase.arc[0]&&(!phase.inferred||current.t<=t)?current:(orbit&&data.size?learn(data,phase,t,true,false):null);
   // A single OCR spike can dominate a long forecast even if the globe
   // fix is perfect. Coast briefly, without feeding the result back.
   if(trusted&&t-trusted.point.t<=5&&!base?.orbitalSource?.includes('Ship 43')){
    const point=trusted.point,dt=t-point.t;
    const badGauge=f.hs!=='Webcast'||f.ss!=='Webcast'||!Number.isFinite(f.s)||!Number.isFinite(f.h)||
     q.fields?.some(r=>r?.quality<.78)||Math.abs(f.s/3.6-point.speed)>4+dt*1.5||
     Math.abs(f.h*1000-point.alt)>1100+dt*200;
    const expected=match&&advanceTrack(point,dt,point.alt,point.velocity.horizontal,point.velocity.bearing);
    const offset=match&&distance(expected,match),badFix=offset>.55;
    if(badGauge||badFix){
     const origin=trusted.filtered||point;
     const route=dt>0?Orbit.coast(origin,origin.velocity,dt):null;
     const end=dt?route?.points.at(-1):origin,v=dt?route?.endVelocity:origin.velocity;
     if(end&&v){
      if(last?.t===t)last=null;
      q.learning=trusted.learning;q.inclination=prior?.plane?.inclination;
      if(badGauge)q.skipped='Gauge reading';
      else holdPosition(id,t,phase,q,match,'Recent track',offset);
      return {...origin,lat:end.lat,lon:end.lon,alt:end.alt,t,age:origin.age+dt,projected:true,
       speed:v.speed,velocity:v,fit:v,skipped:q.skipped};
     }
    }
   }
   // The first globe fix after a long blackout is not a new origin.
   // Check both along-track timing (where supported) and cross-track error.
   const reacquiring=orbit&&match&&(!fixes.length||t-fixes.at(-1).t>40||q.jumped);
   const expected=reacquiring&&prior?.model?.at(t,f.h*1000,f.s/3.6);
   const cross=orbit&&match&&prior?.plane?.residual({...match,alt:f.h*1000},t);
   const offset=expected&&distance(expected,match);
   if(orbit&&match&&prior?.plane&&(cross>.9||offset>1.5)){
    holdPosition(id,t,phase,q,match,cross>.9?'Orbital plane':'Reacquisition',cross>.9?cross:offset);
    last=null;
    if(q.jumped)return null;
    match=null;
   }
   let result=estimate(match,q,base,optical,phase,id);
   if(orbit&&match&&!q.skipped&&!match.reused&&Number.isInteger(t))review(id,t,phase,q);
   if(!orbit||!result)return result;
   const learned=models.get(data)?.orbit;
   const plane=learned?.plane;
   if(plane)q.inclination=plane.inclination;
   // Never use a short pixel-derived bearing for a multi-orbit path.
   // Constrain even the fallback heading to all accepted orbital fixes.
   if(!result.modelCourse||plane&&match&&f.hs==='Webcast'&&f.ss==='Webcast'){
    const measured=match&&result.age===0&&!result.frozen&&f.hs==='Webcast'&&f.ss==='Webcast'&&
     !q.fields?.some(r=>r?.quality<.78)&&data.has(t);
    const motion=(result.velocity||measured)&&plane?.motion(result,t);
    if(!motion){
     q.awaitingPlane=true;
     return {...result,velocity:null,fit:null};
    }
    result={...result,velocity:motion,fit:motion,modelCourse:false,planeFit:true};
    if(!q.skipped&&f.hs==='Webcast'&&f.ss==='Webcast'&&!q.fields?.some(r=>r?.quality<.78)){
     if(score&&result.orbitCurve&&checks.get(data).last===t){
      if(checksNow.length)result.checks=checksNow;
      checks.get(data).pending.set(t,{t,flight:id,lat:result.lat,lon:result.lon,alt:result.alt,
       velocity:result.velocity,orbitCurve:result.orbitCurve});
     }
     trusted={id,point:result,learning:q.learning};
    }
   }
   return result;
  }
  function estimate(match,q,base,optical,phase,id){
   const t=q.seconds;
   const promoted=match?.large&&memory.book(id).get(t)?.fix?.large===false;
   const local=localTrack(match,q,base,optical,phase);
   if(!phase?.arc||phase.id==='entry'||q.diversion||q.dual||q.right||q.caught||q.arms||
      q.clock?.paused||typeof Orbit==='undefined'||!Orbit.fitWebcastArc)return local;
   const data=memory.book(id),f=q.fused.S;
   const learned=learn(data,phase,t,q.jumped,promoted);
   const model=learned.model;
   q.learning={count:learned.count,used:model?.count||0,span:model?.span||0,period:model?.period??null};
   if(!model||f.hs!=='Webcast'||f.ss!=='Webcast'||q.fields?.some(r=>r?.quality<.78))return local;
   const fitted=model.at(t,f.h*1000,f.s/3.6);
   if(!fitted)return local;
   const direct=local?.age===0;
   const actual=direct?(data.get(t)?.fix||match||local):null;
   // A confident new observation can invalidate the fit. Never snap an
   // inconsistent fix to the old orbit or overwrite a genuine GPS fix.
   if(actual&&distance(fitted,actual)>1.5)return local;
   if(!direct&&base?.orbitalSource?.includes('Ship 43'))return local;
   let age=0;
   if(!direct){
    age=Infinity;
    for(const [time,row] of data)if(row.fix&&time>=phase.arc[0]&&time<phase.arc[1]&&
       (!phase.inferred||time<=t&&row.segment===phase.arc[0]))
     age=Math.min(age,Math.abs(time-t));
    if(!age||age>model.horizon)return local;
   }
   const result={...local,...fitted,t,age,modelCourse:false,phaseFit:true,
     orbitCurve:!(learned.changeKm>80)&&model.arc&&model.arc[0]+model.arc[1]/2<=t&&model.arc[2]>=t-600?model.arc:null,
     changeKm:learned.changeKm,arcStatus:learned.changeKm>80?4:model.arcStatus||0,
     projected:!direct,large:!!actual?.large,revisited:!!(local?.revisited||q.jumped)};
   if(direct){
    // Ease into the fit as the baseline grows. A single map pixel can
    // otherwise cause a large jump at the instant a fit qualifies.
    const weight=Math.min(1,(model.span-(phase.id==='coast'?150:300))/90);
    if(phase.id!=='orbit'&&local.velocity&&!local.modelCourse&&distance(local,fitted)<.6){
     result.lat=local.lat+weight*(fitted.lat-local.lat);
     result.lon=wrap(local.lon+weight*wrap(fitted.lon-local.lon));
    }
    if(data.has(t))shown.set(data.get(t),{...result,resolved:true});
   }
   return result;
  }
  function localTrack(match,q,base,optical,phase,warming=false){
   const t=q.seconds,fields=q.fused.S;
   if(q.clock?.paused||q.caught||q.right||q.dual||q.arms||t<=0||!Number.isFinite(t)){
    reset();return match&&!Number.isFinite(t)?{...match,alt:null,speed:null}:null;
   }
   const id=q.observedFlight??q.flight??q.mission??null;
   const begin=phase?.arc?.[0]??phase?.start??-Infinity;
   const end=phase?.burn||phase?.inferred?t+1:phase?.end??Infinity;
   if(prev&&(t<prev.t||t-prev.t>10||id!==flight||prev.t<begin))reset();
   flight=id;
   const data=memory.book(id);
   // After a seek, rebuild the trailing fit in mission order. Earlier
   // points may inform a course, but never advance the current clock.
   if(!warming&&!prev&&data.size){
    for(let s=Math.max(t-90,begin);s<t;s++){
     const r=data.get(s);
     if(!r?.fix||phase?.inferred&&r.segment!==begin)continue;
     localTrack(r.fix,{seconds:s,flight:id,fused:{S:{h:r.alt/1000,s:r.speed*3.6,
      hs:'Webcast',ss:'Webcast',dp:r.dp}}},null,null,phase,true);
    }
    if(prev&&t-prev.t>10){reset();flight=id}
   }
   const saved=data.get(t);
   if(match&&!warming&&!match.reused)match={...match,reader:2};
   const same=saved?.fix&&fields.hs==='Webcast'&&fields.ss==='Webcast'&&
    Math.abs(fields.h*1000-saved.alt)<=1050&&Math.abs(fields.s/3.6-saved.speed)<100;
   // Match scores on the two differently lit globes are not comparable.
   const better=(a,b)=>!b||(!!b.recovered!==!!a.recovered?!!b.recovered:(!!a.large!==!!b.large?!!a.large:
    (a.reader===2)!==(b.reader===2)?a.reader===2:a.score>b.score));
   if(!warming&&same&&(!match||better(saved.fix,match)))match={...saved.fix,reused:true};
   if(prev?.t===t&&(!match||!prev.age)&&!(match?.large&&!prev.large))return prev;
   if(prev?.t===t&&match?.large&&!prev.large){
    if(fixes.at(-1)?.t===t)fixes.pop();
    if(gauges.at(-1)?.t===t)gauges.pop();
   }
   const anchor=fixes.at(-1),age=match?0:t-anchor?.t;
   if(match)projection=undefined;
   if(!match&&(!prev||!heading||age>40)){
    if(age>40){
     // Stop the local forecast, not the orbital fit or its observations.
     prev=heading=null;fixes.length=gauges.length=0;remote=undefined;
    }
    return !warming&&!q.diversion&&(q.jumped||projection)?afterSeek(data,q,id,fields):null;
   }
   const dt=prev?t-prev.t:0;
   let alt=Number.isFinite(fields.h)?fields.h*1000:null;
   let speed=Number.isFinite(fields.s)?fields.s/3.6:null;
   const prior=gauges.at(-1),gap=t-prior?.t;
   const good=fields.hs==='Webcast'&&fields.ss==='Webcast'&&Number.isFinite(alt)&&Number.isFinite(speed)&&
    alt>=0&&speed>=0&&speed<=11000&&
    (!prior||gap>5||Math.abs(speed-prior.speed)<=140*gap+25&&
     Math.abs(alt-prior.alt)<=Math.max(speed,prior.speed)*gap+(fields.dp?150:1050));
   if(good){
    if(match&&!warming&&!match.reused&&better(match,saved?.fix)&&!q.fields?.some(r=>r?.quality<.78)){
     const fix={lat:match.lat,lon:match.lon,score:match.score,large:!!match.large,reader:2,
      kind:match.kind,samples:match.samples};
     const row=saved?.launch?{...saved,fix}:{alt,speed,dp:fields.dp,fix};
     if(phase?.inferred)row.segment=phase.arc[0];
     memory.put(id,t,row);
    }
    if(gap>5||prior&&fields.dp!==prior.dp)gauges.length=0;
    if(gap===0)gauges.pop();
    gauges.push({t,alt,speed,dp:fields.dp});
    while(t-gauges[0].t>(fields.dp?12:75))gauges.shift();
   }else if(gap<=5&&prev?.velocity&&!base){
    alt=Math.max(0,prev.alt+dt*prev.velocity.vz);
    speed=prev.speed;
   }else if(!match)return null;
   // Near orbit the altitude gauge rounds to a whole km. Use a longer
   // altitude slope there to avoid interpreting digit changes as burns.
   let vz=good?optical?.vz:null;
   if(good&&!fields.dp&&gauges.length>=6&&t-gauges[0].t>=12)vz=coarseSlope(gauges);
   if(!Number.isFinite(vz)&&gap<=5&&prev?.velocity&&!prev.modelCourse)vz=prev.velocity.vz;
   let horizontal=Number.isFinite(vz)&&speed>0&&Math.abs(vz)<=speed?
    Math.sqrt(speed*speed-vz*vz):null;
   const rate=good?(horizontal??speed)/(6371000+alt):prev?.rate??0;
   const arc=(prev?.arc??0)+dt*((prev?.rate??rate)+rate)/2;
   if(match){
    const moved=!anchor||distance(match,anchor)>.01;
    fixes.push({t,lat:match.lat,lon:match.lon,arc,lastMove:moved?arc:anchor.lastMove});
    while(t-fixes[0].t>90)fixes.shift();
   }
   const frozen=match&&arc-fixes.at(-1).lastMove>.015;
   let observed=match&&!frozen&&good&&horizontal!=null?course(fixes,alt):null;
   let revisited=!!match?.reused;
   if(match&&!warming&&!frozen&&good&&data.size>=6){
    // On a rewind, combine nearby seconds already seen on both sides.
    // No interpolation across an unseen segment or a change of vehicle.
    const rows=fixes.slice(),at=rows.at(-1),nearby=gauges.slice();
    let p={t,arc,rate,alt,speed};
    for(let s=t+1;s<end&&s<=t+45&&s-p.t<=5;s++){
     const r=data.get(s);
     if(!r?.fix)continue;
     const dt=s-p.t,rate1=r.speed/(6371000+r.alt);
     if(Math.abs(r.speed-p.speed)>140*dt+25||Math.abs(r.alt-p.alt)>Math.max(p.speed,r.speed)*dt+1050||
       distance(rows.at(-1),r.fix)>1.5+.10*dt)break;
     p={...r,t:s,rate:rate1,arc:p.arc+(p.rate+rate1)*dt/2};
     rows.push({...r.fix,t:s,arc:p.arc});nearby.push(p);
    }
    if(rows.length>fixes.length){
     const centered=course(rows,alt,at);
     if(centered){
      observed=centered;revisited=true;
      if(!fields.dp&&!Number.isFinite(vz)){
       vz=coarseSlope(nearby);
       if(Math.abs(vz)<=speed)horizontal=Math.sqrt(speed*speed-vz*vz);
      }
     }
    }
   }
   if(observed){
    const k=heading?1-Math.exp(-(t-heading.t)/6):1;
    const bearing=heading?(heading.bearing+k*wrap(observed.bearing-heading.bearing)+360)%360:observed.bearing;
    heading={t,bearing};
   }else if(heading&&(frozen||t-heading.t>40))heading=null;
   let velocity=null,modelCourse=false;
   if(heading&&horizontal!=null&&alt>0&&(good||gap<=5)){
    velocity={speed,vz,horizontal,bearing:heading.bearing,path:Math.atan2(vz,horizontal)/rad,
     reference:'Webcast globe + gauges'};
   }else if(base){
    velocity=Number.isFinite(fields.fit?.bearing)?fields.fit:base.velocity;
    modelCourse=!!velocity;
   }
   if(!warming&&match&&good&&alt>=120000&&speed>=6000){
    if(remote===undefined)remote=distant(data,t,id,phase,q.independent);
    if(remote&&t>=remote.start&&t<remote.end){
     // A jump needs a new local velocity, not the old compass bearing.
     // Use the longer arc for heading while the short fit settles.
     const here={lat:observed?.lat??match.lat,lon:observed?.lon??match.lon,alt,speed};
     const motion=Orbit.webcastMotion(here,remote,remote.t-t);
     if(motion){
      modelCourse=false;revisited=true;
      const useSlope=observed&&gauges.length>=6&&t-gauges[0].t>=20&&Number.isFinite(vz)&&Math.abs(vz)<speed;
      const vertical=useSlope?vz:motion.vz;
      const across=Math.sqrt(speed*speed-vertical*vertical);
      heading={t,bearing:motion.bearing};
      velocity={speed,vz:vertical,horizontal:across,bearing:motion.bearing,
       path:Math.atan2(vertical,across)/rad,reference:'Webcast · session coast fit'};
     }
    }
   }
   if(!match&&(!velocity||modelCourse))return null;
   // Integrate the measured speed between fixes and feed the coastline
   // residual back gradually. Never infer speed from a single pixel step.
   const target=observed||match;
   let lat=target?.lat,lon=target?.lon;
   if(prev&&dt>0&&Number.isFinite(prev.alt)&&Number.isFinite(alt)){
    const moving=velocity&&Number.isFinite(velocity.bearing);
    const next=moving?advanceTrack(prev,dt,alt,velocity.horizontal,velocity.bearing):prev;
    let k=match?1-Math.exp(-dt/(observed?6:moving?22:4)):0;
    if(moving&&match){
     const residual=distance(next,target)*rad*(6371000+alt);
     k=Math.min(k,dt*.25*velocity.horizontal/Math.max(1,residual));
    }
    lat=next.lat+(match?k*(lat-next.lat):0);
    lon=wrap(next.lon+(match?k*wrap(lon-next.lon):0));
   }
   // For an unconfigured destination, constrain only the incremental
   // displacement. Rounded gauges give a conservative upper bound on
   // ground speed. The longitude difference crosses the date line safely.
   if(phase?.id==='entry'&&(q.adaptive||FlightProfiles.adaptive(id))&&good&&prev&&dt>0&&dt<=10&&
      Number.isFinite(prev.speed)&&Number.isFinite(prev.alt)){
    const travel=dt*(prev.speed+speed)/2;
    const rise=Math.max(0,Math.abs(alt-prev.alt)-(fields.dp?100:1000));
    const limit=Math.sqrt(Math.max(0,travel*travel-rise*rise))+2*dt;
    const displacement=distance(prev,{lat,lon})*rad*(6371000+(prev.alt+alt)*.5);
    if(displacement>limit){
     const weight=limit/displacement;
     lat=prev.lat+(lat-prev.lat)*weight;
     lon=wrap(prev.lon+wrap(lon-prev.lon)*weight);
    }
   }
   // Keep the rendered estimate distinct from the immutable direct fix.
   // No fitter or later flight reads display coordinates as measurements.
   if(!warming&&match&&good&&data.get(t)?.fix&&q.adaptive&&phase?.id==='entry'&&
      alt<=65000&&[lat,lon].every(Number.isFinite)){
    const row=data.get(t);
    if(!row.descent||!row.display)memory.put(id,t,{...row,descent:true,display:{lat,lon}});
   }
   if(!warming&&match&&good&&data.get(t)?.fix&&!modelCourse){
    const resolved=!!(velocity&&observed&&fixes.length>=12&&t-fixes[0].t>=30);
    shown.set(data.get(t),{lat,lon,velocity,speed,alt,t,resolved});
   }
   return prev={t,lat,lon,alt,speed,velocity,fit:velocity,modelCourse,age,frozen:!!frozen,score:match?.score,arc,rate,revisited,large:!!match?.large};
  }
  return {read,fullView,track,reset,memory,earlier};
 }
 return {marker,locate,tracker,setCoast};
})();
