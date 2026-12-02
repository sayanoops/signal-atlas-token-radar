import type { Protocol } from './model.ts';

type Feature = 'size' | 'growth' | 'age' | 'breadth' | 'category';
type Peer = Protocol & { age: number | null; cap: number; key: string };
type Metrics = { count: number; median: number; tail: number; within2: number };
type Features = { tvl_usd: number; change_7d: number | null; age: number | null; chains: string[]; category: string | null };

const candidates: Feature[] = ['size', 'category', 'growth', 'age', 'breadth'];
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);

export function quantile(values: number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * fraction;
  const lower = sorted[Math.floor(at)] ?? 0;
  return lower + ((sorted[Math.ceil(at)] ?? lower) - lower) * (at % 1);
}

function featureValue(row: Features, feature: Feature): number {
  switch (feature) {
    case 'size': return Math.log(row.tvl_usd / 100_000_000);
    case 'growth': return clamp(row.change_7d ?? 0, -30, 40) / 20;
    case 'age': return Math.log1p(Math.min(row.age ?? 365, 3650) / 365);
    case 'breadth': return Math.log(Math.max(1, row.chains.length));
    default: return 0;
  }
}

// Fit log market cap / TVL. Ridge shrinkage limits sparse category leverage.
// Reweight the biggest residuals so one unusual token cannot dominate.
function fit(peers: Peer[], features: Feature[]) {
  const numeric = features.filter(feature => feature !== 'category');
  const categories = features.includes('category') ? [...new Set(peers.map(row => row.category))].sort() : [];
  const vector = (row: Features) => [1, ...numeric.map(feature => featureValue(row, feature)),
    ...categories.map(category => Number(row.category === category))];
  const x = peers.map(vector);
  const y = peers.map(row => Math.log(row.cap / row.tvl_usd));
  const coefficients = [quantile(y, 0.5), ...new Array(numeric.length + categories.length).fill(0)];
  const dot = (a: number[]) => a.reduce((sum, value, i) => sum + value * coefficients[i]!, 0);
  if (features.length) for (let pass = 0; pass < 6; pass++) {
    const weights = x.map((row, i) => Math.min(1, 1.4 / Math.max(1e-9, Math.abs(y[i]! - dot(row)))));
    for (let sweep = 0; sweep < 24; sweep++) {
      for (let j = 0; j < coefficients.length; j++) {
        const penalty = j === 0 ? 0 : j <= numeric.length ? 3 : 9;
        let numerator = 0;
        let denominator = penalty;
        for (let i = 0; i < x.length; i++) {
          const row = x[i]!;
          const value = row[j]!;
          numerator += weights[i]! * value * (y[i]! - dot(row) + value * coefficients[j]!);
          denominator += weights[i]! * value * value;
        }
        if (denominator) coefficients[j] = numerator / denominator;
      }
    }
  }

  return {
    predict(row: Features): number {
      return row.tvl_usd * Math.exp(clamp(dot(vector(row)), -11, 6));
    },
    explain(row: Features) {
      const values = vector(row);
      const categoryEffect = values.slice(numeric.length + 1)
        .reduce((sum, value, i) => sum + value * coefficients[numeric.length + 1 + i]!, 0);
      return {
        anchor: 100_000_000 * Math.exp(coefficients[0]!),
        factors: [
          { label: 'TVL relative to $100M', factor: row.tvl_usd / 100_000_000 },
          ...numeric.map((feature, i) => ({
            label: { size: 'Size curve adjustment', growth: '7-day TVL change', age: 'Time since listing', breadth: 'Chain breadth', category: 'Category' }[feature],
            factor: Math.exp(values[i + 1]! * coefficients[i + 1]!),
          })),
          ...(features.includes('category') ? [{ label: 'Category adjustment', factor: Math.exp(categoryEffect) }] : []),
        ],
      };
    },
  };
}

function legacy(peers: Peer[]) {
  const trimmed = peers.filter(p => p.cap / p.tvl_usd >= 0.04 && p.cap / p.tvl_usd <= 8);
  const global = quantile(trimmed.map(p => p.cap / p.tvl_usd), 0.5);
  return (row: Features) => {
    const cohort = trimmed.filter(p => p.category === row.category);
    const weight = cohort.length / (cohort.length + 8);
    const multiple = clamp(weight * quantile(cohort.map(p => p.cap / p.tvl_usd), 0.5) + (1 - weight) * global, 0.08, 1.8);
    const growth = 1 + clamp(row.change_7d ?? 0, -30, 40) * 0.006;
    const age = 0.72 + 0.28 * clamp((row.age ?? 365) / 730, 0, 1);
    return row.tvl_usd * multiple * growth * age;
  };
}

const logError = (actual: number, predicted: number) => Math.log(actual / predicted);
const metrics = (errors: number[]): Metrics => ({
  count: errors.length,
  median: Math.exp(quantile(errors.map(Math.abs), 0.5)),
  tail: Math.exp(quantile(errors.map(Math.abs), 0.9)),
  within2: mean(errors.map(error => Number(Math.abs(error) <= Math.log(2)))),
});

function grouped(peers: Peer[], predictor: (train: Peer[]) => (row: Peer) => number) {
  return [0, 1, 2, 3, 4].flatMap(fold => {
    const bucket = (key: string) => [...key].reduce((n, char) => (n * 31 + char.charCodeAt(0)) >>> 0, 0) % 5;
    const predict = predictor(peers.filter(row => bucket(row.key) !== fold));
    return peers.filter(row => bucket(row.key) === fold).map(row => logError(row.cap, predict(row)));
  });
}

export function valueModel(protocols: Protocol[], ageFor: (p: Protocol) => number | null) {
  const deduplicated = new Map<string, Peer>();
  for (const p of protocols) {
    if (!p.mcap_usd || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = (p.gecko_id || p.symbol || p.slug).toLowerCase();
    const peer = { ...p, age: ageFor(p), cap: p.mcap_usd, key };
    if (peer.tvl_usd > (deduplicated.get(key)?.tvl_usd ?? 0)) deduplicated.set(key, peer);
  }
  const peers = [...deduplicated.values()];
  const dated = peers.filter(p => p.listed_at && Number.isFinite(Date.parse(p.listed_at)))
    .sort((a, b) => a.listed_at!.localeCompare(b.listed_at!) || a.slug.localeCompare(b.slug));
  const initialCutoff = dated[Math.floor(dated.length * 0.7)]?.listed_at;
  const older = dated.filter(p => initialCutoff && p.listed_at! < initialCutoff);
  const newer = dated.filter(p => initialCutoff && p.listed_at! >= initialCutoff);
  const featureTrain = older.length >= 25 && newer.length >= 10 ? older : peers;
  const make = (features: Feature[]) => (train: Peer[]) => fit(train, features).predict;
  let selected: Feature[] = [];
  let best = grouped(featureTrain, make(selected));
  const experiments = candidates.map(feature => {
    const errors = grouped(featureTrain, make([...selected, feature]));
    const before = metrics(best);
    const after = metrics(errors);
    const kept = after.median < before.median * 0.99 && after.tail <= before.tail * 1.08;
    if (kept) {
      selected = [...selected, feature];
      best = errors;
    }
    return { feature, kept, before: before.median, after: after.median, tail: after.tail };
  });
  const evaluators = [
    { label: 'Flat TVL multiple', train: make([]) },
    { label: 'Previous Signal Atlas', train: legacy },
    { label: 'Selected curve', train: make(selected) },
  ];
  const compare = evaluators.map(({ label, train }) => {
    const predict = train(featureTrain);
    return {
      label,
      grouped: metrics(grouped(featureTrain, train)),
      newer: featureTrain === older ? metrics(newer.map(p => logError(p.cap, predict(p)))) : null,
    };
  });
  const previousBand = [quantile(best, 0.1), quantile(best, 0.9)] as const;
  // Use a finite-sample-adjusted order statistic of older out-of-fold errors.
  // This is a residual band because the folds do not give an independent calibration set.
  const absoluteErrors = best.map(Math.abs).sort((a, b) => a - b);
  const residualRank = Math.ceil((absoluteErrors.length + 1) * 0.9);
  const radius = absoluteErrors[Math.min(absoluteErrors.length, residualRank) - 1] ?? 0;
  const band = [-radius, radius] as const;
  const labels: Record<Feature, string> = {
    size: 'size curve', category: 'category adjustment', growth: 'growth', age: 'listing age', breadth: 'chain breadth',
  };
  // Compare the same folds for each ablation and retain only variants that beat
  // the flat baseline on both median-error checks. These are stress tests for rank.
  const alternatives = selected.flatMap(feature => {
    if (feature === 'size' || featureTrain !== older) return [];
    const features = selected.filter(item => item !== feature);
    const olderMedian = metrics(grouped(featureTrain, make(features))).median;
    const predictOlder = make(features)(featureTrain);
    const newerMedian = metrics(newer.map(p => logError(p.cap, predictOlder(p)))).median;
    if (olderMedian >= compare[0]!.grouped.median || newerMedian >= compare[0]!.newer!.median) return [];
    return [{ label: 'Without ' + labels[feature], olderMedian, newerMedian, predict: make(features)(peers) }];
  });
  const olderFit = fit(featureTrain, selected);
  const holdout = featureTrain === older ? newer.map(p => {
    const fitted = olderFit.predict(p);
    return { name: p.name, slug: p.slug, tvl: p.tvl_usd, actual: p.cap, fitted, miss: Math.exp(Math.abs(logError(p.cap, fitted))) };
  }) : [];
  const checkBand = ([low, high]: readonly [number, number]) => ({
    hits: holdout.filter(p => {
      const error = logError(p.actual, p.fitted);
      return error >= low && error <= high;
    }).length,
    lowFactor: Math.exp(low),
    highFactor: Math.exp(high),
  });
  const bandTests = [
    { label: 'Previous central 80%', ...checkBand(previousBand) },
    { label: 'Conservative 90% target', ...checkBand(band) },
  ];
  const coverage = holdout.length ? bandTests[1]!.hits / holdout.length : null;
  const fitted = fit(peers, selected);
  const baseline = fit(peers, []);
  const value = (n: number) => Math.round(clamp(n, 1, 100_000_000_000_000));
  const price = (p: Protocol, age: number | null) => {
    const point = { ...p, age };
    const mid = fitted.predict(point);
    const namedPeers = peers.map(peer => ({
      peer,
      distance: Math.abs(Math.log(peer.tvl_usd / p.tvl_usd)) + (peer.category === p.category ? 0 : 1.5),
    })).sort((a, b) => a.distance - b.distance || a.peer.slug.localeCompare(b.peer.slug)).slice(0, 4);
    const comps = namedPeers.map(({ peer }) => ({
      name: peer.name, symbol: peer.symbol, category: peer.category, tvl: peer.tvl_usd, cap: peer.cap,
      ratio: peer.cap / peer.tvl_usd, sameCategory: peer.category === p.category,
      indication: value(mid * peer.cap / fitted.predict(peer)),
    }));
    return {
      estimate: value(mid),
      low: value(mid * Math.exp(Math.min(0, band[0]))),
      high: value(mid * Math.exp(Math.max(0, band[1]))),
      flat: value(baseline.predict(point)),
      explanation: fitted.explain(point),
      comps,
      peerMedian: Math.round(quantile(comps.map(peer => peer.indication), 0.5)),
      peerCountNear: comps.filter(peer => peer.indication >= mid / 2 && peer.indication <= mid * 2).length,
      alternatives: alternatives.map(model => ({ label: model.label, estimate: value(model.predict(point)) })),
    };
  };
  return {
    price,
    evidence: {
      peerCount: peers.length, olderCount: featureTrain.length, newerCount: holdout.length,
      cutoff: featureTrain === older ? initialCutoff : null, selected, compare, experiments, coverage, bandTests,
      alternatives: alternatives.map(({ label, olderMedian, newerMedian }) => ({ label, olderMedian, newerMedian })),
      outliers: [...holdout].sort((a, b) => b.miss - a.miss).slice(0, 8),
      chart: peers.map(p => ({ name: p.name, tvl: p.tvl_usd, cap: p.cap, fitted: fitted.predict(p) })),
    },
  };
}

export function statusModel(protocols: Protocol[], ageFor: (p: Protocol) => number | null, recorded: (p: Protocol) => boolean) {
  const cohort = (p: Protocol) => {
    const age = ageFor(p);
    return age === null ? 'Unknown' : age < 365 ? '<1 year' : age < 1095 ? '1–3 years' : '3+ years';
  };
  const estimate = (train: Protocol[]) => {
    const base = mean(train.map(p => Number(recorded(p))));
    return (p: Protocol) => {
      const aged = train.filter(row => cohort(p) === cohort(row));
      const nearby = aged.filter(row => p.category === row.category);
      const prior = (aged.filter(recorded).length + base * 15) / (aged.length + 15);
      return { rate: (nearby.filter(recorded).length + prior * 12) / (nearby.length + 12), sample: nearby.length, cohort: cohort(p) };
    };
  };
  const fold = (p: Protocol) => [...(p.gecko_id || p.symbol || p.slug).toLowerCase()]
    .reduce((n, char) => (n * 33 + char.charCodeAt(0)) >>> 0, 0) % 5;
  const evaluated = [0, 1, 2, 3, 4].flatMap(n => {
    const train = protocols.filter(p => fold(p) !== n);
    const base = mean(train.map(p => Number(recorded(p))));
    const predict = estimate(train);
    return protocols.filter(p => fold(p) === n).map(p => ({ actual: Number(recorded(p)), predicted: predict(p).rate, base }));
  });
  const bands = Array.from({ length: 5 }, (_, i) => {
    const rows = evaluated.filter(r => Math.min(4, Math.floor(r.predicted * 5)) === i);
    return { low: i * 20, high: (i + 1) * 20, count: rows.length,
      predicted: rows.length ? mean(rows.map(r => r.predicted)) : null,
      recorded: rows.length ? mean(rows.map(r => r.actual)) : null };
  });
  return { predict: estimate(protocols), count: protocols.length, bands,
    brier: mean(evaluated.map(r => (r.predicted - r.actual) ** 2)),
    baseline: mean(evaluated.map(r => (r.base - r.actual) ** 2)) };
}
