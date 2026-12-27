// No output signal. Downmix the selected tab and resample to mono 16 kHz.
// Windows overlap to preserve words spanning a boundary.
class WebcastFrames extends AudioWorkletProcessor {
 constructor(){
  super();
  this.samples=new Float32Array(16000*6);
  this.port.onmessage=()=>this.reset();
  this.reset();
 }
 reset(){this.index=this.phase=this.sum=this.count=0}
 process(inputs){
  const channels=inputs[0];
  if(!channels.length)return true;
  for(let i=0;i<channels[0].length;i++){
   for(const c of channels)this.sum+=c[i];
   this.count+=channels.length;
   this.phase+=16000;
   if(this.phase<sampleRate)continue;
   this.phase-=sampleRate;
   this.samples[this.index++]=this.sum/this.count;
   this.sum=this.count=0;
   if(this.index===this.samples.length){
    let energy=0;
    for(const s of this.samples)energy+=s*s;
    if(energy>this.index*.000001){
     const pcm=this.samples.slice();
     this.port.postMessage(pcm,[pcm.buffer]);
    }
    this.samples.copyWithin(0,4*16000);
    this.index=2*16000;
   }
  }
  return true;
 }
}
registerProcessor('webcast-frames',WebcastFrames);
