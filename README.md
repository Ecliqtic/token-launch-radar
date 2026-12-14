# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Ecliqtic/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Ecliqtic/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A peer-based radar of DeFi protocols that **record no token**, ranked by what a
token launch would imply against their current TVL — with a concrete farm plan
for each one. Built for make.fun's `token-radar-01` bounty from the sealed
snapshot alone: no live fetching, no external data, no hardcoded protocol names.

"Records no token" means the snapshot carries neither a CoinGecko id nor a
symbol for the protocol. That is a statement about the record, never proof that
no token exists, and the dashboard says so wherever it matters.

## Run it

Requires Node.js 22.18 or later (standard library only, nothing to install).

```sh
node main.ts --input snapshot.json --output out
```

`--input` accepts a snapshot file or a directory containing `snapshot.json`
(default `/input`); `--output` defaults to `$MAKEFUN_OUTPUT_DIR` or `/output`.
The program writes, deterministically (two runs produce identical bytes):

- `board.json` — the ranked board, one row per protocol with implied value
  range, scores and farm steps;
- `data.js` — the same data as a script the dashboard loads;
- `dashboard/` and `screenshots/` — copied from this repository;
- `dossier.json` — built last with `buildDossier` from the vendored
  `vendor/makefun-board.ts` (copied unchanged from the kit; sha256
  `9ca51b6e5cd84fe46cb0efa61e2ea99365a1fb0e21f2b75e6007f977f0dc326e`).

`--board-only` writes just `board.json` and `data.js`, for checking the model
without the page. A full run refuses to finish without the dashboard and its
three screenshots, and refuses to write a board that fails its own gate
self-check (coverage, ranks, monotonic value, farm-step shape).

To view the dashboard, open `out/dashboard/index.html` in a browser. It is
fully static and offline: no network requests, no external fonts. Views are
hash-routed — `#/board`, `#/watchlist`, `#/early`, `#/live`, `#/method`,
`#/p/<slug>` for a protocol detail, and filters ride along, e.g.
`#/board?cat=RWA&sort=priority`.

## The universe

From the snapshot's 758 protocols (as of 2026-11-14, floor $50M TVL):

- **178 ranked rows**: all 40 watchlist protocols, plus 138 clean early
  protocols below the floor — records no token, and not a wrapped, staked or
  bridged product, a CEX, or a versioned re-deploy. Above the floor the
  watchlist is taken as authoritative, because the rule that built it also
  used a parent-protocol record the snapshot does not carry.
- **416 live-token protocols** are shown separately, never ranked. The 128 of
  them that record a positive market cap are the valuation peers.

## The value model

```
implied value = TVL × shrunk category mcap/TVL multiple
              × momentum × age × breadth × capture haircut
```

- **Peers.** Token-recording protocols with a positive recorded market cap
  (128 of them; zero/negative/null market caps are missing data, never zero
  value). Their mcap/TVL multiples are wildly dispersed — global median
  0.214×, quartiles 0.047×–1.047×, maximum 400× — so multiples are
  winsorized in log space at the global 5th/95th percentiles.
- **Shrinkage.** Each category's median and quartile spread shrink toward the
  global figures with weight `n/(n+6)`. Risk Curators have exactly one peer
  (2.975× raw); the model uses 0.311×. Thin evidence widens the range instead
  of inventing precision.
- **Range, not a point.** Conservative / base / stretch come from the shrunk
  25th percentile, median and 75th percentile. The base sets the rank; the
  range is the honest output (median stretch/conservative ratio is about 14×,
  because peer multiples really are that dispersed).
- **Adjustments**, each shown as a factor in every detail view: momentum from
  7-day TVL change, clamped at ±30% for at most about ±10.5%; age from
  `listed_at`, 0.90× newly tracked to 1.10× established; chain breadth up to
  +10%. Missing momentum or listing date means a neutral 1.00×, flagged.
- **Capture haircut.** Risk Curators and Onchain Capital Allocators take
  0.50×: their TVL is assets belonging to other protocols, and a token would
  capture a fee/governance slice, not the assets. The pre-haircut figure is
  shown on every affected row. This is a stated assumption, not a measurement.

## Two separate scores

Neither score feeds implied value or rank; sorting by them never moves a rank.

- **Launch likelihood (1–99)** starts from each category's observed
  token-bearing share with light Beta(1,1) smoothing only, so large categories
  keep their observed share: Risk Curators (5 of 39 record a token) score a
  median of 17, allocators 33, RWA 52, Dexs 72, Lending 78. Size, momentum,
  breadth and age adjust it in logit space; a protocol that has run for years
  recording no token scores lower than a young, growing peer. It is a relative
  score, not a calibrated probability or a timing claim.
- **Farm priority (1–99)** blends likelihood, value density (implied value per
  dollar of TVL) and accessibility (small protocols are easier to matter in).
  The top priorities are small early Dexs ranked 68–149 by value — where to
  spend effort is a different question from what a launch would be worth.

## Farm plans

Every row carries a 6-step plan from a category playbook (31 categories plus a
generic fallback), varied by protocol size, momentum, age, likelihood and chain
count. Steps state concrete actions with capital tiers in a realistic farming
range ($50–$200 starter up to $300–$750 whale-aware, pushed to the low end when
likelihood is low), time per step, and gas/fee budgets ($10–$30). The snapshot
records no points or quest programmes, so plans use conditional language and
tell the reader to confirm any programme on official channels before
depositing. Each plan ends with category-specific risks and a quarterly review.

## Verification

Against the kit snapshot, two full runs are byte-identical and every gate
number passes: 178 rows (gate 100–4,000), watchlist coverage 40/40, ranks
exactly 1–178, implied value monotonic non-increasing with 178 distinct
values, 6 farm steps per row at 236–455 characters (gate 3–12 × 20–600),
dashboard source 36.2 KB with no http/https anywhere, three 1440×900 PNG
screenshots of 234–247 KB each (cap 512 KiB), and a 997 KB dossier
(cap 1.5 MiB) that an independent `buildDossier` rebuild reproduces byte for
byte. Screenshots are genuine headless-Chromium renders of the dashboard:
board, Steakhouse Financial detail, and the RWA-filtered board.

## Limitations

- The snapshot is one frozen day. TVL, momentum and token records move; treat
  every number as "as recorded on 2026-11-14" and re-verify before acting.
- `listed_at` is when DefiLlama began tracking a protocol, not necessarily
  when it launched; the age factor is a maturity proxy, not a founding date.
- Peer multiples price governance/fee capture very unevenly across categories,
  and several categories have almost no peers. The wide ranges are the model
  being honest about that, not a defect to average away.
- Implied value assumes a launch against current TVL at peer-like multiples.
  It says nothing about whether a token will launch, its supply design, or
  what share of value it would capture.

## Files

- `main.ts` — program entrypoint (Node 22, standard library only)
- `lib/model.ts` — snapshot parsing, peer model, scores, farm plans, gate self-check
- `dashboard/` — static offline page (`index.html`, `app.css`, `app.js`)
- `screenshots/` — board, detail and filtered renders at 1440×900
- `vendor/makefun-board.ts` — kit library, copied unchanged (hash above)
- `.makefun/owner.json` — claim file naming the entrant wallet
- `LICENSE` — MIT
