import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const source=file=>readFile(new URL('../tracker/deck/'+file,import.meta.url),'utf8');
const [hud,raw]=await Promise.all(['hud.js','glyphs.json'].map(source));
const HUD=Function(hud.replace('__DIGITS__',()=>raw)+';return HUD')();
const glyphs=JSON.parse(raw);
const W=1920;
const clock=()=>({x:850,y:988});
function frame(id,font='clock',scale=.69,shift=0){
 const a=new Uint8Array(W*1080);
 const mask=glyphs.flightLabel;
 for(let j=0;j<8;j++)for(let i=0;i<76;i++){
  const p=(1014+j*2)*W+873+i*2,v=parseInt(mask[j*76+i],16)*17;
  a[p]=a[p+1]=a[p+W]=a[p+W+1]=v;
 }
 // Area-sample at 25 subpixel offsets independently of the HUD reader.
 const w=font==='clock'?14:11,h=glyphs[font][0].length/w;
 for(const [i,d] of [...String(id)].entries()){
  const m=glyphs[font][d],cx=1025+10*i+shift,cy=1021;
  for(let j=-8;j<=8;j++)for(let k=-5;k<5;k++){
   let sum=0;
   for(let v=-2;v<=2;v++)for(let u=-2;u<=2;u++){
    const x=Math.floor((k+u/5)/scale+w/2),y=Math.floor((j+v/5)/scale+h/2);
    if(x>=0&&x<w&&y>=0&&y<h)sum+=parseInt(m[x+w*y],16);
   }
   a[(cy+j)*W+cx+k]=Math.round(sum*17/25);
  }
 }
 return a;
}
for(const [font,s,dx] of [['clock',.69,0],['digits',.83,1]]){
 for(let id=10;id<=99;id++){
  const p=clock(),flight=HUD.flightNumber(frame(id,font,s,dx),p);
  assert.equal(flight,id,'Incorrect mission for '+font+' '+id);
  if(id!==15&&id!==16)assert(p.flightQuality>=.7&&p.flightBox.w>100);
 }
}
const damaged=frame(18);
for(let y=1013;y<=1029;y++)damaged.fill(0,y*W+1030,y*W+1040);
assert.equal(HUD.flightNumber(damaged,clock()),null);
const noLabel=frame(27);
for(let y=1013;y<=1029;y++)noLabel.fill(0,y*W+870,y*W+1020);
assert.equal(HUD.flightNumber(noLabel,clock()),null);
assert.equal(HUD.flightNumber(frame(29),null),null);
for(const [first,second] of [[13,14],[13,15],[13,16],[14,15],[14,19],[18,19]]){
 const a=frame(first),b=frame(second);
 for(let j=1013;j<=1029;j++)for(let i=1030;i<1040;i++){
  const k=j*W+i;
  a[k]=(a[k]+b[k])/2;
 }
 assert.equal(HUD.flightNumber(a,clock()),null,`Ambiguous ${first}/${second} must not select a mission`);
}
console.log('Two-digit flight labels, archive isolation and damaged HUD checks passed.');

// Optional validation on the normalized webcast captures. These files
// stay outside the deployed tracker.
if(process.argv[2]){
 const frames=async(name,flight)=>{
  const q=HUD.read(await readFile(join(process.argv[2],name)));
  assert.equal(q?.flight??null,flight,name);
 };
 const f15='p0 a13 p1 p2 a14 a15 p3 p4 a16 a17 p5 p6 a0 p7 a1 a2 a3 a4 a5 a6 p8 a9 a10 a11 g0 g1 g2 g3 g4 g5 g6 g7 g8';
 for(const file of f15.split(' '))await frames(file+'.norm',15);
 for(const t of [10660,10830,10960,11015,11053,11133,11170,11207,11225])await frames(t+'.f16',16);
 // These captures say STARSHIP FLIGHT TEST without a flight number.
 for(const t of [839,881,923,965,997,1036,1084,1132,1180])await frames('F13x'+t+'.norm',null);
 for(const t of [732,776,810,958])await frames('F14x'+t+'.norm',14);
 // No readable mission clock in the remaining captures.
 for(const t of [690,854,900])await frames('F14x'+t+'.norm',null);
 console.log('33 Flight 15, 9 Flight 16 and 16 older webcast frames passed.');
}
