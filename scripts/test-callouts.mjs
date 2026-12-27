import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const [script,capture,worker,processor,template]=await Promise.all(
 ['tracker/deck/callouts.js','tracker/deck/cast.js','tracker/deck/speech.js','tracker/deck/audio-frame.js','worker/runtime-template.js']
 .map(f=>readFile(new URL('../'+f,import.meta.url),'utf8')));
const plan=await readFile(new URL('../tracker/deck/forecast.js',import.meta.url),'utf8');
const consoleSource=await readFile(new URL('../tracker/deck/console.js',import.meta.url),'utf8');
const deps=plan.split('let forecastRows')[0]+';const finite=Number.isFinite;'+consoleSource.split('\n').find(l=>l.startsWith('const met='));
const dom={},$=key=>dom[key]??={checked:false,hidden:true,textContent:''};
let context,workerInstance,node,source,now=0;
class TestWorker{
 constructor(){workerInstance=this}
 postMessage(msg){this.last=msg}
 emit(data){this.onmessage({data})}
 terminate(){this.terminated=true}
}
class AudioContext{
 constructor(){context=this;this.state='running';this.sampleRate=48000;this.audioWorklet={addModule:async()=>{}}}
 async resume(){}async close(){this.closed=true}
 createMediaStreamSource(stream){source=stream.tracks;return {connect(){},disconnect(){}}}
}
class Worklet{constructor(){node=this;this.port={postMessage(){}}}connect(){}disconnect(){}}
class MediaStream{constructor(tracks){this.tracks=tracks}}
const api=Function('$','Worker','AudioContext','AudioWorkletNode','MediaStream','performance',deps+';'+script+';return Callouts')($,TestWorker,AudioContext,Worklet,MediaStream,{now:()=>now});
const track=surface=>({readyState:'live',getSettings(){return {displaySurface:surface}},listeners:{},addEventListener(name,f){this.listeners[name]=f},stop(){this.readyState='ended'}});
const sharing=(surface,count=1)=>{
 const video=track(surface),audio=Array.from({length:count},()=>track());
 return {video,audio,getVideoTracks:()=>[video],getAudioTracks:()=>audio,addEventListener(){}};
};
assert.doesNotMatch([script,capture,worker,processor].join(''),/getUserMedia|\.webkitSpeechRecognition|new SpeechRecognition|MediaRecorder|sendBeacon/);
assert.match(template,/Permissions-Policy':\s*'microphone=\(\)'/);
for(const k of ['systemAudio','windowAudio','selfBrowserSurface'])assert(capture.includes(k+":'exclude'"));
assert.match(capture,/surfaceSwitching:wanted\?'exclude'/);
assert.match(capture,/video.srcObject=wanted\?new MediaStream\(s.getVideoTracks\(\)\)/);
for(const [speech,expected] of [
 ['The booster is diverting offshore.','Booster divert'],['Super Heavy will divert to the Gulf.','Booster divert'],
 ['We have a scrub for today.','Launch scrub'],['Hold, hold, hold!','Countdown hold'],
 ['We are standing down from this attempt.','Launch scrub'],['No go for the catch.','Catch abort'],
 ['If the booster is diverting offshore, this is what we would see.',null],
 ['No divert commanded.',null],['The booster is not diverting.',null],
 ['We scrubbed yesterday.',null],['On Flight 15 the booster diverted.',null],['They could divert to the ocean.',null],
 ['Nominal orbit insertion, go for catch.',null],['Remember we had a scrub?',null]
])assert.equal(api.classify(speech),expected,speech);
for(const [speech,expected] of [
 ['Approaching the early Hawaii return check.','Early Hawaii · return check approaching'],
 ['We are coming up on our mid-Chile check.','Mid Chile · return check approaching'],
 ['Final Hawai’i return check.','Final Hawaii · return check'],
 ['Go for the early Hawaii return check.','Early Hawaii · return check'],
 ['We are GO to continue in orbit.','GO to continue in orbit'],
 ['Go to continue past the early Hawaii return check.','Early Hawaii · GO to continue in orbit'],
 ['Mid Chile return check. Go for another orbit.','Mid Chile · GO to continue in orbit'],
 ['We are targeting a splashdown off the coast of Chile.','Return confirmed · Chile'],
 ['We have committed to a final Hawaii return.','Return confirmed · Final Hawaii'],
 ['Starship is diverting to Hawaii.','Return confirmed · Hawaii'],
 ['Starship will splash down near Chile.','Return confirmed · Chile'],
 ['We have ignition for the de-orbit burn.','Deorbit burn started'],
 ['Starship has begun its deorbit burn.','Deorbit burn started'],
 ['The deorbit burn is underway.','Deorbit burn started'],
 ['The deorbit burn will start in ten seconds.',null],
 ['Go for deorbit burn.',null],
 ['If we divert to Hawaii we would land in the ocean.',null],
 ['No-go for a return to Chile.',null],
 ['Are we targeting a splashdown off Chile?',null],
 ['No go to continue in orbit.',null],
 ['We have not started the deorbit burn.',null],
 ['The team discussed a deorbit burn.',null],
 ['The final Hawaii return check was completed earlier.',null],
 ['We are passing over Hawaii.',null],
 ['Hawaii and Chile are available as landing sites.',null],
 ['Starship is go for orbital insertion.',null],
 ['No decision has been made on returning to Hawaii.',null],
 ['We are standing down from the early Hawaii return.',null]
])assert.equal(api.classify(speech),expected,speech);
assert.match(api.classify('Starship has started its real orbit burn.',77728,16),/Possible deorbit burn/);
assert.equal(api.classify('Starship has started its real orbit burn.',5256,16),null);
assert.equal(api.classify('Starship has started its real orbit burn.',77728,15),null);
assert.equal(api.classify('Go for the orbit burn.',77728,16),null);
assert.equal(api.classify('We are go to continue in orbit',25371,16),'Mid Chile · GO to continue in orbit');
assert.equal(api.classify('We are go to continue in orbit',25371,15),'GO to continue in orbit');
assert.equal(api.classify('We are go to continue in orbit',25371,null),'GO to continue in orbit');
assert.equal(api.classify('The ship is diverting offshore',5256,16),'Ship divert');
assert.equal(api.classify('The ship is diverting to Hawaii',25373,16),'Return confirmed · Hawaii');
assert.equal(api.parse('Starship is diverting to Chile. Deorbit burn started.').length,2);
for(const [surface,count,optIn] of [['browser',1,false],['monitor',1,true],['window',1,true],[undefined,1,true],['browser',0,true],['browser',2,true]]){
 const s=sharing(surface,count);$('webcastAudio').checked=optIn;
 await api.start(s,optIn);
 assert.equal(workerInstance,undefined);assert.equal(context,undefined);
 assert(s.audio.every(t=>t.readyState==='ended'));assert.equal(s.video.readyState,'live');
}
$('webcastAudio').checked=true;
const s=sharing('browser');await api.start(s,true);
workerInstance.emit({ready:true});assert.deepEqual(source,[s.audio[0]]);
api.clock(183);node.port.onmessage({data:new Float32Array(24)});
const packet=workerInstance.last;
assert.equal(packet.met,183);workerInstance.emit({...packet,text:'The booster is diverting offshore.'});
assert.equal($('callout').hidden,false);assert.match($('calloutTitle').textContent,/booster divert/);
$('dismissCallout').onclick();
workerInstance.emit({...packet,text:'The booster is diverting offshore.'});assert($('callout').hidden);
now+=80000;api.clock(38,true);
workerInstance.emit({...packet,text:'Hold, hold, hold!'});assert($('callout').hidden);
workerInstance.emit({epoch:1,met:38,text:'The booster diverted offshore.'});assert($('callout').hidden);
$('webcastAudio').checked=false;$('webcastAudio').onchange();
assert(context.closed&&workerInstance.terminated&&s.audio[0].readyState==='ended'&&s.video.readyState==='live');
assert.equal($('calloutText').textContent,'');
$('webcastAudio').checked=true;
const shared=sharing('browser');await api.start(shared,true);
workerInstance.emit({ready:true});shared.video.getSettings=()=>({displaySurface:'monitor'});
node.port.onmessage({data:new Float32Array(12)});
assert(context.closed&&workerInstance.terminated);assert.equal(shared.audio[0].readyState,'ended');
const ended=sharing('browser');await api.start(ended,true);ended.video.listeners.ended();assert(context.closed&&workerInstance.terminated);
const unavailable=sharing('browser');await api.start(unavailable,true);workerInstance.emit({error:true});
assert.equal(unavailable.audio[0].readyState,'ended');assert.equal(unavailable.video.readyState,'live');
const watch=sharing('browser');await api.start(watch,true);
workerInstance.emit({ready:true});
for(const [t,name,at] of [[5256,'Early Hawaii','01:27:36'],[25373,'Mid Chile','07:02:53'],[74312,'Final Hawaii','20:38:32']]){
 now+=70000;
 api.clock(t-61,false,16);assert($('callout').hidden);
 api.clock(t-60,false,15);assert($('callout').hidden);
 api.clock(t-60,false,16,true);assert($('callout').hidden);
 api.clock(t-60,false,16);
 assert(!$('callout').hidden);assert($('calloutTitle').textContent.startsWith(name));
 assert($('calloutText').textContent.includes(at));assert.match($('calloutNote').textContent,/clock only/);
 $('dismissCallout').onclick();
 api.clock(t-30,false,16);assert($('callout').hidden);
 api.clock(t,false,16);
 node.port.onmessage({data:new Float32Array(20)});
 workerInstance.emit({...workerInstance.last,text:'Go to continue in orbit.'});
 assert.equal($('calloutTitle').textContent,name+' · GO to continue in orbit');
 assert.match($('calloutNote').textContent,/Speech estimate/);
 $('dismissCallout').onclick();
}
api.clock(5255,true,16);api.clock(5256,false,16);assert($('callout').hidden);
api.stop();
// Exercise the real audio message handler with timestamped transcripts.
assert(capture.includes('Callouts.start(s,wanted,shipDivert)'));
const audio=sharing('browser'),decisions=[];
await api.start(audio,true,d=>{decisions.push(d);return true});
workerInstance.emit({ready:true});
function say(t,text,paused=false){
 now+=1000;
 api.clock(t,false,16,paused);
 node.port.onmessage({data:new Float32Array(24)});
 workerInstance.emit({...workerInstance.last,text});
}
say(0,'Starship is diverting offshore.');
for(const phrase of [
 'The booster is diverting offshore.', 'No go for the booster catch.', 'Divert confirmed.',
 'I think the ship is diverting.', 'The ship is diverting. Correction, disregard.',
 'No go for the catch.', 'Go for the early Hawaii return check.', 'Go for another orbit.',
 'Starship is go for the deorbit burn over Hawaii.', 'The deorbit burn is underway.',
 'If the ship is diverting offshore we will see a turn.', 'Starship is not diverting.',
 'Standing by to see Starship divert offshore.', 'Starship is diverting to Hawaii. Go for another orbit.'
])say(5256,phrase);
say(5257,'Starship is diverting to Hawaii.',true);
api.clock(5258,false,16);
node.port.onmessage({data:new Float32Array(24)});
const old={...workerInstance.last,text:'Starship is diverting to Hawaii.'};
now+=9000;workerInstance.emit(old);
api.clock(5260,true,16);workerInstance.emit(old);
assert.deepEqual(decisions,[]);
say(5261,'Starship is diverting to Hawaii.');
assert.deepEqual(decisions,[{reason:'Hawaii',at:5261,flight:16}]);
assert(!$('undoDivert').hidden);assert.match($('calloutNote').textContent,/Starbase estimate paused/);
$('dismissCallout').onclick();assert($('undoDivert').hidden);
say(5263,'Starship is diverting to Hawaii.');
assert.equal(decisions.length,1);assert($('callout').hidden);
say(25373,'We have committed to a mid Chile return.');
say(74312,'We have committed to a final Hawaii return.');
say(80118,'The ship is diverting offshore.');
say(81001,'No-go for the ship catch.');
assert.deepEqual(decisions.map(d=>d.reason),['Hawaii','Mid Chile','Final Hawaii','Ship divert','Ship catch abort']);
for(const phrase of ['A divert has been called for the ship.', 'Ship has been commanded to divert.',
 'They have called a ship divert.', 'The ship is going for an offshore divert.']){
 assert.equal(api.parse(phrase)[0]?.diversion,'Ship divert',phrase);
}
api.stop();
for(const hz of [44100,48000]){
 let frames=[],Frames;
 Function('registerProcessor','AudioWorkletProcessor','sampleRate',processor)((n,c)=>Frames=c,class{port={postMessage(x){frames.push(x)}}},hz);
 const mono=new Frames();
 const sample=new Float32Array(hz).fill(.2),silence=new Float32Array(hz);
 for(let i=0;i<6;i++)mono.process([[silence,silence]]);
 assert.equal(frames.length,0);
 mono.port.onmessage();
 for(let i=0;i<10;i++)mono.process([[sample,silence]]);
 assert.equal(frames.length,2);assert(frames.every(x=>x.length===96000&&Math.abs(x[0]-.1)<.00001));
}
console.log('Tab audio verified with mock tracks. Local-only speech pipeline, mono samples, opt-in, rejection, rewind, duplicate suppression and teardown passed.');
