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
  const chain=p.chains[0]||'the protocol’s supported chain';
  const cat=(p.category||'').toLowerCase();
  let action:string;
  if(/lend|cdp|collateral/.test(cat)) action=`If ${p.name}'s official app supports it, make one small supply position on ${chain}; record the deposit and any borrow separately.`;
  else if(/dex|liquidity/.test(cat)) action=`If ${p.name}'s official app supports swaps, make a small swap on ${chain}; compare the quoted slippage and fee before signing.`;
  else if(/curator|allocator|yield|basis|vault/.test(cat)) action=`If ${p.name} offers an eligible vault on ${chain}, test a small deposit and keep the share or receipt token visible in the app.`;
  else if(/restak|staking|pool/.test(cat)) action=`If ${p.name} accepts staking on ${chain}, test a small delegation and record any lockup or withdrawal delay.`;
  else if(/rwa/.test(cat)) action=`Check ${p.name}'s official eligibility and redemption terms first; only if permitted, try a small position on ${chain}.`;
  else if(/derivative|perpetual/.test(cat)) action=`If ${p.name} has a supported test or low-risk market on ${chain}, record one small interaction and its fees; avoid leverage you cannot cover.`;
  else if(/payment|chain/.test(cat)) action=`If ${p.name} has an official wallet or app on ${chain}, make one small supported transaction and save its explorer receipt.`;
  else action=`Check ${p.name}'s official app on ${chain} for a supported low-value action; record the receipt rather than assuming an airdrop.`;
  return [
    `Find ${p.name}'s official site from a trusted source, verify the chain and wallet permissions, and read any points or eligibility terms. Cost: $0; time: 10–15 minutes.`,
    `Set a personal test budget before interacting with ${p.name}; check live gas and protocol fees in the wallet preview. Cost: budget plus network fees, which vary; time: 5 minutes.`,
    `${action} Cost: a user-chosen small test amount plus quoted fees; time: about 15 minutes.`,
    `Save the transaction hash, deposit date, chain and any receipt in a local log; revisit the official app once a week for ${age!==null && age<180?'six':'four'} weeks. Cost: $0 to check, plus any optional action fees; time: 5 minutes weekly.`,
    `Review withdrawal, lockup and smart-contract risk before adding capital or exiting. Do not treat a token launch or reward as confirmed. Cost: $0 to review; time: 10 minutes.`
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
