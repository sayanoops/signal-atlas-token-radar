import type { BoardRow, RadarData, Snapshot } from './model.ts';

/** Fail closed when a source edit could make the visible page disagree with the submitted board. */
export function auditRadar(snapshot: Snapshot, board: BoardRow[], radar: RadarData): void {
  const source = new Map(snapshot.protocols.map(protocol => [protocol.slug, protocol]));
  const watchlist = new Set(snapshot.watchlist);
  const seen = new Set<string>();
  if (board.length < 100 || board.length > 4000) {
    throw new Error(`Board row count ${board.length} is outside the gate's range`);
  }
  if (radar.rows.length !== board.length) {
    throw new Error('The dashboard and board have different row counts');
  }
  for (let index = 0; index < board.length; index++) {
    const row = board[index]!;
    const visible = radar.rows[index]!;
    const original = source.get(row.slug);
    if (!original) {
      throw new Error(`Invented protocol: ${row.slug}`);
    }
    if (seen.has(row.slug)) {
      throw new Error(`Duplicate protocol: ${row.slug}`);
    }
    seen.add(row.slug);
    if (row.rank !== index + 1) {
      throw new Error(`Non-sequential rank at ${row.slug}`);
    }
    if (row.implied_value_usd <= 0 || !Number.isSafeInteger(row.implied_value_usd)) {
      throw new Error(`Invalid implied value at ${row.slug}`);
    }
    if (index > 0 && row.implied_value_usd > board[index - 1]!.implied_value_usd) {
      throw new Error(`Value order breaks at ${row.slug}`);
    }
    if (original.mcap_usd !== null || original.gecko_id !== null || original.symbol !== null) {
      throw new Error(`A token is already recorded for ${row.slug}`);
    }
    if (row.watchlist !== watchlist.has(row.slug)) {
      throw new Error(`Incorrect watchlist flag at ${row.slug}`);
    }
    if (row.tvl_usd !== original.tvl_usd || row.change_7d !== original.change_7d) {
      throw new Error(`Snapshot values changed at ${row.slug}`);
    }
    if (visible.slug !== row.slug || visible.implied_value_usd !== row.implied_value_usd) {
      throw new Error(`Dashboard and board disagree at ${row.slug}`);
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      throw new Error(`Wrong number of farm steps at ${row.slug}`);
    }
    if (row.farm_steps.some(step => step.trim().length < 20 || step.trim().length > 600)) {
      throw new Error(`Invalid farm step at ${row.slug}`);
    }
  }
  const ledgerSlugs = new Set(radar.ledger.map(row => row.slug));
  if (radar.ledger.length !== source.size || ledgerSlugs.size !== source.size ||
      [...source.keys()].some(slug => !ledgerSlugs.has(slug))) {
    throw new Error('The universe ledger does not account for each source row once');
  }
  if (Object.values(radar.counts).reduce((total, count) => total + count, 0) !== source.size ||
      radar.counts.Ranked !== board.length) {
    throw new Error('The universe totals do not reconcile');
  }
  for (const row of board) {
    if (!(row.price.low <= row.implied_value_usd && row.implied_value_usd <= row.price.high) ||
        !(row.rank_best <= row.rank && row.rank <= row.rank_worst)) {
      throw new Error(`Price or rank falls outside its sensitivity bounds at ${row.slug}`);
    }
  }
  for (const [index, variant] of radar.model.alternatives.entries()) {
    const rankings = board.map(row => row.ranksByModel[index]!);
    if (rankings.some(row => row.label !== variant.label) ||
        new Set(rankings.map(row => row.rank)).size !== board.length) {
      throw new Error(`Alternative ranks fail to reconcile for ${variant.label}`);
    }
    rankings.sort((a, b) => a.rank - b.rank);
    if (rankings.some((row, i) => row.rank !== i + 1 || (i > 0 && row.estimate > rankings[i - 1]!.estimate))) {
      throw new Error(`Alternative value order is incorrect for ${variant.label}`);
    }
  }
  for (const slug of watchlist) {
    if (!seen.has(slug)) {
      throw new Error(`Missing watchlist protocol: ${slug}`);
    }
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    throw new Error('The model assigned every protocol the same value');
  }
  if (radar.watchlist_size !== watchlist.size || radar.board_size !== board.length) {
    throw new Error('Dashboard headline counts disagree with the board');
  }
}
