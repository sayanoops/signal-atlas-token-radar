import type { Protocol } from './model.ts';

type Playbook = { action: string; inspect: string; enter: string; monitor: string; exit: string; capital: number };
const playbooks: Record<string, Playbook> = {
  lending: {
    action: 'Supply and redeem',
    inspect: 'Check the actual supply cap, asset liquidity, utilization and bad-debt notices.',
    enter: 'Supply the verified asset to one eligible market. Leave borrowing and looping off.',
    monitor: 'Check supplied balance, utilization and available withdrawal liquidity.',
    exit: 'Redeem supply after checking available market liquidity. Revoke unused approvals.',
    capital: 100,
  },
  cdp: {
    action: 'Collateral and redemption test',
    inspect: 'Read collateral parameters, peg mechanics, liquidation rules and redemption fees.',
    enter: 'Use the official test environment if available. Verify collateral redemption before committing funds.',
    monitor: 'Track the peg, collateral health and redemption capacity. Avoid opening debt solely for activity.',
    exit: 'Close any exposure, redeem collateral and confirm allowances are cleared.',
    capital: 150,
  },
  dex: {
    action: 'Spot swap and liquidity test',
    inspect: 'Compare route depth, total swap fees and quoted price impact for a supported pair.',
    enter: 'Record a small genuine spot swap. Consider liquidity only after checking impermanent loss and pool depth.',
    monitor: 'Review liquidity, price impact and whether a position remains in range. Avoid wash volume.',
    exit: 'Withdraw any liquidity and compare the realized result with holding the assets.',
    capital: 100,
  },
  vault: {
    action: 'Vault share position',
    inspect: 'Verify the exact vault and curator, its underlying markets, share token and withdrawal queue.',
    enter: 'Use an eligible vault with deposits open. Record the share balance, address and redemption terms.',
    monitor: 'Compare share value, allocation changes and the current redemption quote.',
    exit: 'Request redemption early enough for the queue and reconcile the returned assets.',
    capital: 200,
  },
  rwa: {
    action: 'Subscription and redemption',
    inspect: 'Verify jurisdiction, accreditation or identity requirements, minimum ticket and redemption schedule.',
    enter: 'If eligible, use the verified subscription flow and record its terms and settlement date.',
    monitor: 'Track issuer notices, liquidity and the next redemption window.',
    exit: 'Follow the issuer’s redemption schedule and reconcile any settlement or transfer fees.',
    capital: 250,
  },
  stake: {
    action: 'Delegation and unstake test',
    inspect: 'Read operator risk, slashing provisions, accepted assets and the unbonding period.',
    enter: 'If eligibility and withdrawal terms are clear, make one supported delegation and record the receipt.',
    monitor: 'Review operator notices, staking receipts and available withdrawal capacity.',
    exit: 'Start unstaking before the planned exit and record settlement after unbonding.',
    capital: 150,
  },
  derivatives: {
    action: 'Margin workflow test',
    inspect: 'Read collateral, funding, fees, margin and liquidation rules. Look for an official test environment.',
    enter: 'Use a test environment when available. Keep leverage off and avoid positions you cannot close.',
    monitor: 'Review funding and close-out costs instead of increasing exposure to create activity.',
    exit: 'Close the test exposure and reconcile margin and fees against the original quote.',
    capital: 150,
  },
  general: {
    action: 'Verify supported participation',
    inspect: 'Find the actual product, supported user actions, and any published participation restrictions.',
    enter: 'Use only a verified, reversible core action if the product supports it. Keep this row research-only until verified.',
    monitor: 'Check the official record for changes to product access and participation terms.',
    exit: 'Reverse the test if supported and record settlement before moving funds.',
    capital: 100,
  },
};

const families: [RegExp, string][] = [
  [/cdp|stablecoin/, 'cdp'], [/lend|collateral market/, 'lending'],
  [/\bdexs?\b|liquidity manager/, 'dex'], [/rwa/, 'rwa'],
  [/restak|staking/, 'stake'], [/derivative|perpetual|option/, 'derivatives'],
  [/curator|allocator|yield|basis|vault|farm/, 'vault'],
];

function feeAssumption(chain: string) {
  if (/^ethereum$/i.test(chain)) return { fee: 4, band: 'Higher-cost chain scenario' };
  if (/solana|base|arbitrum|optimism|polygon|starknet|ink/i.test(chain)) return { fee: 0.35, band: 'Lower-cost chain scenario' };
  return { fee: 1.25, band: 'Generic chain scenario' };
}

export function farmPlan(protocol: Protocol) {
  const chain = protocol.chains[0] || 'Confirm chain';
  const category = (protocol.category || '').toLowerCase();
  const family = families.find(([pattern]) => pattern.test(category))?.[1] ?? 'general';
  const play = playbooks[family]!;
  const { fee, band } = feeAssumption(chain);
  const active = family !== 'general' && family !== 'derivatives' && protocol.chains.length > 0;
  const steps = [
    { when: 'Day 0', label: 'Verify', action: 'Find the official interface independently. Confirm the product deployment, chain, supported asset and published eligibility rules.', minutes: 12, tx: 0, weekly: false },
    { when: 'Day 0', label: 'Inspect', action: play.inspect, minutes: 15, tx: 0, weekly: false },
    { when: 'Day 0', label: 'Quote funding', action: 'Check funding, bridging, gas and approval quotes. Confirm the exit path and set a loss limit before moving funds.', minutes: 10, tx: 1, weekly: false },
    { when: 'Day 1', label: 'Test withdrawal', action: 'Use the official test environment or the smallest supported live position. Verify that it can settle and be reversed.', minutes: 15, tx: 2, weekly: false },
    { when: 'Day 1+', label: 'Enter if verified', action: play.enter, minutes: 12, tx: 2, weekly: false },
    { when: 'Weekly', label: 'Monitor', action: play.monitor, minutes: 7, tx: 0, weekly: true },
    { when: 'Exit date', label: 'Unwind', action: play.exit, minutes: 15, tx: 2, weekly: false },
    { when: 'After exit', label: 'Reconcile', action: 'Record balances, transaction hashes and realized costs. Check only official reward announcements and confirm eligibility before any claim.', minutes: 10, tx: 0, weekly: false },
  ];
  const farmSteps = steps.map(step => {
    const cost = step.tx ? 'modeled gas $' + (step.tx * fee).toFixed(2) + ' plus applicable route fees' : '$0 in modeled transaction fees';
    return `${step.when} · ${step.label} for ${protocol.name} on ${chain}. ${step.action} Allow ${step.minutes} minutes and ${cost}.`;
  });
  return { chain, family, action: play.action, fee, band, active, steps, farmSteps,
    capital: play.capital, stop: 'Stop if deployment or eligibility is unclear, the exit fails, withdrawals pause, or the quoted cost exceeds your budget.' };
}
