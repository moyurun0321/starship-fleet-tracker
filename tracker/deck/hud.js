// Independent HUD matches. The samples are tiny, normalized monochrome
// digit and label masks. Never infer missing numbers from another vehicle.
const HUD=(()=>{
 const masks=__DIGITS__;
 function normalizeMask(hex){
  const f=Float32Array.from(hex,c=>parseInt(c,16));
  const avg=f.reduce((a,b)=>a+b,0)/f.length;
  let s=0;for(let i=0;i<f.length;i++){f[i]-=avg;s+=f[i]*f[i]}
  return f.map(v=>v/Math.sqrt(s));
 }
 for(let k in masks)masks[k]=Array.isArray(masks[k])?masks[k].map(normalizeMask):normalizeMask(masks[k]);
 // Local normalized cross correlation tolerates video compression and fades.
 function corr(a,m,x,y,w,step=2,stride=1920){
  const h=m.length/w,left=x-(w-1)*step/2,top=y-(h-1)*step/2;
  let sum=0,sq=0,dot=0;
  for(let j=0,r=0;j<h;j++){
   const f=stride*Math.floor(top+j*step);
   for(let i=0;i<w;i++,r++){
    const p=f+Math.floor(left+i*step),v=a[p]+a[p+1]+a[p+stride]+a[p+stride+1];
    sum+=v;sq+=v*v;dot+=v*m[r];
   }
  }
  const variance=sq-sum*sum/m.length;
  return variance<16*7*7*m.length?0:dot/Math.sqrt(variance);
 }
 function find(a,m,x,y,w,dx,dy,step=2,stride=1){
  let best={score:0,x,y};
  for(let j=-dy;j<=dy;j+=stride)for(let i=-dx;i<=dx;i+=stride){
   const score=corr(a,m,x+i,y+j,w,step);
   if(score>best.score)best={score,x:x+i,y:y+j};
  }
  return best;
 }
 function locate(a,m,x,y,w,dx,dy,step=2){
  const first=find(a,m,x,y,w,dx,dy,step,2);
  if(first.score<.35)return null;
  return find(a,m,first.x,first.y,w,2,2,step);
 }
 function digit(a,x,y,clock,small=false){
  let refs=clock?masks.clock:masks.digits,score=0,other=0,value=-1;
  const detail=a.detail?.all||(small?a.detail?.top:a.detail?.bottom);
  const width=clock?14:11,step=small?1.42:2;
  for(let i=0;i<10;i++){
   const p=find(a,refs[i],x,y,width,2,1,step);
   let s=p.score;
   // Refine contenders in half-pixel steps using the original strokes.
   // Keep the broader match when compression has softened the digits.
   if(detail&&s>.45){
    const cx=2*(p.x-detail.x)+1,cy=2*(p.y-detail.y)+1;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
     s=Math.max(s,corr(detail.data,refs[i],cx+dx,cy+dy,width,2*step,detail.width));
   }
   if(s>score){other=score;score=s;value=i}else other=Math.max(s,other)
  }
  return {value,score,gap:score-other};
 }
 // During a countdown hold the webcast replaces T− with a white disk
 // and two dark bars. The six clock digits keep their usual spacing.
 let pauseShape='';
 for(let y=-11;y<=11;y++)for(let x=-11;x<=11;x++)
  pauseShape+=x*x+y*y<=86&&!(Math.abs(x)>=2&&Math.abs(x)<=3&&Math.abs(y)<=4)?'f':'0';
 const pauseMask=normalizeMask(pauseShape);
 function pauseMark(a,small){
  const step=small?1.42:2;
  const p=small?locate(a,pauseMask,52,89,23,24,18,step):locate(a,pauseMask,850,988,23,30,20);
  if(!p||p.score<.75)return null;
  const column=i=>{
   let sum=0;
   for(let j=-2;j<=2;j++)sum+=a[1920*(p.y+Math.round(j*step))+p.x+Math.round(i*step)];
   return sum/5;
  };
  const light=Math.min(column(0),column(-6),column(6));
  if(light<75||light-Math.max(column(-2.5),column(2.5))<Math.max(24,light*.17))return null;
  return p;
 }
 function time(a){
  for(let small of [false,true]){
   const step=small?1.42:2;
   const running=small?locate(a,masks.sign,60,90,20,22,14,step):locate(a,masks.sign,850,988,20,30,20);
   const xs=small?[34,55,89,110,144,165]:[40,69,116,145,191,220];
   const read=(p,offset)=>xs.map(x=>digit(a,p.x+x+offset,p.y-1+offset,true,small));
   const valid=digits=>digits?.every(q=>q.score>=.665&&q.gap>=.018);
   let pos=running,digits=pos?.score>=.53?read(pos,0):null;
   // A resized broadcast can stretch the gap to the final digits by
   // four pixels even with a crisp T+ marker. Require all six to agree
   // with one scale. Never lower the per-digit confidence threshold.
   if(!small&&running?.score>=.75&&(!valid(digits)||digits.some(d=>d.score<.82))){
    const weakest=ds=>Math.min(...ds.map(d=>d.score));
    for(const k of [1.02,.98]){
     const trial=xs.map(x=>digit(a,running.x+Math.round(x*k),running.y-1,true));
     if(valid(trial)&&weakest(trial)>.8&&(!valid(digits)||weakest(trial)>weakest(digits)+.06))digits=trial;
    }
   }
   const paused=!valid(digits);
   if(paused){
    pos=pauseMark(a,small);
    if(!pos)continue;
    digits=read(pos,1);
    if(!valid(digits))continue;
   }
   const s=digits.map(d=>d.value).join('');
   if(+s.slice(2,4)>=60||+s.slice(4)>=60)continue;
   const x=pos.x+(small?6:10),y=pos.y+(small?1:2),dy=small?3:4;
   const light=(x,y)=>a[1920*y+x]+a[1920*y+x+1];
   let cap=0,bg=0,bar=0;
   for(let i=-1;i<=1;i++){
    cap+=light(x+i,y-dy)+light(x+i,y+dy);
    bg+=light(x+i-dy,y-dy)+light(x+i+dy,y+dy);
    bar+=light(x+i-dy,y)+light(x+i+dy,y);
   }
   const sign=!paused&&cap-bg>Math.max(85,(bar-bg)*.35)?1:-1;
   return {value:sign*(3600*(+s.slice(0,2))+60*(+s.slice(2,4))+(+s.slice(4))),paused,small,x:pos.x,y:pos.y,quality:Math.min(...digits.map(q=>q.score))};
  }
  return null;
 }
 function label(a,x,alt,ox,oy){
  let p=locate(a,alt?masks.alt:masks.speed,x+ox,957+oy,alt?38:28,24,12);
  if(!p||p.score<.565)return null;
  if(alt&&find(a,masks.count,p.x,p.y,38,3,2).score>p.score-.06)return null;
  return p;
 }
 function gauge(a,p,alt){
  if(!p)return null;
  const x=p.x,y=p.y+31;
  let lo=255,hi=0;
  for(let i=-53;i<=53;i++)for(let j=-10;j<=10;j+=2){
   let v=a[1920*(y+j)+x+i];lo=Math.min(lo,v);hi=Math.max(hi,v);
  }
  if(hi-lo<42)return null;
  let width=0;
  for(let i=-54;i<=54;i++){
   let count=0;
   for(let j=-13;j<=13;j++)if(a[1920*(y+j)+x+i]>lo+(hi-lo)*.56)count++;
   if(count>=4)width=Math.max(Math.abs(i),width);
  }
  let best=null;
  for(let n=1;n<=(alt?4:5);n++)for(let point=0;point<=(alt&&n>1?1:0);point++){
   let half=(n-1)*11.125+(point?6:0)+8;
   if(Math.abs(half-width)>5.5)continue;
   if(point){
    const dx=Math.round(x+(n-2)*11.125);
    let light=0;
    for(let j=8;j<=14;j++)for(let i=-3;i<=3;i++)if(a[1920*(y+j)+dx+i]>lo+.34*(hi-lo))light++;
    if(light<5)continue;
   }
   let str='',quality=1,gap=1;
   for(let i=0;i<n;i++){
    const cx=x+(2*i-n+1)*11.125+(point?(i===n-1?6:-6):0);
    const d=digit(a,cx,y,false);
    if(point&&i===n-1)str+='.';
    str+=d.value;quality=Math.min(quality,d.score);gap=Math.min(gap,d.gap);
   }
   if(/^0\d/.test(str)||quality<.675||gap<.017||+str>(alt?5000:45000))continue;
   if(!best||quality>best.quality)best={value:+str,quality,decimal:!!point,x,y};
  }
  return best;
 }
 // Flight labels use the same thin typeface as the clock with much
 // smaller strokes. Generate anti-aliased templates once at load time.
 function flightTemplate(m,w,scale){
  const h=m.length/w,field=[];
  for(let j=-8;j<=8;j++)for(let i=-5;i<=5;i++){
   let total=0;
   for(let dy of [-.25,.25])for(let dx of [-.25,.25]){
    const x=(i+dx)/scale+(w-1)/2,y=(j+dy)/scale+(h-1)/2;
    const col=Math.floor(x),row=Math.floor(y);
    for(let u=col;u<=col+1;u++)for(let v=row;v<=row+1;v++){
     const pixel=u<0||u>=w||v<0||v>=h?m[0]:m[v*w+u];
     total+=pixel*(1-Math.abs(x-u))*(1-Math.abs(y-v));
    }
   }
   field.push(total);
  }
  const mean=field.reduce((s,v)=>s+v,0)/field.length;
  const norm=Math.sqrt(field.reduce((s,v)=>s+(v-mean)**2,0));
  return Float32Array.from(field,v=>(v-mean)/norm);
 }
 const flightGlyphs=masks.clock.map((m,i)=>[
  ...[.64,.68,.72,.80].map(scale=>flightTemplate(m,14,scale)),
  ...[.8,.9,1].map(scale=>flightTemplate(masks.digits[i],11,scale))
 ]);

 // At this size the 2 x 2 box filter used by the larger HUD digits
 // merges the open corners of a 6 or 9 into the neighbouring stroke.
 // Match native pixels, sharing the normalization across all candidates.
 function labelDigit(a,x,y){
  const best=flightGlyphs.map((_,value)=>({value,score:0}));
  const patch=new Float32Array(11*17);
  for(let cy=y-2;cy<=y+2;cy++)for(let cx=x-2;cx<=x+2;cx++){
   let sum=0,sq=0,k=0;
   for(let j=cy-8;j<=cy+8;j++)for(let i=cx-5;i<=cx+5;i++){
    const v=a[1920*j+i];
    patch[k++]=v;sum+=v;sq+=v*v;
   }
   const variance=sq-sum*sum/k;
   if(!(variance>49*k))continue;
   const norm=1/Math.sqrt(variance);
   for(let d=0;d<10;d++)for(const m of flightGlyphs[d]){
    let dot=0;
    for(let i=0;i<k;i++)dot+=patch[i]*m[i];
    if(dot*norm>best[d].score)best[d]={value:d,score:dot*norm,x:cx,y:cy};
   }
  }
  best.sort((a,b)=>b.score-a.score);
  return {...best[0],gap:best[0].score-best[1].score};
 }
 const countdownSix=normalizeMask('0000001454102977203a7620395950383850289830012100');
 function flightNumber(a,clock){
  if(!clock)return null;
  const label=clock.small?find(a,masks.flightLabel,clock.x+56,clock.y+48,76,6,4):
   find(a,masks.flightLabel,clock.x+98,clock.y+33,76,5,4);
  if(label.score<.53)return null;
  const x=label.x+87,y=label.y;
  const one=find(a,masks.flightOne,x-10,y,5,2,1);
  const tens=labelDigit(a,x-10,y),units=labelDigit(a,x,y);
  const number=tens.value*10+units.value;
  // The label's narrow 1 lacks the clock's baseline. Its dedicated
  // template can confirm it when the two full-size fonts are ambiguous.
  const narrow=tens.value===1&&one.score>=.86;
  const firstScore=narrow?Math.max(one.score,tens.score):tens.score;
  // Neither digit alone can select a mission. In particular, a leading
  // 2 and an ambiguous 8 must never load the Flight 16 reference.
  const generic=number>=10&&number!==15&&number!==16;
  if(generic&&label.score>=.7&&(narrow||tens.gap>=.045)&&units.gap>=.045&&
     firstScore>=.81&&units.score>=.81&&
     Math.abs(units.x-tens.x-10)<=1&&Math.abs(units.y-tens.y)<=1){
   clock.flightQuality=Math.min(label.score,firstScore,units.score);
   clock.flightBox={x:label.x-79,y:y-10,w:units.x-label.x+87,h:20};
   return number;
  }
  // Reject near ties even on the low-resolution templates, where
  // matching native pixels is less reliable than on a sharp label.
  const margin=units.score>=.81 ? .045 : .017;
  if(units.score>.67&&units.gap<margin)return null;
  if((tens.value!==1&&tens.score>.69)||(units.value!==5&&units.value!==6&&units.score>.67))return null;
  // Retain the captured small-label templates and specific checks for
  // Flights 15 and 16, including a positive match for countdown mode.
  const five=find(a,masks.flightFive,x,y,6,2,2);
  if(one.score<.52)return null;
  if(clock.small){
   // Only identify a positive match to the small Flight 16 label.
   // An ambiguous countdown must never select the Flight 15 recording.
   const six=find(a,countdownSix,x,y,6,2,2);
   if(label.score<.62||six.score<.82||six.score<five.score+.045)return null;
   clock.flightBox={x:label.x-73,y:label.y-9,w:169,h:19};
   // The compact countdown has a separate, positive 6-versus-5 match.
   // A weak narrow 1 alone should not discard that verified label.
   clock.countdownFlight=16;
   clock.flightQuality=Math.min(label.score,one.score,six.score);return 16;
  }
  const six=(masks.flightSix||[]).map(m=>find(a,m,x,y,6,2,2)).sort((a,b)=>b.score-a.score)[0];
  const mean=(u,v)=>{
   const p=(five.y+v)*1920+five.x+u;
   return (a[p]+a[p+1]+a[p+1920]+a[p+1921])/4;
  };
  const gap=mean(-4,2),top=mean(-4,-3),mid=mean(0,-1),right=mean(2,2);
  const contrast=(top+mid+right)/3-gap;
  const isFive=five.score>=.63&&contrast>=12&&gap<=right*.85+3;
  // Compare the Flight 16 webcast glyph and downsampled HUD variants
  // against the 5. Require a strong match and a clear margin.
  const isSix=six?.score>=.72&&six.score>=five.score+.045;
  const value=isSix?16:isFive?15:null;
  if(!value||units.score>=.81&&units.value!==value-10)return null;
  const digit=value===16?six:five;
  clock.flightBox={x:label.x-79,y:label.y-10,w:digit.x-label.x+87,h:20};
  clock.flightQuality=Math.min(label.score,one.score,digit.score);return value;
 }
 // The ship catch layout replaces SPEED with two mirrored arms. Measure
 // their long edges relative to the vertical in this graphic, independently
 // of the ship attitude dial. The altitude label is the local registration.
 // Compare the dotted inner ring against its own background. Exclude
 // the two vertical rails, which also turn white before capture.
 function catchRing(a,x,y){
  let sum=0,count=0;
  const peaks=[0,0,0,0];
  for(let j=-18;j<=18;j++)for(let i=-11;i<=11;i++){
   const r=i*i+j*j,light=a[1920*(y+j)+x+i];
   if(r<81){sum+=light;count++}
   if(i&&j&&r>=169&&r<=324){
    const k=(i>0?1:0)+(j>0?2:0);
    peaks[k]=Math.max(peaks[k],light);
   }
  }
  const background=sum/count;
  return Math.min(...peaks)>background+20&&peaks.reduce((x,y)=>x+y,0)>4*(background+30);
 }
 // Low-resolution tab captures can soften the dots or shift the
 // gauge anchor. Match the upper and lower arcs separately. Sample
 // only the central strip so neither bright vertical rail can vote.
 function ringPattern(a,x,y){
  for(let dy=-4;dy<=4;dy+=2)for(let dx=-3;dx<=3;dx++){
   const p=(y+dy)*1920+x+dx;
   let ok=true;
   for(const sign of [-1,1]){
    let count=0,total=0;
    for(let i=-9;i<=9;i++){
     const r=Math.round(Math.sqrt(16*16-i*i)),k=p+i,step=sign*1920;
     const peak=Math.max(a[k+(r-1)*step],a[k+r*step],a[k+(r+1)*step]);
     const contrast=peak-Math.max(a[k+(r-7)*step],a[k+(r+7)*step]);
     if(contrast>11)count++;
     total+=Math.min(45,contrast);
    }
    if(count<9||total<19*14){ok=false;break}
   }
   if(ok)return true;
  }
  return false;
 }
 function tower(a,q){
  const h=q.fields?.[1];
  if(!h||q.dual||q.right||q.fields[0]||!q.clock||q.clock.small||
     !(q.seconds>600&&q.alt!=null&&q.alt>=0&&q.alt<=5))return null;
  return armGraphic(a,h.x-164,h.y+29);
 }
 // In split coverage the arm icon sits beside Super Heavy's engine
 // dial. The opposite speed gauge is Starship's, even during a divert.
 function boosterTower(a,q){
  if(!q.clock||q.clock.small||q.seconds<240||q.seconds>600||
    q.fields[0]||q.fields[1]||!q.fields[2])return null;
  const match=armGraphic(a,1920-q.fields[2].x,q.clock.y+29);
  return match?.quality>=.78?match:null;
 }
 function armGraphic(a,origin,base){
  // Test a bright strip bounded by darker pixels on BOTH sides at each
  // station. A lone line, partial icon or the rim of a gauge is insufficient.
  const fit=(angle,dx,dy)=>{
   const rad=angle*Math.PI/180,s=Math.sin(rad),c=Math.cos(rad);
   let quality=0;
   for(const sign of [-1,1]){
    let score=0,support=0;
    for(let d=22;d<=57;d+=5){
     const u=10+19*c+d*s,y=base+dy+19*s-d*c;
     const sample=k=>a[1920*Math.round(y+k*s)+Math.round(origin+dx+sign*(u+k*c))];
     const dark=Math.max(sample(-13),sample(13));
     const contrast=Math.min(sample(-4),sample(0),sample(4))-dark;
     if(contrast>13)support++;
     score+=Math.max(0,Math.min(1,contrast/42));
    }
    if(support<6)return 0;
    quality+=score/16;
   }
   return quality;
  };
  let best=0,angle=0,dx=0,dy=0;
  function scan(lo,hi,step,x,y,r,stride){
   for(let deg=lo;deg<=hi;deg+=step)
    for(let i=x-r;i<=x+r;i+=stride)for(let j=y-r;j<=y+r;j+=stride){
     const value=fit(deg,i,j)-.001*(Math.abs(i)+Math.abs(j));
     if(value>best){best=value;angle=deg;dx=i;dy=j}
    }
  }
  scan(0,60,3,0,0,6,2);
  if(best<.42)return null;
  scan(Math.max(0,angle-4),Math.min(60,angle+4),1,dx,dy,2,1);
  if(best<.52)return null;
  // Registration on the fixed ALTITUDE label is steadier than the
  // hinge estimate when the rails light up.
  const circle=angle<=5&&(catchRing(a,origin,base-42)||
   ringPattern(a,origin,base-42));
  return {angle,x:origin+dx,y:base+dy,quality:best,circle};
 }
 // In the last few seconds the dark heat shield fills the sphere.
 // Follow its long highlight or the thin, bright rim visible during
 // the flip. Both need support along the length, away from the N tick.
 function landingEdge(a,icon){
  const {x,y}=icon;
  let best=0,angle=null;
  for(const rim of [false,true]){
   const length=rim?21:36;
   for(let d=rim?0:-32;d<=(rim?65:60);d++){
    const s=Math.sin(d*Math.PI/180),c=Math.cos(d*Math.PI/180);
    for(let offset=rim?-14:-3;offset<=(rim?-6:9);offset++){
     let score=0,count=0;
     for(let v=-length;v<=length;v+=3){
      const sample=k=>a[1920*Math.round(y-c*v+s*(offset+k))+Math.round(x+s*v+c*(offset+k))];
      const diff=rim?sample(0)-Math.max(sample(6),sample(-5)):
       (sample(-2)+sample(0)+sample(2))/3-(sample(9)+sample(12)+sample(-12)+sample(-11))/4;
      if(diff>(rim?14:10))count++;
      score+=Math.max(-.25,Math.min(1,diff/(rim?80:50)));
     }
     const value=rim?score/15-.15:score/25-.005*Math.abs(offset-5);
     if(count>=(rim?10:17)&&value>best){best=value;angle=d}
    }
   }
  }
  return best>=.30?angle:null;
 }
 // After separation Super Heavy's side view shares a slot with the
 // booster altitude gauge and, later, the tower opening graphic.
 function boosterAxis(a,q){
  if(!q.dual||!q.clock||q.clock.small||q.seconds<120||q.seconds>600||
     q.boosterArms||q.fields[1]||!q.fields[2])return null;
  const x=1920-q.fields[2].x,y=q.clock.y;
  // Fit the long axis inside the compass, excluding its rim and N.
  let n=0,X=0,Y=0,xx=0,yy=0,xy=0;
  for(let j=-54;j<=54;j++)for(let i=-54;i<=54;i++){
   if(i*i+j*j>54*54||a[(y+j)*1920+x+i]<136)continue;
   n++;X+=i;Y+=j;xx+=i*i;xy+=i*j;yy+=j*j;
  }
  if(n<380||n>2000||Math.hypot(X,Y)>15*n)return null;
  xx-=X*X/n;yy-=Y*Y/n;xy-=X*Y/n;
  if(Math.hypot(xx-yy,2*xy)<.85*(xx+yy))return null;
  const t=Math.atan2(2*xy,xx-yy)/2,c=Math.cos(t),s=Math.sin(t);
  const offset=(Y*c-X*s)/n;
  if(Math.abs(offset)>9)return null;
  const widths=[];
  for(let i=-55;i<=55;i++){
   let w=0;
   for(let j=-12;j<=12;j++){
    const u=x+Math.round(i*c-(j+offset)*s),v=y+Math.round(i*s+(j+offset)*c);
    if(a[v*1920+u]>=136)w++;
   }
   widths.push(w);
  }
  const lo=widths.findIndex(w=>w>=6),hi=widths.findLastIndex(w=>w>=6);
  const span=hi-lo+1;
  if(span<52||Math.abs(lo+hi-110)>24)return null;
  const section=(l,h)=>widths.slice(lo+Math.round(l*span),lo+Math.round(h*span))
    .filter(w=>w>=5&&w<=21).sort((a,b)=>a-b);
  if(section(0,1).length<.78*span)return null;
  const median=v=>v.length>=.1*span?v[Math.floor(v.length/2)]:null;
  const left=median(section(.07,.32)),right=median(section(.68,.93));
  const mid=median(section(.36,.64));
  if(!left||!right||!mid||mid<8||mid>17)return null;
  // The long chines widen the engine end. If the two ends are
  // indistinguishable, retain the detection without inventing a nose.
  const known=Math.abs(left-right)>=2&&Math.max(left,right)>=mid+1;
  const center=(lo+hi)/2-55;
  return {x:x+center*c-offset*s,y:y+center*s+offset*c,scale:span/108,
   angle:90+t*180/Math.PI-(right>left?180:0),known};
 }
 function read(a){
  const clock=time(a),ox=clock&&!clock.small?clock.x-850:0,oy=clock&&!clock.small?clock.y-988:0;
  const labels=[154,319,1599,1765].map((x,i)=>label(a,x,i%2,ox,oy));
  const fields=labels.map((p,i)=>gauge(a,p,i%2));
  if(!clock&&fields.filter(Boolean).length<2)return null;
  const [l,h,r,k]=labels,[ls,lh,rs,rh]=fields;
  const dual=!!((r||k)&&(l||h||r&&!k)),right=!dual&&!!(r||k);
  const v=right?rs:ls,z=right?rh:lh;
  const q={flight:flightNumber(a,clock),flightQuality:clock?.flightQuality,seconds:clock?.value??null,speed:v?.value??null,alt:z?.value??null,dual,right,
    rs:dual?rs?.value??null:null,rh:dual?rh?.value??null:null,hasDecimal:!!z?.decimal,rhDecimal:dual&&!!rh?.decimal,
    quality:Math.min(...[clock,...fields].filter(Boolean).map(q=>q.quality)),
    icon:dual||!labels.some(Boolean)?null:{x:right?319+Math.round((1599-(r?.x??1599))*.8):1599+Math.round((154-(l?.x??154))*.8),y:(r||l||h||k).y+31},
    fields,clock};
  q.arms=tower(a,q);
  q.boosterArms=boosterTower(a,q);
  if(q.boosterArms){
   q.dual=true;q.right=false;q.icon=null;
   q.speed=q.alt=null;
  }
  q.boosterIcon=boosterAxis(a,q);
  q.engines=Engines.read(a,q);
  return q;
 }
 // Sample across the middle of the hull, avoiding the tip, engine
 // skirt and flaps. The bright band is the exposed steel in the icon.
 // Its width and offset constrain the visible side, not absolute roll.
 function faceEstimate(a,match){
  const theta=match.deg*Math.PI/180,s=Math.sin(theta),c=Math.cos(theta);
  const profile=[];
  for(let j=-13;j<=13;j++){
   let sum=0;
   for(let i=-18;i<=18;i+=2){
    const x=Math.round(match.x+i*(match.scale??1)*s+j*c),y=Math.round(match.y-i*(match.scale??1)*c+j*s);
    sum+=a[y*1920+x];
   }
   profile.push(sum/19);
  }
  const bg=(profile[0]+profile[1]+profile[25]+profile[26])/4;
  const peak=Math.max(...profile);
  if(peak-bg<65)return null;
  const lit=profile.map(v=>v>bg+.52*(peak-bg));
  const l=lit.indexOf(true),r=lit.lastIndexOf(true);
  if(l<1||r>25||r-l<3||r-l>19||lit.slice(l,r+1).includes(false))return null;
  // 9 m cylinder, 52 m ship, approximately 100 pixels long in the HUD.
  // The tile boundary sits 1.2 m above the model's lateral midplane.
  const offset=(l+r)/2-13;
  const width=(r-l+1)/17.3;
  if(Math.abs(offset)<1.5&&width<.8)return null;
  const tilt=Math.acos(Math.max(-1,Math.min(1,2*width-1)))-Math.asin(1.2/4.5);
  return Math.abs(offset)<1.5?0:Math.sign(offset)*Math.max(0,tilt)*180/Math.PI;
 }
 // A shortened ship may match both rotated templates. The exposed
 // steel stops short of the dark tip, and the skirt is wider. Require
 // both independent cues to agree around the center of the HUD sphere.
 function hullEnds(a,x,y,deg){
  const t=deg*Math.PI/180,s=Math.sin(t),c=Math.cos(t),w=[];
  for(let i=-58;i<=58;i++){
   let n=0;
   for(let j=-11;j<=11;j++){
    if(a[1920*Math.round(y-i*c+j*s)+Math.round(x+i*s+j*c)]>141)n++;
   }
   w.push(n);
  }
  const l=w.findIndex(n=>n>=5),r=w.findLastIndex(n=>n>=5);
  if(l<2||r>114||r-l<46||r-l>101||w.slice(l,r+1).some(n=>n<3))return null;
  const offset=(l+r)/2-58;
  const sum=(start)=>w.slice(start,start+9).reduce((a,b)=>a+b,0);
  const taper=sum(r-8)-sum(l);
  if(Math.abs(offset)<2.5||Math.abs(offset)>11||Math.abs(taper)<9||taper*offset<=0)return null;
  return offset>0?deg+180:deg;
 }
 // In shadow the steel can be darker than the usual absolute
 // cutoff. Compare each cross-section with the pixels beside it.
 // A sustained body and a wider skirt must agree across both ends.
 function dimEnds(a,fit){
  const t=fit.deg*Math.PI/180,s=Math.sin(t),c=Math.cos(t);
  const widths=[];
  for(let i=-49;i<=49;i++){
   const sample=j=>a[Math.round(fit.y-i*c+j*s)*1920+Math.round(fit.x+i*s+j*c)];
   const bg=(sample(-16)+sample(-14)+sample(14)+sample(16))/4;
   const core=(sample(-2)+sample(0)+sample(2))/3;
   if(core-bg<18||core>154){widths.push(0);continue}
   let width=0;
   for(let j=-11;j<=11;j++)if(sample(j)>bg+.48*(core-bg))width++;
   widths.push(width);
  }
  const mid=widths.slice(34,65);
  if(mid.filter(w=>w>=6&&w<=21).length<27)return null;
  let l=49,r=49;
  while(l>1&&Math.max(widths[l-1],widths[l-2])>=5)l--;
  while(r<97&&Math.max(widths[r+1],widths[r+2])>=5)r++;
  if(r-l<48||r-l>95||Math.abs(l+r-98)>24)return null;
  const mean=v=>v.reduce((x,y)=>x+y,0)/v.length;
  const left=mean(widths.slice(l,l+12)),right=mean(widths.slice(r-11,r+1));
  if(Math.max(left,right)<12||Math.abs(left-right)<4||
    Math.max(left,right)<1.4*Math.min(left,right))return null;
  return {x:Math.round(fit.x+s*((l+r)/2-49)),y:Math.round(fit.y-c*((l+r)/2-49)),
   deg:fit.deg+(right>left?180:0),scale:(r-l)/100};
 }
 // Compare both wing stations and the cylindrical mid-body independently.
 // Pixel distances follow the projected length, not the apparent width.
 // The bright profile can disappear over the tiles or behind the sphere.
 function hullProfile(a,match){
  const r=match.deg*Math.PI/180,s=Math.sin(r),c=Math.cos(r),scale=match.scale||1;
  const widths=[],edges=[];
  for(let i=-48;i<=48;i+=2){
   const row=[];
   for(let j=-16;j<=16;j++){
    const x=Math.round(match.x+i*scale*s+j*c),y=Math.round(match.y-i*scale*c+j*s);
    row.push(a[y*1920+x]);
   }
   const back=(row[0]+row[1]+row[31]+row[32])/4;
   const high=Math.max(...row),cut=back+.48*(high-back);
   let width=0;
   if(high-back>=52)for(const v of row)if(v>cut)width++;
   widths.push(width);
   if(Math.abs(i)<=16&&width>=4&&width<=20){
    const lo=row.findIndex(v=>v>cut),hi=row.findLastIndex(v=>v>cut);
    if(hi-lo+1===width)edges.push((lo+hi)/2-16);
   }
  }
  const mean=(i,j)=>widths.slice(i,j).reduce((a,b)=>a+b,0)/(j-i);
  const aft=mean(0,11),middle=mean(16,33),forward=mean(38,49);
  const solid=middle>=4&&middle<22&&Math.min(aft,forward)>2&&
   widths.slice(8,41).filter(v=>v>=3).length>=30;
  const stable=edges.length>=12&&Math.max(...edges)-Math.min(...edges)<=4;
  return {aft,middle,forward,solid,stable};
 }
 // Before the flip the full body is bright, but its projected length
 // can be half the nominal length. Recover an undirected axis if the
 // template misses a compressed frame. Stay inside the compass ticks.
 function approachAxis(a,q){
  const angle=bodyAxis(a,q);
  if(angle!=null)return angle;
  const {x,y}=q.icon;
  let n=0,X=0,Y=0,xx=0,yy=0,xy=0;
  for(let j=-37;j<=37;j++){
   const row=(y+j)*1920+x;
   if(a[row-60]>135&&a[row+60]>135)continue; // Video player progress line
   for(let i=-37;i<=37;i++){
    if(i*i+j*j>37*37||a[row+i]<135)continue;
    n++;X+=i;Y+=j;xx+=i*i;yy+=j*j;xy+=i*j;
   }
  }
  if(n<100||n>1350||Math.hypot(X,Y)>15*n)return null;
  xx-=X*X/n;yy-=Y*Y/n;xy-=X*Y/n;
  const span=Math.hypot(xx-yy,2*xy);
  if(span<.53*(xx+yy)||span<68*n)return null;
  q.axisScale=Math.min(1,Math.sqrt(6*(xx+yy+span)/n)/100);
  return 90+Math.atan2(2*xy,xx-yy)*90/Math.PI;
 }
 // A line alone cannot distinguish nose and tail. Match the narrow nose,
 // aft flaps and broad base at both ends, testing a full circle of rotations.
 // Foreshortened or ambiguous icons deliberately yield no new attitude.
 function orientation(a,q){
  // Resolve the sign in the continuous landing flip plane. A bright
  // engine skirt can otherwise be mistaken for a nose on the left.
  if(q?.icon&&!q.right&&!q.dual&&q.seconds>1000&&Number.isFinite(q.alt)&&q.alt<=5){
   // In belly flight the axis can point down-right on the tilted
   // compass. The near-vertical edge search clips it to the wrong end.
   if(q.alt>1){
    const body=approachAxis(a,q);
    if(body==null)return null;
    const forward=(body+360)%180;
    if(forward<45||forward>165)return null;
    q.landingAxis=true;q.face=null;q.projectedAxis=false;
    return forward;
   }
   const edge=landingEdge(a,q.icon);
   const hull=edge==null||edge>=58?bodyAxis(a,q):null;
   if(edge==null&&hull==null)return null;
   const angle=hull==null?edge:(hull+396)%180-36;
   q.landingAxis=true;q.face=null;q.projectedAxis=false;
   return angle;
  }
  return bodyAxis(a,q);
 }
 function bodyAxis(a,q){
  if(!q?.icon)return null;
  const refs=q.right?masks.stack:masks.ship;
  function score(deg,x,y,scale=1,width=scale){
   let rad=deg*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
   let sum=0,sq=0,dots=[0,0,0],k=0;
   for(let i=-54;i<=54;i+=2)for(let j=-16;j<=16;j+=2){
    let p=1920*Math.round(y-i*scale*c+j*width*s)+Math.round(x+i*scale*s+j*width*c);
    let v=a[p]+a[p+1]+a[p+1920]+a[p+1921];
    sum+=v;sq+=v*v;
    for(let n=0;n<refs.length;n++)dots[n]+=v*refs[n][k];
    k++;
   }
   const variance=sq-sum*sum/k;
   return variance<16*4*4*k?0:Math.max(...dots)/Math.sqrt(variance);
  }
  let {x,y}=q.icon;
  q.face=null;q.resolvedEnds=false;q.projectedAxis=false;q.axisScale=null;q.hull=null;
  const entry=!q.right&&(q.postBurn||q.seconds>1000&&Number.isFinite(q.alt)&&q.alt<100);
  // The speed dial can shift independently of the attitude sphere.
  // Use the clock and left gauge as two anchors for an alternative
  // center. Retain the original registration for other HUD layouts.
  const centers=[x];
  let centerX=null;
  if(!entry&&!q.right&&q.clock&&!q.clock.small&&Number.isFinite(q.fields?.[0]?.x)){
   const estimate=Math.round(q.clock.x+749*(q.clock.x-q.fields[0].x)/696);
   if(Math.abs(estimate-1599)<=32){
    centerX=estimate;
    if(Math.abs(estimate-x)>4)centers.unshift(estimate);
   }
  }
  let best={value:0,deg:0};
  if(!entry)for(const center of centers){
   for(let deg=-180;deg<180;deg+=6){
    const value=score(deg,center,y);
    if(value>best.value)best={value,deg,center};
   }
   if(best.value>.86)break;
  }
  // A level ship viewed nearly end-on can fail the full-length
  // template even in orbit. Use the same depth-aware search then.
  const shortOrbit=!entry&&!q.right&&q.seconds>=(q.flight===15?489:488)&&
    q.alt>=100&&best.value<.55;
  if(!shortOrbit)x=best.center??x;
  // During entry the projected length shrinks much more than the
  // width. A uniform scale can reverse the matched ends of the ship.
  if(entry||shortOrbit){
   let axis={value:0};
   for(let d=-180;d<180;d+=6){
    for(const s of [.46,.62,.8,1]){
     const value=score(d,x-4,y,s,1);
     if(value>axis.value)axis={value,d,s};
    }
   }
   if(axis.value<.43)return null;
   function search(angle){
    let top={value:0},level={score:0};
    for(let d=angle-7;d<=angle+7;d+=2){
     const length=Attitude.levelLength(d);
     for(let i=-8;i<=2;i+=2)for(let j=-4;j<=4;j+=2){
      for(const s of [axis.s-.06,axis.s,axis.s+.06]){
       const value=score(d,x+i,y+j,s,1);
       if(value>top.value)top={value,d,s,x:x+i,y:y+j};
      }
      // Same camera, width, registration range and hull templates.
      // Only the length is constrained by the projected local horizon.
      const flat=score(d,x+i,y+j,length,1);
      if(flat>level.score)level={score:flat,length,d};
     }
    }
    return {...top,level};
   }
   const one=search(axis.d),two=search(axis.d+180);
   const match=one.value>two.value?one:two;
   if(match.value<.65)return null;
   q.projectedAxis=true;
   q.axisScale=match.s;
   const fit={...match,deg:match.d,scale:match.s};
   const hull=hullProfile(a,fit),margin=Math.abs(one.value-two.value);
   const level=match.level;
   if(shortOrbit&&(level.score<.73||match.value-level.score>.028||Math.abs(level.length-match.s)>.21))return null;
   q.hull={...hull,score:match.value,margin,scale:match.s,level};
   q.icon={x:match.x,y:match.y};
   // Trust a direction only if the complete silhouette and wing widths
   // agree even when the projected fuselage is short.
   q.resolvedEnds=hull.solid&&match.value>.74&&(margin>.064||margin>.03&&hull.aft>hull.forward*1.75)&&
    hull.aft>hull.forward+Math.max(1.5,.16*hull.middle);
   if(!hull.solid)return null;
   q.hull.endsKnown=q.resolvedEnds;
   if(q.resolvedEnds&&hull.stable&&match.s>=.55)q.face=faceEstimate(a,fit);
   // A shortened, unresolved profile still measures an undirected axis.
   return ((match.d+540)%360)-180;
  }
  if(best.value<.42)return null;
  function refine(angle){
   let v={value:-1};
   for(let d=angle-5;d<=angle+5;d++)for(let i=-2;i<=2;i+=2)for(let j=-2;j<=2;j+=2){
    let r=score(d,x+i,y+j);
    if(r>v.value)v={deg:d,value:r,x:x+i,y:y+j};
   }
   for(let f of [.80,.90,1.08]){
    const r=score(v.deg,v.x,v.y,f);
    if(r>v.value){v.value=r;v.scale=f}
   }
   return v;
  }
  const one=refine(best.deg),two=refine(best.deg+180);
  const nose=one.value>=two.value?one:two;
  if(nose.value<.59)return null;
  const margin=Math.abs(one.value-two.value);
  if(!q.right)q.hull={...hullProfile(a,nose),score:nose.value,margin};
  if(!q.right&&q.alt>=100&&q.seconds>140&&centerX!=null&&nose.value>=.67){
   const end=hullEnds(a,centerX,y,nose.deg);
   if(end!=null&&(end===nose.deg||margin<.115)){
    q.icon={x:centerX,y};
    q.resolvedEnds=true;
    q.face=faceEstimate(a,{...q.icon,deg:end})??faceEstimate(a,{...nose,deg:end});
    return ((end+540)%360)-180;
   }
  }
  if(!q.right&&q.alt>=100&&q.seconds>=488&&margin<.07&&nose.value>=.62){
   const end=dimEnds(a,nose);
   if(end){
    q.icon={x:end.x,y:end.y};q.axisScale=end.scale;
    q.resolvedEnds=true;
    return ((end.deg+540)%360)-180;
   }
  }
  if(!q.right&&margin<.034)return null;
  q.icon={x:nose.x,y:nose.y};
  if(!q.right&&nose.value>=.755&&margin>=.07&&
     (margin>=.11||!nose.scale||nose.scale>=.9)&&q.seconds>140&&q.alt>=100){
   q.face=faceEstimate(a,nose);
  }
  return ((nose.deg+540)%360)-180;
 }
 return {read,orientation,flightNumber,tower,boosterAxis};
})();
// Coordinates are relative to the engine diagram, in 1080p HUD pixels.
// Bit order is screen order within each ring, not Raptor serial numbers.
const Engines=(()=>{
 const radians=Math.PI/180;
 const circle=(count,r,angle,size)=>Array.from({length:count},(_,i)=>{
  const a=(angle+i*360/count)*radians;
  return [r*Math.sin(a),-r*Math.cos(a),size];
 });
 const layouts={ship:[...circle(3,9.5,0,5.5),...circle(3,31,60,14)],
  booster:[...circle(3,9.5,60,5.5),...circle(10,25.5,18,5.5),...circle(20,43,9,5.5)]};
 function scan(a,kind,cx,cy){
  const px=(x,y)=>a[Math.round(y)*1920+Math.round(x)];
  // A complete inner circle distinguishes this dial from attitude,
  // speed, altitude, map, and frames where graphics have disappeared.
  let score=0,x,y;
  const probes=circle(28,1,0,1);
  for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++){
   let s=0;
   for(const [dx,dy] of probes){
    const at=r=>px(cx+i+dx*r,cy+j+dy*r);
    if(Math.max(at(57),at(58))-Math.max(at(53),at(62))>=10)s++;
   }
   if(s>score){score=s;x=cx+i;y=cy+j}
  }
  if(score<21)return null;
  const layout=layouts[kind];
  let mask=0,known=0,support=0;
  for(const [i,[dx,dy,r]] of layout.entries()){
   const mean=k=>probes.reduce((s,[u,v])=>s+px(x+dx+r*k*u,y+dy+r*k*v),0)/probes.length;
   const core=mean(.4),edge=mean(.9),back=mean(1.35);
   if(core>155&&core-back>70&&edge-back>22){
    mask+=2**i;known+=2**i;support++;
   }else if(core<115&&Math.abs(core-back)<80){
    known+=2**i;
    if(edge-core>10||core-back>22)support++;
   }
  }
  if(!support||!known)return null;
  // Report only the illuminated fraction of the 240-degree arc.
  // Its conversion to usable propellant mass is not established.
  const arc=Array.from({length:120},(_,i)=>{
   const t=(-119+2*i)*radians;
   const at=r=>px(x+r*Math.sin(t),y-r*Math.cos(t));
   const v=Math.max(at(66),at(67),at(68));
   return v>155&&v-at(62)>70;
  });
  let errors=arc.filter(Boolean).length,best=errors,cut=0;
  for(let i=0;i<arc.length;i++){
   errors+=arc[i]?-1:1;
   if(errors<best){best=errors;cut=i+1}
  }
  const out={[kind+'Lit']:mask,[kind+'Known']:known};
  if(best<=4)out[kind+'Ring']=Math.round(100*cut/120);
  return out;
 }
 function read(a,q){
  if(!q.clock||q.clock.small||!q.fields.some(Boolean))return null;
  const [l,h,r,k]=q.fields;
  const ref=l||h||r||k,y=ref.y+2;
  const shift=((k?.x-1765)||(r?.x-1599)||(154-l?.x)||(319-h?.x)||0);
  if(Math.abs(shift)>24)return null;
  const booster=q.dual||q.right?scan(a,'booster',155-shift,y):null;
  const ship=!q.right?scan(a,'ship',1765+shift,y):null;
  return ship||booster?{...ship,...booster}:null;
 }
 // Flight 15's published result confirms one missed relight out of
 // 33 during boostback. Only identify a slot when the whole array is
 // visible and precisely one is dark, away from ignition and shutdown.
 function missed(p){
  const t=p?.met??p?.t;
  if(p?.flight!==15||!(t>=150&&t<179)||p.boosterKnown!==2**33-1)return -1;
  const slot=Math.log2(p.boosterKnown-p.boosterLit);
  return Number.isInteger(slot)?slot:-1;
 }
 function draw(p){
  const host=$('engineReadout');
  const failed=missed(p);
  const key=failed+':'+['booster','ship'].map(k=>[p?.[k+'Lit'],p?.[k+'Known'],p?.[k+'Ring']].join('/')).join('|');
  if(host.dataset.key===key)return;
  host.dataset.key=key;
  let html='';
  for(const kind of ['booster','ship']){
   const known=p?.[kind+'Known'],lit=p?.[kind+'Lit'],ring=p?.[kind+'Ring'];
   const title=kind==='ship'?'Ship':'Booster';
   const level=Number.isInteger(ring)&&ring>=0&&ring<=100?'<small>Propellant: '+ring+'%</small>':'';
   if(!known||!Number.isSafeInteger(lit)){
    if(level)html+='<span><span>'+title+level+'</span></span>';
    continue;
   }
   const layout=layouts[kind];
   let count=0,seen=0;
   const dots=layout.map(([x,y,r],i)=>{
    const valid=Math.floor(known/2**i)%2,on=valid&&Math.floor(lit/2**i)%2;
    seen+=valid;count+=on;
    return '<circle cx="'+x+'" cy="'+y+'" r="'+(r-.8)+'" class="'+(on?'lit':kind==='booster'&&i===failed?'failed':valid?'off':'unknown')+'"/>';
   }).join('');
   html+='<span><svg viewBox="-60 -60 120 120" aria-hidden="true"><circle r="58"/>'+dots+'</svg><span>'+title+
    '<b>'+count+'/'+layout.length+' lit</b>'+(kind==='booster'&&failed>=0?'<small class="failure">Failed relight</small>':'')+(seen<layout.length?'<small>'+(layout.length-seen)+' unclear</small>':'')+level+'</span></span>';
  }
  host.innerHTML=html;
  host.hidden=!html;
 }
 return {read,draw,layouts,missed};
})();
