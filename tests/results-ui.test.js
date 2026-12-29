'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'track-rider.html'),'utf8');
const model=fs.readFileSync(path.join(root,'rider-assets/results-model.js'),'utf8'),ui=fs.readFileSync(path.join(root,'rider-assets/results-ui.js'),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
  const records=[];let id=0;
  for(const [day,count,base] of [['2026-10-07',2,31000],['2026-10-10',4,30000],['2026-10-14',3,29000],['2026-10-21',16,30000]]){
    for(let i=0;i<count;i++)records.push({id:`test-${++id}`,revision:1,occurred_at:`${day}T18:${String(i).padStart(2,'0')}:00Z`,start_mode:'GATE',anchor:'GATE',classification:'FULL_LAP',processing_status:'COMPLETED',validity:'VALID',ranking_eligible:true,date_uncertain:false,comparison_scope:'setup',splits:[{id:'FULL_LAP_ELAPSED',milliseconds:day==='2026-10-21' && i<2?28000:base+i*13},{id:'START_30FT',milliseconds:1550+i*10},{id:'STRAIGHT1_ELAPSED',milliseconds:6000+i*10},{id:'HALF_TRACK_ELAPSED',milliseconds:14000+i*10},{id:'RHYTHM_SECTION_SPLIT',milliseconds:5800+i*10},{id:'LAST_STRAIGHT_SPLIT',milliseconds:6200+i*10}]});
  }
  records.push({...structuredClone(records.at(-1)),id:'practice',anchor:'D1_1',start_mode:'ROLLING',classification:'RHYTHM_ONLY'});
  return records.reverse();
}
async function boot({records=fixture(),query='profile=fixture-rider&layout=advanced',fetchHook}={}){
  const dom=new JSDOM(html,{url:`https://results.example.test/track-rider.html?${query}`,runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;let status=200,delayed=null,scheduled=[];
  w.AbortController=global.AbortController;w.AbortSignal=global.AbortSignal;w.CSS={escape:s=>s};
  w.setTimeout=fn=>{scheduled.push(fn);return scheduled.length;};w.clearTimeout=()=>{};
  const response=async url=>{
    if(fetchHook){const hooked=await fetchHook(url);if(hooked)return hooked;}
    const q=new URL(url,w.location).searchParams;
    if(q.get('resource')==='health')return {ok:true,json:async()=>({track:{id:'test-track',name:'Fixture Track',time_zone:'America/Los_Angeles',season_start_month:1}})};
    if(delayed)await delayed;
    const offset=Number(q.get('offset')),limit=Number(q.get('limit'));
    return {ok:status===200,status,json:async()=>({profile:{id:'fixture-rider',name:'Fixture Rider'},chip_identity:'TEST123',total:records.length,offset,limit,runs:structuredClone(records.slice(offset,offset+limit))})};
  };
  w.fetch=response;w.eval(model);w.eval(ui);for(let i=0;i<8;i++)await tick();
  return {dom,w,d:w.document,records,setStatus:value=>{status=value;},setDelay:value=>{delayed=value;},scheduled,
    click:selector=>{w.document.querySelector(selector).dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true}));},flush:async()=>{for(let i=0;i<8;i++)await tick();}};
}
test('daily UI: latest 12 bars and rows, whole-day best outside the chart, all/collapse',async()=>{
  const a=await boot();try{
    assert.equal(a.d.getElementById('workspace').hidden,false);assert.equal(a.d.querySelectorAll('#runs details').length,12);
    assert.equal(a.d.querySelectorAll('#chart rect').length,12);assert.equal(a.d.querySelectorAll('#chart .pb-fastest').length,0);assert.equal(a.d.querySelectorAll('#runs .pb-best-row').length,0);
    assert.match(a.d.getElementById('stats').textContent,/28.000 s/);assert.equal(a.d.getElementById('show-all').textContent,'Show all 16 times for the day');
    a.click('#show-all');assert.equal(a.d.querySelectorAll('#runs details').length,16);assert.equal(a.d.querySelectorAll('#runs .pb-best-row').length,2);assert.equal(a.d.querySelectorAll('#chart rect').length,12);assert.equal(a.d.querySelector('#chart .pb-best-value'),null);
    const chartLabels=[...a.d.querySelectorAll('#chart rect title')].map(el=>el.textContent);assert.match(chartLabels[0],/^Run 5 /);assert.match(chartLabels.at(-1),/^Run 16 /);assert.doesNotMatch(a.d.body.textContent,/Effort|effort/);
    a.d.querySelector('#runs details').open=true;a.click('[data-comparison="daily"]');assert.equal(a.d.querySelectorAll('#runs details').length,16);assert.equal(a.d.querySelector('#runs details').open,true);
    assert.match(a.d.querySelector('#runs .pb-best-row .pb-row-values').textContent,/=0.000 s/);
    assert.match(a.d.querySelector('#runs .pb-splits').textContent,/First Straight/);assert.match(a.d.querySelector('#runs .pb-splits').textContent,/Half Lap/);assert.match(a.d.querySelector('#runs .pb-splits').textContent,/Second Half/);
    a.click('#show-all');assert.equal(a.d.querySelectorAll('#runs details').length,12);
  }finally{a.dom.window.close();}
});
test('season UI hides all comparison content, date drilldown restores daily reference',async()=>{
  const a=await boot();try{
    a.click('[data-comparison="season"]');a.click('[data-view="season"]');
    assert.equal(a.d.getElementById('comparison').hidden,true);assert.equal(a.d.getElementById('legend').hidden,true);assert.equal(a.d.getElementById('show-all').hidden,true);
    assert.equal(a.d.querySelectorAll('#runs .pb-delta').length,0);assert.equal(a.d.querySelectorAll('#stats .pb-delta').length,0);assert.equal(a.d.querySelectorAll('#stats .pb-stat').length,2);assert.equal(a.d.querySelectorAll('#chart circle').length,4);assert.equal(a.d.querySelectorAll('#stats .pb-best-stat').length,0);assert.equal(a.d.querySelectorAll('#chart .pb-season-fit').length,1);
    assert.ok(a.d.querySelector('#chart .pb-season-fit:last-child'));
    assert.match(a.d.getElementById('list-title').textContent,/Fastest/);assert.equal(a.d.querySelectorAll('#runs details').length,12);
    a.click('#chart a');assert.equal(a.d.querySelectorAll('#chart .pb-season-fit').length,0);assert.equal(a.d.getElementById('comparison').hidden,false);assert.equal(a.d.querySelector('[data-comparison="season"]').getAttribute('aria-pressed'),'true');
  }finally{a.dom.window.close();}
});
test('mode and metric transitions reset expansion and practice defaults to Rhythm',async()=>{
  const a=await boot();try{
    a.click('#show-all');a.click('[data-metric="STRAIGHT1_ELAPSED"]');assert.equal(a.d.querySelectorAll('#runs details').length,12);assert.match(a.d.getElementById('chart-title').textContent,/First Straight/);
    a.click('[data-mode="practice"]');assert.equal(a.d.getElementById('results-app').dataset.mode,'practice');assert.match(a.d.getElementById('chart-title').textContent,/Rhythm/);assert.equal(a.d.querySelector('[data-metric="START_30FT"]'),null);assert.match(a.d.getElementById('metrics').textContent,/Timed Lap/);assert.equal(a.d.querySelectorAll('#runs details').length,1);assert.equal(a.d.getElementById('show-all').hidden,true);
  }finally{a.dom.window.close();}
});
test('start hill chart minor grid is 0.10s and best label stays above every bar',async()=>{
  const records=fixture();records[1].splits.find(s=>s.id==='START_30FT').milliseconds=1540;
  const a=await boot({records});try{
    a.click('[data-metric="START_30FT"]');const chart=a.d.getElementById('chart');const lines=[...chart.querySelectorAll('line')];assert.ok(lines.length>=6);assert.ok(chart.querySelector('.pb-minor-grid'));
    const label=Number(chart.querySelector('.pb-best-value').getAttribute('y'));for(const bar of chart.querySelectorAll('rect'))assert.ok(label<Number(bar.getAttribute('y')));
    const values=[...chart.querySelectorAll('text')].map(x=>x.textContent);assert.ok(values.some(x=>/^1\.50$/.test(x)));assert.match(chart.querySelector('.pb-best-value').textContent,/1.540 s/);
  }finally{a.dom.window.close();}
});
test('published unassessed history fills daily and season views without developer assessment labels',async()=>{
  const records=fixture().map(r=>({...r,validity:'UNASSESSED',ranking_eligible:false,date_uncertain:true}));const before=JSON.stringify(records),a=await boot({records});try{
    assert.equal(a.d.querySelectorAll('#runs details').length,12);assert.equal(a.d.querySelectorAll('#chart rect').length,12);
    assert.match(a.d.getElementById('stats').textContent,/28.000 s/);assert.match(a.d.getElementById('reference').textContent,/3-session avg/);
    assert.ok(a.d.querySelector('#runs .pb-delta'));assert.equal(a.d.getElementById('recorded-history'),null);assert.doesNotMatch(a.d.body.textContent,/Unassessed|eligible/);
    a.click('#show-all');assert.equal(a.d.querySelectorAll('#runs .pb-best-row').length,2);
    a.click('[data-view="season"]');assert.equal(a.d.querySelectorAll('#chart circle').length,4);assert.equal(a.d.querySelectorAll('#runs details').length,12);assert.equal(a.d.querySelectorAll('#runs .pb-delta').length,0);
    a.click('[data-mode="practice"]');assert.equal(a.d.querySelectorAll('#chart circle').length,1);assert.match(a.d.getElementById('chart-title').textContent,/Rhythm/);
    assert.equal(JSON.stringify(records),before);
  }finally{a.dom.window.close();}
});
test('refresh retains date, baseline, expansion and details; privacy denial clears old results',async()=>{
  const a=await boot();try{
    a.click('#show-all');a.click('[data-comparison="daily"]');a.d.querySelector('#runs details').open=true;a.click('#refresh');await a.flush();
    assert.equal(a.d.querySelectorAll('#runs details').length,16);assert.equal(a.d.querySelector('#runs details').open,true);assert.equal(a.d.querySelector('[data-comparison="daily"]').getAttribute('aria-pressed'),'true');
    a.setStatus(403);a.click('#refresh');await a.flush();assert.equal(a.d.getElementById('workspace').hidden,true);assert.equal(a.d.getElementById('runs').textContent,'');assert.equal(a.d.getElementById('stats').textContent,'');assert.equal(a.d.getElementById('rider-name').textContent,'Rider results');
  }finally{a.dom.window.close();}
});
test('rapid navigation during refresh keeps the newest UI selection',async()=>{
  const a=await boot();try{
    let release;const pending=new Promise(resolve=>{release=resolve;});a.setDelay(pending);a.click('#refresh');await tick();a.click('[data-mode="practice"]');a.click('[data-view="season"]');release();await a.flush();
    assert.equal(a.d.getElementById('results-app').dataset.mode,'practice');assert.equal(a.d.getElementById('results-app').dataset.scope,'season');assert.match(a.d.getElementById('chart-title').textContent,/Rhythm/);
  }finally{a.dom.window.close();}
});
test('chip route uses chip identity and never asserts profile ownership',async()=>{
  const a=await boot({query:'chip=TEST123&layout=advanced'});try{assert.equal(a.d.getElementById('rider-name').textContent,'Chip TEST123');assert.equal(a.d.getElementById('workspace').hidden,false);}finally{a.dom.window.close();}
});
test('source HTML escapes API-controlled identity and IDs',async()=>{
  const records=fixture();records[0].id='x"><img src=x onerror=alert(1)>';
  const a=await boot({records});try{a.click('[data-mode="practice"]');assert.equal(a.d.querySelectorAll('#runs img').length,0);assert.equal(a.d.querySelectorAll('#runs details').length,1);}finally{a.dom.window.close();}
});
test('initial date has the chosen metric, extra splits remain available and keyboard focus survives',async()=>{
  const records=fixture();records.unshift({...structuredClone(records[1]),id:'partial-later',occurred_at:'2026-10-22T18:00:00Z',classification:'HALF_TRACK'});
  records[1].splits.push({id:'STRAIGHT3_ELAPSED',label:'Gate to loop 3',milliseconds:23000});
  const a=await boot({records});try{
    assert.match(a.d.getElementById('chart-title').textContent,/Oct 21/);
    const metric=a.d.querySelector('[data-metric="STRAIGHT1_ELAPSED"]');metric.focus();a.click('[data-metric="STRAIGHT1_ELAPSED"]');assert.equal(a.d.activeElement.dataset.metric,'STRAIGHT1_ELAPSED');
    a.click('[data-mode="practice"]');assert.match(a.d.getElementById('runs').textContent,/First Loop to Loop 3/);
  }finally{a.dom.window.close();}
});

test('complete recent days render before older pages; season claims wait for the entire history',async()=>{
  const original=fixture();const older=Array.from({length:105},(_,i)=>({...structuredClone(original[1]),id:`older-${i}`,occurred_at:'2026-04-01T18:00:00Z'}));
  const records=[...original,...older];older[104].splits[0].milliseconds=27000;
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const a=await boot({records,fetchHook:async url=>{const q=new URL(url,'https://results.example.test').searchParams;if(Number(q.get('offset'))>=100)await pending;}});
  try{
    assert.equal(a.d.getElementById('workspace').hidden,false);assert.equal(a.d.querySelectorAll('#chart rect').length,12);assert.equal(a.d.querySelectorAll('#runs details').length,12);
    assert.match(a.d.getElementById('reference').textContent,/Loading comparison/);assert.equal(a.d.querySelector('[data-view="season"]').disabled,true);
    assert.doesNotMatch(a.d.getElementById('all-sessions').textContent,/Apr 1/);assert.equal(a.d.querySelectorAll('#runs .pb-season-trend').length,0);
    assert.doesNotMatch(a.d.getElementById('stats').textContent,/New season best|First season benchmark/);
    release();await a.flush();assert.equal(a.d.querySelector('[data-view="season"]').disabled,false);
    assert.match(a.d.getElementById('stats').textContent,/27.000 s/);assert.match(a.d.getElementById('all-sessions').textContent,/Apr 1/);
    a.click('[data-view="season"]');assert.equal(a.d.querySelectorAll('#chart circle').length,5);assert.match(a.d.querySelector('#runs .pb-run-time').textContent,/27.000 s/);
  }finally{release();a.dom.window.close();}
});
test('privacy denial on a later page clears the initial daily display',async()=>{
  const original=fixture(),records=[...original,...Array.from({length:105},(_,i)=>({...structuredClone(original[1]),id:`older-${i}`,occurred_at:'2026-04-01T18:00:00Z'}))];
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const a=await boot({records,fetchHook:async url=>{const q=new URL(url,'https://results.example.test').searchParams;if(Number(q.get('offset'))>=100){await pending;return {ok:false,status:403};}}});
  try{assert.equal(a.d.getElementById('workspace').hidden,false);release();await a.flush();assert.equal(a.d.getElementById('workspace').hidden,true);assert.equal(a.d.getElementById('runs').textContent,'');assert.match(a.d.getElementById('status').textContent,/not available/);}finally{release();a.dom.window.close();}
});

test('season percentage uses method 1, updates by mode and metric, and switches back to daily comparisons',async()=>{
  const a=await boot();try{
    assert.equal(a.d.getElementById('season-improvement').hidden,false);
    const badge=()=>a.d.getElementById('season-improvement').textContent;
    assert.equal(badge(),'+6.7%Recent trend');
    a.click('[data-comparison="season"]');assert.equal(badge(),'+3.4%Recent trend');
    a.click('[data-comparison="daily"]');assert.equal(badge(),'+3.4%Recent trend');
    const dates=a.d.getElementById('all-sessions');
    dates.value='2026-10-07';dates.dispatchEvent(new a.dom.window.Event('change',{bubbles:true}));
    assert.equal(a.d.getElementById('improvement-value').textContent,'—');
    a.click('[data-view="season"]');assert.equal(a.d.getElementById('season-improvement').hidden,false);
    assert.equal(a.d.getElementById('improvement-value').textContent,'+6.6%');assert.ok(a.d.getElementById('season-improvement').classList.contains('pb-faster'));
    assert.equal(a.d.getElementById('season-improvement').textContent,'+6.6%Season improvement');
    a.click('[data-metric="STRAIGHT1_ELAPSED"]');assert.equal(a.d.getElementById('improvement-value').textContent,'0.0%');assert.ok(a.d.getElementById('season-improvement').classList.contains('pb-neutral'));
    a.click('[data-mode="practice"]');assert.equal(a.d.getElementById('improvement-value').textContent,'—');
    a.click('[data-day="2026-10-21"]');assert.equal(a.d.getElementById('season-improvement').hidden,false);
  }finally{a.dom.window.close();}
});
test('slower season shows a negative percentage and privacy denial removes it',async()=>{
  const records=fixture().filter(r=>r.anchor==='GATE');
  for(const r of records)r.splits.find(s=>s.id==='FULL_LAP_ELAPSED').milliseconds=r.occurred_at.startsWith('2026-10-21')?36000:30000;
  const a=await boot({records});try{
    a.click('[data-view="season"]');assert.equal(a.d.getElementById('improvement-value').textContent,'−10.0%');assert.ok(a.d.getElementById('season-improvement').classList.contains('pb-slower'));
    a.setStatus(403);a.click('#refresh');await a.flush();assert.equal(a.d.getElementById('season-improvement').hidden,true);assert.equal(a.d.getElementById('improvement-value').textContent,'');
  }finally{a.dom.window.close();}
});

test('No-gate tab charts D2-only practice and shows optional finish split', async () => {
  const drill = {...fixture()[0],anchor:'D2_1',start_mode:'SECTION_ONLY',classification:'RHYTHM',
    splits:[{id:'RHYTHM_SECTION_SPLIT',milliseconds:9360},{id:'LAST_STRAIGHT_SPLIT',milliseconds:10123}]};
  const a=await boot({records:[drill]});
  try {
    a.click('[data-mode="practice"]');
    assert.match(a.d.getElementById('chart').textContent,/9\.360/);
    assert.match(a.d.getElementById('runs').textContent,/9\.360/);
    assert.match(a.d.getElementById('runs').textContent,/10\.123/);
  } finally {a.dom.window.close();}
});
test('My Times defaults to recent runs and shares the selected day both ways',async()=>{
  const a=await boot({query:'profile=fixture-rider',records:fixture().filter(r=>r.anchor==='GATE')});
  try{
    const el=id=>a.d.getElementById(id);
    assert.equal(el('my-times').hidden,false);
    assert.equal(el('advanced-results').hidden,true);
    assert.equal(el('simple-runs').children.length,3);
    assert.match(el('simple-more').textContent,/Fastest 28.000 s/);
    assert.match(el('latest-time').textContent,/0.013 s slower/);
    a.click('#simple-more');
    assert.equal(el('simple-runs').children.length,16);
    el('simple-day').selectedIndex=3;
    el('simple-day').dispatchEvent(new a.w.Event('change',{bubbles:true}));
    a.click('[data-layout="advanced"]');
    assert.equal(el('advanced-results').hidden,false);
    assert.equal(el('all-sessions').value,'2026-10-07');
    a.click('[data-day="2026-10-10"]');
    a.click('[data-layout="simple"]');
    assert.match(el('simple-day').selectedOptions[0].textContent,/Oct 10/);
    a.click('#refresh');await a.flush();
    assert.match(el('simple-day').selectedOptions[0].textContent,/Oct 10/);
    a.click('[data-layout="advanced"]');
    assert.equal(a.d.querySelector('[data-day="2026-10-10"]').getAttribute('aria-pressed'),'true');
  }finally{a.w.close();}
});
test('chip link opens practice in My Times and clears it on access loss',async()=>{
  const a=await boot({query:'chip=TEST123',records:fixture().filter(r=>r.id==='practice')});
  try{
    assert.match(a.d.querySelector('#latest-time').textContent,/Rhythm/);
    a.setStatus(403);a.click('#refresh');await a.flush();
    assert.equal(a.d.querySelector('#my-times').textContent.trim(),'');
  }finally{a.w.close();}
});
test('My Times estimates pedals against the fastest lap, including hidden runs',async()=>{
  const a=await boot({query:'profile=fixture-rider',records:fixture().filter(r=>r.anchor==='GATE')});
  try{
    assert.match(a.d.querySelector('#latest-time').textContent,/Estimated missed pedals: 7/);
    assert.doesNotMatch(a.d.querySelector('#latest-time').textContent,/Based on/);
    assert.equal(a.d.querySelector('.pb-pedals').getAttribute('popovertarget'),'pedal-info');
    assert.match(a.d.querySelector('#pedal-detail').textContent,/28.000 s/);
    const m=a.w.PBMXResults;
    assert.equal(m.missedPedals(42000,40000,55),6);
    assert.equal(m.missedPedals(57000,55000,55),6);
    assert.equal(m.missedPedals(62000,60000),5);
    assert.equal(m.missedPedals(42000,40000,66),5);
  }finally{a.w.close();}
});
test('My Times shows the newest lap before a long riding day completes without premature estimates',async()=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const a=await boot({query:'profile=fixture-rider',records:fixture().filter(r=>r.anchor==='GATE'),
    fetchHook:async url=>{if(url.includes('limit=100'))await pending;}});
  try{
    assert.match(a.d.querySelector('#quick-time').textContent,/30.195 s/);
    assert.equal(a.d.querySelector('.pb-pedals'),null);
    release();await a.flush();
    assert.equal(a.d.querySelector('#quick-time').hidden,true);
    assert.match(a.d.querySelector('#latest-time').textContent,/Estimated missed pedals: 7/);
  }finally{release();a.w.close();}
});
test('a complete practice day opens while older history is pending',async()=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const records=fixture();
  records[0].occurred_at='2026-10-22T18:00:00Z';
  const a=await boot({query:'profile=fixture-rider',records,fetchHook:async url=>{if(url.includes('limit=100'))await pending;}});
  try{
    assert.match(a.d.querySelector('#latest-time').textContent,/Rhythm/);
    assert.equal(a.d.querySelector('#my-times').hidden,false);
    release();await a.flush();
    assert.match(a.d.querySelector('#latest-time').textContent,/Rhythm/);
  }finally{release();a.w.close();}
});
test('My Times keeps the latest full lap and its estimate after a partial gate run',async()=>{
  const records=fixture().filter(r=>r.anchor==='GATE');
  const last=records.find(r=>r.occurred_at.includes('10-21T18:15'));
  last.classification='HALF_TRACK';
  const a=await boot({query:'profile=fixture-rider',records});
  try{
    assert.match(a.d.querySelector('#latest-time').textContent,/Latest Full Lap .*30.182 s/);
    assert.match(a.d.querySelector('.pb-pedals').textContent,/Estimated missed pedals: 7/);
  }finally{a.w.close();}
  for(const r of records)r.classification='HALF_TRACK';
  const b=await boot({query:'profile=fixture-rider',records});
  try{
    assert.equal(b.d.querySelector('.pb-pedals'),null);
    assert.match(b.d.querySelector('#latest-time').textContent,/No full laps yet.*Advanced Results/);
  }finally{b.w.close();}
});
