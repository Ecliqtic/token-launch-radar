// Token launch radar model.
//
// Everything here is derived from the sealed snapshot alone: no network, no
// external data, no hardcoded protocol names. A protocol is described as
// recording no token when both gecko_id and symbol are null in the snapshot;
// that is a statement about the record, never proof that no token exists.
//
// Implied value is a peer-based range, not a point estimate dressed up as
// precision. Token-recording protocols with a positive recorded market cap
// give mcap/TVL multiples by category; those multiples are winsorized,
// shrunk toward the global median when a category has few peers, then
// adjusted for TVL momentum, protocol age and chain breadth, with a capture
// haircut for curator/allocator categories whose TVL is other protocols'
// assets. Launch likelihood and farm priority are separate scores and never
// feed implied value or rank.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  conservative_value_usd: number;
  stretch_value_usd: number;
  farm_steps: string[];
  category: string;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  chains: string[];
  chain_count: number;
  watchlist: boolean;
  peer_count: number;
  peer_median_multiple: number;
  raw_category_median_multiple: number | null;
  momentum_factor: number;
  age_factor: number;
  breadth_factor: number;
  capture_haircut: number;
  effective_multiple: number;
  launch_likelihood: number;
  farm_priority: number;
  capital_tier: string;
  effort_tier: string;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string;
  symbol: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  multiple: number | null;
  chain_count: number;
}

export interface CategoryPeers {
  category: string;
  peer_count: number;
  raw_median_multiple: number | null;
  shrunk_median_multiple: number;
  token_bearing: number;
  protocols: number;
  token_share: number;
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  protocol_count: number;
  watchlist_count: number;
  board_count: number;
  early_count: number;
  live_count: number;
  live_with_mcap: number;
  peer_count: number;
  global_median_multiple: number;
  global_q1_multiple: number;
  global_q3_multiple: number;
  rows: BoardRow[];
  live: LiveRow[];
  categories: CategoryPeers[];
  assumptions: string[];
}

// Categories that are wrapped, staked, bridged or centralised products rather
// than protocols still to launch a token of their own. Mirrors the watchlist
// rule stated in the kit's input README.
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = [
  'Binance',
  'Coinbase',
  'Bybit',
  'Kraken',
  'Bitget',
  'OKX',
  'Bitfinex',
  'Gemini',
];

const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

// A curator's or allocator's TVL is mostly other protocols' assets placed
// under its management. A future token would capture a fee/governance slice
// of that flow, not the assets themselves, so the peer multiple is halved.
// This is a stated modelling assumption, shown on every affected row.
const CAPTURE_HAIRCUTS: Record<string, number> = {
  'Risk Curators': 0.5,
  'Onchain Capital Allocator': 0.5,
};

// Shrinkage strength: a category with n peers gets weight n/(n+K) against
// the global median. With K = 6, one peer moves the estimate only 1/7 of
// the way from global to that single observation.
const SHRINK_K = 6;

const ASSUMPTIONS = [
  'Implied value answers one question: if this protocol records no token today and one launched against its current TVL, what market cap would peer protocols imply? It is not a prediction that a token will launch, or when.',
  'Peers are protocols that record a token and a positive market cap. Their mcap/TVL multiples are winsorized at the global 5th/95th percentiles, then each category median and quartile is shrunk toward the global figures with weight n/(n+6), so thin categories borrow strength instead of trusting one observation.',
  'Conservative, base and stretch values use the shrunk 25th percentile, median and 75th percentile multiples. The range is the honest output; the base value alone sets the rank.',
  'Momentum adjusts value by at most about +/-10% from 7-day TVL change, clamped at +/-30%. Age adjusts from 0.90x for a newly tracked protocol to 1.10x for an established one. Chain breadth adds up to +10%. Missing momentum or listing date means a neutral 1.00x factor, flagged in the detail view.',
  'Risk Curators and Onchain Capital Allocators take a 0.50x capture haircut: their TVL is assets belonging to other protocols, and a token would capture a slice of the flow, not the assets. The pre-haircut figure is shown in each detail view.',
  'Launch likelihood is a relative 0-100 score from the observed token-bearing share of each category, adjusted for size, momentum, breadth and age. It is not a calibrated probability and it never feeds implied value. Farm priority is a separate action score; the board ranks by implied value.',
  'Records no token means the snapshot carries neither a CoinGecko id nor a symbol. That is a gap in the record, not proof that no token exists, so verify on official channels before committing capital.',
  'Farm plans are category playbooks with planning estimates for capital, time and gas/fees. The snapshot records no points or quest programmes, so any programme must be confirmed on official channels before depositing.',
];

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Quantile of an ascending-sorted array, linear interpolation. */
function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (
    typeof raw.as_of !== 'string' ||
    typeof raw.floor_usd !== 'number' ||
    !Array.isArray(raw.protocols) ||
    !Array.isArray(raw.watchlist)
  ) {
    throw new Error('snapshot does not have the expected shape (as_of, floor_usd, protocols, watchlist)');
  }
  return raw;
}

function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * A clean early candidate below the watchlist floor: records no token and
 * passes every exclusion that can be checked from the snapshot's ten fields.
 * (The watchlist itself also used a parent-protocol record that the snapshot
 * does not carry, which is why above-floor protocols are taken from the
 * watchlist alone and never re-derived.)
 */
function isCleanEarly(p: Protocol, floorUsd: number): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.tvl_usd >= floorUsd) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix))) return false;
  return true;
}

function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const ms = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.round(ms / 86400000));
}

interface PeerStats {
  peerCount: number;
  globalMedianLog: number;
  globalQ1Log: number;
  globalQ3Log: number;
  byCategory: Map<string, CategoryPeers & { q1Log: number; medianLog: number; q3Log: number }>;
  globalTokenShare: number;
}

function peerStats(snapshot: Snapshot): PeerStats {
  const peers = snapshot.protocols.filter(
    (p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const logMultiples = peers.map((p) => Math.log(p.mcap_usd! / p.tvl_usd)).sort((a, b) => a - b);
  // Winsorize at the global 5th/95th percentiles: the raw distribution runs
  // to a 400x multiple, which would otherwise poison thin categories.
  const winLow = quantile(logMultiples, 0.05);
  const winHigh = quantile(logMultiples, 0.95);
  const winsorized = logMultiples.map((v) => clamp(v, winLow, winHigh));
  const globalMedianLog = quantile(winsorized, 0.5);
  const globalQ1Log = quantile(winsorized, 0.25);
  const globalQ3Log = quantile(winsorized, 0.75);

  const tokenBearing = snapshot.protocols.filter((p) => !recordsNoToken(p)).length;
  const globalTokenShare = tokenBearing / snapshot.protocols.length;

  const categories = new Map<string, { logs: number[]; raw: number[]; total: number; token: number }>();
  for (const p of snapshot.protocols) {
    const category = p.category ?? 'Uncategorised';
    const entry = categories.get(category) ?? { logs: [], raw: [], total: 0, token: 0 };
    entry.total += 1;
    if (!recordsNoToken(p)) entry.token += 1;
    categories.set(category, entry);
  }
  for (const p of peers) {
    const category = p.category ?? 'Uncategorised';
    const entry = categories.get(category)!;
    const multiple = p.mcap_usd! / p.tvl_usd;
    entry.raw.push(multiple);
    entry.logs.push(clamp(Math.log(multiple), winLow, winHigh));
  }

  const byCategory = new Map<string, CategoryPeers & { q1Log: number; medianLog: number; q3Log: number }>();
  for (const [category, entry] of categories) {
    const logs = [...entry.logs].sort((a, b) => a - b);
    const raw = [...entry.raw].sort((a, b) => a - b);
    const n = logs.length;
    const weight = n / (n + SHRINK_K);
    // Shrink the centre toward the global median; shrink the spread toward
    // the global spread too, so a one-peer category keeps a wide range.
    const centre = n === 0 ? globalMedianLog : weight * quantile(logs, 0.5) + (1 - weight) * globalMedianLog;
    const halfLow =
      n === 0
        ? globalMedianLog - globalQ1Log
        : weight * (quantile(logs, 0.5) - quantile(logs, 0.25)) + (1 - weight) * (globalMedianLog - globalQ1Log);
    const halfHigh =
      n === 0
        ? globalQ3Log - globalMedianLog
        : weight * (quantile(logs, 0.75) - quantile(logs, 0.5)) + (1 - weight) * (globalQ3Log - globalMedianLog);
    byCategory.set(category, {
      category,
      peer_count: n,
      raw_median_multiple: n === 0 ? null : round4(quantile(raw, 0.5)),
      shrunk_median_multiple: round4(Math.exp(centre)),
      token_bearing: entry.token,
      protocols: entry.total,
      token_share: round4(entry.total === 0 ? globalTokenShare : entry.token / entry.total),
      q1Log: centre - halfLow,
      medianLog: centre,
      q3Log: centre + halfHigh,
    });
  }

  return {
    peerCount: peers.length,
    globalMedianLog,
    globalQ1Log,
    globalQ3Log,
    byCategory,
    globalTokenShare,
  };
}

function momentumFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  return 1 + (0.35 * clamp(change7d, -30, 30)) / 100;
}

function ageFactor(age: number | null): number {
  if (age === null) return 1;
  return clamp(0.9 + 0.07 * Math.log2(1 + age / 180), 0.9, 1.1);
}

function breadthFactor(chainCount: number): number {
  return 1 + Math.min(0.1, 0.02 * Math.log2(Math.max(1, chainCount)));
}

/**
 * Relative launch-likelihood score, 1-99. Starts from the category's
 * observed token-bearing share (light Beta(1,1) smoothing only), then
 * adjusts in logit space for size, momentum, breadth and age. A protocol
 * that has run for years recording no token scores lower than a young,
 * fast-growing one of the same category: the record itself is evidence.
 */
function launchLikelihood(p: Protocol, stats: PeerStats, age: number | null, floorUsd: number): number {
  const category = p.category ?? 'Uncategorised';
  const entry = stats.byCategory.get(category);
  const total = entry?.protocols ?? 0;
  const token = entry?.token_bearing ?? 0;
  // Light Beta(1,1) smoothing only: a large category keeps close to its
  // observed token-bearing share. Smoothing hard toward the global share
  // would flatter categories like Risk Curators (5 of 39 record a token)
  // into looking like average launch candidates, which the record refutes.
  const share = (token + 1) / (total + 2);
  let logit = Math.log(share / (1 - share));
  logit += clamp(0.35 * Math.log10(p.tvl_usd / floorUsd), -0.7, 0.7);
  if (p.change_7d !== null) logit += (clamp(p.change_7d, -30, 30) / 30) * 0.4;
  logit += Math.min(0.4, 0.08 * Math.log2(Math.max(1, p.chains.length)));
  if (age !== null) logit += 0.5 * Math.exp(-age / 365) - 0.35 * (1 - Math.exp(-age / 1095));
  return clamp(Math.round(100 / (1 + Math.exp(-logit))), 1, 99);
}

/**
 * Farm priority, 0-100: where effort is best spent, which is not the same
 * question as implied value. Blends likelihood, value density (implied
 * value per dollar of TVL) and accessibility (a small protocol is easier
 * to matter in than a crowded multi-billion one).
 */
function farmPriority(likelihood: number, effectiveMultiple: number, tvlUsd: number): number {
  const density =
    clamp((Math.log10(Math.max(effectiveMultiple, 0.001)) - Math.log10(0.01)) / (Math.log10(1) - Math.log10(0.01)), 0, 1) *
    100;
  const access = clamp(90 - 25 * Math.log10(tvlUsd / 5000000), 15, 95);
  return clamp(Math.round(0.45 * likelihood + 0.3 * density + 0.25 * access), 1, 99);
}

interface CapitalPlan {
  tier: string;
  range: string;
  gasBudget: string;
  effort: string;
}

function capitalPlan(p: Protocol, likelihood: number, priority: number): CapitalPlan {
  let tier: string;
  let range: string;
  // Farming capital, not investment capital: the point is a credible,
  // sustained footprint, so tiers cap at $750 even for the largest
  // protocols. Size buys duration and consistency, not a bigger deposit.
  if (p.tvl_usd < 25000000) {
    tier = 'Starter';
    range = '$50-$200';
  } else if (p.tvl_usd < 100000000) {
    tier = 'Standard';
    range = '$100-$350';
  } else if (p.tvl_usd < 500000000) {
    tier = 'Committed';
    range = '$200-$500';
  } else {
    tier = 'Whale-aware';
    range = '$300-$750';
  }
  if (likelihood < 35) range = `${range} (stay at the low end: likelihood is low)`;
  if (likelihood >= 65) range = `${range} (upper half is justified: likelihood is high)`;
  const gasBudget = p.chains.length > 5 ? '$30' : p.tvl_usd >= 100000000 ? '$20' : '$10';
  const effort =
    priority >= 65
      ? 'Committed: 3-5 hours setup, weekly upkeep'
      : priority >= 45
        ? 'Standard: 1-2 hours setup, fortnightly upkeep'
        : 'Light: under 1 hour setup, monthly upkeep';
  return { tier, range, gasBudget, effort };
}

// Category playbooks. Each gives the core capital action, a second distinct
// action, and the category-specific risk to manage. Amounts, timing and
// cadence are filled in per protocol; no playbook claims a points programme
// exists, because the snapshot does not record one.
const PLAYBOOKS: Record<string, { core: string; second: string; risk: string }> = {
  'Risk Curators': {
    core: 'Deposit into two or three curated vaults run by {name} rather than one, splitting {range} across different underlying markets so no single market decides your outcome',
    second: 'Rotate a portion between vaults monthly and keep a record of vault, amount and dates; curators reward sticky, identifiable capital more than one-day deposits',
    risk: 'Curator risk is strategy risk: check what each vault actually lends into, its caps and its worst historical drawdown before sizing up',
  },
  'Onchain Capital Allocator': {
    core: 'Allocate {range} across at least two {name} strategies with different risk profiles, starting with the most conservative strategy until you have seen a full reporting cycle',
    second: 'Rebalance quarterly toward the strategies with the cleanest risk-adjusted record, and keep withdrawals tested with a small amount first',
    risk: 'Allocator TVL is assets belonging to other protocols: your return and any future token capture depend on fees and strategy quality, not on the headline TVL',
  },
  RWA: {
    core: 'Mint or buy {range} of the tokenised asset {name} issues and hold it in your own wallet; complete any identity checks the issuer requires before depositing, not after',
    second: 'Test the redemption path with a small amount early so you know settlement time and fees, then use the asset as collateral only where the haircut is explicit',
    risk: 'RWA risk is issuer and redemption risk: legal claim, custody and settlement windows matter more than onchain yield, and some assets are jurisdiction-restricted',
  },
  Lending: {
    core: 'Supply {range} to {name} main markets in assets you already hold, then borrow a modest amount against it and repay, so the account shows both sides of the market',
    second: 'Keep utilisation-aware: move supply toward markets with sustained borrow demand, and never loop leverage just to inflate volume',
    risk: 'Liquidation and bad-debt risk: keep health factor comfortably above 1, and check oracle and collateral parameters for every market you touch',
  },
  Dexs: {
    core: 'Provide {range} of liquidity to {name} deepest pairs first, where fees offset impermanent loss, and make a handful of genuine swaps through the interface each week',
    second: 'Add a second position in a newer pair only with money you can leave for a full month; record ranges, fees earned and impermanent loss weekly',
    risk: 'Impermanent loss and thin-pair risk: a wide-range position in a major pair usually beats chasing the highest displayed APR in a volatile pair',
  },
  Yield: {
    core: 'Deposit {range} into {name} flagship yield vault and leave it through at least one full yield cycle before judging it; note the vault strategy and its fee split',
    second: 'Split across two vaults or chains if available, and compound manually on a schedule so your activity is regular rather than a single deposit',
    risk: 'Yield is rarely free: trace where it comes from, check lockups and withdrawal queues, and treat unsustainably high rates as a warning',
  },
  'Yield Aggregator': {
    core: 'Deposit {range} into {name} most established vault, checking which underlying protocols it routes to and what performance fee it takes',
    second: 'Keep a small position in a second vault so a strategy change in one does not end your exposure; review allocations monthly',
    risk: 'Aggregator risk stacks: you carry the aggregator contract plus every underlying protocol, so position size should reflect the weakest link',
  },
  Derivatives: {
    core: 'Trade {name} with a defined plan: {range} margin, small genuine positions held for hours to days, and a hard weekly loss limit you write down before starting',
    second: 'Use limit orders and provide liquidity or vault capital if offered, since maker-side activity is usually scarcer and better remembered than taker volume',
    risk: 'Leverage can erase the farm: funding costs, liquidation and wash-trading filters all punish volume for its own sake, so keep trades real and sized down',
  },
  CDP: {
    core: 'Open a {name} vault with {range} of collateral and mint a conservative amount of its stablecoin, keeping collateral ratio well above the minimum at all times',
    second: 'Use the minted stablecoin in one or two real places (a pool, a payment, a savings vault) and repay part of the debt monthly to show an active, healthy vault',
    risk: 'Depeg and liquidation risk: stress-test your ratio against a 40% collateral drop and keep a repayment buffer in the same wallet',
  },
  'Basis Trading': {
    core: 'Run a small delta-neutral position through {name} with {range}: long spot or vault share against the offsetting short, sized so funding swings cannot force an exit',
    second: 'Track funding and basis weekly and unwind in stages if the basis compresses below your gas and fee costs',
    risk: 'Basis trades fail through funding flips and margin calls on one leg: keep collateral buffers on both sides and never assume the hedge is perfect',
  },
  Chain: {
    core: 'Bridge a working balance to {name} and use its main applications weekly with {range} spread across lending, swaps and one native app you actually need',
    second: 'Keep activity spread over months rather than one burst, and hold a stablecoin balance onchain so the wallet reads as a resident, not a tourist',
    risk: 'Bridge and sequencer risk: use the canonical bridge for size, keep only working capital onchain, and verify contract addresses from official channels',
  },
  Restaking: {
    core: 'Restake {range} through {name} choosing operators and services with public track records, and spread across at least two operators',
    second: 'Review slashing conditions and withdrawal delays quarterly; test a partial withdrawal once so the exit path is proven before you need it',
    risk: 'Restaking stacks slashing risk on staking risk: yield that looks free is payment for correlated failure, so size accordingly',
  },
  'Staking Pool': {
    core: 'Stake {range} through {name} and keep it staked through a full reward cycle, recording validator or pool performance as you go',
    second: 'Split across two pools or validators if the interface allows, and claim or compound on a regular cadence',
    risk: 'Slashing, lockup and pool-operator risk: check unbonding periods and historical penalties before committing size',
  },
  'Liquidity Manager': {
    core: 'Deposit {range} into {name} managed liquidity strategies on major pairs, checking the fee it charges against doing the rebalancing yourself',
    second: 'Compare managed versus self-managed returns monthly; keep the position only while the manager demonstrably earns its fee',
    risk: 'Manager risk is strategy plus contract risk: automated ranges can realise impermanent loss at the worst moment',
  },
  'Leveraged Farming': {
    core: 'Open a {name} leveraged farm with {range} at the lowest leverage that still matters, with a liquidation buffer you monitor weekly',
    second: 'Harvest and record rewards on a schedule, and deleverage immediately if the pair volatility regime changes',
    risk: 'Leveraged LP liquidates in both directions: position size must survive a sharp move in either asset, not just the expected one',
  },
  Payments: {
    core: 'Use {name} for real payments: fund {range} of working balance and make regular genuine transactions over several months',
    second: 'Keep a stablecoin float in the account and use any card, invoicing or merchant features that fit your actual spending',
    risk: 'Payments balances are custodial or contract exposure: keep only working capital there and confirm withdrawal routes and limits',
  },
  Insurance: {
    core: 'Provide {range} of cover capital to {name} pools you understand, or buy cover on a position you genuinely hold; either side is real usage',
    second: 'Spread across cover pools with different risk types and review claims history before renewing or adding capital',
    risk: 'Insurance capital pays claims: a single large exploit can impair the pool, so treat the yield as compensation for tail risk',
  },
  'Governance Incentives': {
    core: 'Participate through {name} with {range} in the incentivised positions and vote or delegate wherever the interface gives you a voice',
    second: 'Keep positions through full incentive epochs rather than rotating at every snapshot, and record each epoch you completed',
    risk: 'Incentive programmes change terms without notice: never hold a position you would not hold at zero incentive',
  },
  'Stablecoin Wrapper': {
    core: 'Wrap {range} through {name} and hold or use the wrapped asset in one real venue, testing unwrap with a small amount first',
    second: 'Keep the position through a full month and record any yield, fees or limits the wrapper applies',
    risk: 'Wrapper risk is reserve and redemption risk: confirm what backs the wrapped asset and how quickly it can be unwrapped under stress',
  },
  'Collateral Markets': {
    core: 'Supply {range} of collateral into {name} markets and, where sensible, borrow a small amount against it to use both sides',
    second: 'Diversify collateral types and keep loan-to-value conservative; review oracle and liquidation parameters monthly',
    risk: 'Collateral markets liquidate fast in correlated sell-offs: buffers matter more than maximising borrow capacity',
  },
  'Anchor BTC': {
    core: 'Mint or buy {range} of {name} BTC asset and use it in one lending or liquidity venue, testing redemption with a small amount first',
    second: 'Hold through a full month and record mint/redeem fees and settlement times so the exit cost is known',
    risk: 'Wrapped-BTC risk is custodian and bridge risk: verify reserves, redemption rights and who can freeze the asset',
  },
  'Decentralized BTC': {
    core: 'Mint {range} of {name} BTC asset through its own mechanism and deploy a portion into a lending or liquidity venue',
    second: 'Test the full mint-and-redeem cycle small before scaling, and monitor the peg or collateral ratio weekly',
    risk: 'Decentralised BTC designs carry mechanism risk: understand exactly what backs the asset in a stress scenario',
  },
  'Dual-Token Stablecoin': {
    core: 'Hold {range} across {name} stablecoin and, only if you understand the mechanism, a smaller amount of its volatile counterpart',
    second: 'Use the stablecoin in a real pool or payment flow and monitor the peg and reserve composition weekly',
    risk: 'Dual-token designs can death-spiral: the volatile token is the shock absorber, so never size it like a stablecoin',
  },
  CeDeFi: {
    core: 'Deposit {range} into {name} through its official interface after confirming custody terms, withdrawal limits and who holds the keys',
    second: 'Keep activity regular over months and test a withdrawal early; keep records of every deposit and yield credit',
    risk: 'CeDeFi blends custodial and contract risk: you may have neither full self-custody nor deposit protection',
  },
  Farm: {
    core: 'Farm {name} with {range} in its deepest pools first, harvesting on a schedule and recording net yield after gas and impermanent loss',
    second: 'Rotate only when a pool yield advantage clearly exceeds switching costs; churn usually destroys more value than it earns',
    risk: 'Farm yields decay and contracts get exploited: check audits, timelocks and who controls emissions before sizing',
  },
  'Crypto Card Issuer': {
    core: 'Fund {name} card with a working balance and use it for genuine spending over several months, keeping {range} as float',
    second: 'Use any staking, cashback or savings features only with money you can leave untouched, and record fees honestly',
    risk: 'Card balances are custodial: keep spending float only, and confirm issuer, jurisdiction and withdrawal terms',
  },
  'Prediction Market': {
    core: 'Trade {name} markets you actually have a view on with {range}, small sizes, and a written record of thesis and outcome',
    second: 'Provide liquidity in one or two deep markets if offered, and avoid wash-like round trips that add cost without information',
    risk: 'Prediction markets resolve by rules and oracles: read resolution criteria before trading, and expect illiquidity in long-tail markets',
  },
  Indexes: {
    core: 'Buy and hold {range} of {name} index token through a full quarter, recording fees and tracking difference against its constituents',
    second: 'Rebalance only on the index schedule; use the position as collateral only where haircuts are explicit',
    risk: 'Index tokens carry constituent and rebalancing risk: check what is inside and who can change the methodology',
  },
  'Uncollateralized Lending': {
    core: 'Lend a small {range} through {name} to borrowers with visible repayment history, starting far below your normal lending size',
    second: 'Diversify across borrowers and terms, and treat any default as data: record it before deciding to add capital',
    risk: 'Uncollateralised means exactly that: recovery depends on reputation and legal recourse, not onchain collateral',
  },
  'Interest Rate Derivatives': {
    core: 'Take a small {name} rates position with {range} expressing a view you can state in one sentence, with a defined exit date',
    second: 'Record entry rate, funding or premium paid, and realised outcome; repeat only while the strategy is net positive after costs',
    risk: 'Rates products hide leverage in duration: small rate moves can mean large mark-to-market swings',
  },
};

const GENERIC_PLAYBOOK = {
  core: 'Use {name} core product with {range} in the way it is designed to be used, starting small and scaling only after a full cycle of normal operation',
  second: 'Repeat usage on a regular cadence over months and keep records of amounts, dates and fees so your history is provable',
  risk: 'Verify contracts, audits, admin keys and withdrawal paths from official channels before committing size to any protocol',
};

function fill(template: string, name: string, range: string): string {
  return template.replaceAll('{name}', name).replaceAll('{range}', range);
}

function farmPlan(
  p: Protocol,
  category: string,
  likelihood: number,
  priority: number,
  age: number | null,
  capital: CapitalPlan,
): string[] {
  const playbook = PLAYBOOKS[category] ?? GENERIC_PLAYBOOK;
  const chainNote =
    p.chains.length > 1
      ? `It records TVL on ${p.chains.length} chains (${p.chains.slice(0, 3).join(', ')}${p.chains.length > 3 ? ', and more' : ''}); start on the chain where you already hold funds to save bridging cost.`
      : `It records TVL on ${p.chains[0] ?? 'one chain'} only, so all activity concentrates there; keep a gas buffer on that chain.`;
  const momentumNote =
    p.change_7d === null
      ? 'The snapshot records no 7-day TVL change, so stage entry in thirds over two weeks rather than committing at once.'
      : p.change_7d <= -10
        ? `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in 7 days: stage entry in thirds, and pause if the fall accelerates, since farming a shrinking protocol dilutes slower but risks more.`
        : p.change_7d >= 10
          ? `TVL rose ${p.change_7d.toFixed(1)}% in 7 days: enter promptly but in two tranches, because fast inflows usually mean crowded positioning and thinner rewards per dollar.`
          : `TVL moved ${p.change_7d.toFixed(1)}% in 7 days, close to flat: a single entry is fine, with a top-up only after a month of clean operation.`;
  const ageNote =
    age === null
      ? 'The snapshot records no listing date, so verify the protocol age, audits and admin-key setup yourself before sizing beyond a test amount.'
      : age < 180
        ? `Tracked for only about ${age} days in the snapshot: keep the first month at test size while you verify contracts, audits and withdrawal paths.`
        : `Tracked for about ${Math.round(age / 30)} months in the snapshot without recording a token: durability is proven, but so is patience, so farm for usage quality rather than speed.`;
  const paceNote =
    likelihood >= 60
      ? `Launch likelihood scores ${likelihood}/100, among the stronger signals on the board: front-load setup this week and keep the position continuously active.`
      : likelihood >= 35
        ? `Launch likelihood scores ${likelihood}/100, a middling signal: set up properly once, then maintain on schedule instead of chasing every campaign.`
        : `Launch likelihood scores ${likelihood}/100, a weak signal: keep this to a maintenance position you would hold anyway, and revisit only if the category starts launching tokens.`;
  const sizeNote =
    p.tvl_usd >= 500000000
      ? 'At this TVL you are a small fish: consistency and duration differentiate you, not size, so do not overcommit to compete with whales.'
      : p.tvl_usd < 25000000
        ? 'At this TVL a modest position is genuinely visible: that cuts both ways, so favour duration and clean, non-sybil activity from one wallet.'
        : 'At this TVL a standard position registers without dominating: one wallet, consistent activity, no sybil splitting.';

  return [
    `Verify first (30-45 min, no capital): confirm ${p.name} official site and contracts from its own channels, check whether any points, quest or incentive programme is actually live, and note that the snapshot records no token, which is not proof none exists. ${chainNote}`,
    `${fill(playbook.core, p.name, capital.range)} (about 1 hour setup; budget ${capital.gasBudget} for gas and fees across setup and the first month). ${sizeNote}`,
    `${fill(playbook.second, p.name, capital.range)} (30 min per session). ${momentumNote}`,
    `Maintain on schedule (${capital.effort.toLowerCase()}): keep the position active continuously, log every deposit, withdrawal and fee, and use one consistent wallet so any future snapshot sees a clean history. ${paceNote}`,
    `Manage the exit before you need it (15 min monthly): ${playbook.risk}. ${ageNote}`,
    `Review quarterly (30 min): compare net yield and activity against simply holding the assets; if the protocol records a token, check claim eligibility from official channels only, and never sign a claim transaction from a link sent to you.`,
  ];
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const stats = peerStats(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = snapshot.watchlist
    .map((slug) => bySlug.get(slug))
    .filter((p): p is Protocol => p !== undefined);
  const watchlistSlugs = new Set(snapshot.watchlist);
  const early = snapshot.protocols.filter((p) => !watchlistSlugs.has(p.slug) && isCleanEarly(p, snapshot.floor_usd));
  const candidates = [...watchlist, ...early];

  const scored = candidates.map((p) => {
    const category = p.category ?? 'Uncategorised';
    const peers = stats.byCategory.get(category);
    const age = ageDays(snapshot.as_of, p.listed_at);
    const momentum = momentumFactor(p.change_7d);
    const ageF = ageFactor(age);
    const breadth = breadthFactor(p.chains.length);
    const haircut = CAPTURE_HAIRCUTS[category] ?? 1;
    const adjustment = momentum * ageF * breadth * haircut;
    const medianLog = peers?.medianLog ?? stats.globalMedianLog;
    const q1Log = peers?.q1Log ?? stats.globalQ1Log;
    const q3Log = peers?.q3Log ?? stats.globalQ3Log;
    const base = p.tvl_usd * Math.exp(medianLog) * adjustment;
    const conservative = Math.min(base, p.tvl_usd * Math.exp(q1Log) * adjustment);
    const stretch = Math.max(base, p.tvl_usd * Math.exp(q3Log) * adjustment);
    const likelihood = launchLikelihood(p, stats, age, snapshot.floor_usd);
    const effectiveMultiple = base / p.tvl_usd;
    const priority = farmPriority(likelihood, effectiveMultiple, p.tvl_usd);
    const capital = capitalPlan(p, likelihood, priority);
    const row: BoardRow = {
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: Math.max(1, Math.round(base)),
      conservative_value_usd: Math.max(1, Math.round(conservative)),
      stretch_value_usd: Math.max(1, Math.round(stretch)),
      farm_steps: farmPlan(p, category, likelihood, priority, age, capital),
      category,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: age,
      chains: p.chains,
      chain_count: p.chains.length,
      watchlist: watchlistSlugs.has(p.slug),
      peer_count: peers?.peer_count ?? 0,
      peer_median_multiple: round4(Math.exp(medianLog)),
      raw_category_median_multiple: peers?.raw_median_multiple ?? null,
      momentum_factor: round4(momentum),
      age_factor: round4(ageF),
      breadth_factor: round4(breadth),
      capture_haircut: haircut,
      effective_multiple: round4(effectiveMultiple),
      launch_likelihood: likelihood,
      farm_priority: priority,
      capital_tier: `${capital.tier}: ${capital.range}`,
      effort_tier: capital.effort,
    };
    return row;
  });

  // Rank by base implied value; slug breaks ties so two runs are identical.
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  scored.forEach((row, index) => {
    row.rank = index + 1;
  });

  const liveAll = snapshot.protocols.filter((p) => !recordsNoToken(p));
  const live: LiveRow[] = [...liveAll]
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || a.slug.localeCompare(b.slug))
    .slice(0, 80)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category ?? 'Uncategorised',
      symbol: p.symbol,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      multiple: p.mcap_usd !== null && p.mcap_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
      chain_count: p.chains.length,
    }));

  const categories = [...stats.byCategory.values()]
    .map(({ q1Log: _q1, medianLog: _m, q3Log: _q3, ...rest }) => rest)
    .sort((a, b) => b.peer_count - a.peer_count || a.category.localeCompare(b.category));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    protocol_count: snapshot.protocols.length,
    watchlist_count: watchlist.length,
    board_count: scored.length,
    early_count: early.length,
    live_count: liveAll.length,
    live_with_mcap: liveAll.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0).length,
    peer_count: stats.peerCount,
    global_median_multiple: round4(Math.exp(stats.globalMedianLog)),
    global_q1_multiple: round4(Math.exp(stats.globalQ1Log)),
    global_q3_multiple: round4(Math.exp(stats.globalQ3Log)),
    rows: scored,
    live,
    categories,
    assumptions: ASSUMPTIONS,
  };
  return { board: scored, radar };
}

/** The dashboard data file: one global, no network, deterministic bytes. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar).replaceAll('</', '<\\/')};\n`;
}

/**
 * Self-check against the board gate rules. Returns the first problem found,
 * or null when the board is valid. main.ts refuses to write an invalid board.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, outside 100-4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  for (const row of board) {
    if (!known.has(row.slug)) return `slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.name.trim() === '') return `row ${row.slug} has an empty name`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `row ${row.slug} has a bad rank`;
    if (ranks.has(row.rank)) return `rank ${row.rank} appears twice`;
    ranks.add(row.rank);
    if (
      !Number.isInteger(row.implied_value_usd) ||
      row.implied_value_usd < 1 ||
      row.implied_value_usd > 100000000000000
    ) {
      return `row ${row.slug} has a bad implied value`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps, outside 3-12`;
    }
    for (const step of row.farm_steps) {
      const length = step.trim().length;
      if (length < 20 || length > 600) return `row ${row.slug} has a farm step of ${length} characters, outside 20-600`;
    }
  }
  for (let rank = 1; rank <= board.length; rank += 1) {
    if (!ranks.has(rank)) return `rank ${rank} is missing`;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i += 1) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) {
      return `implied value rises between rank ${i} and rank ${i + 1}`;
    }
  }
  if (new Set(board.map((row) => row.implied_value_usd)).size < 2) return 'all implied values are the same';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is not covered`;
  }
  return null;
}
