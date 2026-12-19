# Rider results correction — December 19, 2026

## Corrected production defect

The initial redesign incorrectly treated competitive ranking assessment flags as a requirement for personal results. Every published Axel Fields result carried those historical flags, so the new charts and primary lists were empty. The correction removes that filter and the developer-facing “Unassessed recorded times” section. Source flags, timings, privacy checks and backend ranking behavior remain unchanged.

History loading now uses three bounded workers and requests health alongside the first page. Fully fetched recent riding days appear before older history finishes. The first page's oldest day is withheld because it may continue onto another page. Season records and historical comparisons remain pending until all pages pass the count, identity, duplicate and head-consistency checks. Later-page authorization failures clear even an already displayed recent day.

## Actual verification results

- 16 model tests passed, including the published assessment-flag shape, hard exclusions, scope boundaries, comparisons, complete pagination, bounded concurrency, cancellation, track-local dates and chart scaling.
- 12 DOM tests passed against the actual HTML/scripts, including populated historical daily/season charts, latest 12/show-all, splits, no-gate mode, 0.1-second Start Hill grids, label position, early day display, complete-season gating and privacy revocation.
- 7 Python gateway regression tests passed, including unchanged result responses, chip authorization, registration cookies/CSRF, settings and route bounds.
- Real public-response replay passed through the actual page loader and DOM: all 904 unique runs, ten pages plus head recheck, six October 30 full-lap bars, latest 29.158 s, day best 28.925 s, 70 season dates, fastest 12 of 354 gate full laps and season best 27.527 s. Start Hill showed 13 bars and 12 initial rows, expanding to all 13. No-gate Rhythm showed 12 times across four dates.
- A read-only fetch of the complete production history took 30.75 seconds with three workers; the first page arrived in 5.95 seconds. These are one observed API timing, not a performance guarantee. The UI now makes complete recent days available after the initial page instead of waiting for the entire season.

The production-response copy is local and ignored; it is not committed or deployed. Runtime assets contain no demo dataset. DOM tests are not phone screenshots. Production deployment and interactive browser checks are verified separately following this commit.

## Remaining upstream constraints

The gateway bounds history at 10,100 rows and the source API has no snapshot token. The head recheck catches new arrivals and head changes but cannot prove an atomic snapshot during simultaneous older corrections. Twenty records lack a confirmed gate/first-loop anchor and remain outside the two timing modes. The website has no access to the local database/inference implementation; this correction changes only presentation and read scheduling. There is no need to alter historical ranking flags to display personal results.

Production page: https://www.progressionbmx.com/track-rider.html?profile=axel-fields

## Approved follow-up cleanup

The marked chip-number lookup panel, registration helper sentence and rider-directory eyebrow were removed from the track landing page. Rider results use “Run” throughout. Daily charts now show the latest 12 available runs in riding order, retaining their original run numbers, while Show all times expands only the result list. Whole-day bests and references still use the full day; a run outside the visible twelve is not replaced by a falsely labeled chart best. Season progress remains complete. Summary cards are neutral; actual best rows and bars retain their highlights. The 28 model/DOM checks and 7 gateway checks passed after these edits. Earlier references above to 13 Start Hill bars describe the preceding release; that day now displays its latest 12 bars.

## Season improvement percentage

Method 1 was approved: compare equally weighted session-best averages from the first three and latest three riding sessions. Short seasons use smaller non-overlapping groups; fewer than two sessions show a dash. The large percentage is season-only and updates with metric and riding mode. Its calculation is kept out of the rider-facing page. New checks cover complete and short seasons, actual session-best weighting, positive/negative/zero results, mode/metric changes and clearing the percentage on privacy denial.
