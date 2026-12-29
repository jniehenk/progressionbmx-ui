/* Timing values stay in milliseconds. This module never changes source records. */
(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.PBMXResults = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const METRICS = {
    FULL_LAP_ELAPSED: 'Full Lap', START_30FT: 'Start Hill',
    STRAIGHT1_ELAPSED: 'First Straight', HALF_TRACK_ELAPSED: 'Half Lap',
    RHYTHM_SECTION_SPLIT: 'Rhythm', SECOND_HALF: 'Second Half',
    LAST_STRAIGHT_SPLIT: 'Last Straight'
  };
  const MODES = {
    gate: ['FULL_LAP_ELAPSED', 'START_30FT', 'STRAIGHT1_ELAPSED', 'HALF_TRACK_ELAPSED', 'RHYTHM_SECTION_SPLIT', 'SECOND_HALF'],
    practice: ['RHYTHM_SECTION_SPLIT', 'STRAIGHT1_ELAPSED', 'HALF_TRACK_ELAPSED', 'SECOND_HALF', 'LAST_STRAIGHT_SPLIT', 'FULL_LAP_ELAPSED']
  };
  const excludedStates = new Set(['INVALID', 'REJECTED', 'DISQUALIFIED', 'EXCLUDED', 'ANOMALOUS']);
  function modeOf(run) {
    if (run.anchor === 'GATE' && run.start_mode === 'GATE') return 'gate';
    // A rhythm drill starts at D2_1 and has no elapsed first-half timing.
    if (run.anchor === 'D2_1' && run.classification === 'RHYTHM' &&
        ['SECTION_ONLY', 'UNKNOWN'].includes(run.start_mode)) return 'practice';
    // An UNKNOWN start label alone never establishes a no-gate timing anchor.
    if (run.anchor === 'D1_1' && ['ROLLING', 'UNKNOWN', 'SECTION_ONLY'].includes(run.start_mode)) return 'practice';
    return null;
  }
  function visible(run) {
    return run.processing_status === 'COMPLETED' && !excludedStates.has(run.validity) &&
      run.excluded !== true && run.anomaly !== true && run.is_anomaly !== true &&
      run.quality?.excluded !== true && run.quality?.anomaly !== true;
  }
  function duration(run, metric) {
    if (!visible(run) || !modeOf(run)) return null;
    if (run.anchor === 'D2_1' && !['RHYTHM_SECTION_SPLIT', 'LAST_STRAIGHT_SPLIT'].includes(metric)) return null;
    if (metric === 'START_30FT' && modeOf(run) !== 'gate') return null;
    if (['FULL_LAP_ELAPSED', 'SECOND_HALF'].includes(metric) && run.classification !== 'FULL_LAP') return null;
    if (metric === 'SECOND_HALF') {
      const finish = duration(run, 'FULL_LAP_ELAPSED'), half = duration(run, 'HALF_TRACK_ELAPSED');
      return finish !== null && half !== null && finish > half ? finish - half : null;
    }
    const split = (run.splits || []).find(s => s.id === metric);
    if (!split || split.excluded === true || split.anomaly === true ||
        split.quality?.excluded === true || split.quality?.anomaly === true || excludedStates.has(split.validity)) return null;
    return Number.isSafeInteger(split.milliseconds) && split.milliseconds > 0 ? split.milliseconds : null;
  }
  function dayAt(stamp, timeZone) {
    if (typeof stamp !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(stamp)) return null;
    const date = new Date(stamp);
    if (!Number.isFinite(date.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const part = type => parts.find(p => p.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }
  function seasonOf(day, startMonth = 1) {
    return day ? String(Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < startMonth ? 1 : 0)) : null;
  }
  function contextKey(run, profile, track) {
    // Preserve upstream comparison boundaries, including unknown contexts individually.
    return JSON.stringify([run.track_id || track.id, run.profile_id || run.alias_id || profile.id,
      run.bike_category || profile.category || null, run.track_configuration_id || null,
      run.comparison_scope || `unscoped:${run.id}`]);
  }
  function normalize(payload, track) {
    if (!track?.time_zone) throw new Error('TRACK_TIMEZONE_REQUIRED');
    new Intl.DateTimeFormat('en-US', { timeZone: track.time_zone });
    const unique = new Map();
    for (const run of payload.runs || []) {
      if (typeof run.id !== 'string' || !run.id) continue;
      const previous = unique.get(run.id);
      if (!previous || Number(run.revision || 0) >= Number(previous.revision || 0)) unique.set(run.id, run);
    }
    return [...unique.values()].map(run => {
      const day = dayAt(run.occurred_at, track.time_zone);
      return { ...run, day, season: seasonOf(day, track.season_start_month || 1),
        mode: modeOf(run), context: contextKey(run, payload.profile || {}, track) };
    }).sort(chronological);
  }
  function chronological(a, b) { return Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || a.id.localeCompare(b.id); }
  function scoped(runs, selection) {
    return runs.filter(r => r.day && r.mode === selection.mode && r.season === selection.season && r.context === selection.context);
  }
  function entries(runs, metric) {
    const result = [], numbering = new Map();
    for (const run of runs.slice().sort(chronological)) {
      const value = duration(run, metric);
      // Keep original chronology when excluded observations create gaps.
      const source = (run.splits || []).find(s => s.id === metric);
      if (value === null && !(source?.milliseconds > 0)) continue;
      const key = run.day, index = (numbering.get(key) || 0) + 1; numbering.set(key, index);
      // Published personal timings do not require competitive leaderboard approval.
      // Keep source ranking/date assessment flags intact; explicit exclusions still apply.
      if (value !== null) result.push({ run, value, day: run.day, index: run.lap_number || index });
    }
    return result;
  }
  function fastest(list) { return list.slice().sort((a, b) => a.value - b.value || -chronological(a.run, b.run)); }
  function baseline(list, day, choice = 'recent') {
    const valid = list;
    if (choice === 'daily') {
      const same = valid.filter(e => e.day === day);
      return { value: same.length ? Math.min(...same.map(e => e.value)) : null, count: same.length ? 1 : 0, label: 'Daily best' };
    }
    const prior = valid.filter(e => e.day < day);
    if (choice === 'season') return { value: prior.length ? Math.min(...prior.map(e => e.value)) : null, count: 0, label: 'Season best' };
    const dates = [...new Set(prior.map(e => e.day))].sort().reverse().slice(0, 3);
    const means = dates.map(date => { const values = prior.filter(e => e.day === date); return values.reduce((s, e) => s + e.value, 0) / values.length; });
    return { value: means.length ? means.reduce((a, b) => a + b, 0) / means.length : null, count: means.length, label: `${means.length || 3}-session avg` };
  }
  function difference(value, reference) {
    if (value == null || reference == null) return null;
    const raw = value - reference;
    const rounded = Math.sign(raw) * Math.round(Math.abs(raw));
    return rounded === 0 ? 0 : rounded;
  }
  function seasonTrend(progress) {
    // One equally weighted session-best point per riding date, on the chart's calendar axis.
    const points = progress.map(e => ({ date: Date.parse(`${e.day}T12:00:00Z`), value: e.value }))
      .filter(p => Number.isFinite(p.date) && Number.isFinite(p.value) && p.value > 0)
      .sort((a, b) => a.date - b.date);
    if (new Set(points.map(p => p.date)).size < 3) return null;
    const first = points[0].date, last = points.at(-1).date;
    const xs = points.map(p => (p.date - first) / 86400000);
    const meanX = xs.reduce((a, b) => a + b, 0) / points.length;
    const meanY = points.reduce((sum, p) => sum + p.value, 0) / points.length;
    const variance = xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
    const slope = points.reduce((sum, p, i) => sum + (xs[i] - meanX) * (p.value - meanY), 0) / variance;
    const startValue = meanY - slope * meanX;
    const endValue = meanY + slope * (xs.at(-1) - meanX);
    if (!(startValue > 0 && endValue > 0)) return null;
    return { first, last, startValue, endValue };
  }
  function seasonImprovement(progress) {
    const points = progress.filter(e => Number.isFinite(e.value) && e.value > 0 &&
      Number.isFinite(Date.parse(`${e.day}T12:00:00Z`))).slice().sort((a, b) => a.day.localeCompare(b.day));
    // Compare equal, non-overlapping groups of session bests. Short seasons use 1–2 per end.
    const count = Math.min(3, Math.floor(points.length / 2));
    if (!count) return null;
    const mean = group => group.reduce((sum, e) => sum + e.value, 0) / count;
    const start = mean(points.slice(0, count)), latest = mean(points.slice(-count));
    return (start - latest) / start * 100;
  }
  function summarize(runs, selection) {
    const list = entries(scoped(runs, selection), selection.metric);
    const dates = [...new Set(list.map(e => e.day))].sort().reverse();
    const day = selection.day || dates[0] || null;
    const dayEntries = list.filter(e => e.day === day);
    const previousDay = [...new Set(list.filter(e => e.day < day).map(e => e.day))].sort().pop();
    const dayBest = fastest(dayEntries)[0] || null;
    const previousBest = fastest(list.filter(e => e.day === previousDay))[0] || null;
    const seasonBest = fastest(list)[0] || null;
    const latest = dayEntries.slice().sort((a, b) => -chronological(a.run, b.run));
    const rows = selection.view === 'season' ? fastest(list).slice(0, 12) : selection.showAll ? latest : latest.slice(0, 12);
    const progress = [...new Set(list.map(e => e.day))].sort().map(date => fastest(list.filter(e => e.day === date))[0]);
    return { list, dates, day, dayEntries, rows, dayBest, previousBest, seasonBest, progress,
      reference: baseline(list, day, selection.comparison), priorRecord: baseline(list, day, 'season') };
  }
  // Pedal Estimator defaults: pedals per lap and active pedaling seconds.
  function missedPedals(value, best, rollout) {
    const [count, active] = best <= 40000 ? [60, 20] : best <= 55000 ? [75, 27] : [96, 40];
    const inches = Number.isFinite(rollout) && rollout > 0 ? rollout : 55;
    return Math.round((value - best) * (count * 55 / inches) / (1000 * active));
  }
  function chartScale(values, metric) {
    if (!values.length) return null;
    const lowValue = Math.min(...values), highValue = Math.max(...values), span = highValue - lowValue;
    let step = metric === 'START_30FT' ? 100 : [25, 50, 100, 250, 500, 1000, 2000, 5000, 10000].find(s => s >= Math.max(span, 50) / 5) || Math.ceil(span / 5000) * 1000;
    const padding = Math.max(step * .5, span * .1);
    const low = Math.max(0, Math.floor((lowValue - padding) / step) * step);
    const high = Math.max(Math.ceil((highValue + padding) / step) * step, low + (metric === 'START_30FT' ? 500 : step * 2));
    return { low, high, step };
  }
  function signature(page) {
    return JSON.stringify([page.total, page.profile, page.runs]);
  }
  async function loadHistory(fetchPage, { signal, previous = null, full = true, maxPages = 101, onProgress = () => {}, onFirstPage = () => {} } = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const first = await fetchPage(0, signal);
      validatePage(first, 0);
      const fingerprint = signature(first);
      if (!full && previous?.fingerprint === fingerprint) return previous;
      const pages = Math.max(1, Math.ceil(first.total / 100));
      if (pages > maxPages) throw new Error('HISTORY_LIMIT');
      await onFirstPage(first);
      const loaded = [first];
      let cursor = 1, received = first.runs.length, failed = false;
      onProgress(received, first.total);
      // Three bounded workers avoid serial network latency without flooding the track API.
      await Promise.all(Array.from({ length: Math.min(3, pages - 1) }, async () => {
        while (!failed && cursor < pages) {
          const index = cursor++, offset = index * 100;
          try {
            if (signal?.aborted) throw new Error('ABORTED');
            const next = await fetchPage(offset, signal); validatePage(next, offset);
            loaded[index] = next; received += next.runs.length; onProgress(received, first.total);
          } catch (error) { failed = true; throw error; }
        }
      }));
      const consistent = loaded.every(p => p.total === first.total && p.profile?.id === first.profile?.id);
      const runs = loaded.flatMap(p => p.runs);
      const ids = new Set(runs.map(r => r.id));
      if (consistent && ids.size === first.total && runs.length === first.total) {
        // A bounded offset API has no snapshot token. Check its head again before publishing aggregates.
        const head = pages > 1 ? await fetchPage(0, signal) : first;
        validatePage(head, 0);
        if (signature(head) === fingerprint) return { ...first, runs, fingerprint, complete: true };
      }
    }
    throw new Error('HISTORY_CHANGED');
  }
  function validatePage(page, offset, limit = 100) {
    if (!page || !Array.isArray(page.runs) || !Number.isSafeInteger(page.total) || page.total < 0 ||
        page.offset !== offset || page.limit !== limit || page.runs.length !== Math.min(limit, Math.max(0, page.total - offset)) ||
        page.runs.some(r => typeof r.id !== 'string' || !r.id || !Array.isArray(r.splits))) throw new Error('INCOMPLETE_HISTORY');
  }
  return { METRICS, MODES, modeOf, visible, duration, dayAt, seasonOf, normalize, scoped, entries,
    fastest, baseline, difference, seasonTrend, seasonImprovement, summarize, missedPedals, chartScale, loadHistory, validatePage, signature };
});
