/* Public, read-only rider results. No persisted rider data or browser credentials. */
(function () {
  'use strict';
  const M = window.PBMXResults, $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const chip = params.get('chip'), profile = params.get('profile');
  const state = { mode: params.get('mode') === 'practice' ? 'practice' : 'gate', view: params.get('view') === 'season' ? 'season' : 'day',
    metric: null, season: params.get('season'), context: null, day: /^\d{4}-\d{2}-\d{2}$/.test(params.get('date')) ? params.get('date') : null,
    comparison: 'recent', showAll: false };
  state.metric = M.MODES[state.mode].includes(params.get('metric')) ? params.get('metric') : M.MODES[state.mode][0];
  let payload = null, runs = [], track = null, summary = null, controller = null, requestId = 0, lastFull = 0, timer = null;
  let chartFrame = 0, expandedIds = new Set();
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const seconds = value => value == null ? '—' : `${(value / 1000).toFixed(3)} s`;
  const dateLabel = day => day ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${day}T12:00:00Z`)) : 'No sessions';
  const timeLabel = run => new Intl.DateTimeFormat('en-US', { timeZone: track.time_zone, hour: 'numeric', minute: '2-digit' }).format(new Date(run.occurred_at));
  const metricLabel = metric => state.mode === 'practice' && metric === 'FULL_LAP_ELAPSED' ? 'Timed Lap' : M.METRICS[metric];
  const delta = value => `<span class="pb-delta pb-${value == null || value === 0 ? 'neutral' : value < 0 ? 'faster' : 'slower'}">${value == null ? '—' : `${value === 0 ? '=' : value < 0 ? '−' : '+'}${seconds(Math.abs(value))}`}</span>`;
  function button(text, key, value, active) { return `<button type="button" data-${key}="${escape(value)}" aria-pressed="${active}">${escape(text)}</button>`; }
  function options(id, items, selected) {
    $(id).innerHTML = items.map(item => `<option value="${escape(item.value)}"${item.value === selected ? ' selected' : ''}>${escape(item.label)}</option>`).join('');
  }
  let advanced = params.get('layout') === 'advanced' || state.view === 'season';
  let sessions = [], simpleAll = false;
  function sessionList() {
    const seen = new Map(), result = [];
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i], { day, mode, season, context } = run;
      const key = JSON.stringify([day, mode, context]);
      if (!day || !mode) continue;
      const fullLap = M.duration(run, 'FULL_LAP_ELAPSED') != null;
      if (seen.has(key)) {
        if (fullLap) seen.get(key).metric = 'FULL_LAP_ELAPSED';
        continue;
      }
      const metric = M.MODES[mode].find(id => M.duration(run, id) != null);
      if (!metric) continue;
      const session = { day, mode, season, context, time: timeLabel(run),
        metric: mode === 'gate' || fullLap ? 'FULL_LAP_ELAPSED' : metric };
      seen.set(key, session);
      result.push(session);
    }
    return result;
  }
  function selectSession(session) {
    const { day, mode, season, context, metric } = session;
    Object.assign(state, { day, mode, season, context, metric, view: 'day', showAll: false });
    simpleAll = false;
  }
  function renderSimple(today) {
    const index = sessions.findIndex(s => s.day === state.day && s.mode === state.mode && s.context === state.context);
    const session = sessions[index];
    const counts = new Map();
    for (const s of sessions) {
      const key = s.day + s.mode;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const choices = sessions.map((s, i) => ({
      value: String(i), label: (s.day === today ? 'Today' : dateLabel(s.day) + ', ' + s.day.slice(0,4)) +
        (s.mode === 'gate' ? ' · Gate' : ' · No gate') +
        (counts.get(s.day + s.mode) > 1 ? ' · ' + s.time : '')
    }));
    if (!session) choices.unshift({ value: '-1', label: state.day ? dateLabel(state.day) : 'No sessions' });
    options('simple-day', choices, String(index));
    const data = session && M.summarize(runs, { ...state, view: 'day', metric: session.metric, showAll: true });
    const rows = data?.rows || [], [latest, previous] = rows;
    const diff = previous && latest.value - previous.value;
    const change = !previous ? 'First recorded time for this session' : !diff ? 'Same time as the previous run' :
      seconds(Math.abs(diff)) + (diff < 0 ? ' faster' : ' slower') + ' than run ' + escape(previous.index);
    let pedals = '';
    $('pedal-detail').textContent = '';
    if (latest) {
      // Keep the latest split visible while estimating only from completed laps.
      const showingLap = session.metric === 'FULL_LAP_ELAPSED';
      const laps = showingLap ? rows : M.summarize(runs, {
        ...state, view: 'day', metric: 'FULL_LAP_ELAPSED', showAll: true
      }).rows;
      const comparable = laps.filter(e => e.run.chip_id === latest.run.chip_id &&
        e.run.capture_session_id === latest.run.capture_session_id);
      if (comparable.length > 1) {
        const lap = comparable[0];
        const best = comparable.reduce((min, e) => Math.min(min, e.value), lap.value);
        const n = M.missedPedals(lap.value, best, lap.run.rollout_inches);
        const reference = showingLap ? '' : 'Last full lap (' + seconds(lap.value) + ') · ';
        pedals = '<button type="button" class="pb-pedals" popovertarget="pedal-info">' +
          reference + 'Estimated missed pedals: <b>' + n + '</b> <i aria-hidden="true">i</i></button>';
        $('pedal-detail').textContent = 'Based on the gap to your fastest comparable lap (' + seconds(best) + ').';
      } else {
        pedals = '<small class="pb-pedal-wait">' + (comparable.length ?
          'Complete one more comparable full lap for a pedal estimate.' :
          'Pedal estimates need two comparable full laps.') + '</small>';
      }
    }
    const hero = latest ?
      '<span>Latest ' + escape(metricLabel(session.metric)) + ' · Run ' + escape(latest.index) +
      '</span><strong>' + seconds(latest.value) + '</strong>' + change + pedals :
      session?.mode === 'gate' ? 'No full laps yet. See Advanced Results for split times.' : 'No times recorded for this session.';
    if ($('latest-time').innerHTML !== hero) $('latest-time').innerHTML = hero;
    $('simple-title').textContent = rows.length ? (state.day === today ? 'Today’s runs' : 'Session runs') + ' · ' + rows.length : '';
    const visible = simpleAll ? rows : rows.slice(0,3);
    $('simple-runs').innerHTML = visible.map(e =>
      '<div><span>Run ' + escape(e.index) + (rows.length > 1 && e.value === data.dayBest.value ? ' <b>Fastest</b>' : '') +
      '</span><span>' + escape(timeLabel(e.run)) + '</span><strong>' + seconds(e.value) + '</strong></div>').join('');
    $('simple-more').hidden = rows.length <= 3;
    $('simple-more').setAttribute('aria-expanded', String(simpleAll));
    $('simple-more').textContent = simpleAll ? 'Show fewer runs' : 'Show all ' + rows.length + ' runs' +
      (rows.length && !visible.some(e => e.value === data.dayBest.value) ? ' · Fastest ' + seconds(data.dayBest.value) : '');
  }
  function reconcile() {
    const modes = runs.filter(r => r.mode === state.mode && r.day);
    const seasons = [...new Set(modes.map(r => r.season))].sort().reverse();
    if (!seasons.includes(state.season)) state.season = seasons[0] || null;
    const within = modes.filter(r => r.season === state.season);
    const contexts = [...new Set(within.slice().reverse().map(r => r.context))];
    if (!contexts.includes(state.context)) state.context = within.findLast(r => r.day === state.day)?.context || contexts[0] || null;
    options('season', seasons.map(value => ({ value, label: track.season_start_month === 1 ? `${value} season` : `${value}–${Number(value)+1} season` })), state.season);
    const setupItems = contexts.map((value, i) => {
      const entries = within.filter(r => r.context === value);
      return { value, label: `${i === 0 ? 'Latest setup' : `Earlier setup ${i}`} · ${dateLabel(entries.at(-1).day)}` };
    });
    options('setup', setupItems, state.context); $('setup-label').hidden = contexts.length < 2;
    summary = M.summarize(runs, state);
    // Do not switch a chosen date merely because that metric has no times on it.
    const allDates = [...new Set(M.scoped(runs, state).map(r => r.day))].sort().reverse();
    if (!state.day || !allDates.includes(state.day)) state.day = summary.dates[0] || allDates[0] || null;
    summary = M.summarize(runs, state); summary.navigationDates = allDates;
  }
  function recordNote(value) {
    if (!value || !payload.complete) return '';
    const ref = summary.priorRecord.value;
    if (ref == null) return '<span class="pb-small">First season benchmark</span>';
    const difference = M.difference(value.value, ref);
    return `<span class="pb-season-trend">${delta(difference)} · ${difference < 0 ? 'New season best' : difference > 0 ? 'Off season best' : 'Matched season best'}</span>`;
  }
  function stat(label, value, detail) {
    return `<div class="pb-stat"><span class="pb-stat-label">${escape(label)}</span><strong class="pb-value">${value}</strong>${detail}</div>`;
  }
  function splitMarkup(run) {
    const metrics = [...M.MODES[state.mode]];
    for (const split of run.splits || []) {
      if (!metrics.includes(split.id) && (state.mode === 'gate' || split.id !== 'START_30FT')) metrics.push(split.id);
    }
    return metrics.map(metric => {
      const extraLabel = metric === 'STRAIGHT3_ELAPSED' ? (state.mode === 'gate' ? 'Gate to Loop 3' : 'First Loop to Loop 3') :
        metric === 'STRAIGHT2_SPLIT' ? 'Second Straight' : (run.splits || []).find(split => split.id === metric)?.label;
      const label = metricLabel(metric) || extraLabel || 'Section';
      return `<span>${escape(label)}<b>${seconds(M.duration(run, metric))}</b></span>`;
    }).join('');
  }
  function row(entry) {
    const season = state.view === 'season';
    const best = season ? summary.seasonBest : summary.dayBest;
    const isBest = best && entry.value === best.value;
    const badge = isBest ? season ? 'Season best' : 'Day best' : '';
    const open = expandedIds.has(entry.run.id);
    return `<details class="pb-run${isBest ? ' pb-best-row' : ''}" data-run-id="${escape(entry.run.id)}"${open ? ' open' : ''}><summary><span class="pb-row-name"><span>${season ? `${escape(dateLabel(entry.day))} · ` : ''}${escape(timeLabel(entry.run))}</span><span class="pb-small">Run ${escape(entry.index)}${badge ? ` · <span class="pb-badge">${badge}</span>` : ''}</span>${isBest && !season ? recordNote(entry) : ''}</span><span class="pb-row-values"><span class="pb-run-time">${seconds(entry.value)}</span>${!season ? delta(M.difference(entry.value, summary.reference.value)) : ''}</span></summary><div class="pb-splits">${splitMarkup(entry.run)}</div></details>`;
  }
  function render() {
    const focus = document.activeElement, focusId = focus?.id, focusData = focus?.dataset ? { ...focus.dataset } : {};
    expandedIds = new Set([...document.querySelectorAll('details[data-run-id][open]')].map(el => el.dataset.runId));
    if (!advanced) {
      sessions = sessionList();
      if (!state.context && sessions.length) {
        const preferred = sessions.find(s => (!state.day || s.day === state.day) &&
          (!state.season || s.season === state.season) && (!params.has('mode') || s.mode === state.mode));
        selectSession(preferred || sessions.find(s => s.day === state.day) || sessions[0]);
      }
    }
    reconcile();
    const season = state.view === 'season', s = summary, dates = s.navigationDates;
    $('results-app').dataset.mode = state.mode; $('results-app').dataset.scope = state.view;
    $('track-context').textContent = [track.name || track.id, advanced && state.season && `${state.season} season`, state.mode === 'gate' ? 'Gate sessions' : 'No-gate practice'].filter(Boolean).join(' · ');
    document.querySelectorAll('[data-mode]').forEach(el => { if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed', String(el.dataset.mode === state.mode)); });
    const today = M.dayAt(new Date().toISOString(), track.time_zone);
    $('quick-time').hidden = true;
    $('quick-time').replaceChildren();
    $('workspace').hidden = false;
    $('advanced-results').hidden = !advanced;
    $('my-times').hidden = advanced;
    if (advanced) $('pedal-info').hidePopover?.();
    document.querySelectorAll('[data-layout]').forEach(el =>
      el.setAttribute('aria-pressed', String((el.dataset.layout === 'advanced') === advanced)));
    if (!advanced) {
      renderSimple(today);
      return;
    }
    $('periods').innerHTML = button('Season', 'view', 'season', season) + dates.slice(0, 3).map((day, i) => button(`${i === 0 ? 'Latest · ' : ''}${day === today ? 'Today' : dateLabel(day)}`, 'day', day, !season && state.day === day)).join('') +
      `<select id="all-sessions" aria-label="All sessions"><option value="">All sessions</option>${dates.map(day => `<option value="${day}"${!season && state.day === day && !dates.slice(0,3).includes(day) ? ' selected' : ''}>${escape(dateLabel(day))}</option>`).join('')}</select>`;
    // Never present a partial history as a complete season or use it for season comparisons.
    document.querySelectorAll('[data-view="season"], [data-mode], #season, #setup').forEach(el => {
      if (el.matches('button, select')) el.disabled = !payload.complete;
    });
    $('metrics').innerHTML = M.MODES[state.mode].map(metric => button(metricLabel(metric), 'metric', metric, state.metric === metric)).join('');
    $('chart-title').textContent = `${metricLabel(state.metric)} · ${season ? 'Season progress' : dateLabel(state.day)}`;
    $('chart-context').textContent = season ? `${s.progress.length} sessions` : `${s.dayEntries.length > 12 ? `Latest 12 of ${s.dayEntries.length}` : s.dayEntries.length} runs · riding order`;
    const recent = state.comparison === 'recent';
    const target = recent ? s.reference : s.priorRecord;
    let improvement = null;
    if (payload.complete) {
      if (season) improvement = M.seasonImprovement(s.progress);
      else if (s.dayBest && target.value > 0) improvement = (target.value - s.dayBest.value) / target.value * 100;
    }
    $('improvement-label').textContent = season ? 'Season improvement' : 'Recent trend';
    $('season-improvement').title = season ? '' : recent ? `Day best vs ${target.label}` : 'Day best vs season best before this date';
    const roundedImprovement = improvement == null ? null : Math.sign(improvement) * Math.round(Math.abs(improvement) * 10) / 10;
    $('season-improvement').hidden = false;
    $('season-improvement').className = `pb-improvement pb-${roundedImprovement == null || roundedImprovement === 0 ? 'neutral' : roundedImprovement > 0 ? 'faster' : 'slower'}`;
    $('improvement-value').textContent = roundedImprovement == null ? '—' : `${roundedImprovement > 0 ? '+' : roundedImprovement < 0 ? '−' : ''}${Math.abs(roundedImprovement).toFixed(1)}%`;
    renderChart();
    const latest = s.progress.at(-1), current = season ? latest : s.dayBest;
    $('stats').innerHTML = stat(season ? 'Latest session best' : 'Day best', seconds(current?.value), `${!season ? recordNote(current) : ''}<span class="pb-small">${current ? `${escape(dateLabel(current.day))} · ${escape(timeLabel(current.run))}` : 'No times yet'}</span>`) +
      stat('Season best', payload.complete ? seconds(s.seasonBest?.value) : '—', `<span class="pb-small">${!payload.complete ? 'Loading season…' : s.seasonBest ? escape(dateLabel(s.seasonBest.day)) : '—'}</span>`) +
      (season ? '' : stat('Versus previous session', delta(payload.complete && current && s.previousBest ? M.difference(current.value, s.previousBest.value) : null), `<span class="pb-small">${!payload.complete ? 'Loading sessions…' : s.previousBest ? `Compared with ${escape(dateLabel(s.previousBest.day))}` : 'No earlier sessions'}</span>`));
    $('list-title').textContent = `${season ? 'Fastest' : 'Latest'} ${metricLabel(state.metric).toLowerCase()} times`;
    $('list-context').textContent = `${season ? 'Season · fastest first' : `${dateLabel(state.day)} · newest first`} · ${s.rows.length} of ${season ? s.list.length : s.dayEntries.length}`;
    $('comparison').hidden = season; $('legend').hidden = season;
    document.querySelectorAll('[data-comparison]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.comparison === state.comparison)));
    if (!payload.complete && state.comparison !== 'daily') s.reference.value = null;
    $('reference').textContent = !payload.complete && state.comparison !== 'daily' ? 'Loading comparison…' : s.reference.value == null ? (state.comparison === 'daily' ? 'No times yet' : 'No earlier sessions') : `${s.reference.label} · ${seconds(s.reference.value)}`;
    $('runs').innerHTML = s.rows.length ? s.rows.map(e => row(e)).join('') : '<p class="pb-status">No times for this selection.</p>';
    $('show-all').hidden = season || s.dayEntries.length <= 12;
    $('show-all').textContent = state.showAll ? 'Show latest 12' : `Show all ${s.dayEntries.length} times for the day`;
    $('show-all').setAttribute('aria-expanded', String(state.showAll));
    if (focus && !focus.isConnected) {
      const replacement = focusId ? $(focusId) : [...document.querySelectorAll('button, a[data-day]')].find(el =>
        ['mode','metric','day','view','comparison'].some(key => focusData[key] && el.dataset[key] === focusData[key]));
      replacement?.focus({ preventScroll: true });
    }
  }
  function renderChart() {
    const s = summary, season = state.view === 'season', data = season ? s.progress : s.dayEntries.slice(-12);
    if (!data.length) { $('chart').innerHTML = '<div class="pb-chart-empty">No times yet</div>'; return; }
    const scroll = $('chart').parentElement.scrollLeft;
    const available = $('chart').parentElement.clientWidth || 700;
    const width = Math.max(available, season ? 360 : 280), height = 270;
    const left = 56, right = width - 16, top = 55, bottom = height - 46;
    const trend = season ? M.seasonTrend(data) : null;
    const scale = M.chartScale([...data.map(e => e.value), ...(trend ? [trend.startValue, trend.endValue] : [])], state.metric);
    const y = value => bottom - (value - scale.low) / (scale.high - scale.low) * (bottom - top);
    const bestValue = s.dayBest?.value;
    let svg = `<svg class="pb-chart" role="img" aria-label="${escape(metricLabel(state.metric))} in seconds, ${season ? 'best per session' : 'latest runs in riding order'}" viewBox="0 0 ${width} ${height}" style="width:${width}px"><text class="pb-axis-title" x="${left}" y="15">Seconds</text>`;
    const minor = state.metric === 'START_30FT';
    for (let tick = scale.low; tick <= scale.high; tick += scale.step) {
      const major = !minor || tick % 500 === 0;
      svg += `<line class="${major ? 'pb-grid' : 'pb-minor-grid'}" x1="${left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}"/>`;
      if (major || tick === scale.low || tick === scale.high) svg += `<text x="${left - 8}" y="${y(tick) + 4}" text-anchor="end">${(tick / 1000).toFixed(minor || scale.step < 100 ? 2 : 1)}</text>`;
    }
    if (season) {
      const first = Date.parse(`${data[0].day}T12:00:00Z`), last = Date.parse(`${data.at(-1).day}T12:00:00Z`);
      const x = e => first === last ? (left + right) / 2 : left + (Date.parse(`${e.day}T12:00:00Z`) - first) / (last - first) * (right - left);
      svg += `<path class="pb-trend" d="${data.map((e, i) => `${i ? 'L' : 'M'}${x(e)},${y(e.value)}`).join(' ')}"/>`;
      data.forEach((e, i) => {
        const url = new URL(location.href); url.searchParams.set('date', e.day); url.searchParams.set('view', 'day');
        for (const key of ['mode','metric','season']) url.searchParams.set(key, state[key]);
        svg += `<a href="${escape(url.pathname + url.search)}" data-day="${e.day}" aria-label="${escape(dateLabel(e.day))}, ${seconds(e.value)}"><circle class="pb-dot" cx="${x(e)}" cy="${y(e.value)}" r="3"><title>${escape(dateLabel(e.day))}: ${seconds(e.value)}</title></circle></a>`;
        if (i === 0 || i === data.length - 1 || (width > 600 && i === Math.floor(data.length/2))) svg += `<text x="${x(e)}" y="${bottom + 22}" text-anchor="${i === 0 ? 'start' : i === data.length-1 ? 'end' : 'middle'}">${escape(dateLabel(e.day))}</text>`;
      });
      if (trend) svg += `<path class="pb-season-fit" d="M${left},${y(trend.startValue)} L${right},${y(trend.endValue)}"/>`;
    } else {
      const unit = (right - left) / data.length, bar = Math.min(38, unit * .65);
      const bestIndex = data.findIndex(e => e.value === bestValue);
      if (bestIndex >= 0) {
        const bestX = left + unit * (bestIndex + .5), labelX = Math.max(left + 42, Math.min(right - 42, bestX));
        svg += `<text class="pb-best-value" x="${labelX}" y="35" text-anchor="middle">${seconds(bestValue)}</text><path class="pb-best-guide" d="M${labelX},40 L${bestX},${top - 6} L${bestX},${y(bestValue)}"/>`;
      }
      data.forEach((e, i) => {
        const x = left + unit * (i + .5);
        svg += `<rect class="${e.value === bestValue ? 'pb-fastest' : 'pb-bar'}" x="${x - bar/2}" y="${y(e.value)}" width="${bar}" height="${bottom-y(e.value)}"><title>Run ${escape(e.index)} · ${escape(timeLabel(e.run))} · ${seconds(e.value)}</title></rect><text x="${x}" y="${bottom + 20}" text-anchor="middle">${escape(e.index)}</text>`;
      });
      svg += `<text class="pb-axis-title" x="${(left+right)/2}" y="${height - 4}" text-anchor="middle">Run</text>`;
    }
    $('chart').innerHTML = svg + '</svg>';
    $('chart').parentElement.scrollLeft = scroll;
  }
  function navigate(change, reset = true) {
    Object.assign(state, change); if (reset) state.showAll = false;
    render();
    const url = new URL(location.href);
    for (const key of ['mode','view','metric','season','date']) { const value = key === 'date' ? state.day : state[key]; if (value) url.searchParams.set(key, value); else url.searchParams.delete(key); }
    url.searchParams.set('layout', advanced ? 'advanced' : 'simple');
    history.replaceState(null, '', url.pathname + url.search);
  }
  $('results-app').addEventListener('click', event => {
    const el = event.target.closest('button, a[data-day]'); if (!el || el.disabled) return;
    if (el.dataset.layout) {
      if (advanced === (el.dataset.layout === 'advanced')) return;
      advanced = !advanced;
      simpleAll = false;
      navigate({ view: 'day' }, false);
    } else if (el.id === 'simple-more') {
      simpleAll = !simpleAll;
      render();
    } else if (el.dataset.mode) navigate({ mode: el.dataset.mode, metric: M.MODES[el.dataset.mode][0], day: null, context: null });
    else if (el.dataset.metric) navigate({ metric: el.dataset.metric });
    else if (el.dataset.day) { event.preventDefault(); navigate({ day: el.dataset.day, view: 'day' }); }
    else if (el.dataset.view) navigate({ view: el.dataset.view }, false);
    else if (el.dataset.comparison) navigate({ comparison: el.dataset.comparison }, false);
    else if (el.id === 'show-all') navigate({ showAll: !state.showAll }, false);
    else if (el.id === 'refresh') refresh(true);
  });
  $('results-app').addEventListener('change', event => {
    const el = event.target;
    if (el.id === 'simple-day' && sessions[el.value]) {
      selectSession(sessions[el.value]);
      navigate({});
    } else if (el.id === 'all-sessions' && el.value) navigate({ day: el.value, view: 'day' });
    else if (el.id === 'season') navigate({ season: el.value, context: null, day: null });
    else if (el.id === 'setup') navigate({ context: el.value, day: null });
  });
  async function get(resource, signal) {
    const response = await fetch(`/api/track?${resource}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error([401,403,404].includes(response.status) ? 'NOT_AVAILABLE' : 'TRACK_UNAVAILABLE');
    return response.json();
  }
  function showRecentDay(first, health, token) {
    if (token !== requestId || controller.signal.aborted || payload || state.view !== 'day' || first.total <= first.runs.length || !health.track?.time_zone) return;
    // The API is newest first. The oldest day in this page may continue on the next page.
    // Only earlier-in-the-page, fully fetched days can be shown before all pages arrive.
    if (!first.runs.every((r, i) => !i || Date.parse(r.occurred_at) <= Date.parse(first.runs[i-1].occurred_at))) return;
    const normalized = M.normalize(first, health.track), boundary = normalized[0]?.day;
    if (!boundary) return;
    const recent = normalized.filter(r => r.day > boundary);
    if (advanced) {
      if (!recent.some(r => r.mode === state.mode && (!state.day || r.day === state.day) &&
        (!state.season || r.season === state.season) && M.duration(r, state.metric) !== null)) return;
    } else {
      const latest = normalized.findLast(r => r.day && r.mode && (!state.day || state.day === r.day) &&
        (!params.has('mode') || r.mode === state.mode) && (!state.season || r.season === state.season) &&
        M.MODES[r.mode].some(id => M.duration(r, id) !== null));
      if (!latest) return;
      if (latest.day === boundary) {
        // Wait for a complete day before numbering runs or estimating missed pedals.
        const metric = M.MODES[latest.mode].find(id => M.duration(latest, id) !== null);
        const label = latest.mode === 'practice' && metric === 'FULL_LAP_ELAPSED' ? 'Timed Lap' : M.METRICS[metric];
        $('rider-name').textContent = chip ? 'Chip ' + (first.chip_identity || chip) : first.profile?.name || 'Rider results';
        $('quick-time').innerHTML = 'Latest ' + escape(label) + ' · ' + escape(dateLabel(latest.day)) +
          '<strong>' + seconds(M.duration(latest, metric)) + '</strong>';
        $('quick-time').hidden = false;
        return;
      }
    }
    track = health.track; runs = recent; payload = { ...first, runs: recent, complete: false };
    $('rider-name').textContent = chip ? `Chip ${first.chip_identity || chip}` : first.profile?.name || 'Rider results';
    render();
  }
  async function refresh(force = false) {
    if (document.hidden) return;
    clearTimeout(timer); controller?.abort(); controller = new AbortController(); const token = ++requestId;
    const signal = controller.signal;
    if (!payload) $('status').textContent = 'Loading your sessions…';
    try {
      if ((!chip && !/^[a-z0-9-]{1,80}$/.test(profile || '')) || (chip && profile)) throw new Error('NOT_AVAILABLE');
      const full = force || Date.now() - lastFull > 60000;
      const healthRequest = get('resource=health', signal);
      const fetchRuns = (offset, pageSignal, limit = 100) => {
        const query = new URLSearchParams({ resource: chip ? 'chip-results' : 'runs', limit: String(limit), offset: String(offset), [chip ? 'chip' : 'profile']: chip || profile });
        return get(query, pageSignal);
      };
      let smallHistory;
      if (!advanced && !payload && !state.day && !state.season) {
        const [info, preview] = await Promise.all([healthRequest, fetchRuns(0, signal, 12)]);
        if (token !== requestId || signal.aborted) return;
        M.validatePage(preview, 0, 12);
        if (preview.total <= 12) smallHistory = { ...preview, limit: 100 };
        else showRecentDay(preview, info, token);
      }
      const [health, next] = await Promise.all([healthRequest, M.loadHistory(smallHistory ? async () => smallHistory : fetchRuns,
        { signal, previous: payload, full, onProgress: (count, total) => {
        if (token === requestId && !signal.aborted && !payload?.complete) $('status').textContent = !advanced && (payload || !$('quick-time').hidden)
          ? 'Loading older times…' : `Loading your season… ${count} of ${total} times`;
      }, onFirstPage: async first => showRecentDay(first, await healthRequest, token) })]);
      if (token !== requestId) return;
      if (!health.track?.time_zone || !health.track?.season_start_month) throw new Error('TRACK_CONFIG');
      track = health.track; runs = M.normalize(next, track); payload = next;
      if (full) lastFull = Date.now();
      $('rider-name').textContent = chip ? `Chip ${next.chip_identity || chip}` : next.profile?.name || 'Rider results';
      $('status').textContent = ''; render();
    } catch (error) {
      if (token !== requestId || signal.aborted) return;
      controller.abort();
      // Clear stale public history on any failed refresh, including privacy changes.
      payload = null; runs = []; summary = null; $('workspace').hidden = true; $('runs').replaceChildren(); $('chart').replaceChildren();
      $('quick-time').hidden = true; $('quick-time').replaceChildren();
      $('pedal-info').hidePopover?.();
      $('pedal-detail').textContent = '';
      sessions = [];
      for (const id of ['simple-day','simple-title','simple-runs','simple-more','latest-time','stats','periods','metrics','reference','list-context','chart-context','season','setup','improvement-value']) $(id).replaceChildren();
      $('season-improvement').hidden = true;
      $('rider-name').textContent = 'Rider results'; $('track-context').textContent = '';
      $('status').textContent = ({NOT_AVAILABLE:'These results are not available.', TRACK_CONFIG:'Track session settings are not available yet.', HISTORY_LIMIT:'The full history needs a track update before it can be displayed.', HISTORY_CHANGED:'Results changed while loading. Please refresh.', INCOMPLETE_HISTORY:'The complete history could not be loaded. Please refresh.'})[error.message] || 'The track is temporarily unavailable. Please refresh.';
    } finally {
      if (token === requestId) timer = setTimeout(() => refresh(), 15000);
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); controller?.abort(); ++requestId; } else refresh(true); });
  window.addEventListener('pagehide', () => { controller?.abort(); clearTimeout(timer); });
  window.addEventListener('resize', () => { cancelAnimationFrame(chartFrame); chartFrame = requestAnimationFrame(() => { if (advanced && summary) renderChart(); }); });
  refresh(true);
})();
