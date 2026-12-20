# Rider results redesign

## Read contract and scope

The production page remains `/track-rider.html?profile=<public-id>`; the existing `/chip-results?chip=<number>` and track rewrites are retained. No capture, inference, registration, database, or stored result code is changed.

`GET /api/track?resource=runs&profile=...&limit=100&offset=...` forwards to the existing authenticated track `/track-api/v1/riders/<profile>/runs`. Chip links use the existing `chip-results` resource, preserving its upstream chip-history authorization and showing chip identity rather than asserting ownership. No profile discovery, chip lookup, or assignment is performed by this page. No rider data is cached to disk, browser storage, or a shared service cache.

The page follows all 100-row pages for this one public identity with three bounded parallel workers, verifies counts/unique IDs, then checks the first page again. Health loads alongside the first page. Complete recent riding days appear as soon as that page arrives; its potentially incomplete oldest day is withheld. Season controls, season bests and historical comparisons wait for the complete history. A day with more than 100 runs waits for all pages rather than showing a truncated day. Concurrent changes retry once. An incomplete history is an error, never a claimed complete season. The gateway permits offset 0–10000: beyond 10,100 rows an upstream read-side aggregation or cursor endpoint is required. There is no snapshot token: the head check detects arrivals and head changes, but cannot prove a point-in-time snapshot across simultaneous corrections to older pages. This limitation remains upstream. A full reread occurs at least every minute while visible; head/privacy checks occur every 15 seconds. Refreshes are abortable and preserve the current selection and expanded details. Failed reads clear displayed history, including privacy denials. No synthetic fallback exists.

| Concern | Authoritative field / behavior |
| --- | --- |
| Public identity | `profile.id`, `profile.name`; per-run `profile_id`/`alias_id` if supplied |
| Chip identity | `chip_identity`; upstream association/privacy rules remain authoritative |
| Run identity / correction | `id`, highest `revision`; pagination requires unique IDs |
| Riding day | `occurred_at`, an explicit-offset run-start instant, converted with track timezone |
| Comparison partition | `comparison_scope`, track ID/configuration, rider/alias, bike category, mode, season, metric |
| Category | per-run `bike_category`, otherwise `profile.category` |
| Track configuration | `track_configuration_id` if supplied, plus opaque `comparison_scope` |
| Gate | `start_mode=GATE` and `anchor=GATE` |
| No-gate timing | `anchor=D1_1` and `start_mode=ROLLING/UNKNOWN/SECTION_ONLY`; canonical inference truth explicitly defines D1_1 as the anchor without gate timing. A RHYTHM drill anchored at D2_1 with SECTION_ONLY or UNKNOWN contributes only rhythm and last-straight splits. UNKNOWN alone is not classified. This describes timing origin, not a claim about physical gate use. |
| Durations | Positive integer `splits[].milliseconds`, canonical split `id`; never parse rounded `seconds` |
| Start Hill / First Straight | `START_30FT` / `STRAIGHT1_ELAPSED`; no substitution |
| Half Lap | `HALF_TRACK_ELAPSED`; canonical field unchanged |
| Rhythm | `RHYTHM_SECTION_SPLIT`, including completed rhythm-only efforts |
| Second Half | Established formula `FULL_LAP_ELAPSED - HALF_TRACK_ELAPSED`, only FULL_LAP classification, both available and positive difference |
| Personal timing inclusion | COMPLETED, positive integer duration, known timing anchor, explicit-offset timestamp and no invalid/excluded/anomaly flags; split exclusions respected. Competitive ranking and assessment flags are preserved, not used as a blanket personal-results exclusion. |

Every personal chart, fastest row, best and comparison uses the same displayable timing set. Published historical `UNASSESSED`, `ranking_eligible=false` and `date_uncertain=true` flags remain intact. They do not prevent riders from reviewing their own published timings by the API-provided timestamp. These personal summaries do not certify competition records or change leaderboard eligibility. There is no separate unassessed-results section. Invalid/anomalous records are left in operator tools. Missing metrics display a dash. No statistical outlier cutoff was invented; a displayable slow effort remains included.

## Public track settings

Health retains its existing fields and adds only `track: {id,name,time_zone,season_start_month}`. The known `mlbmx` track is Moses Lake BMX / America/Los_Angeles. Other tracks require `PBMX_TRACK_TIMEZONE`; no universal Moses Lake/browser timezone fallback exists. `PBMX_TRACK_NAME` can override the display name. `PBMX_SEASON_START_MONTH` is 1–12 (calendar-year default 1). The existing API has no explicit season definition, so this is a new read-side configuration default that must be confirmed at rollout; it does not rewrite timestamps or database years. Invalid settings fail closed. No secrets/origin/credentials are added to health.

## Interaction and calculation rules

Default latest comparable date; daily latest 12 newest first, latest 12 run bars in riding order, expandable all-day list, independently calculated day best including ties. Mode/date/metric/setup/season changes reset row expansion; comparison changes preserve it. No-gate defaults to Rhythm. Season has fastest 12 across all pages, per-date best line, proportional date spacing and day drill-down; it has no comparison controls or signed deltas.

Daily comparison defaults to previous-three-session average: each earlier comparable date contributes its whole-day mean, then means are equally weighted. One/two sessions show their actual count; no prior data stays unavailable. Season reference is the personal record before the selected date. Daily reference uses the entire selected day. The day-best record indicator is independently compared with the entering-season record. All arithmetic remains in milliseconds until display; rounded equality is neutral. Best labels sit in a reserved band above the plotting region. Start Hill minor grid = 100 ms, major grid = 500 ms; all axes zoom with padding. Daily charts remain capped at the latest 12 runs even when the full list is expanded. Original run numbers are retained. A best-bar label appears only when the whole-day best is among those 12; the summary retains the whole-day best otherwise. Summary cards use neutral styling; best rows and bars retain their highlights. Season progress still spans every comparable riding date.

## Verification / rollout

Run `npm ci --prefix tests --ignore-scripts`, `npm test --prefix tests`, and `python -m unittest discover -s tests -p 'test_*.py' -v`. Fixtures are isolated in tests and excluded from Vercel deployments. The application has no added runtime dependencies or build step: Vercel serves static assets and the existing Python function. CI/build status is separate from these local tests.

A complete read-only production fetch on December 19, 2026 verified 904 Axel Fields records, 100 in the initial response. Twenty records lack sufficient start evidence and remain out of both confirmed timing modes; their raw stored data is preserved upstream. All 904 published records carry historical assessment flags; personal charts now use completed, displayable timings without rewriting those flags. The real-response integration test covers 354 gate full laps across 70 riding dates, the latest 29.158 s full lap, October 30 day best 28.925 s, and season best 27.527 s. Start Hill and First Straight each have 13 efforts on October 30. No-gate Rhythm has 12 efforts over four dates. The API does not expose capture/database internals or separate layout/category descriptions beyond the scope fields above.

Production publication is authorized for this correction. No data migration, credential change or track-server deployment is necessary. Roll back by redeploying the previous Vercel deployment or reverting the website commit. Keep the track server running throughout.

## Season trend overlay

The season chart includes a dashed blue overall trend drawn above the session-best line and points. It is an ordinary least-squares fit with one equal-weight point per comparable riding date and actual calendar-day spacing. At least three distinct dates are required. Positive fitted endpoint times are included in the plotted range. This is a visual summary of the existing displayable personal timings; source durations, comparison boundaries and daily calculations are unchanged. The calculation is not described in the rider-facing UI. The large upper-right Season improvement percentage uses the approved first-three versus latest-three method: average the best time from each of the first three comparable sessions, do the same for the latest three, then calculate `(first average - latest average) / first average * 100`. Sessions are equally weighted. With two to five sessions, use equal non-overlapping groups of `min(3, floor(session count / 2))` at each end; with fewer than two, show a neutral dash. Display one decimal, positive green for faster, negative red for slower and rounded zero neutral. Recalculate per metric, riding mode, season and comparison context only after complete history loads. The Recent trend percentage on the day chart compares the selected metric’s best time with the average of up to three earlier session means or the season best before that day. Daily best mode uses the earlier season best for the badge. Missing comparisons show a dash. Its calculation and method are never shown in the rider UI.
