// Only server-parsed SpaceX and USCG data enters this archive. The accepted webcast
// clock lives in webcast_launches and takes precedence over a scheduled T0.
async function archivedMission(db,slug){
 const flight=Number(/^starship-flight-([1-9]\d{0,2})$/.exec(slug)?.[1]);
 if(!db||!flight)return null;
 const row=(await db.prepare(`SELECT a.payload,a.revision,a.finalized,l.epoch,l.source
  FROM (SELECT ? AS flight) n LEFT JOIN mission_archive a ON a.flight=n.flight
  LEFT JOIN webcast_launches l ON l.flight=n.flight AND l.locked=1`).bind(flight).all()).results[0];
 const saved=row?.payload?JSON.parse(row.payload):null;
 if(saved&&saved.slug!==slug)throw Error('Mismatched archived flight');
 const epoch=row?.epoch??null;
 if(saved&&epoch!=null){
  saved.details.launchUtc=epoch;
  saved.details.launchClockSource=row.source;
 }
 return {flight,epoch,source:row?.source,locked:epoch!=null||!!row?.finalized,
  revision:row?.revision??0,original:row?.payload,finalized:row?.finalized,saved};
}
function combineMission(state,current,card){
 const previous=state.saved;
 const changed=previous?.correlationId!=null&&current.correlationId!=null&&
   String(previous.correlationId)!==String(current.correlationId);
 // A revised schedule may supersede a provisional card. Never attach a
 // different mission page to the verified flight or an existing card.
 if(changed&&(state.locked||!card))return previous;
 const old=changed?null:previous;
 const before=old?.details||{},after=current.details;
 const frozen=state.locked&&!!old;
 const details={...before};
 // Preserve the verified mission when a later report names a different pad.
 if(frozen&&before.launch&&(after.launchBlocked||after.launch&&before.launch.id!==after.launch.id))return old;
 for(const [key,value] of Object.entries(after)){
  if(!(key in details)||value!=null&&value!==''&&(!frozen||details[key]==null||details[key]===''))details[key]=value;
 }
 // Save a pad as one unit. Do not restore a superseded prelaunch pad
 // when SpaceX publishes a different, as yet unmapped, complex.
 if(!frozen&&after.launchBlocked){
  details.launch=null;details.launchSite=after.launchSite;details.launchBlocked=true;
 }else if(!frozen&&after.launch){
  details.launch=after.launch;details.launchSite=after.launch.name;details.launchBlocked=false;
 }else if(before.launch||before.launchBlocked){
  details.launch=before.launch;details.launchSite=before.launchSite;details.launchBlocked=before.launchBlocked;
 }
 if(!frozen&&card)details.launchUtc=after.launchUtc;
 if(!frozen&&before.launch&&(after.launchBlocked||after.launch&&after.launch.id!==before.launch.id)){
  // RTLS statements and launch angles may belong to the old launch site.
  for(const key of ['shipTarget','boosterTarget','heading','inclination'])details[key]=after[key]??null;
 }
 if(!frozen&&card&&Object.hasOwn(after,'corridor'))details.corridor=after.corridor;
 if(details.corridor&&(details.corridor.pad!==details.launch?.id||details.corridor.flight!==state.flight))details.corridor=null;
 if(state.epoch!=null){
  details.launchUtc=state.epoch;
  details.launchClockSource=state.source;
 }
 const preserve=old?.milestones?.length&&(frozen||!current.milestones.length);
 return {slug:current.slug,title:details.title||old?.title||current.slug,
  correlationId:current.correlationId??old?.correlationId??null,details,
  milestones:preserve?old.milestones:current.milestones};
}
async function saveMission(db,current,card=false,final=false){
 if(!db||!current.details||current.details.slug!==current.slug)return current;
 for(let attempt=0;attempt<3;attempt++){
  const state=await archivedMission(db,current.slug);
  if(!state)return current;
  const next=combineMission(state,current,card);
  const payload=JSON.stringify(next),locked=state.locked||final?1:0;
  if(payload.length>160000)return current;
  if(state.original===payload&&state.finalized===locked)return next;
  // Compare revisions so simultaneous schedule and timeline responses
  // cannot erase one another. Skip identical poll responses.
  const result=await db.prepare(`INSERT INTO mission_archive(flight,revision,saved_at,finalized,payload)
   VALUES(?,1,?,?,?) ON CONFLICT(flight) DO UPDATE SET revision=revision+1,
   saved_at=excluded.saved_at,finalized=excluded.finalized,payload=excluded.payload
   WHERE revision=? AND (payload<>excluded.payload OR finalized<>excluded.finalized)`)
   .bind(state.flight,Math.floor(Date.now()/1000),locked,payload,state.revision).run();
  if((result?.meta?.changes??result?.changes)!==0)return next;
 }
 return (await archivedMission(db,current.slug))?.saved||current;
}
async function saveCard(db,m){
 if(!db||!m?.details||!m.slug)return;
 if(typeof matchLaunchNotice==='function')await matchLaunchNotice(db,m).catch(()=>{});
 const item=await saveMission(db,{slug:m.slug,details:m.details,milestones:[],
  correlationId:m.correlationId??null},true,m.details.status==='final');
 m.details=item.details;
}

// A user can first open a flight long after its upcoming card disappeared.
// Look for an exact completed launch, never the newest launch or a fuzzy match.
async function completedCard(slug,correlationId){
 const {data}=await readFeed(LAUNCH_TILES.replace(/\/upcoming$/,''),'SpaceX launch archive',AbortSignal.timeout(1500));
 if(!Array.isArray(data))return null;
 const matches=data.filter(t=>t?.link===slug&&t.missionStatus==='final'&&
  (!t.vehicle||/^starship$/i.test(t.vehicle))&&
  (!correlationId||!t.correlationId||t.correlationId===correlationId));
 return matches.length===1?matches[0]:null;
}
