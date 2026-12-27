import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../tracker/deck/'+name,import.meta.url),'utf8');
const html=await read('index.html'),source=await read('replay-picker.js');
const bar=html.slice(html.indexOf('<div class="flightbar">'),html.indexOf('<div id="replayNotice"'));
const timeline=html.slice(html.indexOf('<section id="timeline"'),html.indexOf('<footer>'));
assert.equal(bar.match(/Replay past flight/g)?.length,1);
assert(!/quickReplay|openPrediction|launchReplay|planMode|planBar|planInfo|value="plan"|catchReplay|divertReplay|mexicoReplay|highlightsLabel/.test(html));
assert(!/Estimate|highlights|Ship catch/i.test(bar));
assert.deepEqual([...bar.matchAll(/<button id="([^"]+)"/g)].map(m=>m[1]).filter(id=>id.endsWith('Replay')||id==='replayMode'),['replayMode']);
assert(!/Flight [0-9]|Replay"/.test(timeline));
for(const id of ['replayPicker','replayMode','liveMode','recordingList'])
 assert.equal(bar.split('id="'+id+'"').length,2);

function make(tag){
 const children=[],attrs={},listeners={};
 return {tagName:tag.toUpperCase(),children,attrs,listeners,
  get childElementCount(){return children.length},
  append(node){children.push(node)},
  replaceChildren(...nodes){children.splice(0,children.length,...nodes)},
  addEventListener(name,fn){listeners[name]=fn},
  setAttribute(key,value){attrs[key]=value},
  focus(){document.activeElement=this}};
}
const document={...make('doc'),createElement:make};
const elements={},$=id=>elements[id]??=make('div');
const picker=$('replayPicker'),toggle=$('replayToggle'),panel=$('replayMenu'),list=$('recordingList');
panel.hidden=true;
const buttons=[make('button')];
picker.contains=t=>t===toggle||panel.querySelectorAll().includes(t);
panel.querySelectorAll=()=>[...buttons,...list.children];
let requests=0,now=1;
async function fetch(url){
 assert.equal(url,'/archive/data?flights=1');
 if(++requests>1)return {ok:false};
 return Response.json({flights:[{flight:15,readings:2},{flight:16,readings:1},{flight:17,readings:5},{flight:17,readings:6},
  {flight:0,readings:1},{flight:18,readings:0},{flight:'unsafe',readings:1},null]});
}
let selected=null;
Function('$','document','fetch','Date','WebcastReplay',source)($,document,fetch,{now:()=>now},{open:id=>selected=id,mark(){}});

const key=(key,target=toggle)=>picker.listeners.keydown({key,target,stopPropagation(){},preventDefault(){}});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
assert.equal(requests,0);
key('ArrowDown');
assert.equal(document.activeElement,buttons[0]);
assert.equal(toggle.attrs['aria-expanded'],'true');
await settle();
assert.deepEqual(list.children.map(a=>a.href),['/?replay=17','/?replay=16']);
list.children[0].listeners.click({ctrlKey:true});assert.equal(selected,null);
let prevented=false;
list.children[1].listeners.click({preventDefault(){prevented=true}});
assert(prevented);assert.equal(selected,16);
key('End');assert.equal(document.activeElement,list.children.at(-1));
key('ArrowDown',document.activeElement);assert.equal(document.activeElement,buttons[0]);
key('Escape');assert.equal(document.activeElement,toggle);assert(panel.hidden);
toggle.listeners.click();
document.listeners.focusin({target:list.children[0]});assert(!panel.hidden);
document.listeners.pointerdown({target:make('outside')});assert(panel.hidden);
assert.equal(requests,1);
now+=61000;
toggle.listeners.click();await settle();
assert(!panel.hidden&&!$('recordingStatus').hidden);
assert.equal(list.children.length,2);
panel.listeners.click({target:{closest:()=>buttons[0]}});
assert(panel.hidden);
assert.equal(toggle.attrs['aria-expanded'],'false');
console.log('Single replay control, mission list, keyboard navigation and archive fallback passed.');
