'use strict';

const data = window.RADAR;
const workspace = document.querySelector('#workspace');
const dialog = document.querySelector('#protocol');
const params = new URLSearchParams(location.hash.slice(1));
const defaults = { capital: 1000, weeks: 8, pool: 5, share: 0.002, wage: 20, carry: 4, gas: 1 };
const scenario = { ...defaults };
const ranked = new Map(data.rows.map(row => [row.slug, row]));
const pages = { radar: 'Ranked radar', map: 'Market map', universe: 'Universe', methodology: 'Model evidence', compare: 'Compare' };
const fieldNames = { size: 'TVL size curve', category: 'Category residual', growth: '7-day TVL change', age: 'Time since listing', breadth: 'Chain breadth' };
const pins = new Set();
const state = {
  page: pages[params.get('view')] ? params.get('view') : 'radar',
  query: '', category: '', chain: '', tier: '', verdict: '', minValue: '', lane: '',
  order: params.get('sort') === 'net' ? 'net' : 'rank', descending: params.get('sort') === 'net',
};

function matchingOption(values, candidate) {
  return candidate && values.includes(candidate) ? candidate : '';
}

const categories = [...new Set(data.ledger.map(row => row.category || 'Other'))].sort();
const chains = [...new Set(data.ledger.flatMap(row => row.chains))].sort();
state.category = matchingOption(categories, params.get('category'));
state.chain = matchingOption(chains, params.get('chain'));
state.verdict = matchingOption(['Clears cost', 'Covers cash costs', 'Below cost', 'Verify first'], params.get('verdict'));
state.tier = matchingOption(['Watchlist', 'Above floor', 'Below floor'], params.get('tier'));

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const smallUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 2 });
const compactUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });
const cash = value => Number.isFinite(value) ? usd.format(value) : '—';
const cost = value => Number.isFinite(value) ? smallUsd.format(value) : '—';
const money = value => Number.isFinite(value) ? compactUsd.format(value) : '—';
const percent = value => Number.isFinite(value) ? (value * 100).toFixed(1) + '%' : '—';
const multiple = value => value.toFixed(2) + '×';
const change = value => Number.isFinite(value) ? (value > 0 ? '+' : '') + value.toFixed(1) + '%' : '—';
const age = days => days === null ? 'Unknown' : days >= 365 ? (days / 365.25).toFixed(1) + ' yr' : days + ' d';
const tier = row => row.watchlist ? 'Watchlist' : row.tvl_usd >= data.floor_usd ? 'Above floor' : 'Below floor';
const range = row => money(row.price.low) + ' to ' + money(row.price.high);
const modelRankSpan = row => {
  const ranks = [row.rank, ...row.ranksByModel.map(model => model.rank)];
  const low = Math.min(...ranks), high = Math.max(...ranks);
  return low === high ? '#' + low : '#' + low + '–' + high;
};

function el(tag, options = {}, ...children) {
  const result = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (key === 'class') result.className = value;
    else if (key.startsWith('on')) result.addEventListener(key.slice(2), value);
    else if (value !== false && value !== null && value !== undefined) result.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined) result.append(child);
  }
  return result;
}

const text = (tag, value, cls) => el(tag, { class: cls }, String(value));
const div = (cls, ...children) => el('div', { class: cls }, ...children);
const button = (label, action, cls, attributes = {}) => el('button', { type: 'button', onclick: action, class: cls, ...attributes }, label);
const panel = (...children) => div('panel pad', ...children);
const tone = number => number < 0 ? 'neg' : 'pos';

function metric(label, value, note) {
  return div('measure', text('span', label), text('strong', value), note ? text('small', note) : null);
}

function intro(title, description, eyebrow, action) {
  return div('intro', div('', text('div', eyebrow, 'kicker'), text('h1', title), text('p', description)), action);
}

function table(headers, body, cls = '') {
  const th = headers.map(header => header instanceof HTMLElement ? header : text('th', header));
  const rows = body.map(row => el('tr', {}, row.map(cell => cell instanceof HTMLTableCellElement ? cell : el('td', {}, cell))));
  return div('scroll', el('table', { class: cls }, el('thead', {}, el('tr', {}, th)), el('tbody', {}, rows)));
}

function field(label, control, id) {
  control.id = id;
  return div('field', el('label', { for: id }, label), control);
}

function select(label, id, value, choices, handler, empty = 'All') {
  const options = empty ? [['', empty], ...choices] : choices;
  const node = el('select', { onchange: event => handler(event.target.value) },
    options.map(choice => {
      const [key, display] = Array.isArray(choice) ? choice : [choice, choice];
      return el('option', { value: key }, display);
    }));
  node.value = value;
  return field(label, node, id);
}

function economics(row, input = scenario) {
  const tx = row.plan.steps.reduce((count, step) => count + step.tx * (step.weekly ? input.weeks : 1), 0);
  const minutes = row.plan.steps.reduce((total, step) => total + step.minutes * (step.weekly ? input.weeks : 1), 0);
  const hours = minutes / 60;
  const fees = tx * row.plan.fee * input.gas;
  const route = input.capital * 0.001;
  const carry = input.capital * (input.carry / 100) * input.weeks / 52;
  const time = input.wage * hours;
  const allCost = fees + route + carry + time;
  const fraction = (input.pool / 100) * (input.share / 100);
  const reward = row.implied_value_usd * fraction;
  const net = reward - fees - route - carry;
  const actionable = row.plan.active && input.capital >= row.plan.capital;
  const verdict = !actionable ? 'Verify first'
    : reward >= allCost ? 'Clears cost' : net >= 0 ? 'Covers cash costs' : 'Below cost';
  return {
    tx, hours, fees, route, carry, time, allCost, fraction, reward, net, verdict, actionable,
    hourly: hours ? net / hours : 0, afterTime: reward - allCost,
    breakEvenShare: input.pool > 0 ? allCost / (row.implied_value_usd * input.pool / 100) * 100 : null,
    breakEvenCap: fraction > 0 ? allCost / fraction : null,
  };
}

function badge(label) {
  const colors = { 'Clears cost': 'pass', 'Covers cash costs': 'check', 'Below cost': 'below', 'Verify first': 'check' };
  return text('span', label, 'badge ' + (colors[label] || ''));
}

function timeLabel(step) {
  return step.weekly ? 'Weeks 1–' + scenario.weeks : step.when === 'Exit date' ? 'Week ' + scenario.weeks : step.when;
}

function scenarioControls() {
  const fields = [
    ['Budget ($)', 'capital', 1, 1_000_000, 100],
    ['Weeks', 'weeks', 1, 52, 1],
    ['Reward pool (%)', 'pool', 0, 100, 0.1],
    ['Your pool share (%)', 'share', 0, 100, 0.001],
    ['Time value ($/h)', 'wage', 0, 1000, 1],
    ['Cash hurdle (%/yr)', 'carry', 0, 100, 0.25],
    ['Gas multiplier', 'gas', 0, 100, 0.1],
  ];
  const controls = fields.map(([label, key, min, max, step]) => {
    const id = 'scenario-' + key;
    const input = el('input', { type: 'number', value: scenario[key], min, max, step, oninput: event => {
      const target = event.target;
      if (target.value === '' || !Number.isFinite(target.valueAsNumber)) return;
      scenario[key] = Math.max(min, Math.min(max, target.valueAsNumber));
      if (key === 'weeks') scenario[key] = Math.round(scenario[key]);
      refreshResults();
    }, onblur: event => { event.target.value = scenario[key]; } });
    return field(label, input, id);
  });
  return el('details', { class: 'scenario', open: params.get('assumptions') === 'open' }, el('summary', {}, 'Farm assumptions'),
    div('scenario-form', controls),
    text('p', 'Conditional on a launch and an eligible reward. Pool and wallet shares are independent user inputs. Gas and route costs are planning assumptions.', 'scenario-note'));
}

function filters(universe = false) {
  function set(key, value) {
    state[key] = value;
    refreshResults();
  }
  return div('controls',
    field('Search protocols', el('input', { type: 'search', value: state.query, placeholder: 'Name, ticker or chain', oninput: event => set('query', event.target.value) }), 'search'),
    select('Category', 'category', state.category, categories, value => set('category', value)),
    select('Chain', 'chain', state.chain, chains, value => set('chain', value)),
    universe
      ? select('Status', 'lane', state.lane, Object.keys(data.counts), value => set('lane', value))
      : select('Coverage', 'tier', state.tier, ['Watchlist', 'Above floor', 'Below floor'], value => set('tier', value)),
    universe ? null : select('Minimum value', 'min-value', state.minValue, [['1000000', '$1M'], ['10000000', '$10M'], ['50000000', '$50M']], value => set('minValue', value)),
    universe ? null : select('Farm verdict', 'verdict', state.verdict, ['Clears cost', 'Covers cash costs', 'Below cost', 'Verify first'], value => set('verdict', value)));
}

function matches(row) {
  const source = [row.name, row.slug, row.symbol, row.category, ...row.chains].filter(Boolean).join(' ').toLowerCase();
  return source.includes(state.query.trim().toLowerCase()) &&
    (!state.category || (row.category || 'Other') === state.category) &&
    (!state.chain || row.chains.includes(state.chain));
}

function visibleRows() {
  const rows = data.rows.filter(row => {
    return matches(row) && (!state.tier || tier(row) === state.tier) &&
      (!state.minValue || row.implied_value_usd >= Number(state.minValue)) &&
      (!state.verdict || economics(row).verdict === state.verdict);
  });
  const keys = {
    rank: row => row.rank, name: row => row.name, tvl: row => row.tvl_usd,
    growth: row => row.change_7d ?? -Infinity, age: row => row.age_days ?? -1,
    value: row => row.implied_value_usd, net: row => economics(row).hourly,
    gap: row => {
      const outcome = economics(row);
      return outcome.actionable ? -outcome.afterTime : Infinity;
    },
  };
  const key = keys[state.order];
  return rows.sort((a, b) => {
    const first = key(a);
    const second = key(b);
    const direction = state.descending ? -1 : 1;
    if (first === second) return a.rank - b.rank;
    return first > second ? direction : -direction;
  });
}

function exportCsv(rows) {
  const fields = row => {
    const econ = economics(row);
    return [row.rank, row.slug, row.name, row.category, row.chains.join('; '), row.reason, row.tvl_usd, row.change_7d,
      row.age_days, row.implied_value_usd, row.price.low, row.price.high, modelRankSpan(row),
      econ.verdict, econ.net.toFixed(2), econ.hourly.toFixed(2), econ.afterTime.toFixed(2), econ.breakEvenShare, row.farm_steps.join(' | ')];
  };
  const stringify = row => row.map(value => {
    let cell = String(value ?? '');
    if (typeof value === 'string' && /^[=+@\-\t\r]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',');
  const headings = ['Rank', 'Slug', 'Protocol', 'Category', 'Chains', 'Coverage', 'TVL USD', '7d TVL percent', 'Listing age days',
    'Conditional value USD', 'Range low USD', 'Range high USD', 'Rank span across fits', 'Farm verdict',
    'Scenario net USD', 'Scenario net USD per hour', 'Scenario net after time USD', 'Break-even wallet percent of pool', 'Plan'];
  const url = URL.createObjectURL(new Blob([[stringify(headings), ...rows.map(row => stringify(fields(row)))].join('\r\n')], { type: 'text/csv' }));
  const link = el('a', { href: url, download: 'signal-atlas-filtered.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function sortHeading(label, key) {
  const active = state.order === key;
  return el('th', { scope: 'col', 'aria-sort': active ? (state.descending ? 'descending' : 'ascending') : null },
    button(label + (active ? (state.descending ? ' ↓' : ' ↑') : ''), () => {
      state.descending = active ? !state.descending : !['rank', 'name', 'gap'].includes(key);
      state.order = key;
      refreshResults();
      document.querySelector('[data-sort="' + key + '"]')?.focus();
    }, '', { 'data-sort': key }));
}

function protocolButton(row) {
  return button(row.name, event => openProtocol(row.slug, event.currentTarget), 'text-button protocol-link');
}

function pin(row, checked) {
  if (checked && pins.size < 3) pins.add(row.slug);
  else if (!checked) pins.delete(row.slug);
  refreshResults();
  if (dialog.open) {
    const now = dialog.querySelector('#detail-pin');
    if (now) now.textContent = pins.has(row.slug) ? 'Unpin' : 'Pin';
  }
}

function boardTable(rows) {
  if (!rows.length) return div('empty', 'No protocols match these filters.');
  return table([
    el('th', { scope: 'col', title: 'Pin a protocol to compare' }, 'Pin'), sortHeading('Rank', 'rank'),
    sortHeading('Protocol', 'name'), sortHeading('TVL', 'tvl'), sortHeading('7d TVL', 'growth'), sortHeading('Age', 'age'),
    sortHeading('Conditional value', 'value'), text('th', 'Farm scenario'), sortHeading('Break-even gap', 'gap'), sortHeading('Net / hour', 'net'),
  ], rows.map(row => {
    const econ = economics(row);
    const checked = pins.has(row.slug);
    const check = el('input', { type: 'checkbox', checked, disabled: pins.size >= 3 && !checked, 'aria-label': 'Pin ' + row.name,
      onchange: event => pin(row, event.target.checked) });
    return [
      el('td', { class: 'pin' }, check), div('compact', text('strong', row.rank), text('span', modelRankSpan(row), 'subline model-span')),
      div('', protocolButton(row), text('span', (row.category || 'Other') + ' · ' + (row.chains[0] || 'Chain unavailable') + ' · ' + tier(row), 'subline')),
      text('td', money(row.tvl_usd), 'compact'), text('td', change(row.change_7d), 'compact ' + tone(row.change_7d)),
      text('td', age(row.age_days), 'compact'),
      div('compact', text('strong', money(row.implied_value_usd)), text('span', range(row), 'subline')),
      div('', badge(econ.verdict), text('span', row.plan.action, 'subline')),
      div('compact', text('span', econ.actionable ? cost(Math.abs(econ.afterTime)) : '—', tone(econ.afterTime)),
        econ.actionable ? text('small', econ.afterTime < 0 ? 'short' : 'above cost', 'subline') : null),
      text('td', cost(econ.hourly), 'compact ' + tone(econ.hourly)),
    ];
  }), 'board');
}

function currentAudit() {
  const unique = new Set(data.ledger.map(row => row.slug));
  const check = data.rows.every((row, i) => row.rank === i + 1 && (i === 0 || data.rows[i - 1].implied_value_usd >= row.implied_value_usd));
  const allCounted = unique.size === data.ledger.length && Object.values(data.counts).reduce((sum, n) => sum + n, 0) === unique.size;
  return div('audit-line', text('b', (check ? '✓' : '✗') + ' Rank and value order'),
    text('b', (allCounted ? '✓' : '✗') + ' Universe reconciles'),
    text('b', (data.rows.filter(row => row.watchlist).length === data.watchlist_size ? '✓ ' : '✗ ') +
      data.rows.filter(row => row.watchlist).length + '/' + data.watchlist_size + ' watchlist rows'),
    text('span', 'Board SHA-256 ' + data.fingerprint.slice(0, 12)));
}

function radarPage() {
  const best = data.model.compare.at(-1).newer;
  const prior = data.model.compare[1].newer;
  const example = data.rows[0];
  return [
    intro('Token launch radar', 'Rank protocols with no token recorded, inspect the valuation evidence, and estimate the cost of a farm before funding it.', 'DefiLlama snapshot research'),
    div('metrics',
      metric('Universe accounted for', data.ledger.length, data.board_size + ' ranked · ' + data.counts['Set aside'] + ' set aside'),
      metric('House watchlist', data.watchlist_size + '/' + data.watchlist_size, data.offlist_size + ' added above floor · ' + data.early_size + ' below'),
      metric('Newer-listing median miss', best ? multiple(best.median) : '—', prior ? 'Previous model ' + multiple(prior.median) + ' · n=' + best.count : ''),
      metric('Range held on newer peers', percent(data.model.coverage), data.model.bandTests.at(-1).hits + ' of ' + data.model.newerCount + ' · conservative band')),
    currentAudit(),
    div('worked-example', text('span', 'Worked example', 'kicker'), protocolButton(example),
      el('span', { id: 'worked-example-metrics', class: 'muted' })),
    div('panel', filters(), scenarioControls(), div('', el('div', { id: 'results', 'aria-live': 'polite' }))),
    text('footer', 'Rank sublabels show the span across tested models. Break-even gap includes time. Net per hour deducts modeled cash costs before charging for time.'),
  ];
}

function universePage() {
  return [
    intro('Protocol universe', 'Every snapshot record appears once, with its status and classification reason. The house watchlist is ranked in full.', 'Coverage and exclusions'),
    div('metrics', Object.entries(data.counts).map(([label, value]) => metric(label, value))),
    currentAudit(),
    div('panel', filters(true), el('div', { id: 'results', 'aria-live': 'polite' })),
    text('footer', 'Classification uses only fields in the sealed snapshot. Parent relationships are absent from its row schema. Outside the house watchlist, product and version rules are conservative screening heuristics.'),
  ];
}

function refreshResults(animate = false) {
  const host = document.querySelector('#results');
  if (!host) return;
  if (state.page === 'universe') {
    const rows = data.ledger.filter(row => matches(row) && (!state.lane || row.lane === state.lane));
    host.replaceChildren(div('table-meta', text('strong', rows.length + ' of ' + data.ledger.length + ' records')),
      rows.length ? table(['Protocol', 'Status', 'Reason', 'TVL', '7d TVL', 'Token', 'Market cap'],
        rows.map(row => [
          div('', ranked.has(row.slug) ? protocolButton(row) : text('strong', row.name), text('span', (row.category || 'Other') + ' · ' + row.chains.join(', '), 'subline')),
          badge(row.lane), row.reason, money(row.tvl_usd), change(row.change_7d), row.symbol || row.gecko_id || '—', money(row.mcap_usd),
        ]), 'ledger') : div('empty', 'No protocols match these filters.'));
    return;
  }
  const rows = visibleRows();
  if (state.page === 'map') {
    host.replaceChildren(marketMap(rows, animate));
    return;
  }
  const exampleMetrics = document.querySelector('#worked-example-metrics');
  if (exampleMetrics) {
    const example = data.rows[0];
    exampleMetrics.textContent = money(example.implied_value_usd) + ' conditional · rank ' + modelRankSpan(example) +
      ' across fits · ' + cost(economics(example).allCost) + ' reward to break even';
  }
  const clearCount = rows.filter(row => economics(row).verdict === 'Clears cost').length;
  host.replaceChildren(div('table-meta', div('', text('strong', rows.length + ' of ' + data.rows.length + ' ranked'),
    text('span', ' · ' + clearCount + ' clear modeled costs · ' + cash(scenario.capital) + ' · ' + scenario.weeks + ' weeks', 'muted')),
  div('actions', button('Compare ' + pins.size + '/3', () => navigate('compare'), '', { disabled: pins.size < 2 }),
    button('Download CSV', () => exportCsv(rows), '', { disabled: !rows.length }))),
  boardTable(rows));
}

function comparableTable(row) {
  return table(['Comparable', 'TVL', 'Market cap', 'Adjusted indication'], row.price.comps.map(peer => [
    div('', text('strong', peer.name), text('span', (peer.category || 'Other') + (peer.sameCategory ? ' · same category' : ''), 'subline')),
    money(peer.tvl), money(peer.cap), money(peer.indication),
  ]), 'calibration');
}

function costBreakdown(econ) {
  return table(['Scenario item', 'USD'], [
    ['Conditional wallet reward', cost(econ.reward)],
    ['Gas · ' + econ.tx + ' modeled transactions', '− ' + cost(econ.fees)],
    ['Funding and exit route · 0.10% of budget', '− ' + cost(econ.route)],
    ['Cash hurdle over ' + scenario.weeks + ' weeks', '− ' + cost(econ.carry)],
    ['Time · ' + econ.hours.toFixed(1) + ' h at ' + cash(scenario.wage) + '/h', '− ' + cost(econ.time)],
    [text('strong', 'Net after all modeled costs'), text('strong', cost(econ.afterTime), tone(econ.afterTime))],
  ], 'factors');
}

function scenarioMatrix(row) {
  const scenarios = [
    ['Conservative', row.price.low, 0.5, 1.5],
    ['Base', row.implied_value_usd, 1, 1],
    ['Upside', row.price.high, 1.5, 1],
  ];
  const values = scenarios.map(([label, value, rewardMultiplier, feeMultiplier]) => {
    const assumptions = { ...scenario, gas: scenario.gas * feeMultiplier, share: Math.min(100, scenario.share * rewardMultiplier) };
    const test = economics({ ...row, implied_value_usd: value }, assumptions);
    return [label, money(value), cost(test.reward), text('strong', cost(test.afterTime), tone(test.afterTime))];
  });
  return table(['Case', 'Value', 'Reward', 'Net after time'], values, 'calibration');
}

let previousFocus = null;

function openProtocol(slug, trigger) {
  const row = ranked.get(slug);
  if (!row) return;
  previousFocus = trigger ?? null;
  const econ = economics(row);
  const header = div('detail-head',
    div('', text('div', 'Rank ' + row.rank + ' of ' + data.board_size + ' · ' + tier(row), 'kicker'),
      el('h2', { id: 'protocol-title' }, row.name),
      text('p', (row.category || 'Other') + ' · ' + (row.chains.join(', ') || 'Chain unavailable'), 'muted')),
    div('actions',
      button(pins.has(slug) ? 'Unpin' : 'Pin', () => pin(row, !pins.has(slug)), '', { id: 'detail-pin', disabled: pins.size >= 3 && !pins.has(slug) }),
      button('Close', () => dialog.close())));
  const metrics = div('metrics detail-metrics',
    metric('Conditional market cap', money(row.implied_value_usd), range(row) + ' estimated range'),
    metric('Snapshot TVL', money(row.tvl_usd), change(row.change_7d) + ' over 7 days · ' + age(row.age_days) + ' tracked'),
    metric('Net after time', cost(econ.afterTime), cost(econ.hourly) + '/h before charging for time'),
    metric('Break-even wallet share', econ.breakEvenShare === null ? '—' : econ.breakEvenShare.toFixed(4) + '%', 'Of the assumed reward pool'));
  const trace = div('value-trace',
    text('strong', 'Valuation'),
    text('span', money(row.price.explanation.anchor) + ' anchor × ' +
      row.price.explanation.factors.map(factor => multiple(factor.factor) + ' ' + factor.label.toLowerCase()).join(' × ')),
    text('span', 'Rank across fits ' + modelRankSpan(row)));
  const breakdown = panel(text('h3', 'How the valuation was fitted'),
    table(['Factor', 'Value'], [['Anchor at $100M TVL', money(row.price.explanation.anchor)],
      ...row.price.explanation.factors.map(factor => [factor.label, multiple(factor.factor)]),
      ['Flat TVL baseline', money(row.price.flat)], ['Rank sensitivity', row.rank_best + ' to ' + row.rank_worst]], 'factors'),
    text('p', 'Rank bounds show the possible ordering if rows move independently within their ranges.', 'scenario-note'));
  const moved = [...row.ranksByModel].sort((a, b) => Math.abs(b.rank - row.rank) - Math.abs(a.rank - row.rank) ||
    Math.abs(b.estimate - row.implied_value_usd) - Math.abs(a.estimate - row.implied_value_usd))[0];
  const modelRanks = panel(text('h3', 'Rank stability across models'),
    table(['Fit', 'Rank', 'Conditional value'], [['Selected curve', '#' + row.rank, money(row.implied_value_usd)],
      ...row.ranksByModel.map(model => [model.label, '#' + model.rank, money(model.estimate)])], 'calibration'),
    moved ? text('p', moved.label + (moved.rank === row.rank ? ' changes the estimated value most. Rank holds at #' + row.rank + '.' :
      ' moves this protocol from #' + row.rank + ' to #' + moved.rank + '.'), 'scenario-note') : null);
  const comps = panel(text('h3', 'Nearest priced comparables'),
    text('p', money(row.price.peerMedian) + ' median indication · ' + row.price.peerCountNear + '/' + row.price.comps.length +
      ' within 2× of this estimate.', 'muted'),
    comparableTable(row), text('p', 'Each indication applies the peer’s observed-to-fitted cap ratio to this protocol’s estimate.', 'scenario-note'));
  const status = panel(text('h3', 'Token record evidence'),
    text('p', 'Snapshot cohort rate ' + percent(row.propensity.rate) + ' · ' + row.propensity.sample + ' matching age/category records before shrinkage.',
      'muted'),
    text('p', 'The cohort rate describes which peers already have token metadata in this snapshot. It does not estimate when or whether this protocol will launch.', 'scenario-note'));
  const decision = panel(div('panel-title', text('h3', row.plan.action + ' · ' + row.plan.chain), badge(econ.verdict)),
    text('p', cash(scenario.capital) + ' budget · ' + scenario.weeks + ' weeks · ' + row.plan.band + ' at ' + cost(row.plan.fee * scenario.gas) + ' per modeled transaction.',
      'muted'),
    costBreakdown(econ),
    text('p', 'Break-even reward ' + cost(econ.allCost) + ' · Break-even conditional market cap ' + money(econ.breakEvenCap) + '.',
      'scenario-note'),
    text('p', 'Confirm the real minimum, route and eligibility. The scenario puts up to ' + cash(scenario.capital) + ' of principal at risk and uses a ' + cash(row.plan.capital) + ' planning minimum. Losses of principal are outside the cost calculation.', 'scenario-note'));
  const stress = panel(text('h3', 'Scenario sensitivity'), scenarioMatrix(row),
    text('p', 'Conservative uses the low value, half the assumed wallet share, and 1.5× gas. Upside uses the high value and 1.5× wallet share. If no reward arrives, the modeled total cost still applies.', 'scenario-note'));
  const plan = panel(text('h3', 'Farm plan'), table(['When', 'Action', 'Gas', 'Time'], row.plan.steps.map(step => {
    const cycles = step.weekly ? scenario.weeks : 1;
    return [
      text('span', timeLabel(step), 'timing'),
      div('', text('strong', step.label, 'step-label'), step.action),
      text('span', cost(step.tx * cycles * row.plan.fee * scenario.gas), 'timing'),
      text('span', step.minutes * cycles + 'm', 'timing'),
    ];
  }), 'step-table'), text('p', row.plan.stop, 'alert'));
  dialog.replaceChildren(header, div('detail-body', metrics, trace,
    div('split', div('stack', decision, panel(shareSensitivity(row)), stress, breakdown), div('stack', plan, modelRanks, comps, status))));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}

dialog.addEventListener('close', () => {
  if (previousFocus?.isConnected) previousFocus.focus();
  previousFocus = null;
});

function peerChart() {
  const canvas = el('canvas', { width: 990, height: 375, role: 'img', 'aria-label':
    'Scatter plot of traded market capitalization against locked value on logarithmic axes. Circles show observed values, diamonds show fitted values.' });
  const chart = data.model.chart;
  queueMicrotask(() => {
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const xs = chart.map(row => Math.log10(row.tvl));
    const ys = chart.flatMap(row => [Math.log10(row.cap), Math.log10(row.fitted)]);
    const lowerX = Math.floor(Math.min(...xs));
    const upperX = Math.ceil(Math.max(...xs));
    const lowerY = Math.floor(Math.min(...ys));
    const upperY = Math.ceil(Math.max(...ys));
    const x = value => 90 + (Math.log10(value) - lowerX) / Math.max(1, upperX - lowerX) * (width - 115);
    const y = value => height - 42 - (Math.log10(value) - lowerY) / Math.max(1, upperY - lowerY) * (height - 64);
    ctx.font = '18px monospace';
    ctx.lineWidth = 1;
    ctx.textAlign = 'left';
    for (let i = lowerY; i <= upperY; i++) {
      const row = y(10 ** i);
      ctx.strokeStyle = '#344348';
      ctx.beginPath();
      ctx.moveTo(90, row);
      ctx.lineTo(width - 25, row);
      ctx.stroke();
      ctx.fillStyle = '#a3b3b3';
      ctx.fillText(money(10 ** i), 6, row + 5);
    }
    ctx.textAlign = 'center';
    for (let i = lowerX; i <= upperX; i++) ctx.fillText(money(10 ** i), x(10 ** i), height - 10);
    for (const row of chart) {
      ctx.fillStyle = '#98e4d1b0';
      ctx.beginPath();
      ctx.arc(x(row.tvl), y(row.cap), 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#edc48c99';
      ctx.fillRect(x(row.tvl) - 2, y(row.fitted) - 2, 4, 4);
    }
  });
  return el('figure', { class: 'figure' }, canvas,
    text('figcaption', 'Market cap (vertical) vs TVL (horizontal), both log-scaled. Teal circles are observed. Gold squares are fitted.'));
}

function methodologyPage() {
  const model = data.model;
  const modelCell = result => result ? div('', text('strong', multiple(result.median)), text('span',
    '90th pct ' + multiple(result.tail) + ' · ' + percent(result.within2) + ' within 2× · n=' + result.count, 'subline')) : '—';
  return [
    intro('Model evidence', 'The same sealed snapshot powers the board and these checks. Each benchmark uses the same peers and folds.', 'Valuation and calibration'),
    div('split',
      div('stack',
        panel(text('h2', 'Held-out pricing error'), table(['Model', 'Grouped older peers', 'Newer-listing holdout'],
          model.compare.map(row => [text('strong', row.label), modelCell(row.grouped), modelCell(row.newer)]), 'calibration'),
        text('p', 'Error is the larger of actual ÷ modeled and modeled ÷ actual. Lower is better. Peers were deduplicated by recorded token identifier where available. The newer-listing test holds out protocols listed from ' + (model.cutoff || 'no available cutoff') + ' onward. Market caps all come from the same snapshot.', 'scenario-note')),
        panel(text('h2', 'Which terms earned a place'), table(['Candidate', 'Before', 'After', 'Tail miss', 'Decision'],
          model.experiments.map(row => [fieldNames[row.feature], multiple(row.before), multiple(row.after), multiple(row.tail), badge(row.kept ? 'Kept' : 'Omitted')]), 'calibration'),
        text('p', 'Terms are selected on grouped older folds, one at a time. To enter, a term must improve median error by more than 1% while raising the 90th-percentile miss by at most 8%. The newer set is reserved for evaluation. After evaluation, the selected structure is refitted on all priced peers.', 'scenario-note')),
        panel(text('h2', 'Largest misses on newer peers'), table(['Protocol', 'Actual cap', 'Modeled cap', 'Miss'],
          model.outliers.map(row => [row.name, money(row.actual), money(row.fitted), multiple(row.miss)]), 'calibration'))),
      div('stack',
        panel(div('panel-title', text('h2', 'Priced peer sample'), badge(model.peerCount + ' unique peers')), peerChart(),
          table(['Residual band', 'Low / high as multiples', 'Newer coverage'],
            model.bandTests.map(band => [band.label, multiple(band.lowFactor) + ' / ' + multiple(band.highFactor),
              band.hits + '/' + model.newerCount]), 'calibration'),
          text('p', 'The 90% target uses older out-of-fold absolute log errors with a finite-sample adjustment. The wider band captures more newer peers and is a sensitivity range.', 'scenario-note')),
        panel(text('h2', 'Rank stress tests'),
          table(['Alternative fit', 'Older median miss', 'Newer median miss'],
            model.alternatives.map(fit => [fit.label, multiple(fit.olderMedian), multiple(fit.newerMedian)]), 'calibration'),
          text('p', 'Alternatives beat the flat multiple on both checks. Their rank span measures disagreement between fits.', 'scenario-note')),
        panel(text('h2', 'Token-record calibration'),
          text('p', 'Brier score ' + data.status.brier.toFixed(3) + ' versus ' + data.status.baseline.toFixed(3) + ' for the base rate. ' + data.status.count + ' records in five held-out folds. Lower is better.', 'muted'),
          table(['Predicted band', 'Records', 'Mean predicted', 'Actually recorded'],
            data.status.bands.map(band => [band.low + '–' + band.high + '%', band.count, percent(band.predicted), percent(band.recorded)]), 'calibration'),
          text('p', 'This estimates snapshot status using listing age and category. DefiLlama listing is a tracking date. This test has no token launch dates or future outcomes.', 'scenario-note')),
        panel(text('h2', 'What the snapshot can support'),
          text('p', 'TVL describes deposited assets. Token rights, fees, revenue, exact deployments and airdrop eligibility are unavailable in the sealed fields. Modeled token value is conditional. The calculator exposes its assumptions so that any hypothetical reward can be checked against costs.', 'muted'),
          text('p', 'Source: ' + data.source, 'scenario-note')))),
  ];
}

function comparePage() {
  const rows = [...pins].map(slug => ranked.get(slug)).filter(Boolean);
  const view = [
    ['Conditional value', row => money(row.implied_value_usd)],
    ['Range', range], ['Rank across tested fits', modelRankSpan],
    ['Snapshot TVL', row => money(row.tvl_usd)], ['7d TVL', row => change(row.change_7d)],
    ['Tracking age', row => age(row.age_days)], ['Conditional farm action', row => row.plan.action + ' · ' + row.plan.chain],
    ['Modeled fees and route', row => cost(economics(row).fees + economics(row).route)],
    ['Time', row => economics(row).hours.toFixed(1) + ' h'], ['Break-even reward', row => cost(economics(row).allCost)],
    ['Net after time', row => cost(economics(row).afterTime)], ['Net per hour', row => cost(economics(row).hourly)],
    ['Farm verdict', row => badge(economics(row).verdict)],
  ];
  const cells = view.map(([label, value]) => [text('strong', label), ...rows.map(value)]);
  cells.push(['', ...rows.map(row => button('Unpin', () => { pins.delete(row.slug); renderPage(); }))]);
  return [
    intro('Compare protocols', 'Compare up to three pinned protocols under the same farm assumptions. Return to the ranked radar to pin more or edit the scenario.', 'Pinned research'),
    rows.length ? compareRanges(rows) : null,
    rows.length ? div('panel compare-data', table(['Measure', ...rows.map(row => el('th', { scope: 'col' }, protocolButton(row)))], cells, 'compare-table'))
      : panel(text('p', 'Pin protocols in the ranked radar to compare them side by side.', 'muted'), button('Open ranked radar', () => navigate('radar'))),
  ];
}

function navigate(page) {
  state.page = page;
  if (dialog.open) dialog.close();
  const hash = page === 'radar' ? '#radar' : '#view=' + page;
  history.replaceState(null, '', hash);
  renderPage();
}

function renderPage() {
  const nav = document.querySelector('#nav');
  nav.replaceChildren(...Object.entries(pages).map(([key, label]) => el('a', {
    href: key === 'radar' ? '#radar' : '#view=' + key,
    'aria-current': key === state.page ? 'page' : null,
    onclick: event => { event.preventDefault(); navigate(key); },
  }, label)));
  const views = { radar: radarPage, map: marketMapPage, universe: universePage, methodology: methodologyPage, compare: comparePage };
  workspace.replaceChildren(...views[state.page]());
  refreshResults(state.page === 'map');
}

document.querySelector('#snapshot').textContent = 'SNAPSHOT ' + data.as_of + ' UTC';
window.addEventListener('hashchange', () => {
  const locationParams = new URLSearchParams(location.hash.slice(1));
  state.page = pages[locationParams.get('view')] ? locationParams.get('view') : 'radar';
  renderPage();
});
document.addEventListener('DOMContentLoaded', () => {
  renderPage();
  if (params.get('protocol') && state.page !== 'map') openProtocol(params.get('protocol'));
});
