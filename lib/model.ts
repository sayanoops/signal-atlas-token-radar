/** Token Radar: a frozen DefiLlama snapshot becomes one reproducible research board. */
export type Protocol = {slug:string;name:string;category:string|null;chains:string[];tvl_usd:number;change_7d:number|null;mcap_usd:number|null;listed_at:string|null;gecko_id:string|null;symbol:string|null};
export type Snapshot = {as_of:string;source:string;floor_usd:number;protocols:Protocol[];watchlist:string[]};
export type BoardRow = Protocol & {rank:number;implied_value_usd:number;farm_steps:string[];age_days:number|null;peer_multiple:number;peer_count:number;growth_factor:number;maturity_factor:number;confidence:string;watchlist:boolean};
export type RadarData = {as_of:string;source:string;floor_usd:number;watchlist_size:number;board_size:number;early_size:number;live_size:number;global_multiple:number;rows:BoardRow[];live:Protocol[]};
const EXCLUDED = new Set(['CEX','Bridge','Canonical Bridge','Cross Chain Bridge','Liquid Staking','Liquid Restaking','Restaked BTC']);
const VERSION = /\s(?:[vV]\d+(?:\.\d+)?|\d+\.\d+)$/;
const PRODUCT = /\b(?:wrapped|staked|staking)\b/i;
const EXCHANGE = /^(?:binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
const DAY = 86_400_000;
const clamp = (n:number,a:number,b:number) => Math.max(a,Math.min(b,n));
const median = (values:number[]) => {const v=[...values].sort((a,b)=>a-b);return v.length ? (v[Math.floor((v.length-1)/2)]!+v[Math.floor(v.length/2)]!)/2 : 0;};
const round = (n:number) => Math.round(n*100)/100;
export function parseSnapshot(text:string):Snapshot {
  const s=JSON.parse(text) as Snapshot;
  if(!s || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist) || typeof s.as_of!=='string') throw new Error('Invalid sealed snapshot');
  return s;
}
export function ageDays(asOf:string, listedAt:string|null):number|null {
  if(!listedAt) return null;
  const n=(Date.parse(asOf+'T00:00:00Z')-Date.parse(listedAt+'T00:00:00Z'))/DAY;
  return Number.isFinite(n) ? Math.max(0,Math.floor(n)) : null;
}
export function hasNoRecordedToken(p:Protocol):boolean {return p.mcap_usd===null && p.gecko_id===null && p.symbol===null;}
export function eligibleEarly(p:Protocol):boolean {
  return hasNoRecordedToken(p) && !EXCLUDED.has(p.category||'') && !VERSION.test(p.name) && !PRODUCT.test(p.name) && !EXCHANGE.test(p.name);
}
/** Observed traded peers only; extreme mcap/TVL ratios are capped before inference. */
export function peerModel(snapshot:Snapshot) {
  const peers=snapshot.protocols.filter(p=>p.category!=='CEX' && p.mcap_usd!==null && p.mcap_usd>0 && p.tvl_usd>0)
    .map(p=>({category:p.category||'Other',ratio:p.mcap_usd!/p.tvl_usd})).filter(p=>p.ratio>=0.04 && p.ratio<=8);
  const global=median(peers.map(p=>p.ratio));
  const byCategory=new Map<string,number[]>();
  for(const p of peers) byCategory.set(p.category,[...(byCategory.get(p.category)||[]),p.ratio]);
  return {global,byCategory};
}
function steps(p:Protocol,age:number|null):string[] {
  const chain=p.chains[0]||'a supported chain';
  const name=p.name;
  const cat=(p.category||'').toLowerCase();
  let playbook:[string,string,string];
  if(/lend|cdp|collateral/.test(cat)) playbook=[
    `Inspect ${name}'s supported markets on ${chain}, collateral factors and withdrawal queue before any supply. Cost: $0; time: 10 minutes.`,
    `If the official app supports it, supply a small stable-asset position and save the deposit receipt; do not borrow merely to create activity. Cost: chosen deposit plus quoted gas; time: 15 minutes.`,
    `Check the position and earned interest after seven days, then test the normal withdrawal path with a small amount. Cost: quoted withdrawal fee; time: 10 minutes.`
  ];
  else if(/dex|liquidity/.test(cat)) playbook=[
    `Inspect ${name}'s markets on ${chain}; compare route depth, slippage and fees before deciding whether an interaction is sensible. Cost: $0; time: 10 minutes.`,
    `If supported, make one small spot swap with a tight slippage limit and save its transaction hash; avoid wash volume. Cost: chosen swap amount plus displayed fees; time: 10 minutes.`,
    `If an eligible liquidity pool exists, review impermanent-loss exposure before a small deposit and withdrawal test. Cost: chosen liquidity plus gas; time: 20 minutes.`
  ];
  else if(/curator|allocator|yield|basis|vault/.test(cat)) playbook=[
    `Inspect ${name}'s vault mandate on ${chain}, its underlying protocols, withdrawal terms and whether deposits are open. Cost: $0; time: 15 minutes.`,
    `Only if the official vault is eligible, test a small deposit and record share-token balance and vault address. Cost: chosen deposit plus quoted gas; time: 15 minutes.`,
    `Compare share-token balance and redemption quote after one week; test a small withdrawal if permitted. Cost: quoted exit fee and gas; time: 10 minutes.`
  ];
  else if(/rwa/.test(cat)) playbook=[
    `Read ${name}'s eligibility, jurisdiction, identity and redemption requirements before connecting a wallet. Cost: $0; time: 15 minutes.`,
    `If eligible and the official app permits it, test a minimum-size position on ${chain}; save the terms accepted and transaction hash. Cost: published minimum plus fees; time: 20 minutes.`,
    `Check the redemption calendar and any lockup rather than assuming assets can leave immediately. Cost: $0 to review; time: 10 minutes.`
  ];
  else if(/restak|staking|pool/.test(cat)) playbook=[
    `Read ${name}'s validator or operator risks, unbonding period and supported asset on ${chain}. Cost: $0; time: 10 minutes.`,
    `If supported, stake a small amount through the official interface and keep the delegation or receipt record. Cost: chosen stake plus quoted gas; time: 15 minutes.`,
    `Check reward accrual and the unstake path after a week; note when funds can actually be withdrawn. Cost: quoted unstake fee; time: 10 minutes.`
  ];
  else if(/derivative|perpetual/.test(cat)) playbook=[
    `Inspect ${name}'s margin, funding, liquidation and close-out rules on ${chain}; skip an interaction if risk is unclear. Cost: $0; time: 15 minutes.`,
    `If a test environment exists, use it first; otherwise avoid leverage and record only a low-value supported action. Cost: test funds or chosen margin plus fees; time: 15 minutes.`,
    `Close the test position, verify remaining margin and save the close-out receipt. Cost: spread and trading fees; time: 10 minutes.`
  ];
  else playbook=[
    `Inspect ${name}'s actual supported actions on ${chain} and its published participation terms before assuming any action qualifies. Cost: $0; time: 10 minutes.`,
    `If a low-value transaction is supported, execute one through the official interface and save its explorer receipt. Cost: chosen test amount plus displayed fees; time: 15 minutes.`,
    `Revisit the app after seven days to check whether the action recorded and whether an exit or reversal is available. Cost: $0 to check; time: 5 minutes.`
  ];
  return [
    `Verify ${name}'s official domain from a trusted source, the correct ${chain} network, wallet permissions and any points rules. Cost: $0; time: 10 minutes.`,
    ...playbook,
    `Log the wallet, dates and transaction hashes; review the official app weekly for ${age!==null&&age<180?'six':'four'} weeks. Check token-holder rights, revenue capture and exit risk before adding capital; the snapshot contains none of these. Cost: $0 to review; time: 10 minutes weekly.`
  ];
}
export function buildRadar(snapshot:Snapshot):{board:BoardRow[];radar:RadarData} {
  const watch=new Set(snapshot.watchlist);
  const index=new Map(snapshot.protocols.map(p=>[p.slug,p]));
  const selected=new Map<string,Protocol>();
  for(const slug of watch) {const p=index.get(slug);if(p) selected.set(slug,p);}
  const early=snapshot.protocols.filter(p=>!watch.has(p.slug) && p.tvl_usd<snapshot.floor_usd && eligibleEarly(p)).sort((a,b)=>b.tvl_usd-a.tvl_usd).slice(0,220);
  for(const p of early) selected.set(p.slug,p);
  const {global,byCategory}=peerModel(snapshot);
  const scored=[...selected.values()].map(p=>{
    const cohort=byCategory.get(p.category||'Other')||[];
    const categoryMedian=cohort.length ? median(cohort) : global;
    const weight=cohort.length/(cohort.length+8);
    const multiple=clamp(categoryMedian*weight+global*(1-weight),0.08,1.8);
    const age=ageDays(snapshot.as_of,p.listed_at);
    const growth=clamp(p.change_7d??0,-30,40);
    const growthFactor=clamp(1+growth/100*0.6,0.82,1.24);
    const maturityFactor=0.72+0.28*clamp((age??365)/730,0,1);
    const implied=Math.max(1,Math.round(p.tvl_usd*multiple*growthFactor*maturityFactor));
    const confidence=cohort.length>=6 && age!==null && p.change_7d!==null ? 'Higher' : cohort.length>=2 && age!==null ? 'Moderate':'Limited';
    return {...p,age_days:age,peer_multiple:round(multiple),peer_count:cohort.length,growth_factor:round(growthFactor),maturity_factor:round(maturityFactor),implied_value_usd:implied,confidence,watchlist:watch.has(p.slug),farm_steps:steps(p,age)};
  });
  scored.sort((a,b)=>b.implied_value_usd-a.implied_value_usd||a.slug.localeCompare(b.slug));
  const board=scored.map((p,i)=>({...p,rank:i+1}));
  const live=snapshot.protocols.filter(p=>!hasNoRecordedToken(p) && p.category!=='CEX').sort((a,b)=>(b.mcap_usd||0)-(a.mcap_usd||0)).slice(0,24);
  return {board,radar:{as_of:snapshot.as_of,source:snapshot.source,floor_usd:snapshot.floor_usd,watchlist_size:watch.size,board_size:board.length,early_size:early.length,live_size:live.length,global_multiple:round(global),rows:board,live}};
}
export function boardIssue(board:BoardRow[],snapshot:Snapshot):string|null {
  if(board.length<100)return 'fewer than 100 rows';
  const slugs=new Set(board.map(r=>r.slug));
  for(const slug of snapshot.watchlist)if(!slugs.has(slug))return `missing watchlist protocol ${slug}`;
  for(let i=0;i<board.length;i++){
    const r=board[i]!;
    if(r.rank!==i+1 || (i>0 && r.implied_value_usd>board[i-1]!.implied_value_usd))return `rank/value order at ${r.slug}`;
    if(r.farm_steps.length<3 || r.farm_steps.some(s=>s.length<20||s.length>600))return `farm plan at ${r.slug}`;
  }
  return null;
}
export function dataScript(radar:RadarData):string {return `window.RADAR=${JSON.stringify(radar)};\n`;}
