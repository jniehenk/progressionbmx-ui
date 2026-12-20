'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../rider-assets/results-model');
const track = { id: 'test-track', time_zone: 'America/Los_Angeles', season_start_month: 1 };
let serial = 0;
function run(day, value, extra = {}) {
  return { id: `fixture-${++serial}`, revision: 1, occurred_at: `${day}T18:${String(serial % 60).padStart(2,'0')}:00Z`,
    start_mode: 'GATE', anchor: 'GATE', classification: 'FULL_LAP', processing_status: 'COMPLETED', validity: 'VALID',
    ranking_eligible: true, date_uncertain: false, comparison_scope: 'fixture-setup',
    splits: [{ id: 'FULL_LAP_ELAPSED', milliseconds: value }, { id: 'START_30FT', milliseconds: 1601 },
      { id: 'STRAIGHT1_ELAPSED', milliseconds: 6001 }, { id: 'HALF_TRACK_ELAPSED', milliseconds: 14002 },
      { id: 'RHYTHM_SECTION_SPLIT', milliseconds: 5301 }], ...extra };
}
function dataset(source) { return M.normalize({ profile: { id:'fixture-rider',category:'CLASS' }, runs:source },track); }
function select(runs, extra = {}) { return {mode:'gate',season:'2026',context:runs[0]?.context,metric:'FULL_LAP_ELAPSED',view:'day',comparison:'recent',...extra}; }
function page(runs, offset = 0) { return {profile:{id:'fixture-rider'},total:runs.length,offset,limit:100,runs:runs.slice(offset,offset+100)}; }
test('daily latest 12, full-day best outside the 12, ties and expansion preserve chronology', () => {
  const raw = Array.from({length:16},(_,i)=>run('2026-10-28',i < 2 ? 28000 : 30000+i,{occurred_at:`2026-10-28T18:${String(i).padStart(2,'0')}:00Z`}));
  const runs=dataset(raw), sel=select(runs,{day:'2026-10-28'}), s=M.summarize(runs,sel);
  assert.equal(s.dayEntries.length,16);assert.equal(s.rows.length,12);assert.equal(s.dayBest.value,28000);
  assert.ok(s.rows.every(e=>e.value>28000));assert.equal(s.rows[0].run.id,raw[15].id);
  assert.equal(s.dayEntries.filter(e=>e.value===s.dayBest.value).length,2);
  const all=M.summarize(runs,{...sel,showAll:true});assert.equal(all.rows.length,16);assert.equal(new Set(all.rows.map(e=>e.run.id)).size,16);
  assert.equal(M.summarize(runs,{...sel,day:'2026-10-29'}).rows.length,0);
});
test('season fastest 12 and per-day progress include oldest best beyond API first page', async () => {
  const raw=Array.from({length:205},(_,i)=>run(i<204?'2026-10-28':'2026-04-01',i===204?27001:30000+i));
  const loaded=await M.loadHistory(async offset=>page(raw,offset));const runs=dataset(loaded.runs),s=M.summarize(runs,select(runs,{view:'season'}));
  assert.equal(s.rows.length,12);assert.equal(s.rows[0].value,27001);assert.equal(s.progress.length,2);assert.equal(s.seasonBest.value,27001);
});
test('equal-weight prior session means use every value, ignore selected/future days', () => {
  const runs=dataset([run('2026-10-01',50000),run('2026-10-02',30000),run('2026-10-02',40000),run('2026-10-03',20000),run('2026-10-04',25000),run('2026-10-05',10000)]);
  const s=M.summarize(runs,select(runs,{day:'2026-10-04'}));assert.equal(s.reference.value,35000);assert.equal(s.reference.count,3);
  assert.equal(M.summarize(runs,select(runs,{day:'2026-10-03'})).reference.value,42500);
  assert.equal(M.summarize(runs,select(runs,{day:'2026-10-02'})).reference.label,'1-session avg');
  assert.equal(M.summarize(runs,select(runs,{day:'2026-10-01'})).reference.value,null);
});
test('season entering selected day, daily best and live arrivals have independent references', () => {
  const runs=dataset([run('2026-10-01',30000),run('2026-10-02',29000),run('2026-10-02',31000),run('2026-10-03',27000)]);
  let s=M.summarize(runs,select(runs,{day:'2026-10-02',comparison:'season'}));assert.equal(s.reference.value,30000);assert.equal(s.seasonBest.value,27000);assert.equal(M.difference(s.dayBest.value,s.priorRecord.value),-1000);
  s=M.summarize(runs,select(runs,{day:'2026-10-02',comparison:'daily'}));assert.equal(s.reference.value,29000);assert.equal(M.difference(29000,s.reference.value),0);
  const newRuns=dataset([...runs,run('2026-10-02',28000)]);s=M.summarize(newRuns,select(newRuns,{day:'2026-10-02',comparison:'daily'}));assert.equal(s.reference.value,28000);
  assert.equal(M.difference(30000,30000),0);assert.equal(M.difference(31000,30000),1000);
});
test('published personal timings retain assessment flags and populate every personal view', () => {
  const raw=[run('2026-10-01',31000),run('2026-10-02',30000),run('2026-10-03',29000)].map(r=>({...r,validity:'UNASSESSED',ranking_eligible:false,date_uncertain:true}));
  raw[0].splits[0].ranking_eligible=false;
  const before=JSON.stringify(raw),runs=dataset(raw),s=M.summarize(runs,select(runs,{day:'2026-10-03'}));
  assert.equal(s.rows.length,1);assert.equal(s.dayBest.value,29000);assert.equal(s.seasonBest.value,29000);
  assert.equal(s.reference.value,30500);assert.equal(s.priorRecord.value,30000);assert.equal(s.progress.length,3);
  assert.equal(M.summarize(runs,select(runs,{view:'season'})).rows.length,3);
  assert.equal(JSON.stringify(raw),before);assert.ok(runs.every(r=>r.ranking_eligible===false && r.date_uncertain===true && r.validity==='UNASSESSED'));
});
test('explicit invalid, incomplete and anomalous times never affect personal bests or chart range', () => {
  const raw=[run('2026-10-01',30000),...['INVALID','REJECTED','DISQUALIFIED','EXCLUDED','ANOMALOUS'].map(validity=>run('2026-10-01',1000,{validity})),
    run('2026-10-01',2000,{anomaly:true}),run('2026-10-01',3000,{quality:{excluded:true}}),run('2026-10-01',4000,{processing_status:'PENDING'})];
  const runs=dataset(raw),s=M.summarize(runs,select(runs));assert.deepEqual(s.rows.map(e=>e.value),[30000]);assert.equal(s.progress[0].value,30000);
  const excluded=run('2026-10-01',1000);excluded.splits[0].excluded=true;assert.equal(M.duration(excluded,'FULL_LAP_ELAPSED'),null);
  assert.equal(M.chartScale(s.dayEntries.map(e=>e.value),'FULL_LAP_ELAPSED').low>29000,true);
});
test('strict mode evidence and rhythm-only practice; half-lap and straight mappings unchanged', () => {
  const r=run('2026-10-01',30000);assert.equal(M.duration(r,'STRAIGHT1_ELAPSED'),6001);assert.equal(M.duration(r,'START_30FT'),1601);assert.equal(M.duration(r,'SECOND_HALF'),15998);
  const practice={...r,start_mode:'UNKNOWN',anchor:'D1_1',classification:'RHYTHM_ONLY'};assert.equal(M.modeOf(practice),'practice');assert.equal(M.duration(practice,'RHYTHM_SECTION_SPLIT'),5301);assert.equal(M.duration(practice,'START_30FT'),null);assert.equal(M.duration(practice,'FULL_LAP_ELAPSED'),null);
  assert.equal(M.modeOf({...practice,anchor:null}),null);assert.equal(M.duration({...r,splits:[]},'HALF_TRACK_ELAPSED'),null);
});
test('rider, bike, configuration, track, mode and season never mix', () => {
  const base=run('2026-10-01',30000),raw=[base,...[{profile_id:'other'},{bike_category:'CRUISER'},{track_configuration_id:'new-layout'},{track_id:'other'},{comparison_scope:'other'},{anchor:'D1_1',start_mode:'ROLLING'},{occurred_at:'2025-10-01T18:00:00Z'}].map(extra=>run('2026-10-01',1000,extra))];
  const runs=dataset(raw),sel=select([runs.find(r=>r.id===base.id)]),s=M.summarize(runs,sel);assert.equal(s.list.length,1);assert.equal(s.seasonBest.value,30000);
});
test('track-local midnight, DST, and capture restarts group into riding dates', () => {
  assert.equal(M.dayAt('2026-10-31T02:40:04.000000Z',track.time_zone),'2026-10-30');
  assert.equal(M.dayAt('2026-03-08T09:59:00Z',track.time_zone),'2026-03-08');assert.equal(M.dayAt('2026-03-08T10:01:00Z',track.time_zone),'2026-03-08');
  assert.equal(M.dayAt('2026-11-01T08:30:00Z',track.time_zone),M.dayAt('2026-11-01T09:30:00Z',track.time_zone));
  assert.equal(M.dayAt('2026-10-31T02:40:04',track.time_zone),null);
  const runs=dataset([run('2026-10-01',30000,{capture_session_id:1}),run('2026-10-01',30001,{capture_session_id:2})]);assert.equal(M.summarize(runs,select(runs)).dates.length,1);
  assert.equal(M.seasonOf('2026-03-31',4),'2025');assert.equal(M.seasonOf('2026-04-01',4),'2026');
});
test('deduplication keeps highest revision without mutating stored records', () => {
  const r=run('2026-10-01',30000),raw=[r,{...r,revision:2,splits:[{id:'FULL_LAP_ELAPSED',milliseconds:29000}]}],before=JSON.stringify(raw);
  const runs=dataset(raw);assert.equal(runs.length,1);assert.equal(M.duration(runs[0],'FULL_LAP_ELAPSED'),29000);assert.equal(JSON.stringify(raw),before);
});
test('precise deltas, neutral rounded zero, zoom, 100 ms start hill ticks', () => {
  assert.equal(M.difference(30000,30000.4),0);assert.equal(Object.is(M.difference(30000,30000.4),-0),false);assert.equal(M.difference(30000,30000.6),-1);assert.equal(M.difference(30000,null),null);
  const s=M.chartScale([1590,1620,1715],'START_30FT');assert.equal(s.step,100);assert.ok(s.low<=1590 && s.high>=1715 && s.high-s.low<=800);
  const lap=M.chartScale([29000,32000],'FULL_LAP_ELAPSED');assert.ok(lap.low>25000 && lap.high<36000);
});
test('complete pagination, head checks, corrected flags and cache validation', async () => {
  const raw=Array.from({length:205},()=>run('2026-10-01',30000)),calls=[];
  const fetch=async offset=>{calls.push(offset);return page(raw,offset);};const first=await M.loadHistory(fetch);assert.deepEqual(calls,[0,100,200,0]);assert.equal(first.runs.length,205);
  calls.length=0;assert.equal(await M.loadHistory(fetch,{previous:first,full:false}),first);assert.deepEqual(calls,[0]);
  const previous=M.signature(page(raw));raw[0].date_uncertain=true;assert.notEqual(M.signature(page(raw)),previous);
});
test('inconsistent, missing, duplicate, oversized and privacy-rejected history fails closed', async () => {
  const raw=Array.from({length:101},()=>run('2026-10-01',30000));
  await assert.rejects(()=>M.loadHistory(async offset=>({...page(raw,offset),runs:[]})),/INCOMPLETE_HISTORY/);
  await assert.rejects(()=>M.loadHistory(async offset=>({...page(raw,offset),total:100000})),/HISTORY_LIMIT/);
  raw[100]=raw[0];await assert.rejects(()=>M.loadHistory(async offset=>page(raw,offset)),/HISTORY_CHANGED/);
  await assert.rejects(()=>M.loadHistory(async ()=>{throw new Error('NOT_AVAILABLE');}),/NOT_AVAILABLE/);
});
test('history retries once when newly arrived results change page totals', async () => {
  const raw=Array.from({length:101},()=>run('2026-10-01',30000));let changed=false;
  const loaded=await M.loadHistory(async offset=>{if(offset===100 && !changed){changed=true;raw.unshift(run('2026-10-02',28000));}return page(raw,offset);});
  assert.equal(loaded.total,102);assert.equal(loaded.complete,true);
});

test('history loads three pages concurrently, preserves order and reports complete progress', async () => {
  const raw=Array.from({length:904},()=>run('2026-10-01',30000));let active=0,peak=0;const progress=[];
  const loaded=await M.loadHistory(async offset=>{
    active++;peak=Math.max(peak,active);
    await new Promise(resolve=>setTimeout(resolve,offset===100?20:1));active--;return page(raw,offset);
  },{onProgress:(count,total)=>progress.push([count,total])});
  assert.equal(peak,3);assert.deepEqual(loaded.runs.map(r=>r.id),raw.map(r=>r.id));
  assert.deepEqual(progress[0],[100,904]);assert.deepEqual(progress.at(-1),[904,904]);
});
test('aborted history never publishes partial results or starts further pages', async () => {
  const raw=Array.from({length:904},()=>run('2026-10-01',30000)),controller=new AbortController();let calls=0;
  await assert.rejects(()=>M.loadHistory(async offset=>{calls++;controller.abort();return page(raw,offset);},{signal:controller.signal}),/ABORTED/);
  assert.equal(calls,1);
});

test('season trend uses actual date spacing and leaves source progress unchanged', () => {
  const progress=[{day:'2026-04-01',value:30000},{day:'2026-04-02',value:29900},{day:'2026-04-11',value:29000}];
  const before=JSON.stringify(progress),trend=M.seasonTrend(progress);
  assert.ok(Math.abs(trend.startValue-30000)<1e-8);assert.ok(Math.abs(trend.endValue-29000)<1e-8);
  assert.equal(JSON.stringify(progress),before);assert.equal(trend.last-trend.first,10*86400000);
});
test('season trend supports unchanged and slower seasons, without inventing a sparse trend', () => {
  const days=['2026-04-01','2026-04-05','2026-04-09'];
  let trend=M.seasonTrend(days.map(day=>({day,value:30000})));assert.equal(trend.startValue,30000);assert.equal(trend.endValue,30000);
  trend=M.seasonTrend(days.map((day,i)=>({day,value:30000+i*1000})));assert.equal(trend.startValue,30000);assert.equal(trend.endValue,32000);
  assert.equal(M.seasonTrend([]),null);assert.equal(M.seasonTrend([{day:days[0],value:30000},{day:days[1],value:29000}]),null);
});

test('season improvement compares first three and last three session bests with equal weighting', () => {
  const values=[30000,33000,27000,10000,24000,27000,30000];
  const points=values.map((value,i)=>({day:`2026-04-0${i+1}`,value}));const before=JSON.stringify(points);
  assert.equal(M.seasonImprovement(points),10);assert.equal(M.seasonImprovement([...points].reverse()),10);assert.equal(JSON.stringify(points),before);
});
test('short seasons use disjoint groups and distinguish missing, unchanged and slower results', () => {
  const points=values=>values.map((value,i)=>({day:`2026-04-0${i+1}`,value}));
  assert.equal(M.seasonImprovement([]),null);assert.equal(M.seasonImprovement(points([30000])),null);
  assert.equal(M.seasonImprovement(points([30000,27000])),10);assert.equal(M.seasonImprovement(points([30000,10000,27000])),10);
  assert.equal(M.seasonImprovement(points([30000,30000,24000,30000])),10);
  assert.equal(M.seasonImprovement(points([30000,30000,10000,24000,30000])),10);
  assert.equal(M.seasonImprovement(points([30000,30000,30000,30000,30000,30000])),0);
  assert.equal(M.seasonImprovement(points([30000,33000])),-10);
});

test('D2 rhythm drills contribute only measured section splits to no-gate sessions', () => {
  const drill = run('2026-12-19', 38000, {anchor:'D2_1', start_mode:'SECTION_ONLY', classification:'RHYTHM'});
  drill.splits.push({id:'LAST_STRAIGHT_SPLIT', milliseconds:8000});
  assert.equal(M.modeOf(drill), 'practice');
  assert.equal(M.modeOf({...drill,start_mode:'UNKNOWN'}), 'practice');
  assert.equal(M.modeOf({...drill,start_mode:'GATE'}), null);
  assert.equal(M.modeOf({...drill,classification:'OTHER'}), null);
  assert.equal(M.duration(drill,'RHYTHM_SECTION_SPLIT'),5301);
  assert.equal(M.duration(drill,'LAST_STRAIGHT_SPLIT'),8000);
  for (const metric of ['START_30FT','STRAIGHT1_ELAPSED','HALF_TRACK_ELAPSED','FULL_LAP_ELAPSED','SECOND_HALF'])
    assert.equal(M.duration(drill,metric),null);
  assert.equal(M.duration({...drill,processing_status:'PROVISIONAL'},'RHYTHM_SECTION_SPLIT'),null);
  assert.equal(M.duration({...drill,excluded:true},'RHYTHM_SECTION_SPLIT'),null);
});
