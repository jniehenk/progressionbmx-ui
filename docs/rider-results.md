# Rider results redesign

## Read contract and scope

The production page remains `/track-rider.html?profile=<public-id>`; the existing `/chip-results?chip=<number>` and track rewrites are retained. No capture, inference, registration, database, or stored result code is changed.

`GET /api/track?resource=runs&profile=...&limit=100&offset=...` forwards to the existing authenticated track `/track-api/v1/riders/<profile>/runs`. Chip links use the existing `chip-results` resource, preserving its upstream chip-history authorization and showing chip identity rather than asserting ownership. No profile discovery, chip lookup, or assignment is performed by this page. No rider data is cached to disk, browser storage, or a shared service cache.

The page follows all 100-row pages for this one public identity, verifies counts/unique IDs, then checks the first page again. Concurrent changes retry once. An incomplete history is an error, never a claimed complete season. The gateway permits offset 0–10000: beyond 10,100 rows an upstream read-side aggregation or cursor endpoint is required. There is no snapshot token: the head check detects arrivals and head changes, but cannot prove a point-in-time snapshot across simultaneous corrections to older pages. This limitation remains upstream. A full reread occurs at least every minute while visible; head/privacy checks occur every 15 seconds. Refreshes are abortable and preserve the current selection and expanded details. Failed reads clear displayed history, including privacy denials. No synthetic fallback exists.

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
| No-gate timing | `anchor=D1_1` and `start_mode=ROLLING/UNKNOWN/SECTION_ONLY`; canonical inference truth explicitly defines D1_1 as the anchor without gate timing. UNKNOWN alone is not classified. This describes timing origin, not a claim about physical gate use. |
| Durations | Positive integer `splits[].milliseconds`, canonical split `id`; never parse rounded `seconds` |
| Start Hill / First Straight | `START_30FT` / `STRAIGHT1_ELAPSED`; no substitution |
| Half Lap | `HALF_TRACK_ELAPSED`; canonical field unchanged |
| Rhythm | `RHYTHM_SECTION_SPLIT`, including completed rhythm-only efforts |
| Second Half | Established formula `FULL_LAP_ELAPSED - HALF_TRACK_ELAPSED`, only FULL_LAP classification, both available and positive difference |
| Eligibility | COMPLETED, `ranking_eligible=true`, not UNASSESSED, date not uncertain, nonempty comparison scope, no invalid/excluded/anomaly flags; split exclusions respected |

Every chart, ranked row, best, and reference uses the same eligible set. Unassessed/uncertain but otherwise displayable records remain in a separate collapsed chronological section, with no record claim, ranking, chart or delta. Invalid/anomalous records are left in operator tools. Missing metrics display a dash. No statistical outlier cutoff was invented; an eligible slow effort remains included.

## Public track settings

Health retains its existing fields and adds only `track: {id,name,time_zone,season_start_month}`. The known `mlbmx` track is Moses Lake BMX / America/Los_Angeles. Other tracks require `PBMX_TRACK_TIMEZONE`; no universal Moses Lake/browser timezone fallback exists. `PBMX_TRACK_NAME` can override the display name. `PBMX_SEASON_START_MONTH` is 1–12 (calendar-year default 1). The existing API has no explicit season definition, so this is a new read-side configuration default that must be confirmed at rollout; it does not rewrite timestamps or database years. Invalid settings fail closed. No secrets/origin/credentials are added to health.

## Interaction and calculation rules

Default latest comparable date; daily latest 12 newest first, all-day bars, expandable all-day list, independently calculated day best including ties. Mode/date/metric/setup/season changes reset row expansion; comparison changes preserve it. No-gate defaults to Rhythm. Season has fastest 12 across all pages, per-date best line, proportional date spacing and day drill-down; it has no comparison controls or signed deltas.

Daily comparison defaults to previous-three-session average: each earlier eligible date contributes its whole-day mean, then means are equally weighted. One/two sessions show their actual count; no prior data stays unavailable. Season reference is the eligible record before the selected date. Daily reference uses the entire selected day. The day-best record indicator is independently compared with the entering-season record. All arithmetic remains in milliseconds until display; rounded equality is neutral. Best labels sit in a reserved band above the plotting region. Start Hill minor grid = 100 ms, major grid = 500 ms; all axes zoom with padding. Long days scroll inside the chart without widening the page.

## Verification / rollout

Run `npm ci --prefix tests --ignore-scripts`, `npm test --prefix tests`, and `python -m unittest discover -s tests -p 'test_*.py' -v`. Fixtures are isolated in tests and excluded from Vercel deployments. The application has no added runtime dependencies or build step: Vercel serves static assets and the existing Python function. CI/build status is separate from these local tests.

A complete read-only production fetch on December 19, 2026 verified 904 Axel Fields records, 100 in the initial response. Twenty records lack sufficient start evidence and remain out of both confirmed timing modes; their raw stored data is preserved upstream. All 904 published records were `UNASSESSED`, `ranking_eligible=false`, `date_uncertain=true`; they cannot establish verified records. Example observed split values were 1590 ms Start Hill, 6063 ms First Straight, 13646 ms Half Lap, 5884 ms Rhythm and 29158 ms Full Lap; the derived Second Half is 15512 ms. Those historical flags were not changed. Eligible-data behavior is tested with isolated fixtures, not falsely claimed as verified on these production records. The API does not expose capture/database internals or a separate layout/category description beyond the scope fields above.

Before production publication: review the preview, confirm season configuration, and decide upstream whether/when historical records qualify for rankings and date-based comparisons. This page cannot safely make that decision. No data migration is necessary. Merge/deploy only under the project's production approval; roll back by redeploying the previous Vercel deployment or reverting the redesign commit. Keep the track server running throughout.
