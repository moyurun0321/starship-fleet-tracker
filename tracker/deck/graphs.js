// MET is the common axis. Keep discontinuities in the source and never
// integrate distance or differentiate through an unobserved interval.
const FlightGraphs=(()=>{
 const keys=[['height','Altitude','km','#63a8ff'],['speed','Speed','km/h','#ffa15c'],
  ['vertical','Vertical speed','m/s','#54dfa7'],['accel','Speed change','m/s²','#fc747f'],
  ['distance','Ground distance','km','#75bdff']];
 const plots=[[0],[1],[2,3],[4]];
 function series(rows,kind){
  const out=[];
  let distance=0;
  const relative=kind==='cast'||kind==='samples';
  const origin=rows.find(p=>finite(p.gps))?.gps;
  for(const p of rows){
   const t=finite(p.met)?p.met:relative?p.gps:p.gps-origin;
   if(!finite(t))continue;
   const prev=out.at(-1),dt=t-prev?.t;
   if(prev&&dt<=0)continue;
   const gap=!prev||!!p.gap||dt>(relative?10:125);
   const position=[p.lat,p.lon].every(finite);
   const leg=!gap&&position&&prev.position;
   const km=leg?Orbit.groundAngle(prev.p,p)*Math.PI/180*6371:null;
   const usable=leg&&km<=dt*12;
   const raw=[p.speed,p.velocity?.speed,p.spd,finite(p.s)?p.s/3.6:null].find(finite);
   const v=raw??(usable?direction(prev.p,p)?.speed:null);
   const speed=finite(v)?v*3.6:null;
   const vertical=p.vz??p.velocity?.vz??(!gap&&finite(p.alt)&&finite(prev.p.alt)?(p.alt-prev.p.alt)/dt:null);
   const accel=!gap&&finite(speed)&&finite(prev.speed)?(speed-prev.speed)/3.6/dt:null;
   if(usable)distance+=km;
   out.push({t,p,gap,position,speed,vertical,accel,height:finite(p.alt)?p.alt/1000:null,
    distance:usable?distance:!prev&&position?0:null});
  }
  return out;
 }
 function setup(){
  const dialog=$('flightGraphs'),grid=$('plotGrid'),clock=$('graphClock'),reset=$('resetGraphs');
  let points=[],marks=[],epoch=null,range=null,drag=null,probe=null,head=null,stamp='',frame=0;
  const cards=plots.map(ids=>{
   const card=document.createElement('section');
   card.innerHTML='<header>'+ids.map(i=>{
    const [,name,unit,color]=keys[i];
    return '<span style="--trace:'+color+'">'+name+' <small>'+unit+'</small> <b></b></span>';
   }).join('')+'</header><canvas></canvas>';
   grid.append(card);
   const el=card.querySelector('canvas');
   el.setAttribute('aria-label',ids.map(i=>keys[i][1]).join(' and ')+' over time');
   const time=e=>{
    const u=(e.clientX-el.getBoundingClientRect().left-54)/(el.clientWidth-104);
    const [a,b]=limits();return a+V(u,0,1)*(b-a);
   };
   el.onpointerdown=e=>{if(e.button||!points.length)return;el.setPointerCapture(e.pointerId);drag=probe=time(e);queue()};
   el.onpointermove=e=>{if(points.length){probe=time(e);queue()}};
   el.onpointerup=e=>{
    if(drag==null)return;
    const [a,b]=limits(),t=time(e);
    if(Math.abs(t-drag)>Math.max(1,.012*(b-a))){
     range=[Math.min(t,drag),Math.max(t,drag)];probe=null;
    }else probe=t;
    drag=null;queue();
   };
   el.onpointercancel=()=>{drag=probe=null;queue()};
   el.onpointerleave=e=>{if(drag==null&&e.pointerType==='mouse'){probe=null;queue()}};
   el.ondblclick=()=>reset.click();
   return {el,ids,labels:card.querySelectorAll('b')};
  });
  const limits=()=>range||[points[0]?.t??0,points.at(-1)?.t??1];
  function label(t){
   if(clock.value==='utc'&&epoch!==null)return new Date((epoch+t)*1000).toISOString().slice(11,19);
   return met(Math.round(t));
  }
  function queue(){
   if(!frame&&dialog.open)frame=requestAnimationFrame(()=>{frame=0;paint()});
  }
  function paint(){
   if(!dialog.open)return;
   const [a,b]=limits(),span=Math.max(1,b-a),windowRows=points.filter(p=>p.t>=a&&p.t<=b);
   const target=probe??head??b;
   const sample=windowRows.reduce((best,p)=>!best||Math.abs(target-p.t)<Math.abs(target-best.t)?p:best,null);
   reset.disabled=!range;
   $('graphClockValue').textContent=sample?label(sample.t):'No samples';
   for(const {el,ids,labels} of cards){
    const w=el.clientWidth,h=el.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
    if(!w||!h)continue;
    el.width=w*dpr;el.height=h*dpr;
    const c=el.getContext('2d'),L=54,R=w-50,B=h-28,T=24;
    c.scale(dpr,dpr);c.font='11px Consolas, monospace';c.textBaseline='middle';
    const x=t=>L+(t-a)/span*(R-L);
    function line(x1,y1,x2,y2,color){
     c.strokeStyle=color;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();
    }
    const steps=Math.max(1,Math.floor((R-L)/105));
    c.textAlign='center';c.fillStyle='#a0b0c2';
    for(let i=0;i<=steps;i++){
     const t=a+i*span/steps;
     line(x(t),T,x(t),B,'#1a2632');c.fillText(label(t),x(t),B+16);
    }
    for(let i=0;i<=4;i++)line(L,T+i*(B-T)/4,R,T+i*(B-T)/4,'#1a2632');
    let right=-1;
    for(const m of marks){
     if(m.seconds<a||m.seconds>b||x(m.seconds)<right||span>1800&&m.seconds<0)continue;
     const text=m.label.split(' · ')[0].replace(/super heavy /i,'').replace(/starship /i,'').slice(0,24),size=c.measureText(text).width;
     const left=Math.min(R-size,x(m.seconds)+4);
     if(left<right||left<L)continue;
     c.setLineDash([3,4]);line(x(m.seconds),T,x(m.seconds),B,'#506070');c.setLineDash([]);
     c.textAlign='left';c.fillStyle='#93a8be';c.fillText(text,left,11);
     right=left+size+14;
    }
    let any=false;
    ids.forEach((id,j)=>{
     const [k,,,color]=keys[id],v=sample?.[k];
     labels[j].textContent=finite(v)?fmt(v,k==='accel'?2:1):'N/A';
     const vals=windowRows.map(p=>p[k]).filter(finite);
     if(!vals.length)return;
     any=true;
     let lo=Math.min(...vals),hi=Math.max(...vals);
     if(!range){lo=Math.min(lo,0);hi=Math.max(hi,0)}
     const extra=(hi-lo)*.05||1;
     hi+=extra;if(lo!==0||range)lo-=extra;
     const y=n=>B-(n-lo)/(hi-lo)*(B-T);
     c.textAlign=j?'left':'right';c.fillStyle=ids.length>1?color:'#9bafc4';
     for(let i=0;i<=4;i++){
      const n=lo+i*(hi-lo)/4;
      c.fillText(Math.abs(n)>=10000?fmt(n/1000,1)+'k':fmt(n,hi-lo<2?2:hi-lo<20?1:0),j?R+6:L-6,y(n));
     }
     c.beginPath();c.strokeStyle=color;c.lineWidth=1.65;c.lineJoin='round';
     let pen=false;
     for(const p of windowRows){
      if(!finite(p[k])){pen=false;continue}
      if(!pen||p.gap){c.moveTo(x(p.t),y(p[k]));c.lineTo(x(p.t)+.5,y(p[k]))}
      else c.lineTo(x(p.t),y(p[k]));
      pen=true;
     }
     c.stroke();c.lineWidth=1;
     if(finite(v)){c.fillStyle=color;c.beginPath();c.arc(x(sample.t),y(v),3.6,0,Math.PI*2);c.fill()}
    });
    if(!any){c.textAlign='center';c.fillStyle='#9eafc0';c.fillText('No readings in this interval',w/2,h/2)}
    if(sample)line(x(sample.t),T,x(sample.t),B,'#e1eef55c');
    if(drag!=null&&probe!=null){c.fillStyle='#75c7ff25';c.fillRect(x(drag),T,x(probe)-x(drag),B-T)}
   }
  }
  function update(){
   if(!dialog.open)return;
   const [rows=[],kind,cursor]=lastChart;
   head=finite(kind)?kind:null;
   const flight=MissionTimeline.current();
   const revision=[flight,kind==='cast',rows.length,rows[0]?.gps,rows.at(-1)?.gps,rows.at(-1)?.alt].join('/');
   if(revision!==stamp){
    stamp=revision;points=series(rows,kind);
    const first=points[0];
    epoch=first&&finite(first.p.gps)&&first.p.gps>1e8&&!cursor?.undated?first.p.gps+gpsSec-first.t:null;
    clock.options[1].disabled=epoch===null;
    if(epoch===null)clock.value='met';
    marks=flight?hudMilestones(MissionTimeline.labels(flight)).map(([seconds,label])=>({seconds,label})):[];
    $('graphTitle').textContent=(flight?'Flight '+flight:'Flight')+' telemetry';
   }
   queue();
  }
  $('openGraphs').onclick=()=>{
   stamp='';range=drag=probe=null;
   dialog.showModal();update();
  };
  clock.onchange=queue;
  reset.onclick=()=>{range=probe=drag=null;queue()};
  dialog.addEventListener('cancel',e=>{if(range){e.preventDefault();reset.click()}});
  new ResizeObserver(queue).observe(grid);
  setInterval(update,500);
 }
 return {series,setup};
})();
