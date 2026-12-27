import assert from 'node:assert/strict';
import {webcastMapSource} from './webcast-map.mjs';
const source=await webcastMapSource();
const records=new Map(),legacy=new Map();
function request(result){
 const q={result};
 queueMicrotask(()=>q.onsuccess());
 return q;
}
const indexedDB={open:()=>request({transaction(){
 const tx={objectStore:()=>({
   getAll:()=>request([...records.values()].map(r=>structuredClone(r))),
   put:item=>{records.set(item.id+':'+item.t,structuredClone(item));queueMicrotask(()=>tx.oncomplete?.())}
 })};
 return tx;
}})};
const sessionStorage={getItem:key=>legacy.get(key),setItem:(key,value)=>legacy.set(key,value)};
function open(){
 return Function('indexedDB','sessionStorage',source+';return WebcastGlobe.tracker().memory')(indexedDB,sessionStorage);
}
const ready=()=>new Promise(resolve=>setImmediate(resolve));
const row={fix:{lat:10,lon:120,score:.95,large:true},alt:275000,speed:7320,dp:0};
legacy.set('webcast-observations-v1',JSON.stringify([[15,[[3982,row]]]]));
const first=open();
first.put(16,3982,row);
await ready();
first.put(16,3983,row);
first.put(null,4000,row);
await ready();
assert.equal(records.size,3);
legacy.clear();
const second=open();
second.put(16,3983,{...row,speed:7321});
await ready();
assert.deepEqual(second.book(15).get(3982),row);
assert.deepEqual(second.book(16).get(3982),row);
assert.equal(second.book(16).get(3983).speed,7321);
assert.equal(second.book(null).size,0);
assert.equal(second.status,'Saved in browser');
console.log('IndexedDB mock, migration, reload without session data and asynchronous writes passed.');
const held={heldFix:{lat:10,lon:120,score:.9,reason:'Recent track',degrees:.7},alt:275000,speed:7320,segment:1576};
second.put(16,3990,held);second.put(16,3982,held);await ready();
const third=open();await ready();
assert(!third.book(16).has(3990));assert.deepEqual(third.held(16).get(3990),held);
assert(!third.held(16).has(3982));assert.deepEqual(third.book(16).get(3982),row);
third.put(16,3990,row);await ready();
const fourth=open();await ready();
assert.deepEqual(fourth.book(16).get(3990),row);
assert(!fourth.held(16).has(3990));
console.log('Held data survived a browser reload and could not overwrite an accepted reading.');
