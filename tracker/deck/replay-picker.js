// The built-in GPS replay remains usable without a relay.
(()=>{
 const picker=$('replayPicker'),toggle=$('replayToggle'),panel=$('replayMenu');
 const list=$('recordingList'),status=$('recordingStatus');
 let loading=false,updated=0;
 async function discover(){
  if(loading||updated&&Date.now()-updated<60000)return;
  loading=true;
  status.hidden=!!list.childElementCount;
  status.textContent='Checking the archive…';
  try{
   const response=await fetch('/archive/data?flights=1',{cache:'no-store',signal:AbortSignal.timeout(6500)});
   if(!response.ok)throw Error();
   const {flights}=await response.json();
   const ids=[...new Set(flights.filter(r=>Number.isInteger(r?.flight)&&r.flight>0&&r.flight<1000&&r.readings>0)
    .map(r=>r.flight))].sort((a,b)=>b-a);
   const active=document.activeElement;
   const links=ids.filter(id=>id!==15).map(id=>{
    const link=document.createElement('a'),label=document.createElement('span');
    link.href='/?replay='+id;
    link.setAttribute('data-flight',String(id));
    link.addEventListener('click',event=>{
     if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.button>0)return;
     event.preventDefault();
     WebcastReplay.open(id);
    });
    link.textContent='Flight '+id;
    label.textContent='Webcast';
    link.append(label);
    return link;
   });
   list.replaceChildren(...links);
   if(typeof WebcastReplay!=='undefined')WebcastReplay.mark();
   if(active?.href)links.find(a=>a.href===active.href)?.focus();
   status.hidden=true;
   status.textContent=ids.length?'':'No community recordings yet.';
   updated=Date.now();
  }catch{
   status.hidden=false;
   status.textContent=list.childElementCount?'Could not refresh recordings.':'Community recordings unavailable.';
  }finally{loading=false}
 }
 function show(open,restore=false){
  panel.hidden=!open;
  toggle.setAttribute('aria-expanded',String(open));
  if(open){
   panel.scrollTop=0;
   discover();
  }else if(restore)toggle.focus({preventScroll:true});
 }
 toggle.addEventListener('click',()=>show(panel.hidden));
 panel.addEventListener('click',e=>{
  const item=e.target.closest('button,a');
  if(item)show(false,item.tagName==='BUTTON'||e.defaultPrevented);
 });
 function outside(e){
  if(!panel.hidden&&!picker.contains(e.target))show(false);
 }
 document.addEventListener('pointerdown',outside);
 document.addEventListener('focusin',outside);
 picker.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return;
  const key=e.key;
  if(panel.hidden&&!['ArrowUp','ArrowDown'].includes(key))return;
  // Keep the console's seek and camera shortcuts out of the open list.
  e.stopPropagation();
  if(key==='Escape'){e.preventDefault();show(false,true);return}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(key))return;
  e.preventDefault();
  if(panel.hidden)show(true);
  const items=[...panel.querySelectorAll('button:not([hidden]):not(:disabled),a[href]')];
  const index=items.indexOf(e.target),last=items.length-1;
  const next=key==='Home'?0:key==='End'?last:key==='ArrowUp'?(index<=0?last:index-1):(index+1)%items.length;
  items[next]?.focus();
 });
})();
