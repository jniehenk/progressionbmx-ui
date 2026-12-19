# Rider results verification — December 19, 2026

The approved design is implemented as static HTML/CSS/JavaScript plus a compatible health metadata addition to the existing Python gateway. Runtime bundles contain no example rider, timing arrays or fixture fallback.

## Completed local checks

- 13 model tests passed: full pagination beyond 100, retries/fail-closed history, daily latest12/all/ties, earlier-season best, equally weighted session means, all comparison references, explicit start evidence, scope separation, midnight/DST, anomalies/unassessed/date uncertainty, integer durations, corrections, chart scaling.
- 10 DOM interaction tests passed against the actual page and scripts in jsdom: daily bars/rows, expanded splits, list reset and preservation, season comparison removal, mode defaults, Start Hill grid/label positioning, unassessed-history separation, refresh, privacy rejection, rapid navigation, chip identity and HTML escaping.
- 7 Python gateway regression tests passed: health config, unchanged response bodies, route/query bounds, chip rejection, registration cookie/CSRF handling and fail-closed upstream settings.
- JavaScript syntax checks and Python compilation passed. Diff whitespace check passed with the repository's existing CRLF convention.

DOM tests are behavioral checks, not visual screenshots or proof of phone layout. Fixture tests do not verify real eligibility. GitHub Actions passed the same checks on the initial review commit. Vercel successfully built a protected preview. Opening it redirects to Vercel sign-in, so desktop/phone visual inspection is pending authentication; deployment protection was not bypassed. Production remains unchanged.

## Live observations and remaining upstream constraints

A complete read-only fetch of the hosted API verified all 904 unique public Axel Fields runs over ten pages, with a stable first-page recheck. The published range is April 1–October 30, 2026 in track-local time. There are 844 gate-anchored records over 70 dates, 40 first-loop/no-gate-anchored records over four dates, and 20 records without sufficient start evidence (kept out of both confirmed modes; their stored data remains unchanged). All 904 are unassessed, ranking-ineligible and date-uncertain. Checked real split durations map exactly: Start Hill 1.590 s, First Straight 6.063 s, Half Lap 13.646 s, Rhythm 5.884 s, Full Lap 29.158 s; existing Second Half formula gives 15.512 s.

The entire published history is UNASSESSED, ranking-ineligible and date-uncertain. It remains accessible under Unassessed recorded times. No production flag, timestamp or stored duration was changed. Verified season charts/records/comparisons require upstream eligible history. The local authoritative database and inference implementation are not present in this website repository, so direct database parity and a live eligible new-arrival check remain open.

New read-only configuration exposes track timezone and calendar-year season default. Confirm the season-start month before rollout. The older chip API shape is retained, but a real chip capability/history link was not used in testing. Pagination has no snapshot token and is bounded at 10,100 rows; larger histories need an upstream aggregation/cursor endpoint, with the same authorization boundaries.

## Real-response integration check

The complete API response was replayed through the actual page loader and DOM with the new public track settings: all ten pages plus the consistency recheck were consumed. The October 30 view matched all six authoritative gate full-lap records, and the latest row displayed the exact Full Lap, First Straight, Half Lap and Second Half values above. No unassessed data entered ranked rows/charts. The saved response was local/ignored for this read-only check and was not added to Git or the deployed bundle. This is real-response integration in jsdom, not a hosted-browser visual test or direct database verification.

Review: https://github.com/jniehenk/progressionbmx-ui/pull/2

Protected preview: https://progressionbmx-ui-git-codex-ride-3defdc-jeff-niehenkes-projects.vercel.app/track-rider.html?profile=axel-fields
