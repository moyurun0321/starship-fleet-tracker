function missionDetails(tile, timing, data, milestones) {
  const object = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const list = v => Array.isArray(v) ? v : [];
  const clean = (v, limit = 240) => typeof v === 'string' ? v.slice(0, 12000)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^<>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&(?:apos|#39);/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, '&')
    .replace(/[<>\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').replace(/ +([,.!?;])/g, '$1').trim().slice(0, limit) : '';
  const siteName = v => clean(typeof v === 'string' ? v : v?.name ?? v?.Name ?? v?.site ?? v?.Site, 120);
  const slugOf = v => v === 'starship-flight-test' ? 'starship-flight-1' :
    typeof v === 'string' && /^starship-flight-[1-9]\d{0,4}$/.test(v) ? v : null;
  tile = object(tile); timing = object(timing); data = object(data);
  let slug = slugOf(tile.link ?? data.missionId ?? data.slug);
  if ((tile.link != null && !slug) || (tile.vehicle && !/^starship$/i.test(clean(tile.vehicle)))) {
    tile = {}; timing = {}; data = {}; milestones = []; slug = null;
  }
  if ([data.missionId, data.slug].some(id => id != null && (!slug || slugOf(id) !== slug)) ||
      (tile.correlationId && data.correlationId && tile.correlationId !== data.correlationId)) {
    data = {}; milestones = [];
  }
  const correlation = tile.correlationId || data.correlationId;
  if (correlation && timing.CorrelationId && timing.CorrelationId !== correlation) timing = {};
  const title = clean(data.title || tile.title || timing.Name) || null;
  const paragraphs = [data.description, ...list(data.paragraphs).map(p => p?.content ?? p)]
    .map(p => clean(p, 3500)).filter(Boolean);
  const events = (Array.isArray(milestones) ? milestones : list(data.postLaunchTimeline?.timelineEntries))
    .map(e => clean(e?.label ?? e?.description)).filter(Boolean);
  const statements = paragraphs.flatMap(p => p.split(/(?<=[.!?;])\s+/));
  const uncertain = /\b(?:if|unless|may|might|could|potential(?:ly)?|possibly|possible|pending|depends?|depending|subject to|contingent|conditional|alternative|or|would|whether|not|no|never|without|simulat\w*|mimic\w*|previous\w*|prior (?:mission|flight)|future|eventual\w*|rehears\w*|check|decision|option\w*)\b/i;
  const one = values => {
    const found = new Set(values.filter(v => v != null));
    return found.size === 1 ? [...found][0] : null;
  };
  const pads = LaunchPads.sites;
  const florida = /\b(?:Florida|Kennedy(?: Space Center)?|KSC|Cape Canaveral)\b/i;
  const texas = /\b(?:Starbase|Boca Chica|Texas)\b/i;
  const complex = /\b(?:(?:launch complex|lc|pad)[\s-]*)?39[\s-]*a\b/i;
  // An unrecognized complex is still evidence against a known pad.
  // Do not discard it while reconciling a tile and a separate flight report.
  const otherComplex = /\b(?:(?:space\s+)?launch\s+complex|s?lc|pad|tower|olm)[\s-]*(?!39[\s-]*a\b|[12]\b)\d+[a-z]?\b|\b39[\s-]*[b-z]\b/i;
  function site(text, origin) {
    if (!text || uncertain.test(text)) return null;
    const east = complex.test(text);
    const west = texas.test(text);
    if ((east || florida.test(text)) && west) return null;
    if (/\b(?:pad|tower|olm)[\s-]*(?![12]\b)\d+\b/i.test(text)) return null;
    if (east) return 'lc-39a';
    if (florida.test(text)) return null;
    if (/\b(return|launch|landing|new|alternate) site (?:in|at)\s+(?!starbase|texas|boca chica)/i.test(text)) return null;
    const ids = [...text.matchAll(/\b(?:pad|tower|olm)[\s-]*([12])\b/gi)].map(m => 'starbase-' + m[1]);
    if (west || origin?.startsWith('starbase-')) {
      if (ids.length) return one(ids);
      if (/\b(?:Starbase|Boca Chica)\b/i.test(text) && origin?.startsWith('starbase-')) return origin;
    }
    return null;
  }
  const sources = [tile.launchSite, timing.LaunchSite, data.launchSite].map(siteName).filter(Boolean);
  const from = statements.filter(s => !uncertain.test(s)).map(s =>
    /\b(?:launch(?:ed|ing|es)?|lift(?:ed|s)? off|liftoff|ascending away)\b[^.!?]{0,120}?\bfrom\s+([^.;!?]{1,130})/i.exec(s)?.[1]
    ?.split(/,?\s+(?:and|before|then|after|return\w*|under|on|with)\b/i)[0]).filter(Boolean);
  const origins = [...sources, ...from];
  const launchIds = origins.map(s => site(s)).filter(Boolean);
  const launchId = one(launchIds);
  const conflict = new Set(launchIds).size > 1 || origins.some(s =>
    uncertain.test(s) || otherComplex.test(s) ||
    (complex.test(s) && (texas.test(s) || /\b(?:pad|tower|olm)[\s-]*[12]\b/i.test(s))) ||
    (launchId === 'lc-39a' ? texas.test(s) : launchId && florida.test(s)));
  const launch = conflict ? null : pads[launchId] || null;
  const stage = text => {
    const booster = /\b(?:super heavy|booster|first[ -]stage|b\d{1,4})\b/i.test(text);
    const ship = /\b(?:starship(?!\s+(?:flight|booster|super heavy))|ship|upper[ -]stage|second[ -]stage|s\d{1,4})\b/i.test(text);
    return booster === ship ? null : booster ? 'booster' : 'ship';
  };
  const rtls = /\b(?:rtls|(?:back|return(?:ed|s|ing)?|caught|catch|land(?:s|ed|ing)?)\s+(?:itself\s+)?(?:to|at|on|by)\s+(?:the |its )?(?:same |original )?launch (?:site|pad|tower))\b/i;
  const recovery = /\b(?:rtls|return(?:ed|s|ing)?|back to|land(?:ed|s|ing(?! burn))?|catch|caught|recovered|recovery)\b/i;
  const conditional = /\b(?:if|unless|may|might|could|potential(?:ly)?|possibly|possible|pending|depends?|depending|subject to|contingent|conditional|alternative|or|would|whether|not|never|no longer)\b/i;
  const diverted = /\b(?:abort(?:ed|s)?|divert(?:ed|ing|s)?|diversion|splash[ -]?down\w*|offshore|expended|disintegrat\w*|failed to return|lost during|ocean landing)\b/i;
  const destinations = {ship:[], booster:[]};
  const blocked = new Set();
  function consider(key, text, structured = false) {
    if (!key || !text) return;
    if (diverted.test(text)) { blocked.add(key); return; }
    if (!structured && !recovery.test(text)) return;
    if (conditional.test(text)) { blocked.add(key); return; }
    if (uncertain.test(text)) return;
    // Look only after the recovery action, not at a launch site mentioned earlier.
    const action = structured ? text : text.slice(text.search(recovery));
    const same = rtls.test(action) && launch?.id;
    if (/\b(?:gulf|ocean|sea|drone ?ship|barge)\b/i.test(action)) {
      if (structured || /\b(?:in|into|on|to) (?:the )?(?:gulf|ocean|sea|drone ?ship|barge)\b/i.test(action)) blocked.add(key);
      return;
    }
    if (same && (launch.id === 'lc-39a' ? texas.test(action) : florida.test(action))) {
      blocked.add(key); return;
    }
    const place = structured ? text :
      /\b(?:at|to|on|into|by)\s+(?:(?:the|its|same|original|a|launch|catch)\s+)*(?=(?:Starbase|Boca Chica|pad\b|tower\b|LC[- ]?39|launch complex 39|39[ -]?A|Kennedy Space Center))[^.!?;]{0,95}/i.exec(action)?.[0];
    const explicit = site(place, launch?.id);
    if (same && explicit && explicit !== same) { blocked.add(key); return; }
    const target = explicit || same;
    if (target) destinations[key].push(target);
    else if (place && (texas.test(place) || florida.test(place) || /\bpad\s+\d/.test(place))) blocked.add(key);
  }
  for (const key of ['ship','booster']) {
    for (const src of [tile,data]) {
      for (const field of ['LandingSite','ReturnSite','Target']) {
        consider(key,siteName(src[key+field]),true);
      }
    }
  }
  for (const item of list(timing.LandingSites)) {
    const key = stage(clean(item?.VehicleName || item?.Vehicle || item?.Stage));
    consider(key,siteName(item),true);
  }
  for (const paragraph of [...paragraphs,...events]) {
    let previous = null;
    for (const sentence of paragraph.split(/(?<=[.!?;])\s+/)) {
      // Both stages can share an explicit return instruction. Never let a
      // reference to one stage choose the destination of the other.
      if (/^(?:both )?(?:the )?(?:starship|the ship|ship|booster|super heavy) and (?:the )?(?:starship|ship|booster|super heavy) (?:will |have |are |both )*(?:return|land|rtls|be caught)/i.test(sentence) &&
          /\b(?:starship|ship)\b/i.test(sentence) && /\b(?:booster|super heavy)\b/i.test(sentence)) {
        consider('ship', sentence); consider('booster', sentence); previous = null; continue;
      }
      const split = sentence.split(/,?\s+(?:and|while|whereas|but)\s+(?=(?:the )?(?:starship|ship|booster|super heavy|upper stage|first stage)\b)/i);
      for (const clause of split) {
        const key = stage(clause) || (/^(?:it|the vehicle|the stage)\b/i.test(clause) ? previous : null);
        if (key && conditional.test(sentence) && recovery.test(clause)) blocked.add(key);
        else if (key && (!uncertain.test(sentence) || diverted.test(clause))) consider(key,clause);
        previous = key;
      }
    }
  }
  const target = key => blocked.has(key) ? null : pads[one(destinations[key])] || null;
  const facts = [title,...statements,...events].filter(s => s && !uncertain.test(s));
  const extract = pattern => facts.flatMap(s => [...s.matchAll(pattern)].map(m => m[1]));
  const ship = one(extract(/\b(?:ship[ -]*|S)([1-9]\d{0,3})\b/gi));
  const booster = one(extract(/\b(?:booster[ -]*|B)([1-9]\d{0,3})\b/gi));
  function angle(values, max) {
    return one(values.flatMap(v => {
      if (typeof v === 'string' && /^\d{1,3}(?:\.\d+)?(?:°)?$/.test(v.trim())) v = Number(v.trim().replace('°',''));
      if (!Number.isFinite(v) || v < 0 || v > max) return [];
      return [max === 360 && v === 360 ? 0 : v];
    }));
  }
  const inclination = angle([data.inclination, data.orbitalInclination, timing.Inclination, tile.inclination,
    ...extract(/\b(?:orbit(?:al)? )?inclination(?: of| is|:| =)?\s*(\d{1,3}(?:\.\d+)?)\s*(?:°|degrees?\b)/gi),
    ...extract(/\b(\d{1,3}(?:\.\d+)?)\s*[- ]?(?:°|degrees?)\s*(?:orbit(?:al)? inclination|inclination|inclined orbit)\b/gi)],180);
  const heading = angle([data.launchAzimuth, data.launchHeading, data.heading, timing.LaunchAzimuth, timing.LaunchHeading, tile.launchAzimuth, tile.launchHeading,
    ...extract(/\b(?:launch|ascent|liftoff) (?:azimuth|heading)(?: of| is|:| =)?\s*(\d{1,3}(?:\.\d+)?)\s*(?:°|degrees?\b)/gi)],360);
  const tracker = data.vehicleTrackerEnabled ?? tile.vehicleTrackerEnabled;
  const t0 = timing.TZeroLaunchDate?.Seconds;
  const webcast = list(data.webcasts).find(w => w?.isFeatured) || list(data.webcasts)[0];
  // Resolve the launch separately from recovery. A historical pad alone
  // gives no evidence that the ship or booster will return there.
  const historical = LaunchPads.historical(Number(slug?.split('-').at(-1)));
  const incompatible = !!historical && !launch && origins.some(s => !texas.test(s) || florida.test(s));
  const resolved = launch || (conflict || incompatible ? null : historical);
  return {
    launch:resolved, launchBlocked:conflict || incompatible, shipTarget:target('ship'), boosterTarget:target('booster'), inclination, heading,
    trackerEnabled:typeof tracker === 'boolean' ? tracker : null,
    shipId:ship ? 'S'+ship : null, boosterId:booster ? 'B'+booster : null,
    title, slug, status:clean(tile.missionStatus, 40) || null,
    launchSite:sources[0] || resolved?.name || null, returnSite:siteName(tile.returnSite) || null,
    launchDate:typeof tile.launchDate === 'string' && /^\d{4}-\d\d-\d\d$/.test(tile.launchDate) ? tile.launchDate : null,
    launchTime:typeof tile.launchTime === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(tile.launchTime) ? tile.launchTime : null,
    launchUtc:!timing.TZeroStale && !timing.TZeroPaused && Number.isSafeInteger(t0) && t0>0 ? t0 : null,
    description:paragraphs.join(' ').slice(0,1200) || null,
    webcastId:typeof webcast?.videoId === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(webcast.videoId) ? webcast.videoId : null,
    webcastType:clean(webcast?.streamingVideoType,48) || null,
  };
}
