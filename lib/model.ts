import { createHash } from 'node:crypto';
import { statusModel, valueModel } from './valuation.ts';
import { farmPlan } from './farm.ts';

export type Protocol = {slug:string;name:string;category:string|null;chains:string[];tvl_usd:number;change_7d:number|null;mcap_usd:number|null;listed_at:string|null;gecko_id:string|null;symbol:string|null};
export type Snapshot = {as_of:string;source:string;floor_usd:number;protocols:Protocol[];watchlist:string[]};
const PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Stablecoin Wrapper',
]);
const EXCHANGE = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
const PRODUCT = /\b(wrapped|staked|staking)\b/i;
const VERSION = /\s(v\d+(\.\d+)?|\d+\.\d+)$/i;
const DAY = 86_400_000;

export function parseSnapshot(text: string): Snapshot {
  const data = JSON.parse(text) as Snapshot;
  if (!data || !Array.isArray(data.protocols) || !Array.isArray(data.watchlist) || typeof data.as_of !== 'string') {
    throw new Error('Invalid sealed snapshot');
  }
  if (data.protocols.some(row => !row.slug || !row.name || !Number.isFinite(row.tvl_usd) || row.tvl_usd <= 0 || !Array.isArray(row.chains))) {
    throw new Error('Malformed protocol record');
  }
  return data;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const days = (Date.parse(asOf + 'T00:00:00Z') - Date.parse(listedAt + 'T00:00:00Z')) / DAY;
  return Number.isFinite(days) && days >= 0 ? Math.floor(days) : null;
}

function hasToken(p: Protocol) {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

function exclusion(p: Protocol) {
  if (p.category === 'CEX' || EXCHANGE.test(p.name)) return 'Exchange custody';
  if (PRODUCT_CATEGORIES.has(p.category ?? '')) return 'Bridge, staked or wrapped category';
  if (PRODUCT.test(p.name)) return 'Wrapped or staking name';
  if (VERSION.test(p.name)) return 'Versioned deployment name';
  return null;
}

export function buildRadar(snapshot: Snapshot) {
  const watch = new Set(snapshot.watchlist);
  const age = (p: Protocol) => ageDays(snapshot.as_of, p.listed_at);
  const ledger = snapshot.protocols.map(p => {
    const hasRecordedToken = hasToken(p);
    const excluded = exclusion(p);
    let lane = 'Ranked';
    let reason = p.tvl_usd < snapshot.floor_usd ? 'Below watchlist TVL floor' : 'Above floor, outside house watchlist';
    if (watch.has(p.slug)) reason = 'House watchlist';
    else if (hasRecordedToken) {
      lane = p.mcap_usd && p.mcap_usd > 0 ? 'Token priced' : 'Token recorded';
      reason = lane === 'Token priced' ? 'Market cap in snapshot' : 'Token evidence without usable market cap';
    } else if (excluded) {
      lane = 'Set aside';
      reason = excluded;
    }
    return { ...p, lane, reason, age_days: age(p) };
  });
  const eligiblePeers = ledger.filter(p => p.lane === 'Token priced' && !exclusion(p));
  const valuation = valueModel(eligiblePeers, age);
  const status = statusModel(ledger.filter(p => !exclusion(p)), age, hasToken);
  const computed = ledger.filter(p => p.lane === 'Ranked').map(p => {
    const price = valuation.price(p, p.age_days);
    const plan = farmPlan(p);
    const propensity = status.predict(p);
    return {
      ...p,
      watchlist: watch.has(p.slug),
      implied_value_usd: price.estimate,
      price,
      propensity,
      plan,
      farm_steps: plan.farmSteps,
    };
  }).sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  const variantRanks = valuation.evidence.alternatives.map((model, index) => {
    const byValue = [...computed].sort((a, b) => b.price.alternatives[index]!.estimate - a.price.alternatives[index]!.estimate
      || a.slug.localeCompare(b.slug));
    return { label: model.label, ranks: new Map(byValue.map((p, i) => [p.slug, i + 1])) };
  });
  const board = computed.map((p, i) => ({
    ...p,
    rank: i + 1,
    ranksByModel: variantRanks.map(({ label, ranks }, index) => ({
      label, rank: ranks.get(p.slug)!, estimate: p.price.alternatives[index]!.estimate,
    })),
    rank_best: 1 + computed.filter(q => q !== p && q.price.low > p.price.high).length,
    rank_worst: computed.length - computed.filter(q => q !== p && q.price.high < p.price.low).length,
  }));
  const counts = Object.fromEntries(['Ranked', 'Token priced', 'Token recorded', 'Set aside'].map(lane => [
    lane, ledger.filter(p => p.lane === lane).length,
  ]));
  return {
    board,
    radar: {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, watchlist_size: watch.size,
      board_size: board.length, early_size: board.filter(p => p.tvl_usd < snapshot.floor_usd && !p.watchlist).length,
      offlist_size: board.filter(p => p.tvl_usd >= snapshot.floor_usd && !p.watchlist).length,
      live_size: counts['Token priced']!, counts, ledger, rows: board, model: valuation.evidence,
      status: { count: status.count, bands: status.bands, brier: status.brier, baseline: status.baseline },
      fingerprint: createHash('sha256').update(JSON.stringify(board)).digest('hex'),
    },
  };
}

export type BoardRow = ReturnType<typeof buildRadar>['board'][number];
export type RadarData = ReturnType<typeof buildRadar>['radar'];

export function dataScript(radar: RadarData): string {
  return 'window.RADAR = ' + JSON.stringify(radar) + ';\n';
}
