'use strict';

const chartColors = {
  Watchlist: '#98e4d1',
  'Above floor': '#edc48c',
  'Below floor': '#aeb9f5',
};
const mapMetrics = {
  value: { label: 'Conditional value', read: row => row.implied_value_usd, log: true, format: money },
  net: { label: 'Net after time', read: row => economics(row).afterTime, log: false, format: cash },
};
let selectedMapSlug = params.get('protocol') || '';
let mapMetric = params.get('metric') === 'net' ? 'net' : 'value';

function axis(values, { log = false, format = cash } = {}) {
  let low;
  let high;
  let step;
  if (log) {
    low = Math.floor(Math.log10(Math.min(...values)));
    high = Math.max(low + 1, Math.ceil(Math.log10(Math.max(...values))));
    step = Math.max(1, Math.ceil((high - low) / 5));
  } else {
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 0);
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(max - min, 1) / 4));
    step = [1, 2, 5, 10].map(n => n * magnitude).find(n => n >= (max - min) / 5) ?? magnitude;
    low = Math.floor(min / step) * step;
    high = Math.max(low + step, Math.ceil(max / step) * step);
  }
  const ticks = [];
  for (let i = 0; i <= Math.round((high - low) / step); i++) {
    const tick = low + i * step;
    if (tick <= high) ticks.push(log ? 10 ** tick : tick);
  }
  return { ticks, format, at: value => ((log ? Math.log10(value) : value) - low) / (high - low) };
}

function marketMapPage() {
  return [
    intro('Market map', 'Compare conditional value or modeled farm returns against locked value. Use the same filters and assumptions as the ranked board.', 'Protocol explorer'),
    div('panel', filters(), scenarioControls(), el('div', { id: 'results' })),
  ];
}

function scatterGrid(x, y) {
  return [
    ...x.ticks.map(tick => el('div', { class: 'plot-grid x', style: '--at:' + (x.at(tick) * 100) + '%' }, text('span', x.format(tick)))),
    ...y.ticks.map(tick => el('div', { class: 'plot-grid y' + (tick === 0 ? ' zero' : ''), style: '--at:' + (y.at(tick) * 100) + '%' }, text('span', y.format(tick)))),
  ];
}

function marketMap(rows, animate) {
  const chooser = div('viz-toolbar',
    select('Vertical axis', 'map-metric', mapMetric, Object.entries(mapMetrics).map(([key, item]) => [key, item.label]), value => {
      mapMetric = value;
      refreshResults(true);
      document.querySelector('#map-metric')?.focus();
    }, ''),
    text('span', rows.length + ' protocols shown', 'muted'));
  if (!rows.length) return div('market-map', chooser, div('empty', 'No points match these filters.'));

  const mode = mapMetrics[mapMetric];
  const x = axis(rows.map(row => row.tvl_usd), { log: true, format: money });
  const y = axis(rows.map(mode.read), { log: mode.log, format: mode.format });
  const plot = el('div', { class: 'scatter' + (animate ? ' plot-appear' : ''), role: 'group', 'aria-label': 'Interactive protocol scatter plot' }, scatterGrid(x, y));
  const points = new Map();
  let chosen = rows.find(row => row.slug === selectedMapSlug) ?? rows[0];
  const inspector = div('plot-inspector');
  const values = el('div', { class: 'map-readout' });
  const choice = select('Inspect protocol', 'map-selection', chosen.slug,
    rows.map(row => [row.slug, '#' + row.rank + ' ' + row.name]), slug => {
      const row = ranked.get(slug);
      if (row) activate(row);
    }, '');
  const pinAction = button('Pin for comparison', () => pin(chosen, !pins.has(chosen.slug)));
  const openAction = button('Open protocol detail', event => openProtocol(chosen.slug, event.currentTarget), 'primary');
  const compare = button('Compare ' + pins.size + '/3', () => navigate('compare'), '', { disabled: pins.size < 2 });
  inspector.append(choice, values, div('actions map-actions', openAction, pinAction, compare));
  function show(row) {
    const model = economics(row);
    values.replaceChildren(text('h2', row.name), text('p', '#' + row.rank + ' · ' + (row.category || 'Other') + ' · ' + tier(row), 'muted'),
      div('map-metrics', metric('TVL', money(row.tvl_usd)), metric('Conditional value', money(row.implied_value_usd)),
        metric('Net after time', cost(model.afterTime)), metric('7-day TVL', change(row.change_7d))),
      badge(model.verdict));
  }
  function activate(row, focus = false) {
    points.get(chosen.slug)?.setAttribute('aria-pressed', 'false');
    chosen = row;
    selectedMapSlug = row.slug;
    choice.querySelector('select').value = row.slug;
    const point = points.get(row.slug);
    point?.setAttribute('aria-pressed', 'true');
    if (focus) point?.focus();
    pinAction.textContent = pins.has(row.slug) ? 'Unpin' : 'Pin for comparison';
    pinAction.disabled = pins.size >= 3 && !pins.has(row.slug);
    show(row);
  }
  rows.forEach((row, i) => {
    const point = button('', () => activate(row), 'plot-point', {
      tabindex: '-1', 'aria-label': row.name + ', ' + mode.label + ' ' + mode.format(mode.read(row)),
      'aria-pressed': 'false',
      style: '--x:' + (x.at(row.tvl_usd) * 100) + '%;--y:' + (y.at(mode.read(row)) * 100) +
        '%;--point:' + chartColors[tier(row)] + ';--stagger:' + Math.min(135, i * 3) + 'ms',
      onpointerenter: () => show(row),
      onpointerleave: () => show(chosen),
      onfocus: () => show(row),
      onkeydown: event => {
        const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
        if (!direction) return;
        event.preventDefault();
        activate(rows[(i + rows.length + direction) % rows.length], true);
      },
      title: row.name,
    });
    if (pins.has(row.slug)) point.classList.add('pinned');
    points.set(row.slug, point);
    plot.append(point);
  });
  activate(chosen);
  const legend = div('plot-legend', Object.entries(chartColors).map(([label, color]) => el('span', {}, el('i', { style: '--point:' + color }), label)));
  return div('market-map', chooser, div('map-layout',
    div('plot-frame', text('div', mode.label + (mode.log ? ' · log scale' : ' · USD'), 'plot-y-label'),
      plot, text('div', 'TVL · log scale', 'plot-x-label'), legend), inspector),
    text('p', 'Hover to preview, click to select, or use the protocol picker. Net deducts modeled gas, route costs, the cash hurdle, and time. A reward still depends on launch and eligibility.', 'scenario-note'));
}

function shareSensitivity(row) {
  const points = [
    { label: 'Low valuation', value: row.price.low, color: '#f0a29a' },
    { label: 'Base valuation', value: row.implied_value_usd, color: '#98e4d1' },
    { label: 'High valuation', value: row.price.high, color: '#edc48c' },
  ];
  const base = economics(row);
  const maxShare = Math.min(100, Math.max(0.005, scenario.share * 2, (base.breakEvenShare ?? 0) * 1.35));
  const read = (value, share) => economics({ ...row, implied_value_usd: value }, { ...scenario, share }).afterTime;
  const y = axis(points.flatMap(point => [read(point.value, 0), read(point.value, maxShare)]));
  const plot = div('share-lines', y.ticks.map(tick => el('div', {
    class: 'plot-grid y' + (tick === 0 ? ' zero' : ''), style: '--at:' + (y.at(tick) * 100) + '%',
  }, text('span', y.format(tick)))));
  const canvas = el('canvas', { width: 800, height: 260, 'aria-hidden': 'true' });
  const ctx = canvas.getContext('2d');
  const readout = el('output', { for: 'trial-share', 'aria-live': 'polite' });
  const verdict = div('sensitivity-verdict');
  const slider = el('input', { type: 'range', id: 'trial-share', min: '0', max: maxShare, step: 'any', value: scenario.share,
    oninput: event => update(event.target.valueAsNumber) });
  plot.append(canvas);
  function update(share) {
    const x = share / maxShare * canvas.width;
    const chartY = value => (1 - y.at(value)) * canvas.height;
    const baseResult = read(row.implied_value_usd, share);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const point of points) {
      ctx.strokeStyle = point.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, chartY(read(point.value, 0)));
      ctx.lineTo(canvas.width, chartY(read(point.value, maxShare)));
      ctx.stroke();
    }
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = '#c0caca';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const point of points) {
      ctx.fillStyle = point.color;
      ctx.beginPath();
      ctx.arc(x, chartY(read(point.value, share)), 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const clears = points.filter(point => read(point.value, share) >= 0).length;
    const baseGap = -baseResult;
    verdict.replaceChildren(
      text('strong', baseGap > 0 ? cost(baseGap) + ' short of break-even' : cost(-baseGap) + ' above break-even', tone(baseResult)),
      text('span', clears + '/3 valuations cover modeled costs · No reward: ' + cost(-base.allCost)));
    readout.replaceChildren(text('strong', share.toFixed(5) + '% wallet share'), ' · Base ', text('strong', cost(baseResult), tone(baseResult)),
      ' · Low ' + cost(read(row.price.low, share)) + ' · High ' + cost(read(row.price.high, share)));
  }
  update(scenario.share);
  const legend = div('plot-legend', points.map(point => el('span', {}, el('i', { style: '--point:' + point.color }), point.label)));
  return div('share-chart', text('h3', 'Reward share sensitivity'), text('p', 'Modeled net after time · zero marks break-even', 'scenario-note'),
    plot, div('share-axis', text('span', '0%'), text('span', maxShare.toFixed(5) + '%')),
    field('Test wallet share of pool', slider, 'trial-share'), readout, verdict, legend,
    text('p', scenario.pool === 0 ? 'The reward pool is set to zero, so wallet share cannot change net. Adjust the pool in Farm assumptions.'
      : 'The slider tests this protocol only. Fees, pool size, and time stay at the current scenario values.', 'scenario-note'));
}

function compareRanges(rows) {
  const x = axis(rows.flatMap(row => [row.price.low, row.price.high]), { log: true, format: money });
  return panel(text('h2', 'Valuation ranges'), text('p', 'Conditional market cap on a log scale. Dots mark the estimates. Lines mark the residual ranges.', 'muted'),
    div('comparison-ranges',
      div('range-scale', x.ticks.map(value => el('span', { style: '--x:' + (x.at(value) * 100) + '%' }, x.format(value)))),
      rows.map((row, i) => {
        const color = ['#98e4d1', '#edc48c', '#aeb9f5'][i];
        const style = '--left:' + (x.at(row.price.low) * 100) + '%;--right:' + (x.at(row.price.high) * 100) +
          '%;--mid:' + (x.at(row.implied_value_usd) * 100) + '%;--point:' + color;
        return div('range-row', div('', protocolButton(row), text('span', range(row), 'subline')),
          el('div', { class: 'range-track plot-appear', style, 'aria-hidden': 'true' }, el('i'), el('b')));
      })));
}
