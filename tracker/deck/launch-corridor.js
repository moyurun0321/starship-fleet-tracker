// Public USCG hazard areas are broad footprints, never fixes. Intersect the
// launch-side polygon with several circles around the confirmed pad and take
// the median local mid-bearing. Do not use downrange or recovery polygons.
const LaunchCorridor=(()=>{
 const D=Math.PI/180;
 const month='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
 const florida=id=>id==='lc-39a';
 // FAA LC-39A Final EIS Vol I, Trajectories, Figure ES-4.
 const limits=id=>florida(id)?[40,115]:null;
 function windows(s){
  const stamp=(day,time,m,y)=>{
   const hour=+time.slice(0,2),minute=+time.slice(2),i=month.indexOf(m);
   if(i<0||hour>23||minute>59||+day<1)return NaN;
   const t=Date.UTC(2000+(+y%100),i,+day,hour,minute);
   return new Date(t).getUTCDate()===+day?t:NaN;
  };
  const pairs=/\b(\d\d)\/(\d{4})Z?\s+([A-Z]{3})\s+((?:20)?\d\d)\s*(?:TO|THRU|-)\s*(\d\d)\/(\d{4})Z?\s+([A-Z]{3})\s+((?:20)?\d\d)\b/g;
  return [...s.matchAll(pairs)].map(m=>[stamp(...m.slice(1,5)),stamp(...m.slice(5,9))])
   .filter(([a,b])=>b>a&&b-a<=86400000);
 }
 function vector(pad,lat,lon){
  const a=pad.lat*D,b=lat*D,l=(lon-pad.lon)*D;
  const x=Math.cos(b)*Math.sin(l),y=Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(l);
  const z=Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(l);
  const r=Math.hypot(x,y),k=6371*Math.atan2(r,z)/(r||1);
  return [x*k,y*k];
 }
 function axis(points,pad){
  if(points.length<3||points.length>120||!points.some(p=>Math.hypot(...p)<16))return null;
  const spans=[];
  for(const r of [15,20,25,30,40,50,60,75,90,110,130]){
   const angles=[];
   for(let i=0;i<points.length;i++){
    const [x,y]=points[i],[u,v]=points[(i+1)%points.length],a=u-x,b=v-y;
    const aa=a*a+b*b,ab=x*a+y*b,disc=ab*ab-aa*(x*x+y*y-r*r);
    if(aa<1e-9||disc<0)continue;
    for(const k of [1,-1]){
     const t=(-ab+k*Math.sqrt(disc))/aa;
     if(t>=0&&t<1)angles.push(Math.atan2(x+t*a,y+t*b)/D);
    }
   }
   if(angles.length!==2)continue;
   const mid=(angles[0]+angles[1])/2,half=Math.abs(angles[0]-angles[1])/2;
   if(half>.5&&half<42&&mid>0&&mid<180)spans.push({mid,half,r});
  }
  if(spans.length<3||spans.at(-1).r<25)return null;
  const med=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)];
  const bearing=med(spans.map(p=>p.mid)),spread=Math.max(...spans.map(p=>Math.abs(p.mid-bearing)));
  const [low,high]=limits(pad.id)||[60,140];
  if(spread>18||bearing<low||bearing>high)return null;
  return {bearing:Math.round(bearing),spread:Math.ceil(Math.max(10,spread,med(spans.map(p=>p.half))))};
 }
 function parse(text,n,pad,time){
  if(!Number.isInteger(n)||!Number.isFinite(time)||!pad||!['lc-39a','starbase-1','starbase-2'].includes(pad.id))return null;
  const s=text.slice(0,60000).toUpperCase().replace(/[–−]/g,'-').replace(/\s+/g,' ');
  if(/^.{0,100}CANCELL?ATION|CANCEL\s+(?:CG\S*\s+)?BNM/.test(s)||!/\bSPACE LAUNCH OPERATIONS\b/.test(s)||/\b(?:CANCELLED|CANCELED|CANCELS|CANCEL THIS|SCRUBBED)\b/.test(s))return null;
  const ids=[...s.matchAll(/\b(?:STARSHIP[\s-]+(?:(?:FLIGHT(?: TEST)?|FT|IFT)[\s#-]*)?|IFT[\s-]+)(\d{1,3})\b/g)];
  if(!ids.length||ids.some(m=>+m[1]!==n))return null;
  const window=windows(s).find(([a,b])=>time>=a&&time<=b);
  if(!window)return null;
  const a=s.slice(ids[0].index).split(/\bB\.\s+(?:FROM|HAZARD|HIGH RISK|\d\d-)|\b2\.\s+(?:PRIMARY|HAZARD)|TO BEGINNING/)[0];
  const coords=/(\d\d)-(\d\d)-(\d\d(?:\.\d+)?)\s*N[\s,\/]+(\d{2,3})-(\d\d)-(\d\d(?:\.\d+)?)\s*W\b/g;
  const points=[];
  for(const m of a.matchAll(coords)){
   const [,x,y,z,u,v,w]=m.map(Number);
   if(y>=60||z>=60||v>=60||w>=60||x>90||u>180)return null;
   points.push(vector(pad,x+y/60+z/3600,-u-v/60-w/3600));
  }
  const estimate=axis(points,pad);
  if(!estimate)return null;
  return {...estimate,flight:n,pad:pad.id,start:window[0],end:window[1],
   bulletin:/\bBNM\s+(\d{3,5}-\d\d)\b/.exec(s)?.[1]||null};
 }
 function valid(c,n,pad,t){
  return !!c&&c.flight===n&&c.pad===pad?.id&&Number.isFinite(t)&&t>=c.start&&t<=c.end&&
    Number.isFinite(c.bearing)&&c.bearing>=0&&c.bearing<360&&Number.isFinite(c.spread)&&c.spread>0&&c.spread<=90;
 }
 return {parse,limits,valid,windows};
})();
