// Farm plans: what a reader does to farm a protocol that records no token, with the capital each step
// puts in, what it costs on the chain it runs on, and how long it takes.
//
// The plan is built from the record alone: the category picks the playbook, the chains pick where to
// run it (the cheapest of the first three chains the record lists), the TVL sizes the capital, the
// days on record set the holding period and the 7-day TVL change sets the exit alert. Gas figures are
// indicative USD per transaction for a plain approve/deposit/swap at ordinary load; they are the plan's
// assumptions, stated on the page, never live quotes.

import type { Protocol } from './snapshot.ts';

export interface ChainCost {
  gas: number;
  native: string;
}

const CHAIN: Record<string, ChainCost> = {
  Ethereum: { gas: 1.5, native: 'ETH' },
  Bitcoin: { gas: 2.5, native: 'BTC' },
  Tron: { gas: 1.0, native: 'TRX' },
  Cardano: { gas: 0.2, native: 'ADA' },
  Doge: { gas: 0.1, native: 'DOGE' },
  Binance: { gas: 0.06, native: 'BNB' },
  Polkadot: { gas: 0.05, native: 'DOT' },
  BSquared: { gas: 0.05, native: 'BTC' },
  Arbitrum: { gas: 0.04, native: 'ETH' },
  Avalanche: { gas: 0.04, native: 'AVAX' },
  Optimism: { gas: 0.03, native: 'ETH' },
  Starknet: { gas: 0.03, native: 'STRK' },
  'zkSync Era': { gas: 0.03, native: 'ETH' },
  Linea: { gas: 0.03, native: 'ETH' },
  Scroll: { gas: 0.03, native: 'ETH' },
  Hemi: { gas: 0.03, native: 'ETH' },
  Mezo: { gas: 0.03, native: 'BTC' },
  TON: { gas: 0.03, native: 'TON' },
  Base: { gas: 0.02, native: 'ETH' },
  Polygon: { gas: 0.02, native: 'POL' },
  Monad: { gas: 0.02, native: 'MON' },
  'Hyperliquid L1': { gas: 0.02, native: 'HYPE' },
  Mantle: { gas: 0.02, native: 'MNT' },
  Berachain: { gas: 0.02, native: 'BERA' },
  Unichain: { gas: 0.02, native: 'ETH' },
  Ink: { gas: 0.02, native: 'ETH' },
  Katana: { gas: 0.02, native: 'ETH' },
  'Robinhood Chain': { gas: 0.02, native: 'ETH' },
  'Plume Mainnet': { gas: 0.02, native: 'PLUME' },
  Arc: { gas: 0.02, native: 'USDC' },
  Pharos: { gas: 0.02, native: 'PROS' },
  CORE: { gas: 0.02, native: 'CORE' },
  'Babylon Genesis': { gas: 0.02, native: 'BABY' },
  Noble: { gas: 0.02, native: 'USDC' },
  Litecoin: { gas: 0.02, native: 'LTC' },
  Solana: { gas: 0.01, native: 'SOL' },
  Sui: { gas: 0.01, native: 'SUI' },
  Aptos: { gas: 0.01, native: 'APT' },
  Plasma: { gas: 0.01, native: 'XPL' },
  Sonic: { gas: 0.01, native: 'S' },
  Flare: { gas: 0.01, native: 'FLR' },
  Near: { gas: 0.01, native: 'NEAR' },
  Sei: { gas: 0.01, native: 'SEI' },
  Fantom: { gas: 0.01, native: 'FTM' },
  Bittensor: { gas: 0.01, native: 'TAO' },
  Ripple: { gas: 0.001, native: 'XRP' },
  Algorand: { gas: 0.001, native: 'ALGO' },
  Stellar: { gas: 0.001, native: 'XLM' },
};
const UNKNOWN_CHAIN: ChainCost = { gas: 0.1, native: 'the chain\'s gas token' };
export const chainCost = (chain: string): ChainCost => CHAIN[chain] ?? UNKNOWN_CHAIN;

export interface Step {
  /** What to do, in one or two sentences. */
  act: string;
  /** Capital the step puts to work, in USD (0 when it moves none). */
  capital: number;
  /** Indicative USD cost of the step: gas, fees or premiums. */
  cost_usd: number;
  /** How the cost is made up. */
  cost: string;
  /** Hands-on minutes, and calendar days the step spans (0 when it is done in one sitting). */
  minutes: number;
  days: number;
  time: string;
}

export interface Plan {
  chain: string;
  gas: number;
  native: string;
  capital: number;
  hold_days: number;
  playbook: string;
  steps: Step[];
  total_cost_usd: number;
  total_minutes: number;
}

const usd = (n: number): string => {
  if (n >= 100) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (n >= 1) return `$${n.toFixed(2).replace(/\.00$/, '')}`;
  if (n >= 0.01) return `$${n.toFixed(2)}`;
  return '<$0.01';
};
const txCost = (n: number, gas: number, chain: string): string => `${n} tx on ${chain} at ~${usd(gas)} each = ${usd(n * gas)}`;
const mins = (m: number): string => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m} min`);

/** The chain to farm on: the cheapest of the first three the record lists (DefiLlama lists the biggest first). */
export function farmChain(p: Protocol): string {
  const pool = p.chains.slice(0, 3);
  if (pool.length === 0) return 'its main chain';
  // A stable sort keeps the record's order among chains that cost the same.
  return [...pool].sort((a, b) => chainCost(a).gas - chainCost(b).gas)[0]!;
}

/** Capital: a TVL tier, raised until the plan's gas stays under 1% of it, rounded to $500, at most $25,000. */
function capitalFor(tvl: number, planGas: number): number {
  const tier = tvl < 25e6 ? 500 : tvl < 100e6 ? 1000 : tvl < 500e6 ? 2500 : 5000;
  const floor = Math.ceil(planGas / 0.01 / 500) * 500;
  return Math.min(25000, Math.max(tier, floor));
}

/** Holding period: a young record runs a longer first season; an old one is re-assessed sooner. */
function holdDays(days: number | null): number {
  if (days === null) return 60;
  if (days < 180) return 90;
  if (days < 365) return 75;
  return 60;
}

type Playbook = 'vault' | 'lending' | 'cdp' | 'dex' | 'perps' | 'prediction' | 'rwa' | 'synthetic-dollar' | 'chain' | 'btc-staking' | 'staking-pool' | 'lightning' | 'insurance' | 'vote-incentives' | 'cedefi' | 'generic';

const PLAYBOOK: Record<string, Playbook> = {
  'Risk Curators': 'vault', 'Onchain Capital Allocator': 'vault', 'Yield Aggregator': 'vault', Yield: 'vault', 'Liquidity Manager': 'vault', Farm: 'vault', 'Leveraged Farming': 'vault', 'Options Vault': 'vault', Indexes: 'vault',
  Lending: 'lending', 'Uncollateralized Lending': 'lending', 'Collateral Markets': 'lending',
  CDP: 'cdp', 'CDP Manager': 'cdp', 'Dual-Token Stablecoin': 'cdp',
  Dexs: 'dex', 'OTC Marketplace': 'dex',
  Derivatives: 'perps', 'Interest Rate Derivatives': 'perps', Options: 'perps',
  'Prediction Market': 'prediction',
  RWA: 'rwa', 'Stablecoin Wrapper': 'synthetic-dollar', 'Basis Trading': 'synthetic-dollar',
  Chain: 'chain', 'Cross Chain Bridge': 'chain',
  Restaking: 'btc-staking', 'Anchor BTC': 'btc-staking', 'Decentralized BTC': 'btc-staking',
  'Staking Pool': 'staking-pool',
  Payments: 'lightning', Insurance: 'insurance', 'Governance Incentives': 'vote-incentives', CeDeFi: 'cedefi', 'Crypto Card Issuer': 'cedefi',
};

interface Ctx {
  name: string;
  chain: string;
  gas: number;
  native: string;
  cap: number;
  weeks: number;
  btc: boolean;
}

const step = (act: string, capital: number, cost_usd: number, cost: string, minutes: number, days = 0, time?: string): Step => ({
  act,
  capital,
  cost_usd: Math.round(cost_usd * 100) / 100,
  cost,
  minutes,
  days,
  time: time ?? mins(minutes),
});

/** The playbook's middle: the category-specific steps between funding the wallet and holding. */
function core(pb: Playbook, c: Ctx): Step[] {
  const { name, chain, gas, cap } = c;
  const a = Math.round(cap * 0.7);
  const b = cap - a;
  const t = (n: number): string => txCost(n, gas, chain);
  switch (pb) {
    case 'vault':
      return [
        step(`In ${name}'s app on ${chain}, list its vaults by deposits and pick the largest USDC vault; read which markets it lends into, its fee and its withdrawal terms.`, 0, 0, 'no fee to read', 20),
        step(`Approve and deposit ${usd(a)} USDC into that vault.`, a, 2 * gas, t(2), 5),
        step(`Deposit the other ${usd(b)} into its largest ETH (or WETH) vault, so the wallet holds two of its products.`, b, 2 * gas, t(2), 5),
      ];
    case 'lending':
      return [
        step(`Supply ${usd(a)} of ETH or the chain's blue-chip collateral to ${name} on ${chain} and enable it as collateral.`, a, 2 * gas, t(2), 5),
        step(`Borrow USDC worth 30% of that collateral (about ${usd(a * 0.3)}), well under the liquidation limit, and set a price alert 25% below today's.`, 0, gas, t(1), 5),
        step(`Supply the borrowed USDC plus the other ${usd(b)} back into ${name}'s USDC market, so the wallet shows supply and borrow on both sides.`, b, 2 * gas, t(2), 5),
      ];
    case 'cdp':
      return [
        step(`Open a position on ${name} on ${chain}: lock ${usd(a)} of its accepted collateral and mint its stablecoin at a 250% collateral ratio (about ${usd(a / 2.5)}).`, a, 3 * gas, t(3), 10),
        step(`Deposit the minted stablecoin into ${name}'s own savings or stability module, the product its rewards usually track.`, 0, 2 * gas, t(2), 5),
        step(`Keep ${usd(b)} USDC in the wallet as a buffer to top up the collateral if its price drops 30%.`, b, 0, 'no fee until used', 2),
      ];
    case 'dex':
      return [
        step(`Swap ${usd(Math.min(500, b))} back and forth across three pairs on ${name} on ${chain} to log volume (expect 0.05% to 0.3% in pool fees per swap).`, 0, 6 * gas + Math.min(500, b) * 0.003 * 3, `${t(6)} plus about ${usd(Math.min(500, b) * 0.009)} in pool fees`, 15),
        step(`Provide ${usd(a)} of liquidity to its deepest stable pair (USDC/USDT or the chain's equivalent), in a range of +-0.5% if it offers concentrated ranges.`, a, 3 * gas, t(3), 10),
        step(`Provide ${usd(b)} to its deepest volatile pair with the native asset, in a +-10% range; re-centre the range when the price leaves it.`, b, 3 * gas, t(3), 10),
      ];
    case 'perps':
      return [
        step(`Deposit ${usd(cap)} USDC as margin on ${name} (${chain}).`, cap, 2 * gas, t(2), 5),
        step(`Each week open and close a 2x long and an equal 2x short on BTC or ETH (delta-neutral) for about ${usd(cap * 2)} of notional each, so volume counts and price risk nets out.`, 0, cap * 4 * 0.0005, `taker fees of about 0.05% on ${usd(cap * 4)} notional = ${usd(cap * 4 * 0.0005)} a week`, 15, 0, '15 min a week'),
        step(`Place limit (maker) orders where it offers rebates, and keep funding payments in view: close the side that pays funding above 0.03% per 8 h.`, 0, 0, 'maker rebates offset fees', 10),
      ];
    case 'prediction':
      return [
        step(`Deposit ${usd(cap)} USDC to ${name} on ${chain}.`, cap, 2 * gas, t(2), 10),
        step(`Take ${usd(Math.round(cap / 20))} positions in five markets that resolve within 30 days, priced between 20 and 80 cents, so they settle inside the plan.`, 0, 5 * gas + (cap / 4) * 0.01, `${t(5)} plus spread of ~1% on ${usd(cap / 4)}`, 20),
        step(`Post limit orders that add liquidity to two of those markets rather than only taking prices.`, 0, 2 * gas, t(2), 10),
      ];
    case 'rwa':
      return [
        step(`Check whether ${name}'s product needs KYC or a minimum ticket on ${chain}; if it is permissioned, complete onboarding before moving funds.`, 0, 0, 'free; KYC is a data cost, not a fee', 30, 3, '30 min, up to 3 days to approve'),
        step(`Mint or buy ${usd(a)} of ${name}'s yield-bearing token on ${chain}.`, a, 2 * gas + a * 0.001, `${t(2)} plus ~0.1% mint or spread = ${usd(a * 0.001)}`, 10),
        step(`Put the other ${usd(b)} of the token to use on ${chain}: as collateral or in a pool that accepts it, so the wallet shows the token in DeFi as well as held.`, b, 3 * gas, t(3), 10),
      ];
    case 'synthetic-dollar':
      return [
        step(`Mint ${usd(a)} of ${name}'s dollar token with USDC on ${chain}, then stake it into the yield-bearing version.`, a, 4 * gas + a * 0.001, `${t(4)} plus ~0.1% mint fee = ${usd(a * 0.001)}`, 10),
        step(`Put ${usd(b)} of the dollar token into its deepest liquidity pool on ${chain}; points programs for synthetic dollars usually weight pool liquidity highest.`, b, 3 * gas, t(3), 10),
        step(`Read its funding or basis yield weekly: a negative rate two weeks running is the sign to unwind the staked part.`, 0, 0, 'free to read', 5, 0, '5 min a week'),
      ];
    case 'chain':
      return [
        step(`Bridge ${usd(cap)} to ${name} through its canonical bridge, keeping ~${usd(10 * gas + 2)} of ${c.native} for gas.`, cap, 3 + 2 * gas, `~$3 bridge fee plus ${t(2)}`, 20),
        step(`Stake ${usd(a)} of its native asset with a validator that charges 10% commission or less, or into its native staking module.`, a, 2 * gas, t(2), 10),
        step(`Use two or three of its main applications with the other ${usd(b)} (a swap, a lend, a pool), so the address shows ecosystem use as well as stake.`, b, 6 * gas, t(6), 30),
      ];
    case 'btc-staking':
      return [
        step(`Stake or delegate ${usd(a)} of BTC through ${name} on ${chain}, reading its lock and unbonding period before you sign.`, a, 3 * gas, t(3), 15),
        step(`Use the receipt token it issues (if any) in one lending market or pool on ${chain}; keep ${usd(b)} in reserve to add more after the first week.`, b, 2 * gas, t(2), 10),
      ];
    case 'staking-pool':
      return [
        step(`Delegate ${usd(cap)} of ${c.native} to one of ${name}'s pools on ${chain}; pick a pool under its saturation cap so rewards are not diluted.`, cap, 2 * gas, t(2), 10),
        step(`Vote or participate in the pool's governance once if it runs proposals, which pre-token programs often credit.`, 0, gas, t(1), 10),
      ];
    case 'lightning':
      return [
        step(`Run a Lightning wallet or node and open a ${usd(a)} channel to a well-connected routing node.`, a, 2 * gas, `channel open and later close: 2 on-chain tx at ~${usd(gas)} = ${usd(2 * gas)}`, 45),
        step(`Make ten payments a month through the channel and keep ${usd(b)} on-chain to rebalance it when it drains to one side.`, b, 2, 'about $2 a month in routing fees', 10, 0, '10 min a month'),
      ];
    case 'insurance':
      return [
        step(`Buy ${usd(cap)} of cover from ${name} on ${chain} for 90 days on a protocol you already use.`, 0, cap * 0.025 * (90 / 365) + 2 * gas, `premium ~2.5%/yr for 90 days = ${usd(cap * 0.025 * 0.247)} plus ${t(2)}`, 15),
        step(`Deposit ${usd(cap)} into its underwriting or capital pool to earn the premiums the cover pays, reading the claims and lock rules first.`, cap, 2 * gas, t(2), 10),
      ];
    case 'vote-incentives':
      return [
        step(`Lock ${usd(a)} of ${chain}'s asset into ${name}'s vote-escrow and choose the shortest lock that earns full weight.`, a, 2 * gas, t(2), 10),
        step(`Vote each epoch for the gauge that pays the most incentive per vote, and claim the incentives.`, 0, 2 * gas, `${t(2)} per epoch`, 5, 0, '5 min an epoch'),
        step(`Keep ${usd(b)} in its earn vault to show deposit as well as votes.`, b, 2 * gas, t(2), 5),
      ];
    case 'cedefi':
      return [
        step(`Open ${name}'s product on ${chain}; check its custody partner, KYC needs and redemption time before depositing.`, 0, 0, 'free to read', 20),
        step(`Deposit ${usd(a)} of the accepted asset into its main earn product.`, a, 2 * gas, t(2), 10),
        step(`Make one redemption of ${usd(Math.min(b, 100))} within the first week to test the exit path, and keep the rest of ${usd(b)} as a top-up.`, b, 2 * gas, t(2), 10),
      ];
    default:
      return [
        step(`Open ${name} on ${chain} and deposit ${usd(a)} into its largest product by deposits, after reading its withdrawal terms.`, a, 2 * gas, t(2), 15),
        step(`Use a second product of ${name} with the other ${usd(b)}, so the wallet shows more than one kind of activity.`, b, 2 * gas, t(2), 10),
      ];
  }
}

/** The whole plan for one protocol. */
export function farmPlan(p: Protocol, days: number | null): Plan {
  const chain = farmChain(p);
  const { gas, native } = chainCost(chain);
  const pb = (p.category !== null ? PLAYBOOK[p.category] : undefined) ?? 'generic';
  const hold = holdDays(days);
  const weeks = Math.round(hold / 7);
  const btc = native === 'BTC';
  // First size capital from the gas the plan will burn (about 12 tx plus 2 a week), then write the steps.
  const planGas = (12 + 2 * weeks) * gas;
  const cap = capitalFor(p.tvl_usd, planGas);
  const ctx: Ctx = { name: p.name, chain, gas, native, cap, weeks, btc };
  const asset = btc ? `${usd(cap)} of BTC` : `${usd(cap)} of USDC`;
  const ch = p.change_7d;
  const steps: Step[] = [
    step(
      `Fund a fresh wallet on ${chain}: withdraw ${asset} from an exchange straight to ${chain}, plus about ${usd(Math.max(1, 15 * gas))} of ${native} for gas.`,
      cap,
      btc ? gas : Math.max(1, gas),
      btc ? `one on-chain withdrawal, ~${usd(gas)}` : `exchange withdrawal fee, ~${usd(Math.max(1, gas))}`,
      15,
      0,
      btc ? '15 min, ~1 h to confirm' : '15 min',
    ),
    ...core(pb, ctx),
    step(
      `Once a week make two small actions in ${p.name} (a top-up, a claim and re-deposit, or a rebalance), so activity spans the whole holding period, not one day.`,
      0,
      2 * weeks * gas,
      `${2 * weeks} tx over ${weeks} weeks at ~${usd(gas)} = ${usd(2 * weeks * gas)}`,
      5 * weeks,
      hold,
      `5 min a week for ${weeks} weeks`,
    ),
    step(
      `Hold for ${hold} days. Exit early if ${p.name}'s TVL falls 20% or more in a week (last week: ${ch === null ? 'not reported' : `${ch > 0 ? '+' : ''}${ch.toFixed(1)}%`}) or withdrawals pause; withdraw in one transaction and keep the receipt.`,
      0,
      2 * gas,
      `exit ${txCost(2, gas, chain)}`,
      10,
      hold,
      `${hold} days`,
    ),
    step(
      `Log every transaction hash, amount and date in a sheet, and once a month check ${p.name}'s own points or rewards page, opened from the address you bookmarked on day one.`,
      0,
      0,
      'free',
      10 * Math.max(1, Math.round(hold / 30)),
      hold,
      `10 min a month`,
    ),
  ];
  return {
    chain,
    gas,
    native,
    capital: cap,
    hold_days: hold,
    playbook: pb,
    steps,
    total_cost_usd: Math.round(steps.reduce((n, s) => n + s.cost_usd, 0) * 100) / 100,
    total_minutes: steps.reduce((n, s) => n + s.minutes, 0),
  };
}

/** A step as board.json carries it: the action, then capital, cost and time, 20..600 characters. */
export function stepLine(s: Step, i: number): string {
  const cap = s.capital > 0 ? ` Capital: ${usd(s.capital)}.` : '';
  const line = `${i + 1}. ${s.act}${cap} Cost: ${s.cost}. Time: ${s.time}.`;
  return line.length > 600 ? `${line.slice(0, 597)}...` : line;
}
