// Farm plans: what a reader does to farm a protocol that records no token, with the capital each step
// puts in, what it costs on the chain it runs on, and how long it takes.
//
// The plan is built from the record alone: the category picks the playbook, the chains pick where to
// run it (the cheapest of the first three chains the record lists), the TVL sizes the capital, the
// holding period is the economics horizon (90 days by default) and the 7-day TVL change sets the exit alert. Each playbook
// names its funding asset, its setup, its weekly routine (costed over the whole hold) and its exit.
// Gas figures are indicative USD per transaction for a plain approve/deposit/swap at ordinary load;
// they are the plan's stated assumptions, never live quotes.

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
const UNKNOWN_CHAIN: ChainCost = { gas: 0.1, native: "the chain's gas token" };
export const chainCost = (chain: string): ChainCost => CHAIN[chain] ?? UNKNOWN_CHAIN;

export interface Step {
  /** What to do, in one or two sentences. */
  act: string;
  /** Capital the step puts to work, in USD (0 when it moves none). */
  capital: number;
  /** Indicative USD cost of the step over the whole plan: gas, fees or premiums. */
  cost_usd: number;
  /** How the cost is made up. */
  cost: string;
  /** Hands-on minutes over the whole plan. */
  minutes: number;
  time: string;
}

export interface Plan {
  chain: string;
  gas: number;
  native: string;
  capital: number;
  hold_days: number;
  playbook: Playbook;
  steps: Step[];
  total_cost_usd: number;
  total_minutes: number;
  /** The plan split for the farm economics: what it costs once, and what each week of the routine adds. */
  oneoff_cost: number;
  oneoff_minutes: number;
  weekly_cost: number;
  weekly_minutes: number;
}

const usd = (n: number): string => {
  if (n >= 100) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (n >= 1) return `$${n.toFixed(2).replace(/\.00$/, '')}`;
  if (n >= 0.01) return `$${n.toFixed(2)}`;
  return 'under $0.01';
};
const txCost = (n: number, gas: number, chain: string): string =>
  gas < 0.01 ? `${n} tx on ${chain}, under $0.01 each` : `${n} tx on ${chain} at ~${usd(gas)} each = ${usd(n * gas)}`;
const mins = (m: number): string => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m} min`);
const poss = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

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

export type Playbook = 'vault' | 'lending' | 'cdp' | 'dex' | 'perps' | 'prediction' | 'rwa' | 'synthetic-dollar' | 'chain' | 'btc-staking' | 'staking-pool' | 'lightning' | 'insurance' | 'vote-incentives' | 'cedefi' | 'generic';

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
}

const step = (act: string, capital: number, cost_usd: number, cost: string, minutes: number, time?: string): Step => ({
  act,
  capital,
  cost_usd: Math.round(cost_usd * 100) / 100,
  cost,
  minutes,
  time: time ?? mins(minutes),
});

/** A playbook: the asset it is funded in, its setup steps, its weekly routine and how it exits. */
interface Book {
  asset: string;
  setup: Step[];
  weekly: { act: string; tx: number; fee?: number; feeNote?: string; minutes: number };
  exit: { how: string; tx: number; wait?: string };
}

function book(pb: Playbook, c: Ctx): Book {
  const { name, chain, gas, cap, native } = c;
  const a = Math.round(cap * 0.7);
  const b = cap - a;
  const t = (n: number): string => txCost(n, gas, chain);
  const N = poss(name);
  switch (pb) {
    case 'vault':
      return {
        asset: 'USDC',
        setup: [
          step(`In ${N} app on ${chain}, list its vaults by deposits and pick the largest USDC vault; read which markets it lends into, its performance fee and its withdrawal terms.`, 0, 0, 'no fee to read', 20),
          step(`Approve and deposit ${usd(a)} USDC into that vault.`, a, 2 * gas, t(2), 5),
          step(`Swap ${usd(b)} to ETH and deposit it into its largest ETH (or WETH) vault, so the wallet holds two of its products.`, b, 3 * gas + b * 0.0005, `${t(3)} plus ~0.05% swap fee`, 10),
        ],
        weekly: { act: `compound accrued rewards in both vaults, or move 10% from the vault with the lower rate to the higher`, tx: 2, minutes: 5 },
        exit: { how: 'redeem both vault shares', tx: 2, wait: 'some vaults queue withdrawals for a day or two' },
      };
    case 'lending':
      return {
        asset: 'USDC',
        setup: [
          step(`Swap ${usd(a)} to ETH (or the chain's blue-chip collateral), supply it to ${name} on ${chain} and enable it as collateral.`, a, 3 * gas + a * 0.0005, `${t(3)} plus ~0.05% swap fee`, 10),
          step(`Borrow USDC worth 30% of that collateral (about ${usd(a * 0.3)}), far under the liquidation limit, and set a price alert 25% below today's.`, 0, gas, t(1), 5),
          step(`Supply the borrowed USDC plus the other ${usd(b)} into ${N} USDC market, so the wallet shows supply and borrow on both sides.`, b, 2 * gas, t(2), 5),
        ],
        weekly: { act: `check the health factor (keep it above 2.0), repay or re-borrow a slice to hold the 30% ratio, and claim any rewards`, tx: 2, minutes: 5 },
        exit: { how: 'repay the borrow, then withdraw supply and collateral', tx: 4 },
      };
    case 'cdp':
      return {
        asset: 'USDC',
        setup: [
          step(`Swap ${usd(a)} into collateral ${name} accepts on ${chain}, lock it and mint its stablecoin at a 250% collateral ratio (about ${usd(a / 2.5)}).`, a, 4 * gas + a * 0.0005, `${t(4)} plus ~0.05% swap fee`, 15),
          step(`Deposit the minted stablecoin into ${N} own savings or stability module, the product its rewards usually track.`, 0, 2 * gas, t(2), 5),
          step(`Keep ${usd(b)} USDC in the wallet as a buffer to top up the collateral if its price drops 30%.`, b, 0, 'no fee until used', 2),
        ],
        weekly: { act: `check the collateral ratio (top up if it falls under 200%) and claim savings-module yield`, tx: 1, minutes: 5 },
        exit: { how: 'withdraw from savings, repay the minted stablecoin (buy back any shortfall) and unlock the collateral', tx: 4 },
      };
    case 'dex':
      return {
        asset: 'USDC',
        setup: [
          step(`Provide ${usd(a)} to ${N} deepest stable pair on ${chain} (USDC against another dollar), in a +-0.5% range if it offers concentrated ranges.`, a, 3 * gas, t(3), 10),
          step(`Swap half of ${usd(b)} into the native asset and provide both halves to its deepest volatile pair, in a +-10% range.`, b, 4 * gas + b * 0.0015, `${t(4)} plus ~0.3% pool fee on the swap`, 10),
        ],
        weekly: { act: `claim pool fees, re-centre the volatile range if price left it, and make two swaps of ~$100 to log volume`, tx: 4, fee: 0.6, feeNote: 'plus ~$0.60 a week in swap fees', minutes: 10 },
        exit: { how: 'remove both positions and swap back to USDC', tx: 4 },
      };
    case 'perps':
      return {
        asset: 'USDC',
        setup: [
          step(`Deposit ${usd(cap)} USDC as margin on ${name} (${chain}) and turn on any points or referral-free fee tier it shows in its app.`, cap, 2 * gas, t(2), 10),
          step(`Read its fee schedule and funding page: note the taker and maker fees and the funding rate on BTC and ETH.`, 0, 0, 'free to read', 10),
        ],
        weekly: { act: `open and close a 2x long and an equal 2x short on BTC (delta-neutral, ~${usd(cap)} notional each) with limit orders where possible`, tx: 0, fee: cap * 2 * 2 * 0.0004, feeNote: `fees of ~0.04% on ${usd(cap * 4)} notional = ${usd(cap * 4 * 0.0004)} a week`, minutes: 15 },
        exit: { how: 'close both legs and withdraw the margin', tx: 2 },
      };
    case 'prediction':
      return {
        asset: 'USDC',
        setup: [
          step(`Deposit ${usd(cap)} USDC to ${name} on ${chain}.`, cap, 2 * gas, t(2), 10),
          step(`Take ${usd(Math.round(cap / 20))} positions in five markets that resolve within 30 days, priced between 20 and 80 cents, so they settle inside the plan.`, 0, 5 * gas + (cap / 4) * 0.01, `${t(5)} plus ~1% spread on ${usd(cap / 4)}`, 20),
          step(`Post resting limit orders on two of those markets so the wallet provides liquidity as well as taking it.`, 0, 2 * gas, t(2), 10),
        ],
        weekly: { act: `roll settled positions into one new market resolving within 30 days and refresh the resting orders`, tx: 3, fee: cap * 0.05 * 0.01, feeNote: `plus ~1% spread on ${usd(cap * 0.05)}`, minutes: 10 },
        exit: { how: 'let open positions settle (or sell them), then withdraw', tx: 2 },
      };
    case 'rwa':
      return {
        asset: 'USDC',
        setup: [
          step(`Check whether ${N} product needs KYC or a minimum ticket on ${chain}; if it is permissioned, complete onboarding before moving funds.`, 0, 0, 'free; KYC costs data, not money', 30, '30 min, up to 3 days to approve'),
          step(`Mint or buy ${usd(a)} of ${N} yield-bearing token on ${chain}.`, a, 2 * gas + a * 0.001, `${t(2)} plus ~0.1% mint fee or spread = ${usd(a * 0.001)}`, 10),
          step(`Put ${usd(b)} of the token to work on ${chain}: as collateral or in a pool that accepts it, so the wallet shows it in use as well as held.`, b, 3 * gas, t(3), 10),
        ],
        weekly: { act: `check the token's published NAV against its pool price and re-balance the pool position if they drift apart by more than 0.5%`, tx: 1, minutes: 5 },
        exit: { how: 'redeem through the issuer (many RWA funds settle in 1 to 3 business days) or sell in the pool', tx: 2, wait: 'issuer redemption can take 1 to 3 business days' },
      };
    case 'synthetic-dollar':
      return {
        asset: 'USDC',
        setup: [
          step(`Mint ${usd(a)} of ${N} dollar token with USDC on ${chain}, then stake it into the yield-bearing version.`, a, 4 * gas + a * 0.001, `${t(4)} plus ~0.1% mint fee = ${usd(a * 0.001)}`, 10),
          step(`Put ${usd(b)} of the dollar token into its deepest liquidity pool on ${chain}; programs for synthetic dollars often weight pool liquidity highest.`, b, 3 * gas, t(3), 10),
        ],
        weekly: { act: `read its funding or basis yield (unwind the staked part if it is negative two weeks running) and claim pool rewards`, tx: 1, minutes: 5 },
        exit: { how: 'unstake (mind any cooldown) and redeem or sell the dollar token for USDC', tx: 3, wait: 'staked versions often carry a 7-day cooldown' },
      };
    case 'chain':
      return {
        asset: 'USDC',
        setup: [
          step(`Swap ${usd(a)} into ${native} and stake it with a validator charging 10% commission or less, or into ${N} native staking module.`, a, 3 * gas + a * 0.001, `${t(3)} plus ~0.1% swap fee`, 15),
          step(`Use two or three of the chain's main applications with the other ${usd(b)} (a swap, a lend, a pool), so the address shows ecosystem use as well as stake.`, b, 6 * gas, t(6), 30),
        ],
        weekly: { act: `claim and restake staking rewards and make one transaction in an application you have not used yet`, tx: 2, minutes: 10 },
        exit: { how: 'unstake (an unbonding wait applies) and withdraw the application positions', tx: 4, wait: 'unbonding commonly takes 7 to 21 days' },
      };
    case 'btc-staking':
      return {
        asset: 'BTC',
        setup: [
          step(`Stake or delegate ${usd(a)} of BTC through ${name} on ${chain}, after reading its lock and unbonding period.`, a, 3 * gas, t(3), 15),
          step(`Use the receipt token it issues (if any) in one lending market or pool on ${chain}; keep ${usd(b)} of BTC in reserve to add after the first week.`, b, 2 * gas, t(2), 10),
        ],
        weekly: { act: `claim staking rewards and check the receipt token still trades within 1% of BTC`, tx: 1, minutes: 5 },
        exit: { how: 'unwind the receipt-token position, then unstake (the protocol\'s unbonding period applies)', tx: 3, wait: 'unbonding commonly takes 7 days or more' },
      };
    case 'staking-pool':
      return {
        asset: native,
        setup: [
          step(`Delegate ${usd(cap)} of ${native} to one of ${N} pools on ${chain}; choose a pool under its saturation cap so rewards are not diluted.`, cap, 2 * gas, t(2), 10),
          step(`Vote once in the pool's governance if it runs proposals, which pre-token programs often credit.`, 0, gas, t(1), 10),
        ],
        weekly: { act: `check the pool is still under its cap and producing blocks, and claim rewards if they do not auto-compound`, tx: 1, minutes: 5 },
        exit: { how: 'undelegate and withdraw', tx: 2 },
      };
    case 'lightning':
      return {
        asset: 'BTC',
        setup: [
          step(`Run a Lightning wallet or node and open a ${usd(a)} channel to a well-connected routing node.`, a, 1 * gas, `one on-chain channel open at ~${usd(gas)}`, 45),
          step(`Keep ${usd(b)} of BTC on-chain to rebalance the channel (a loop-out or a second channel) when it drains to one side.`, b, 0, 'no fee until used', 5),
        ],
        weekly: { act: `make three Lightning payments through the channel (off-chain, a few sats each) and check its balance stays within 20/80`, tx: 0, fee: 0.05, feeNote: '~$0.05 a week in routing fees', minutes: 5 },
        exit: { how: 'close the channel cooperatively', tx: 1, wait: 'a forced close locks funds for about two weeks' },
      };
    case 'insurance':
      return {
        asset: 'USDC',
        setup: [
          step(`Buy ${usd(cap)} of cover from ${name} on ${chain} for 90 days, on a protocol you already have money in.`, 0, cap * 0.025 * (90 / 365) + 2 * gas, `premium ~2.5%/yr for 90 days = ${usd(cap * 0.025 * (90 / 365))} plus ${t(2)}`, 15),
          step(`Deposit ${usd(cap)} into its underwriting or capital pool to earn the premiums cover buyers pay, after reading its claims and lock rules.`, cap, 2 * gas, t(2), 10),
        ],
        weekly: { act: `check open claims against the pool and claim premium income`, tx: 1, minutes: 5 },
        exit: { how: 'request withdrawal from the capital pool (a notice period usually applies)', tx: 2, wait: 'capital pools often require 7 to 30 days notice' },
      };
    case 'vote-incentives':
      return {
        asset: native,
        setup: [
          step(`Lock ${usd(a)} of ${native} into ${N} vote-escrow, choosing the shortest lock that earns full voting weight.`, a, 2 * gas, t(2), 10),
          step(`Deposit the other ${usd(b)} of ${native} into its earn vault so the wallet shows deposit as well as votes.`, b, 2 * gas, t(2), 5),
        ],
        weekly: { act: `vote for the gauge paying the most incentive per vote this epoch and claim last epoch's incentives`, tx: 2, minutes: 5 },
        exit: { how: 'withdraw the earn vault; the lock releases when it expires', tx: 2, wait: 'locked funds stay until the lock expires' },
      };
    case 'cedefi':
      return {
        asset: 'USDC',
        setup: [
          step(`Open ${N} product on ${chain}; check its custody partner, KYC needs and redemption time before depositing.`, 0, 0, 'free to read', 20),
          step(`Deposit ${usd(a)} of the accepted asset into its main earn product.`, a, 2 * gas, t(2), 10),
          step(`Redeem ${usd(Math.min(b, 100))} within the first week to test the exit path, keeping the rest of ${usd(b)} as a later top-up.`, b, 2 * gas, t(2), 10),
        ],
        weekly: { act: `check the published reserve or yield report and top up by ${usd(Math.round(b / 4))} if it is in order`, tx: 1, minutes: 5 },
        exit: { how: 'request redemption', tx: 1, wait: 'custodial redemptions can take a few days' },
      };
    default:
      return {
        asset: 'USDC',
        setup: [
          step(`Open ${name} on ${chain} and deposit ${usd(a)} into its largest product by deposits, after reading its withdrawal terms.`, a, 2 * gas, t(2), 15),
          step(`Use a second product of ${name} with the other ${usd(b)}, so the wallet shows more than one kind of activity.`, b, 2 * gas, t(2), 10),
        ],
        weekly: { act: `make one top-up or claim-and-redeposit`, tx: 1, minutes: 5 },
        exit: { how: 'withdraw both positions', tx: 2 },
      };
  }
}

/** The whole plan for one protocol. */
export function farmPlan(p: Protocol, horizonDays: number): Plan {
  const chain = farmChain(p);
  const { gas, native } = chainCost(chain);
  const pb = (p.category !== null ? PLAYBOOK[p.category] : undefined) ?? 'generic';
  const hold = horizonDays;
  const weeks = Math.round(hold / 7);
  // Size capital first from the gas the plan will burn (about 12 setup and exit tx plus 2 a week).
  const cap = capitalFor(p.tvl_usd, (12 + 2 * weeks) * gas);
  const bk = book(pb, { name: p.name, chain, gas, native, cap, weeks });
  const N = poss(p.name);
  const ch = p.change_7d;
  const coin = bk.asset === 'USDC' ? 'USDC' : bk.asset;
  const onChain = bk.asset === 'BTC' && chain === 'Bitcoin';
  const fund = step(
    `Fund a fresh wallet on ${chain}: withdraw ${usd(cap)} of ${coin} from an exchange straight to ${chain}` +
      (native === bk.asset ? '.' : `, plus about ${usd(Math.max(1, 15 * gas))} of ${native} for gas.`),
    cap,
    onChain ? gas : Math.max(1, gas),
    onChain ? `one on-chain withdrawal, ~${usd(gas)}` : `exchange withdrawal fee, ~${usd(Math.max(1, gas))}`,
    15,
    onChain ? '15 min, ~1 h to confirm' : '15 min',
  );
  const w = bk.weekly;
  const weeklyCost = weeks * (w.tx * gas + (w.fee ?? 0));
  const weeklyNote = [w.tx > 0 ? `${w.tx * weeks} tx over ${weeks} weeks at ~${gas < 0.01 ? 'under $0.01' : usd(gas)}` : '', w.feeNote ?? ''].filter(Boolean).join(', ');
  const routine = step(`Every week for ${weeks} weeks: ${w.act}.`, 0, weeklyCost, `${weeklyNote}; ${usd(weeklyCost)} over the plan`, w.minutes * weeks, `${w.minutes} min a week, ${mins(w.minutes * weeks)} in all`);
  const exit = step(
    `Hold for ${hold} days, then ${bk.exit.how}. Exit early if ${N} TVL falls 20% or more in a week (last week: ${ch === null ? 'not reported' : `${ch > 0 ? '+' : ''}${ch.toFixed(1)}%`}) or withdrawals pause.` +
      (bk.exit.wait ? ` Allow for the wait: ${bk.exit.wait}.` : ''),
    0,
    bk.exit.tx * gas,
    `exit ${txCost(bk.exit.tx, gas, chain)}`,
    15,
    `${hold} days, 15 min to exit`,
  );
  const log = step(
    `Log every transaction hash, amount and date, and once a month check ${N} own points or rewards page, opened from the address you bookmarked on day one.`,
    0,
    0,
    'free',
    10 * Math.max(1, Math.round(hold / 30)),
    `10 min a month`,
  );
  const steps = [fund, ...bk.setup, routine, exit, log];
  const total_cost_usd = Math.round(steps.reduce((n, s) => n + s.cost_usd, 0) * 100) / 100;
  const total_minutes = steps.reduce((n, s) => n + s.minutes, 0);
  const weekly_cost = Math.round((w.tx * gas + (w.fee ?? 0)) * 1e4) / 1e4;
  const monthly = log.minutes / Math.max(1, weeks);
  return {
    chain,
    gas,
    native,
    capital: cap,
    hold_days: hold,
    playbook: pb,
    steps,
    total_cost_usd,
    total_minutes,
    oneoff_cost: Math.round((total_cost_usd - routine.cost_usd) * 100) / 100,
    oneoff_minutes: total_minutes - routine.minutes - log.minutes,
    weekly_cost,
    weekly_minutes: Math.round((w.minutes + monthly) * 100) / 100,
  };
}

/** A step as board.json carries it: the action, then capital, cost and time, 20..600 characters. */
export function stepLine(s: Step, i: number): string {
  const cap = s.capital > 0 ? ` Capital: ${usd(s.capital)}.` : '';
  const line = `${i + 1}. ${s.act}${cap} Cost: ${s.cost}. Time: ${s.time}.`;
  return line.length > 600 ? `${line.slice(0, 597)}...` : line;
}
