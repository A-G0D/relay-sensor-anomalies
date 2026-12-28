# Relay

Investigate a sensor log offline. Find readings that break their usual relationship with neighboring channels, inspect the lagged terms behind each estimate, correct a proposed channel and export the evidence. The ranking is a statistical lead. A physical diagnosis requires independent checks.

## Run

From the extracted project directory, run `python3 serve.py` with Python 3.10+ and visit [the local app](http://127.0.0.1:8393/). Ctrl-C stops the server. It serves only the built page on loopback. The application needs no API, package installation or network access. `python3 tools/build.py` builds the self-contained `dist/Relay.html` separately. The supported test path uses localhost and Chromium.

### Walk through two cases

1. **Original** opens the highest-scoring incident. At sample 20146441 ambient pressure reads 1002.1 mbar against an estimate of about 1029.41. Expand the lag rows and compare neighboring samples. There is no ground truth for this excursion.
2. **Fault replay** lets you search for 20141033. A +0.35 training SD spike on compressor discharge pressure (CDP) changes the score from 4.55 to 7.05 and CDP ranks first. Search for 20140205 for a failure. The original reading already crossed the threshold, and after a CDP step the first alert ranks TIT above the manipulated channel.
3. Click a trace or use the sample buttons, select a channel, and compare its closest peers. In **Analyst review**, record a disposition and suspected channel or leave it undetermined. Save before navigating. Export JSON to retain the original ranking, signed contributions, saved correction, source digest and evidence window. A correction affects the review only. Each save replaces that incident’s previous review.
4. **Evaluation** compares six methods. Export JSON includes the split keys, event schedule, per-channel and per-shape counts, and matched-budget results. Analysis runs automatically on every import.

### Import contract

Use public, non-sensitive UTF-8 comma-separated readings, without quoting, gaps or missing values. Start with a strictly increasing nonnegative integer `sample` (up to 15 digits) or UTC `time` in YYYY-MM-DDTHH:mm:ssZ format. Add 2–16 nonconstant numeric channels with unique names. The supported range is 500–50,000 rows and up to 8 MiB. Sampling should be regular. Relay treats every adjacent row as one step. Use Import CSV → Example CSV for the complete example.

The first 55% of a custom file fit the model and the next 20% calibrate it, with both boundaries rounded down by cumulative row count. The remaining 25% are held out. Ensure the early data reasonably represent normal behavior. The bundled example has its own annual split. Unmodified example text gets the same treatment when reimported.

IndexedDB stores the most recent custom import and review records keyed by data digest, mode and event position. Reopening on the same browser profile and origin restores them. Use turbine data clears the saved custom CSV. Use Clear review for one annotation or clear browser site data for all state. Storage can be unavailable or evicted. JSON exports include raw readings and notes. Avoid concurrent edits from multiple tabs.

## Evidence

The [UCI gas turbine data](data/NOTICE.md) contain 36,733 ordered hourly aggregates. UCI provides no individual timestamps or confirmed equipment faults. Sample keys concatenate year and row within year. The model fits 2011–12, calibrates on 2013, and evaluates 2014–15, respecting the source’s three-year development period. Each year starts with six unscored warm-up rows. That leaves 15,027 fit windows, 7,146 calibration windows and 14,530 test windows. Standardization uses all 15,039 training readings.

| Detector | Original alerts | Events detected | First pick correct | Top 3 | First pick at matched budget |
|---|---:|---:|---:|---:|---:|
| Lagged peers | 2,057 | 123 | 82 | 98 | 38 |
| Single-channel AR | 163 | 33 | 21 | 23 | 16 |
| Median / MAD | 48 | 4 | 1 | 1 | 3 |
| Static peers | 4,544 | 116 | 44 | 66 | 19 |
| Mahalanobis | 3,941 | 115 | 46 | 73 | 21 |
| Tail-scaled AR | 193 | 37 | 22 | 24 | 16 |

All event columns use **176 implants** as denominator. Lagged peers raised alerts on **14.16%** of untouched test samples, grouped into 348 incidents, despite calibration near 1%. This is a substantial review load. Operating shifts or real disturbances could both contribute. Never interpret it as a known false-positive rate. Of 123 implant windows quiet on their original traces, 74 became detections. The original 53 already-alerting windows can inflate apparent replay performance.

A descriptive slice uses channels with any absolute training Pearson correlation ≥0.95. GTEP, TEY and CDP qualify. Lagged peers detected 43/48 and identified 34/48 at the first alert. Mahalanobis detected 43 and identified 24. Static peers detected 44 and identified 23. Performance varies substantially. Across all channels only 9/44 ramps and 13/44 freezes were localized, versus 32/44 spikes. CO was identified only once in 16 events. See [full machine-readable results](evidence/benchmark.json).

## Methods and limits

- Stack train-standardized measurements at offsets 0, 1, 2 and 6 into x. Compute P = (mean(xxᵀ) + 0.002 I)⁻¹ by Cholesky triangular solves. Use the shared training center at every lag. The Gaussian conditional reconstruction of current channel j in standardized units is −Σ(k≠j) P[j,k] x[k] / P[j,j]. Its signed standardized residual is (Px)[j] / √P[j,j]. The squared residual equals the reduction in xᵀPx obtained by optimizing that coordinate alone. The largest absolute residual sets the sample score. Signed *estimate* contributions are those summands converted to channel units, grouped by offset. They explain the estimate and can cancel. They are neither probabilities nor physical effects.
- Driftwatch-style forecast intervals address future values. Relay conditions on simultaneous peer readings to rank the channel most inconsistent with this observation. Conditioning can spread a single disturbance across correlated peers. It cannot resolve latent confounding, physical propagation or simultaneous failures.
- Static peers applies the same equations to the current row. Mahalanobis uses the square root of the static joint quadratic form, with static conditional ranking. AR uses a separate four-coordinate model per channel. Tail-scaled AR normalizes each AR residual by its calibration absolute 99th percentile (floor 0.01) before max pooling. Median / MAD pools absolute deviations from training medians divided by 1.4826 MAD with a floor of 1% of training SD. Quantiles use nearest rank. All detectors require a strict exceedance of their calibration 99th percentile. Channel ties follow input order. Two quiet rows may bridge adjacent alerts into one incident.
- A deterministic shuffle (seed 731) assigns each channel each shape once per amplitude block (0.35, 0.7, 1.4, 2.8 training SD with alternating signs). Spikes last one row. Steps and linear ramps last 12 rows. Freezes hold the preceding value for 12 rows regardless of amplitude. Schedules use spaced 18-row slots within the holdout and no readings to choose positions. Short imports truncate blocks and a freeze may reproduce an already flat segment. Each alarm must fall inside the exact event. The first crossing determines the rank. No point adjustment, refitting or post-event credit.
- Matched budget takes the highest 1% of all replay sample scores (146, rounded up) separately per detector, breaking ties by time. Count each implant at its earliest selected sample. This retrospective comparison and tail-scaled AR were added after observing unequal alert loads. The correlated slice is also exploratory. The original detector and thresholds remained fixed. One site and one injection schedule provide no independent replication, uncertainty estimate or deployment guarantee.

The lag construction draws on [Ku, Storer & Georgakis (1995)](https://doi.org/10.1016/0169-7439(95)00076-3). The coordinate reconstruction criterion follows [Alcalá & Qin (2009)](https://doi.org/10.1016/j.automatica.2009.02.027). Relay uses regularized precision matrices and its own scoring and replay protocol. All UI graphics are rendered locally with CSS, inline SVG and Canvas. Data license and source recovery instructions are in [the notice](data/NOTICE.md).

## Reproduce

Use Node 22+ for the CLI and unit tests. Python Playwright and Chromium are optional for browser verification. Tested with Node 24.22.3, Python 3.12, Playwright 1.62.0 and Chromium 156. Set CHROMIUM to a browser executable path if needed.

```sh
node --test tests/*.mjs
node tools/benchmark.mjs > /tmp/relay-report.json
cmp /tmp/relay-report.json evidence/benchmark.json
python3 tests/browser.py
```

Pass a custom CSV path to `node tools/benchmark.mjs` to score another log. The browser test rebuilds the app, uses an ephemeral loopback server and checks import recovery, correction persistence, downloads, narrow layouts, outbound requests and numerical parity with the checked-in report. The CLI and app use the same engine.

For release verification, `python3 tools/audit.py /path/to/relay-source.zip /path/to/relay.bundle` compares clean extractions, verifies Git objects and refs, checks historical paths and common secret patterns, and repeats the tests. Use this only on trusted Relay archives because it runs their code. Pattern checks are limited and do not guarantee the absence of secrets.
