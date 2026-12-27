// The dashboard owns its cursor, sources and exports. The flight console
// keeps running underneath, including contribution and webcast recognition.
const Dashboard=(()=>{
 const D=FlightData,{groups,metrics}=D,colors=['#68e4dc','#ffad67','#bc9cff','#7db6ff'];
 const presets={Flight:['height','speed','vertical','accel'],Geometry:['down','slant','heading','path'],
  Atmosphere:['q','mach','heat','load'],Orbit:['apogee','perigee','inclination','energy'],
  Vector:['x','y','z','inertial'],Vehicle:['axis','pitch','shipRing','boosterRing'],Observer:['el','az','range','sun'],
  Profiles:[['speed','height'],['down','height'],['speed','q'],['height','heat']]};
 const knownEpoch={13:Date.parse('2026-07-24T22:51:00Z')/1000,14:Date.parse('2026-09-28T12:48:59Z')/1000};
 const store=new Map(),names=new Map([['current','Current source'],['g15','Flight 15 · GPS'],['g14','Flight 14 · GPS'],['g13','Flight 13 · GPS']]);
 const f=Number.isFinite,el=k=>$('ds'+k),val=k=>el(k).value;
 const num=(v,n=2)=>!f(v)?'—':Math.abs(v)>0&&Math.abs(v)<.01?v.toExponential(2):v.toLocaleString('en-US',{maximumFractionDigits:n});
 const html=(k,h)=>{if(el(k).innerHTML!==h)el(k).innerHTML=h};
 const message=s=>el('Message').textContent=s;
 const tile=(a,b,c='')=>'<div class="dsStat"><small>'+esc(a)+'</small><b>'+esc(String(b))+'</b><span>'+esc(c)+'</span></div>';
 const option=(v,n)=>new Option(n,v);
 const measureLabel=k=>metrics[k][0]+(metrics[k][1]?' ('+metrics[k][1]+')':'');
 const dialog=$('desk');
 let active=[],extra=[],group='Flight',layout={},range=null,cursor=0,pinned=null,playing=false,lastTick=0,edit=false;
 let pane='data',place=null,version=0,liveStamp='',follow=true,plots=[],land=null,drag=null,stats=[],nextDraw=0,clean=false;
 const bounds=()=>range||[Math.min(...active.map(a=>a.rows[0].t-a.zero)),Math.max(...active.map(a=>a.rows.at(-1).t-a.zero))];
 const rowAt=(set,t=cursor)=>{
  const p=D.closest(set.rows,t+set.zero);
  if(!p||range&&(p.t-set.zero<range[0]||p.t-set.zero>range[1]))return null;
  return p;
 };
 const running=()=>val('Source')==='current'&&(Cast.linked()||mode==='live');
 const point=(s,p,k)=>{
  if(!p||!f(p[k]))return null;
  if(!el('Diff').checked||!active[1])return p[k];
  const ref=rowAt(active[0],p.t-s.zero);
  if(!ref||Math.abs(ref.t-active[0].zero-(p.t-s.zero))>Number(val('Tolerance')))return null;
  return D.delta(k,p[k],ref[k]);
 };
 function time(t,set=active[0]){
  if(!f(t))return '—';
  if(set&&val('Axis')!=='MET'&&f(set.epoch)){
   const date=new Date((set.epoch+t+set.zero)*1000);
   if(val('Axis')==='UTC')return date.toISOString().slice(11,19)+'Z';
   const zone=val('Axis')==='Pad time'?(set.pad?.id==='lc-39a'?'America/New_York':set.pad?'America/Chicago':'UTC'):undefined;
   return date.toLocaleTimeString('en-GB',{hourCycle:'h23',timeZone:zone});
  }
  return met(Math.round(t)).replace(/^T/,val('Anchor')==='lift'?'T':'Δ');
 }
 function sourceMenu(ids){
  const [a,b,...rest]=ids;extra=rest;
  for(const k of ['Source','Compare']){
   el(k).replaceChildren(...(k==='Compare'?[option('','None')]:[]),...[...names].map(([v,n])=>option(v,n)));
   el(k).value=(k==='Source'?a:b)||'';
  }
  el('Extras').replaceChildren();
  for(const [id,n] of names){
   if(id===a||id===b)continue;
   const label=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.checked=extra.includes(id);
   box.onchange=()=>{
    if(box.checked&&idsNow().length>=4){box.checked=false;message('Choose up to four sources.');return}
    extra=box.checked?[...extra,id]:extra.filter(k=>k!==id);runLoad();
   };
   label.append(box,n);el('Extras').append(label);
  }
  for(const o of el('Compare').options)o.disabled=o.value===a;
 }
 const idsNow=()=>[...new Set([val('Source'),val('Compare'),...extra].filter(Boolean))];
 async function get(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(14000)});
  if(!r.ok)throw Error('Recording unavailable.');
  return r.json();
 }
 async function archive(n){
  const url='/archive/data?flight='+n,meta=await get(url);
  if(!meta.readings||meta.flight!==n)throw Error('No archive yet.');
  const {first,last,epoch}=meta;
  const read=async (from,to,step)=>{
   if(to<from)return [];
   const data=await get(url+'&replay=1&detail=1&from='+from+'&to='+to+'&step='+step);
   if(data.flight!==n||!Array.isArray(data.points))throw Error('Unexpected recording.');
   return data.points;
  };
  const a=Math.min(first+1199,last),b=Math.max(a+1,last-1199);
  const rows=(await Promise.all([read(first,a,1),read(a+1,b-1,Math.max(1,Math.ceil((b-a)/1450))),read(b,last,1)])).flat();
  return {rows,epoch,n,webcast:true};
 }
 function snapshot(){
  const n=MissionTimeline.current(),[history=[],kind]=lastChart;
  const webcast=Cast.linked()||mode==='webcastReplay'||vehicle==='community-ship'||kind==='cast'||kind==='samples';
  const clock=MissionTimeline.launch(n);
  let rows=history;
  if(Cast.linked()&&!Cast.syncedRecord?.())rows=Cast.observations?.()||[];
  else if(mode==='live'&&!webcast)rows=historyFeed[vehicle]||[];
  else if(kind==='samples')rows=history.map(p=>({...p,met:p.gps}));
  else if(mode==='replay'&&!Cast.linked())rows=recording;
  if(!webcast&&rows.length){
   const zero=rows.find(r=>f(r.met)&&f(r.gps));
   const epoch=zero?zero.gps-zero.met:rows[0].gps;
   rows=rows.map(r=>({...r,met:r.met??r.gps-epoch}));
  }
  return {rows,n,webcast,epoch:f(clock)?clock/1000:null};
 }
 async function load(id){
  if(id==='current')return snapshot();
  if(store.has(id))return store.get(id);
  const n=Number(id.slice(1));let s;
  if(id[0]==='w')s=await archive(n);
  else if(id==='g15'){
   const file=await get('/flight15-replay.json');
   s={n,rows:file.rows.map(([met,alt,lat,lon])=>({met,alt,lat,lon})),epoch:file.liftoffUnix};
  }else if(['g13','g14'].includes(id)){
   const r=await fetch('/gps-archive?flight='+n,{signal:AbortSignal.timeout(14000)});
   if(!r.ok)throw Error('GPS download unavailable.');
   s={n,epoch:knownEpoch[n],rows:D.csv(await r.text())};
  }else throw Error('Unknown recording.');
  store.set(id,s);return s;
 }
 function dataset(id,src){
  const n=src.n,plan=n?MissionPlan.get(n):null,pad=plan?.launch;
  const rows=D.build(src.rows,{...src,pad,course:plan?.heading,observer:place});
  const label=id==='current'?(n?'Flight '+n+' · ':'')+(src.webcast?'Webcast':'Current GPS'):names.get(id);
  const set={id,rows,n,label,pad,epoch:src.epoch,webcast:src.webcast,marks:n?MissionTimeline.get(n).rows:[]};
  set.zero=D.offset(set,val('Anchor'));
  return set;
 }
 async function reload(keep=false){
  const token=++version,ids=idsNow();stopCamera();empty();
  playing=false;liveStamp='';follow=true;
  if(!keep){range=null;pinned=null;el('Phase').value='all'}
  active=[];plots=[];stats=[];el('Play').textContent='Play';
  for(const key of ['Stats','Plots','Info','Event','Positions','Passes','Sight'])el(key).replaceChildren();
  message('Loading observations…');
  const out=await Promise.allSettled(ids.map(async id=>{
   const s=await load(id);
   if(s.n){const m=MissionTimeline.get(s.n);if(!['lift','peak','start'].includes(val('Anchor')))await m.pending}
   return dataset(id,s);
  }));
  if(token!==version||!dialog.open)return;
  const errors=[];
  out.forEach((r,i)=>{
   const s=r.value;
   if(r.status==='rejected'||!s.rows.length||!f(s.zero)){
    errors.push(names.get(ids[i])+' · '+(r.status==='rejected'?r.reason.message:!s.rows.length?'No readings yet.':'Alignment event unavailable.'));return;
   }
   s.color=colors[active.length];active.push(s);
  });
  if(active[0]?.id!==ids[0])active=[];
  message(errors.join(' '));
  if(!active.length){empty();return}
  const [a,b]=bounds();
  cursor=V(keep?cursor:running()?active[0].rows.at(-1).t-active[0].zero-V(+val('Delay')||0,0,600):val('Source')==='current'&&playback()?seconds-active[0].zero:0,a,b);
  prepare();
 }
 function empty(){
  for(const k of ['Time','Play','Pin','Export','Phase','Reset'])el(k).disabled=true;
  el('Clock').textContent='—';el('Gap').textContent='';el('Footer').textContent='No observations selected';
  el('World').getContext('2d').clearRect(0,0,el('World').width,el('World').height);
  el('DeltaLimit').hidden=el('DiffLabel').hidden=true;
 }
 function prepare(){
  if(!active.length)return;
  for(const k of ['Time','Play','Pin','Export','Phase','Reset'])el(k).disabled=false;
  el('DiffLabel').hidden=active.length<2||pane!=='data';
  if(active.length<2)el('Diff').checked=false;
  for(const o of [...el('Axis').options].slice(1))o.disabled=!f(active[0].epoch);
  if(!f(active[0].epoch))el('Axis').value='MET';
  const [a,b]=bounds();el('Time').min=a;el('Time').max=Math.max(a+.1,b);
  el('Info').innerHTML=active.map(s=>'<b style="--trace:'+s.color+'">'+esc(s.label)+'</b><span>'+s.rows.length.toLocaleString('en-US')+' samples</span>').join('');
  const first=active[0];
  el('Footer').textContent=(first.webcast?'Webcast · screen-derived readings':first.id.startsWith('file')?'Imported samples':'GPS · speed derived where missing')+' · '+(f(first.epoch)?new Date(first.epoch*1000).toISOString().slice(0,10)+' UTC':'Relative time')+(first.pad?' · '+first.pad.name:'');
  updatePane();
 }
 function selectPhase(){
  if(!active.length)return;
  range=null;const [lo,hi]=bounds(),s=active[0],key=val('Phase');
  const stamp=k=>D.offset(s,k)-s.zero;
  const at=stamp('entry'),landing=stamp('landing'),cut=stamp('cutoff');
  let a=lo,b=hi;
  if(key==='ascent'){a=-s.zero;b=f(cut)?cut:600-s.zero}
  if(key==='coast'){a=cut;b=at}
  if(key==='entry'){a=at;b=f(landing)?landing+60:hi}
  if(key==='landing'){a=landing-180;b=landing+30}
  if(+key>0){a=Math.max(lo,Math.min(cursor-(+key)/2,hi-(+key)));b=a+Number(key)}
  a=Math.max(lo,a);b=Math.min(hi,b);
  if(!(a<b)){message('That interval is unavailable in this recording.');el('Phase').value='all'}
  else if(key!=='all')range=[a,b];
  pinned=null;follow=false;if(range&&cursor<=a)cursor=active[0].rows.find(p=>p.t>=a+s.zero)?.t-s.zero||a;prepare();
 }
 function setCursor(t){
  if(!active.length)return;
  cursor=V(t,...bounds());el('Time').value=cursor;el('Clock').textContent=time(cursor);
  const set=active[0],next=set.marks.find(m=>m.seconds>cursor+set.zero);
  const prev=set.marks.findLast(m=>m.seconds<=cursor+set.zero);
  const tag=[prev,next].map(m=>m?'<button data-time="'+(m.seconds-set.zero)+'">'+esc(m.label)+' · '+met(m.seconds)+'</button>':'');
  const remaining=next?'in '+Math.ceil(next.seconds-set.zero-cursor)+' s':'';
  const sampleText=active.map(s=>{
   const p=rowAt(s);return '<span style="color:'+s.color+'">'+esc(s.id==='current'?'Current':s.n?'F'+s.n+(s.webcast?' webcast':' GPS'):'CSV')+' · '+(p?met(Math.round(p.t)):'No sample')+'</span>';
  }).join(' ');
  const clockInfo=f(set.epoch)?new Date((set.epoch+cursor+set.zero)*1000).toISOString().slice(11,19)+' UTC':'';
  html('Event',tag[0]+tag[1]+'<span>'+remaining+'</span><span>'+clockInfo+'</span><span>'+sampleText+'</span>');
  if(pane==='map')return drawWorld();
  if(pane==='sky')return sight();
  if(pane!=='data')return;
  const sample=rowAt(set);
  for(const item of stats)item.el.textContent=num(sample?.[item.k]);
  for(const p of plots)p.update();
  el('Pin').textContent=pinned==null?'Mark sample':'Clear mark';
  const ref=pinned==null?null:rowAt(set,pinned);
  el('Gap').textContent=pinned==null?'Click a chart to seek. Drag to zoom. Double-click to reset.':
   !sample||!ref?'No sample at one of the selected times.':'Δt '+num(sample.t-ref.t)+' s · '+stats.slice(0,3).map(({k})=>metrics[k][0]+' '+num(D.delta(k,sample[k],ref[k]))+' '+metrics[k][1]).join(' · ');
 }
 function jump(t){playing=false;follow=false;el('Play').textContent='Play';setCursor(t)}
 function chartSpec(){
  return layout[group]||(presets[group]||presets.Flight).map(v=>Array.isArray(v)?v:['time',v]);
 }
 function renderPlots(){
  if(!active.length||pane!=='data')return;
  const [a,b]=bounds(),ref=active[0];
  const spec=chartSpec(),keys=[...new Set([...spec.map(p=>p[1]),...(groups[group]||groups.Flight)])].slice(0,6);
  const subset=ref.rows.filter(p=>p.t>=a+ref.zero&&p.t<=b+ref.zero);
  el('Stats').innerHTML=keys.map(k=>{
   let max=-Infinity;
   for(const p of subset)if(f(p[k]))max=Math.max(max,p[k]);
   const label=(active.length>1?'Ref · ':'')+metrics[k][0]+' '+metrics[k][1];
   return tile(label,'—','Max '+num(max));
  }).join('');
  stats=keys.map((k,i)=>({k,el:el('Stats').children[i].querySelector('b')}));
  el('Plots').replaceChildren();plots=spec.map((pair,i)=>plot(pair,i));
  setCursor(cursor);
 }
 function plot([xKey,key],index){
  const timePlot=xKey==='time',[lo,hi]=bounds(),diff=el('Diff').checked;
  const card=document.createElement('div');card.className='dsCard';
  const title=(diff?'Δ ':'')+measureLabel(key)+(timePlot?'':' vs '+measureLabel(xKey));
  card.innerHTML='<div class="dsTitle"><strong>'+esc(title)+'</strong><div class="dsReading"></div></div><svg role="img" xmlns="http://www.w3.org/2000/svg"></svg><div class="dsHint"></div>';
  el('Plots').append(card);
  const svg=card.querySelector('svg'),hint=card.lastChild,read=card.querySelector('.dsReading');
  svg.setAttribute('aria-label',title);
  const W=Math.max(250,svg.clientWidth),H=Math.max(160,svg.clientHeight),L=66,R=W-19,T=14,B=H-30;
  svg.setAttribute('viewBox',[0,0,W,H].join(' '));
  const series=active.slice(diff?1:0);
  let min=Infinity,max=-Infinity,left=timePlot?lo:Infinity,right=timePlot?hi:-Infinity;
  const data=series.map(s=>{
   const points=[];
   for(const p of s.rows){
    const t=p.t-s.zero;
    if(t<lo||t>hi)continue;
    const x=timePlot?t:p[xKey],y=point(s,p,key);
    if(!f(x)||!f(y)){points.push(null);continue}
    min=Math.min(min,y);max=Math.max(max,y);left=Math.min(left,x);right=Math.max(right,x);
    points.push({x,y,t,break:p.gap||p.positionGap});
   }
   return points;
  });
  const none=!f(min);
  if(none){min=0;max=1;if(!f(left)){left=0;right=1}}
  if(left===right)right++;
  const pad=(max-min)*.07||1;
  if(min>0)min=Math.max(0,min-pad);else if(min<0||max===0)min-=pad;max+=pad;
  const X=x=>L+(R-L)*(x-left)/(right-left),Y=y=>B-(B-T)*(y-min)/(max-min);
  const grid=[],lines=[];
  const text=(x,y,t,align='middle',color='#93adbf')=>'<text x="'+x+'" y="'+y+'" font-size="12" font-family="monospace" fill="'+color+'" text-anchor="'+align+'">'+esc(String(t))+'</text>';
  const ticks=Math.max(1,Math.floor((R-L)/118));
  for(let j=0;j<=ticks;j++){
   const x=left+(right-left)*j/ticks;
   grid.push('M'+X(x)+' '+T+'V'+B);
   lines.push(text(X(x),H-7,timePlot?time(x):num(x),j===ticks?'end':j===0?'start':'middle'));
  }
  for(let i=0;i<=4;i++){
   const y=min+(max-min)*i/4;
   grid.push('M'+L+' '+Y(y)+'H'+R);
   lines.push(text(L-6,Y(y)+4,Math.abs(y)>9999?num(y/1000,1)+'k':num(y,max-min<.1?4:2),'end'));
  }
  lines.push('<path stroke="#203140" stroke-width="1" d="'+grid.join('')+'"/>');
  if(timePlot){
   let last=-Infinity;
   for(const mark of active[0].marks){
    const t=mark.seconds-active[0].zero;
    if(t<lo||t>hi||X(t)-last<120||R-X(t)<80)continue;
    last=X(t);lines.push('<path stroke="#445569" stroke-dasharray="3 4" d="M'+last+' '+T+'V'+B+'"/>',text(last+3,11,mark.label.slice(0,14),'start'));
   }
  }
  data.forEach((pts,i)=>{
   let open=false,prior=null,path='';
   for(const pt of pts){
    if(!pt){open=false;continue}
    const split=!open||pt.break||(['heading','lon','nose','axis','az'].includes(key)&&Math.abs(pt.y-prior.y)>180);
    path+=(split?'M':'L')+X(pt.x).toFixed(1)+' '+Y(pt.y).toFixed(1)+(split?'h0.2':'');
    open=true;prior=pt;
   }
   lines.push('<path stroke="'+series[i].color+'" fill="none" stroke-linejoin="round" stroke-width="1.8" d="'+path+'"/>');
  });
  if(none)lines.push(text((L+R)/2,H/2,'No matching samples'));
  svg.innerHTML=lines.join('')+'<path class="dsHair" stroke="#bfd7ea" opacity=".52"/>'+series.map(s=>'<circle fill="'+s.color+'" stroke="#0c1621" stroke-width="1.5" r="4"/>').join('');
  const hair=svg.querySelector('.dsHair'),dots=svg.querySelectorAll('circle');
  const values=series.map(s=>{
   const span=document.createElement('span');span.className='dsValue';span.style.setProperty('--trace',s.color);read.append(span);return span;
  });
  if(edit){
   for(const [label,change] of [['Earlier',-1],['Later',1],['Remove',0]]){
    const b=document.createElement('button');b.textContent=label;
    b.disabled=change===0?chartSpec().length===1:!chartSpec()[index+change];
    b.onclick=()=>{
     const arr=chartSpec().slice();if(change===0)arr.splice(index,1);else [arr[index],arr[index+change]]=[arr[index+change],arr[index]];
     saveLayout(arr);
    };hint.append(b);
   }
  }else hint.textContent=key==='height'||key==='speed'&&active[0].webcast?'Recorded samples':groups.Atmosphere.includes(key)?'Atmospheric estimate':groups.Vehicle.includes(key)?'Webcast readings':'Calculated from observations';
  function seek(e){
   const box=svg.getBoundingClientRect(),x=(e.clientX-box.left)*W/box.width;
   if(timePlot)return left+V((x-L)/(R-L),0,1)*(right-left);
   const y=(e.clientY-box.top)*H/box.height;let best=Infinity,t=cursor;
   for(const pts of data)for(const p of pts)if(p){
    const dist=Math.hypot(X(p.x)-x,Y(p.y)-y);if(dist<best){best=dist;t=p.t}
   }
   return t;
  }
  svg.onpointerdown=e=>{if(e.button)return;svg.setPointerCapture(e.pointerId);drag=seek(e);jump(drag)};
  svg.onpointermove=e=>{if(drag!=null)jump(seek(e))};
  svg.onpointercancel=()=>{drag=null};
  svg.onpointerup=e=>{
   const t=seek(e);
   if(timePlot&&drag!=null&&Math.abs(drag-t)>Math.max(1,(hi-lo)*.02)){
    range=[Math.min(drag,t),Math.max(drag,t)];el('Phase').value='custom';prepare();
   }else jump(t);
   drag=null;
  };
  svg.ondblclick=()=>el('Reset').click();
  if(!edit&&diff&&data.some(pts=>!pts.some(Boolean)))hint.textContent='Some sources have no matching samples. Check the maximum offset.';
  return {title,svg,W,H,update(){
   hair.setAttribute('d',timePlot?'M'+X(cursor)+' '+T+'V'+B:'');
   series.forEach((s,i)=>{
    const p=rowAt(s),y=point(s,p,key),x=timePlot?p?.t-s.zero:p?.[xKey];
    values[i].textContent=num(y);
    values[i].title=s.label+' · '+(p?met(p.t):'No reading');
    const ok=f(y)&&f(x)&&x>=left&&x<=right;
    dots[i].setAttribute('visibility',ok?'visible':'hidden');
    if(ok){dots[i].setAttribute('cx',X(x));dots[i].setAttribute('cy',Y(y))}
   });
  }};
 }
 function saveLayout(arr){
  layout[group]=arr;
  try{localStorage.setItem('fleet-dashboard-1',JSON.stringify(layout))}catch{}
  renderPlots();
 }

 function drawWorld(){
  const canvas=el('World'),ctx=canvas.getContext('2d');
  if(canvas.width!==1800){canvas.width=1800;canvas.height=900}
  ctx.clearRect(0,0,1800,900);ctx.lineWidth=1;ctx.strokeStyle='#193648';
  ctx.beginPath();
  for(let x=0;x<=1800;x+=150){ctx.moveTo(x,0);ctx.lineTo(x,900)}
  for(let y=0;y<=900;y+=150){ctx.moveTo(0,y);ctx.lineTo(1800,y)}
  ctx.stroke();
  if(land){ctx.fillStyle='#244558';ctx.fill(land,'evenodd')}
  const pos=[];
  for(const s of active){
   let prev=null;ctx.beginPath();ctx.strokeStyle=s.color;ctx.lineWidth=2.5;
   for(const p of s.rows){
    if(range&&(p.t-s.zero<range[0]||p.t-s.zero>range[1]))continue;
    if(!f(p.lat)){prev=null;continue}
    if(!prev||p.gap||p.positionGap||Math.abs(p.lon-prev.lon)>180)ctx.moveTo((p.lon+180)*5,(90-p.lat)*5);
    else ctx.lineTo((p.lon+180)*5,(90-p.lat)*5);
    prev=p;
   }
   ctx.globalAlpha=.8;ctx.stroke();ctx.globalAlpha=1;
   const p=rowAt(s),loc=f(p?.lat);
   if(loc){
    ctx.fillStyle=s.color;ctx.strokeStyle='#06121f';ctx.lineWidth=4;ctx.beginPath();ctx.arc((p.lon+180)*5,(90-p.lat)*5,10,0,2*Math.PI);ctx.fill();ctx.stroke();
   }
   pos.push('<span style="color:'+s.color+'">'+esc(s.label)+' · '+(loc?num(p.lat,3)+'°, '+num(p.lon,3)+'° · '+met(p.t):'No position')+'</span>');
  }
  html('Positions',pos.join(''));
 }
 async function world(){
  drawWorld();if(land)return;
  try{
   const data=await get('/map-land.json'),path=new Path2D();
   for(const {geometry:g} of data.features){
    for(const polygon of g.type==='Polygon'?[g.coordinates]:g.coordinates)for(const ring of polygon){
     ring.forEach(([x,y],i)=>path[i?'lineTo':'moveTo']((x+180)*5,(90-y)*5));path.closePath();
    }
   }
   land=path;if(pane==='map')drawWorld();
  }catch{message('Base map unavailable. Showing the recorded tracks on a coordinate grid.')}
 }
 let camera=null,angle=null,session=0;
 function orientation(event){
  const pose=D.aim(event);if(!pose)return;
  angle=pose;aim();
 }
 function aim(){
  if(!camera)return;
  const s=active[0],p=s&&rowAt(s);
  if(!p||!f(p.el)||!f(p.az)){el('AimLabel').textContent='No direction at this sample';return}
  if(p.el<0){el('AimLabel').textContent='Below the horizon';return}
  if(!angle){el('AimLabel').textContent='Waiting for an absolute compass reading…';return}
  const dx=wrap(p.az-angle.az),dy=p.el-angle.el;
  const side=Math.abs(dx)<3?'Centered':num(Math.abs(dx),0)+'° '+(dx>0?'right':'left');
  const up=Math.abs(dy)<3?'Level':num(Math.abs(dy),0)+'° '+(dy>0?'up':'down');
  el('AimLabel').textContent=s.label+' · '+met(p.t)+' · '+side+' · '+up;
 }
 function stopCamera(){
  ++session;camera?.getTracks().forEach(track=>track.stop());camera=angle=null;
  window.removeEventListener('deviceorientationabsolute',orientation);
  window.removeEventListener('deviceorientation',orientation);
  el('Video').srcObject=null;el('Lens').hidden=el('DisableCamera').hidden=true;
  el('EnableCamera').hidden=false;el('CameraInfo').textContent='';
 }
 async function startCamera(){
  const s=active[0],p=s&&rowAt(s);
  if(!place||!f(p?.az)||!f(p?.el)||p.el<0){el('CameraInfo').textContent='Set a location and select an above-horizon sample first.';return}
  const task=++session;
  try{
   if(!navigator.mediaDevices?.getUserMedia||!window.DeviceOrientationEvent)throw Error();
   if(DeviceOrientationEvent.requestPermission&&await DeviceOrientationEvent.requestPermission(true)!=='granted')throw Error();
   if(task!==session)return;
   const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{exact:'environment'}}});
   if(task!==session){stream.getTracks().forEach(t=>t.stop());return}
   camera=stream;el('Video').srcObject=stream;el('Lens').hidden=el('DisableCamera').hidden=false;
   el('EnableCamera').hidden=true;el('CameraInfo').textContent='Approximate camera direction · reference source only';
   window.addEventListener('deviceorientationabsolute',orientation);
   window.addEventListener('deviceorientation',orientation);aim();
  }catch{if(task===session){stopCamera();el('CameraInfo').textContent='Camera or compass unavailable. Use the numerical bearing and elevation.'}}
 }
 function sight(){
  aim();
  html('Sight',!place?'':'<div class="dsTiles">'+active.map(s=>{
   const p=rowAt(s);
   return tile(s.label,f(p?.el)?num(p.el)+'° elevation':'No position',f(p?.el)?num(p.az,1)+'° true · '+num(p.range,1)+' km':'');
  }).join('')+'</div>');
 }
 function passes(){
  sight();el('Passes').replaceChildren();if(!place)return;
  for(const s of active){
   const pts=[];let broken=false;
   for(const p of s.rows){
    if(p.t<0||!f(p.lat)||!f(p.height)){broken=true;continue}
    pts.push({t:p.t,lat:p.lat,lon:p.lon,alt:p.height*1000,gap:p.gap||broken||p.positionGap});broken=false;
   }
   if(pts.length<2)pts.length=0;
   const {windows,at}=SkyMath.track(place,pts,parseFloat(val('Min')));
   const rows=[];
   for(const w of windows){
    const t=w.peak.t,light=f(s.epoch)?Sun.sight(place,at(t).position,s.epoch+t):null;
    if(el('Visible').checked&&!light?.visible)continue;
    rows.push('<tr><td><button data-time="'+(t-s.zero)+'">'+met(Math.round(t))+'</button></td><td>'+(f(s.epoch)?esc(new Date((s.epoch+t)*1000).toLocaleString()):'—')+'</td><td>'+num(w.peak.el,1)+'°</td><td>'+num(w.peak.az,1)+'°</td><td>'+num(w.end.t-w.start.t,0)+' s</td><td>'+(w.partialStart||w.partialEnd?'Partial · ':'')+(light?.label||'Unknown')+'</td></tr>');
   }
   const box=document.createElement('div');box.className='dsPanel';
   box.innerHTML='<h3 style="color:'+s.color+'">'+esc(s.label)+'</h3>'+(rows.length?'<div class="dsScroll"><table><thead><tr><th>Peak MET</th><th>Your time</th><th>Elevation</th><th>Bearing</th><th>Duration</th><th>Lighting</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>':'No qualifying passes in recorded coverage.');
   el('Passes').append(box);
  }
 }
 function setPlace(loc){
  stopCamera();place=loc;if(!loc){$('satPlace').value='';$('satResults').replaceChildren()}el('Place').value=loc?loc.lat.toFixed(5)+', '+loc.lon.toFixed(5):'';
  for(const s of active)for(const p of s.rows){
   delete p.az;delete p.el;delete p.range;
   if(!place||!f(p.lat)||!f(p.height))continue;
   const look=SkyMath.look(place,{lat:p.lat,lon:p.lon,alt:p.height*1000});
   Object.assign(p,{az:look.az,el:look.el,range:look.km});
  }
  message('');passes();
 }
 let weatherRequest=0;
 async function weather(){
  const site=LaunchPads.sites[val('Site')],index=++weatherRequest;
  const planned=(schedule?.missions||[]).filter(m=>m.details?.launch?.id===site.id);
  const zone=site.id==='lc-39a'?'America/New_York':'America/Chicago';
  const local=t=>new Date(t).toLocaleString('en-GB',{timeZone:zone,weekday:'short',hour:'2-digit',minute:'2-digit'});
  el('Notices').innerHTML='<div class="dsPanel"><h3>Launch schedule · '+esc(site.name)+'</h3>'+
   (planned.map(m=>{
    const p=MissionPlan.get(MissionPlan.number(m.slug)),c=p?.corridor;
    const bearing=f(p?.heading)?'Published heading '+p.heading+'°':c?(c.local?'Pasted':'USCG')+' estimate '+c.bearing+'°'+(c.bulletin?' · BNM '+esc(c.bulletin):''):'Direction pending';
    return '<p>'+esc(m.title)+' · '+(m.paused?'Hold':f(m.target)?local(m.target):'Time pending')+' · '+bearing+'</p>';
   }).join('')||'<p>No matching launch on the current schedule.</p>')+'</div>';
  const district=site.id==='lc-39a'?'Southeast':'Heartland';
  el('Bulletins').replaceChildren();el('BulletinStatus').textContent=district+' district · checking notices…';
  get('/range-bulletins?pad='+site.id).then(({rows})=>{
   if(index!==weatherRequest)return;
   el('BulletinStatus').textContent=district+' district · '+(rows.length?'times below in UTC':'No upcoming windows found in the current feed.');
   for(const row of rows){
    if(!/^https:\/\/content\.govdelivery\.com\/accounts\/USDHSCG\/bulletins\/[a-f0-9]+$/i.test(row.link))continue;
    const link=document.createElement('a');link.href=row.link;link.target='_blank';link.rel='noopener';
    link.textContent=row.area+' · BNM '+row.id;
    const period=t=>new Date(t).toISOString().slice(0,16).replace('T',' ');
    const entry=document.createElement('p');
    entry.append(link,...row.periods.flatMap(([a,b])=>[document.createElement('br'),period(a)+' to '+period(b)]));
    el('Bulletins').append(entry);
   }
  }).catch(()=>{if(index===weatherRequest)el('BulletinStatus').textContent=district+' district feed unavailable.'});
  el('WeatherInfo').textContent='Checking weather…';el('Weather').replaceChildren();
  try{
   const fieldsQuery='temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation';
   const endpoint='https://api.open-meteo.com/v1/forecast?latitude='+site.lat+'&longitude='+site.lon+'&current='+fieldsQuery+'&hourly='+fieldsQuery+'&timeformat=unixtime&forecast_days=2';
   const data=await get('/pad-weather?pad='+site.id).catch(()=>get(endpoint));
   if(index!==weatherRequest)return;
   const c=data.current,h=data.hourly;
   if(!f(c?.time)||Math.abs(Date.now()/1000-c.time)>(data.station?10800:5400))throw Error();
   const fields=[['temperature_2m','Temperature','°C'],['wind_speed_10m','Wind','km/h'],['wind_gusts_10m','Gusts','km/h'],['wind_direction_10m','Wind from','°'],['relative_humidity_2m','Humidity','%'],['cloud_cover','Cloud','%'],['precipitation','Precipitation','mm']];
   el('WeatherInfo').textContent=(data.station?'NOAA · Nearby airport '+data.station:'Open-Meteo · Current estimate')+' · '+local(c.time*1000)+' · '+zone;
   if(!h?.time?.length){
    el('Weather').innerHTML='<div class="dsTiles">'+fields.filter(([k])=>f(c[k])).map(([k,label,u])=>tile(label,num(c[k],1)+' '+u)).join('')+'</div><p>Nearby observation only. The hourly forecast is unavailable.</p>';
    return;
   }
   el('Weather').innerHTML='<div class="dsTiles">'+fields.map(([k,label,u])=>tile(label,num(c[k],1)+' '+u)).join('')+'</div><h3>Next 24 hours · pad time</h3><div class="dsScroll"><table><thead><tr><th>Time</th>'+fields.map(([,l,u])=>'<th>'+l+' ('+u+')</th>').join('')+'</tr></thead><tbody>'+
   h.time.map((t,i)=>t*1000>=Date.now()?'<tr><td>'+local(t*1000)+'</td>'+fields.map(([k])=>'<td>'+num(h[k]?.[i],1)+'</td>').join('')+'</tr>':'').filter(Boolean).slice(0,24).join('')+'</tbody></table></div>';
  }catch{if(index===weatherRequest)el('WeatherInfo').innerHTML='No fresh readings. <a href="https://forecast.weather.gov/MapClick.php?lat='+site.lat+'&amp;lon='+site.lon+'&amp;unit=1" target="_blank" rel="noopener">Open the local NWS forecast</a>'}
 }
 function streams(){
  const grid=el('StreamsGrid');
  el('StreamForm').onsubmit=e=>{
   e.preventDefault();
   let u;try{u=new URL(val('StreamURL'))}catch{return}
   const host=u.hostname.replace(/^(?:www|m)\./,''),id=host==='youtu.be'?u.pathname.slice(1):host==='youtube.com'?u.searchParams.get('v')||u.pathname.match(/^\/(?:live|embed)\/([^/]+)/)?.[1]:null;
   const yt=/^[a-zA-Z0-9_-]{11}$/.test(id||''),x=['x.com','twitter.com'].includes(host)&&/^\/(?:i\/broadcasts\/\w+|[\w]+\/status\/\d+)/.test(u.pathname);
   if(u.protocol!=='https:'||!yt&&!x){message('Use an HTTPS YouTube video or X broadcast link.');return}
   if(grid.childElementCount>=4){message('Remove a stream to add another.');return}
   const box=document.createElement('div');box.className='dsPanel';
   box.innerHTML='<div class="dsTitle"><strong>'+esc(val('StreamName')||'Stream '+(grid.childElementCount+1))+'</strong><div class="dsBar"><button>Move first</button><a target="_blank" rel="noopener noreferrer">Open original</a><button>Remove</button></div></div>';
   const [move,remove]=box.querySelectorAll('button');box.querySelector('a').href=u.href;
   move.onclick=()=>{if(grid.moveBefore)grid.moveBefore(box,grid.firstChild);else grid.prepend(box)};
   remove.onclick=()=>{box.remove();message('')};
   if(yt){
    const media=document.createElement('iframe');media.src='https://www.youtube-nocookie.com/embed/'+id;
    media.title='Webcast player';media.allowFullscreen=true;media.referrerPolicy='strict-origin-when-cross-origin';box.append(media);
   }else box.insertAdjacentHTML('beforeend','<p>Use Open original to watch on X.</p>');
   grid.append(box);e.target.reset();message('');
  };
  el('ClearStreams').onclick=()=>{grid.replaceChildren();message('')};
 }
 function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='starship-'+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 function csv(aligned){
  const keys=Object.keys(metrics),names=keys.map(k=>({height:'height_km',speed:'speed_kmh'}[k]||k+'_'+metrics[k][1].replaceAll('°','deg').replaceAll('/','_').replaceAll('²','2').replaceAll('³','3').replaceAll('%','pct')));
  const [a,b]=bounds(),ref=active[0];
  const lines=[];
  if(aligned){
   const ks=[...new Set(chartSpec().map(p=>p[1]))];
   lines.push(['aligned_s',...active.flatMap(s=>[s.id+'_t_s',...ks.map(k=>s.id+(s!==ref&&el('Diff').checked?'_delta_':'_')+names[keys.indexOf(k)])])]);
   for(const p of ref.rows){
    const t=p.t-ref.zero;if(t<a||t>b)continue;
    lines.push([t,...active.flatMap(s=>{const r=rowAt(s,t),sync=r&&Math.abs(r.t-s.zero-t)<=Number(val('Tolerance'));return [r?.t,...ks.map(k=>s===ref||!el('Diff').checked?r?.[k]:sync?D.delta(k,r?.[k],p[k]):null)]})]);
   }
  }else{
   lines.push(['source','flight','t_s','utc','aligned_s','gap',...names]);
   for(const s of active)for(const p of s.rows){
    if(p.t-s.zero<a||p.t-s.zero>b)continue;
    lines.push([s.id,s.n,p.t,f(s.epoch)?new Date((s.epoch+p.t)*1000).toISOString():null,p.t-s.zero,+p.gap,...keys.map(k=>p[k])]);
   }
  }
  download(new Blob([lines.map(row=>row.join(',')).join('\r\n')],{type:'text/csv'}),aligned?'aligned.csv':'observations.csv');
 }
 function figure(){
  const w=1500,h=110+Math.ceil(plots.length/2)*350;
  const parts=['<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" font-family="sans-serif"><rect width="100%" height="100%" fill="#080f18"/>',
   '<text x="32" y="38" fill="#f2fafc" font-size="23">Starship Fleet · '+esc(group)+' · '+esc(time(cursor))+(el('Diff').checked?' · Difference':'')+'</text>'];
  active.forEach((s,i)=>parts.push('<text x="'+(32+i*363)+'" y="77" fill="'+s.color+'" font-size="18">'+esc(s.label)+'</text>'));
  plots.forEach(({svg,title},i)=>parts.push('<g transform="translate('+(30+i%2*738)+' '+(104+Math.floor(i/2)*350)+')"><text y="20" fill="#d8ecfa" font-size="18">'+esc(title)+'</text><svg x="0" y="28" width="704" height="300" viewBox="'+svg.getAttribute('viewBox')+'" fill="none">'+svg.innerHTML+'</svg></g>'));
  return {blob:new Blob([parts.join('')+'</svg>'],{type:'image/svg+xml'}),w,h};
 }
 async function raster(canvas){
  const {blob,w,h}=figure(),im=new Image(),url=URL.createObjectURL(blob);
  try{im.src=url;await im.decode();if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
   canvas.getContext('2d').drawImage(im,0,0);
  }finally{URL.revokeObjectURL(url)}
 }
 let recorder=null;
 function stop(){if(recorder?.state==='recording')recorder.stop();el('Stop').hidden=true}
 async function exportView(k){
  el('Export').value='';
  if(!active.length||!k)return;
  try{
   if(k==='csv'||k==='aligned')return csv(k==='aligned');
   if(k==='pdf')return window.print();
   if(k==='svg')return download(figure().blob,'charts.svg');
   const canvas=document.createElement('canvas');await raster(canvas);
   if(k==='png'){canvas.toBlob(b=>{if(b)download(b,'charts.png');else message('Image export unavailable.')});return}
   if(recorder?.state==='recording')return;
   if(!window.MediaRecorder||!canvas.captureStream)throw Error();
   const type=['video/mp4;codecs=avc1.42E01E','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
   if(!type)throw Error();
   const chunks=[],stream=canvas.captureStream(12),rec=recorder=new MediaRecorder(stream,{mimeType:type});
   rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
   rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());if(chunks.length)download(new Blob(chunks,{type}),type.startsWith('video/mp4')?'charts.mp4':'charts.webm')};
   rec.start(1000);el('Stop').hidden=false;message('Recording charts only. Stops after two minutes.');
   const start=performance.now();
   while(rec.state==='recording'&&performance.now()-start<120000){
    await raster(canvas);await new Promise(resolve=>setTimeout(resolve,90));
   }
   if(rec===recorder){stop();message('')}
  }catch{stop();message('This browser could not export that format. Try SVG or CSV.')}
 }

 function updatePane(){
  for(const name of ['Data','Map','Sky','Range','Streams','Satellites'])el(name).hidden=pane!==name.toLowerCase();
  for(const b of dialog.querySelectorAll('[data-desk]'))b.setAttribute('aria-pressed',String(pane===b.dataset.desk));
  el('DiffLabel').hidden=active.length<2||pane!=='data';
  el('DeltaLimit').hidden=el('DiffLabel').hidden||!el('Diff').checked;
  el('Controls').hidden=pane==='range'||pane==='streams'||pane==='satellites';
  el('Footer').hidden=el('Controls').hidden;
  el('Delay').parentElement.hidden=el('Controls').hidden||!running();
  if(pane!=='sky')stopCamera();
  if(pane==='satellites')Payloads.open(place);
  if(!active.length)return;
  if(pane==='data')renderPlots();
  if(pane==='map')world();
  if(pane==='sky')passes();
  setCursor(cursor);
 }
 function cleanView(on){
  clean=on;dialog.classList.toggle('clean',on);el('CleanLink').hidden=el('ExitClean').hidden=!on;
  if(on&&pane!=='data')pane='data';
  updatePane();
 }
 function chooseGroup(name){
  group=name;
  for(const b of el('Groups').children)b.setAttribute('aria-pressed',String(b.textContent===group));
  el('Y').value=groups[group]?.[0]||'height';renderPlots();
 }
 function refresh(){
  if(!dialog.open||document.hidden||pendingReload||el('Controls').hidden||!idsNow().includes('current'))return;
  const src=snapshot(),end=src.rows.at(-1);
  const stamp=[src.n,src.webcast,mode,vehicle,src.rows.length,end?.met,end?.alt,end?.speed,end?.gps].join('/');
  if(liveStamp===stamp){
   if(follow&&val('Source')==='current'&&playback()&&active.length)setCursor(seconds-active[0].zero);
   return;
  }
  liveStamp=stamp;
  const i=active.findIndex(s=>s.id==='current');
  if(i<0){
   if(src.rows.length&&!pendingReload&&active.length===0&&val('Source')==='current'&&['lift','start'].includes(val('Anchor')))runLoad(true);
   return;
  }
  const s=dataset('current',src);
  if(!s.rows.length||!f(s.zero)){
   active=[];plots=[];stats=[];empty();el('Stats').replaceChildren();el('Plots').replaceChildren();el('Info').replaceChildren();
   message('Current source has no matching samples.');return;
  }
  const changed=s.n!==active[i].n;
  s.color=active[i].color;active[i]=s;
  if(changed){pinned=range=null;follow=true}
  if(i===0&&follow&&!range){
   const delay=V(Number(val('Delay'))||0,0,600);
   cursor=(playback()&&!Cast.linked()?seconds:s.rows.at(-1).t-delay)-s.zero;
  }
  prepare();
 }
 let pendingReload=false;
 async function runLoad(keep=false){
  pendingReload=true;
  try{await reload(keep)}finally{pendingReload=false}
 }
 function animate(now){
  if(!playing||!dialog.open||!active.length)return;
  const [a,b]=bounds();
  if(now-nextDraw>=50){
   const v=cursor+parseFloat(val('Rate'))*(now-lastTick)/1000;
   lastTick=nextDraw=now;setCursor(v);
   if(v>=b){jump(b);return}
  }
  requestAnimationFrame(animate);
 }
 function toggle(){
  if(playing){jump(cursor);return}
  if(!active.length)return;
  const [a,b]=bounds();if(cursor>=b)setCursor(a);
  follow=false;playing=true;lastTick=performance.now();el('Play').textContent='Pause';requestAnimationFrame(animate);
 }
 function reset(){
  range=null;el('Phase').value='all';pinned=null;follow=true;liveStamp='';prepare();refresh();
 }
 async function share(){
  if(idsNow().some(id=>id.startsWith('file'))){message('Imported data stays local. Export CSV to share the samples.');return}
  const u=new URL('/',location.origin);
  for(const [k,v] of Object.entries({dashboard:idsNow().join(','),panel:group,view:pane,align:val('Anchor'),delay:val('Delay'),diff:+el('Diff').checked,tolerance:val('Tolerance'),clean:+clean}))u.searchParams.set(k,v);
  if(!running())u.searchParams.set('at',String(Math.round(cursor)));
  if(range)u.searchParams.set('span',range.join(','));
  try{await navigator.clipboard.writeText(u.href);message('Dashboard link copied. Local layouts, streams and location stay private.')}
  catch{message(u.href)}
 }
 async function open(params=null){
  if(!dialog.open)dialog.showModal();
  const pad=upcomingFlight()?.details?.launch?.id;if(pad)el('Site').value=pad;
  const src=snapshot(),ids=params?.get('dashboard')?.split(',').filter(x=>/^(?:current|g1[345]|w[1-9]\d{0,2})$/.test(x)).slice(0,4);
  const initial=ids?.length?ids:[src.rows.length||Cast.linked()?'current':'g15'];
  for(const id of initial)if(!names.has(id))names.set(id,'Flight '+id.slice(1)+' · webcast');
  if(!place&&Observer.site){place=Observer.site;el('Place').value=place.lat+', '+place.lon}
  if(params){
   const set=params.get('panel');if(Object.hasOwn(presets,set))chooseGroup(set);
   if([...el('Anchor').options].some(o=>o.value===params.get('align')))el('Anchor').value=params.get('align');
   if(['data','map','sky','range','streams','satellites'].includes(params.get('view')))pane=params.get('view');
   if(['1','5','15','45'].includes(params.get('tolerance')))el('Tolerance').value=params.get('tolerance');
   el('Diff').checked=params.get('diff')==='1';el('Delay').value=V(+params.get('delay')||0,0,600);
  }
  sourceMenu(initial);updatePane();
  if(pane==='range')weather();
  get('/archive/data?flights=1').then(r=>{
   for(const {flight:n,readings} of r.flights)if(Number.isInteger(n)&&n>0&&n<=999&&readings>0)names.set('w'+n,'Flight '+n+' · webcast');
   if(dialog.open)sourceMenu(idsNow());
  }).catch(()=>{});
  await runLoad();
  if(!dialog.open||!params||!active.length)return;
  if(params.has('span')){
   const [a,b]=params.get('span').split(',').map(Number),[lo,hi]=bounds();
   if(a>=lo&&b<=hi&&a<b){range=[a,b];el('Phase').value='custom';prepare()}
  }
  if(params.has('at')&&f(+params.get('at')))jump(+params.get('at'));
  if(params.get('clean')==='1')cleanView(true);
 }
 function init(){
  try{
   const saved=JSON.parse(localStorage.getItem('fleet-dashboard-1'));
   for(const [name,v] of Object.entries(saved||{}))if(Object.hasOwn(presets,name)&&Array.isArray(v)&&v.length&&v.length<=12&&
     v.every(p=>Array.isArray(p)&&(p[0]==='time'||Object.hasOwn(metrics,p[0]))&&Object.hasOwn(metrics,p[1])))layout[name]=v;
  }catch{}
  el('X').append(option('time','Mission clock'));
  for(const k of Object.keys(metrics))for(const id of ['X','Y'])el(id).append(option(k,measureLabel(k)));
  for(const name of Object.keys(presets)){
   const b=document.createElement('button');b.textContent=name;b.onclick=()=>chooseGroup(name);el('Groups').append(b);
  }
  chooseGroup(group);streams();
  $('openDesk').onclick=()=>open();$('deskClose').onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(clean){e.preventDefault();cleanView(false)}};
  dialog.onclose=()=>{
   ++version;playing=false;stopCamera();Payloads.cancel();stop();active=[];plots=[];stats=[];drag=null;
   el('StreamsGrid').replaceChildren();el('Plots').replaceChildren();
   clean=false;dialog.classList.remove('clean');el('CleanLink').hidden=el('ExitClean').hidden=true;pane='data';
   el('Anchor').value='lift';el('Diff').checked=false;
  };
  dialog.querySelectorAll('[data-desk]').forEach(b=>b.onclick=()=>{
   pane=b.dataset.desk;message('');updatePane();if(pane==='range')weather();
  });
  el('Source').onchange=el('Compare').onchange=()=>{sourceMenu(idsNow());runLoad()};
  el('More').onclick=()=>{el('Extras').hidden=!el('Extras').hidden;el('More').setAttribute('aria-expanded',String(!el('Extras').hidden))};
  el('Anchor').onchange=()=>runLoad();el('Tolerance').onchange=el('Diff').onchange=el('Axis').onchange=updatePane;
  el('Play').onclick=toggle;el('Time').oninput=()=>jump(+val('Time'));el('Reset').onclick=reset;
  el('Pin').onclick=()=>{pinned=pinned==null?cursor:null;setCursor(cursor)};
  el('Phase').onchange=selectPhase;el('Share').onclick=share;el('Delay').onchange=reset;
  el('Capture').onclick=()=>cleanView(true);el('ExitClean').onclick=()=>cleanView(false);
  el('Stop').onclick=stop;el('Export').onchange=()=>exportView(val('Export'));
  el('Edit').onclick=()=>{edit=!edit;el('Custom').hidden=!edit;el('Edit').textContent=edit?'Done':'Edit layout';renderPlots()};
  el('Default').onclick=()=>saveLayout(presets[group].map(v=>Array.isArray(v)?v:['time',v]));
  el('Add').onclick=()=>{
   const spec=chartSpec();
   if(spec.length>=12){message('This panel has 12 plots. Remove one before adding another.');return}
   saveLayout([...spec,[val('X'),val('Y')]]);
  };
  el('Import').onclick=()=>el('File').click();
  el('File').onchange=async()=>{
   const file=el('File').files[0];if(!file)return;
   try{
    if(file.size>12000000)throw Error('Choose a CSV file under 12 MB.');
    const rows=D.csv(await file.text()),id='file'+names.size;
    names.set(id,file.name.slice(0,48));store.set(id,{rows});
    sourceMenu([id]);el('Anchor').value='lift';runLoad();
   }catch(e){message(e.message)}finally{el('File').value=''}
  };
  el('Site').onchange=el('Refresh').onclick=weather;
  el('Min').onchange=el('Visible').onchange=passes;
  el('Set').onclick=()=>{const loc=SkyMath.coords(val('Place'));if(loc)setPlace(loc);else message('Enter latitude and longitude in decimal degrees.')};
  el('GPS').onclick=()=>{
   if(!navigator.geolocation){message('Location unavailable. Enter coordinates instead.');return}
   navigator.geolocation.getCurrentPosition(p=>setPlace({lat:p.coords.latitude,lon:p.coords.longitude}),()=>message('Location unavailable. Enter coordinates instead.'),{timeout:9000});
  };
  el('Forget').onclick=()=>setPlace(null);
  el('EnableCamera').onclick=startCamera;el('DisableCamera').onclick=stopCamera;
  el('Aim').ontoggle=()=>{if(!el('Aim').open)stopCamera()};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera()});
  window.addEventListener('pagehide',stopCamera);
  el('CleanLink').onclick=share;
  dialog.addEventListener('click',e=>{const b=e.target.closest('button[data-time]');if(b){range=null;el('Phase').value='all';prepare();jump(+b.dataset.time)}});
  dialog.addEventListener('keydown',e=>{
   if(!active.length||e.target.matches('input,select,textarea,button'))return;
   if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();jump(cursor+(e.key==='ArrowLeft'?-1:1)*parseFloat(val('Rate')))}
   if(e.key===' '){e.preventDefault();toggle()}
  });
  let resize;window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(()=>{if(dialog.open)renderPlots()},150)});
  setInterval(refresh,1000);
  const params=new URLSearchParams(location.search);if(params.has('dashboard'))open(params);
 }
 return {init};
})();
