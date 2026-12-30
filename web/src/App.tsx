import { useWallet } from "@solana/wallet-adapter-react";
import { FOUND, POOLS } from "../../sdk/pools";
import { valueOf } from "../../sdk/client";
import { solFor } from "../../sdk/flows";
import { Launch } from "./Launch";
import { Money } from "./Money";
import { TEST } from "./net";
import { fmt, useVault, useYields } from "./data";

const LOW = 4, HIGH = 6.5; // axis of the yields picture, in % a year
const at = (x: number) => `${Math.min(100, Math.max(0, ((x - LOW) / (HIGH - LOW)) * 100))}%`;

export function App() {
  const v = useVault(), y = useYields(), w = useWallet();
  const snap = v.live.state === "live" ? v.live.snap : null;
  const rows = POOLS.map((p) => ({ ...p, apy: y.apy[p.symbol] ?? null })).sort((a, b) => (b.apy ?? 0) - (a.apy ?? 0)), rated = rows.filter((r) => r.apy !== null), waiting = rows.filter((r) => r.apy === null);
  const held = new Set(TEST ? [] : snap?.vault.pools.filter((p) => p.balance > 0n).map((p) => p.mint.toBase58()));
  const here = (m: string) => (held.size ? held.has(m) : m === rows[0]!.mint);
  const inf = y.apy.INF;
  return (
    <>
      <section className="hero">
        <header>
          <a className="name" href="/">hopSOL</a>
          <nav aria-label="Page"><a href="#pools">Pools</a><a href="#how">How it works</a><a href="#risks">Risks</a></nav>
          <button id="sound" type="button" aria-pressed="false" aria-label="Sound"><span className="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span className="word">Sound</span></button>
          {w.publicKey && v.shares !== null && <span className="mine" title={snap ? `Worth ${fmt(solFor(snap, v.shares))} SOL` : undefined}><img src="/token.png" alt="" width="26" height="26" /><b>{fmt(v.shares, v.shares < 100_000_000_000n ? 4 : v.shares < 1_000_000_000_000n ? 1 : 0)}</b> <span>hopSOL</span></span>}
          {w.publicKey && <button className="who" onClick={() => w.disconnect()} title="Disconnect">{w.publicKey.toBase58().slice(0, 4)}…<span className="end">{w.publicKey.toBase58().slice(-4)}</span></button>}
        </header>
        <main id="top">
          <h1>Your SOL, hopping to better yield</h1>
          <p className="lead">Deposit SOL and hold hopSOL. It sits in a strong Solana staking pool and hops to a better one only when the extra yield clearly beats the cost of moving.</p>
          <Money v={v} />
          {(TEST || v.live.state === "unlaunched") && <Launch />}
        </main>
      </section>

      <section className="pools" id="pools">
        <div className="wrap">
          <h2>Where the yield is now</h2>
          <p>Average yearly yield over the last 30 days. {held.size ? "The glowing coin is where hopSOL is today." : "The glowing coin is where hopSOL would be today."}</p>
          <ul>
            {rated.map((p) => {
              const i = snap?.vault.pools.findIndex((x) => x.mint.toBase58() === p.mint) ?? -1;
              return (
                <li key={p.symbol} className={here(p.mint) ? "here" : ""}>
                  <span className="pool">{p.name} <small>{p.symbol}</small>{snap && i >= 0 && snap.vault.pools[i]!.balance > 0n && <em>{fmt(valueOf(snap.rates[i]!, snap.vault.pools[i]!.balance), 2)} SOL held</em>}</span>
                  <span className="stem" aria-hidden="true"><i style={{ width: p.apy === null ? 0 : at(p.apy) }}><img src={`/pools/${p.symbol}.webp`} alt="" width="40" height="40" /></i></span>
                  <strong>{p.apy === null ? "No data" : `${p.apy.toFixed(2)}%`}</strong>
                  {here(p.mint) && <span className="sr">{held.size ? "hopSOL is here" : "hopSOL would be here"}</span>}
                </li>
              );
            })}
          </ul>
          <h3>Listed, waiting for history</h3>
          <p>These {waiting.length} pass our checks too, but nobody publishes their yields yet. The bot records them every day and can use them after 30 days.</p>
          <ul className="waiting">{waiting.map((p) => <li key={p.symbol} className={held.has(p.mint) ? "here" : ""}><img src={`/pools/${p.symbol}.webp`} alt="" width="32" height="32" loading="lazy" /><span>{p.name}</span></li>)}</ul>
          <p className="fine">Solana has {FOUND.total.toLocaleString("en-US")} staking pools. We list the ones that hold at least 10,000 SOL, pay holders at least 90% of rewards, cannot be frozen, and cost 0.25% or less to swap 1,000 SOL in and out.</p>
          <p className="fine">Lines start at {LOW}%, not at zero, so the gaps look bigger than they are. Yields from <a href="https://defillama.com/yields?chain=Solana" target="_blank" rel="noreferrer">DefiLlama</a>, {new Date(y.asOf).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.</p>
          <div className="proof">
            <h2>Does hopping beat staying put?</h2>
            <p>Sometimes. We replayed our rule on real yields from 21 March to 22 December 2026, charging 0.11% for every hop.</p>
            <dl>
              <div><dd>5.73%</dd><dt>hopSOL's rule</dt></div>
              <div><dd>5.21%</dd><dt>Holding jitoSOL</dt></div>
              <div><dd>5.74%</dd><dt>Holding INF, Sanctum's basket</dt></div>
            </dl>
            <p>It beat the largest staking token and matched INF{inf ? `, which pays ${inf.toFixed(2)}% today` : ""}. It hopped once. We picked the pools knowing how they did, which flatters the result. This is a simulation, not a record of real results, and the past does not promise the future.</p>
          </div>
        </div>
      </section>

      <section className="how" id="how">
        <div className="wrap">
          <h2>How it works</h2>
          <div className="cols">
            <article><h3>You hold hopSOL</h3><p>Your balance stays the same. Each hopSOL becomes worth more SOL as staking rewards come in.</p></article>
            <article><h3>It hops with care</h3><p>A bot compares 30-day averages and checks the real swap price first. The expected gain over 90 days must be at least 1.5 times the cost.</p></article>
            <article><h3>You leave when you like</h3><p>Withdraw to SOL in one click. If the swap is unavailable, take your share of the staking tokens directly. Pausing hopSOL cannot stop that.</p></article>
          </div>
          <h2 id="risks">What can go wrong</h2>
          <ul className="risks">
            <li><b>The code has not been audited.</b> A bug could lose your money. Don't deposit what you can't afford to lose.</li>
            <li><b>Hops cost money.</b> The program refuses any hop that loses more than its limit, which can never be set above 0.5%. A hop can still turn out to be a bad call.</li>
            <li><b>Staking tokens can trade below their value.</b> In a panic, turning them into SOL may cost more than usual.</li>
            <li><b>People run this.</b> The team can add pools after a 24-hour wait and can upgrade the program. The bot can only swap between listed pools. It cannot take funds out.</li>
          </ul>
        </div>
        <footer className="wrap"><span className="name">hopSOL</span><span>Not financial advice.</span></footer>
      </section>
    </>
  );
}
