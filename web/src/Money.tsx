import { useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { confirmed, depositSol, sharesFor, solFor, withdrawSol, withdrawTokens, type Plan } from "../../sdk/flows";
import { errorIn, loadVault } from "../../sdk/client";
import { depositTest, withdrawTest } from "../../sdk/devnet";
import { TEST } from "./net";
import { exact, fmt, parseAmount, type useVault } from "./data";

type Status = { kind: "idle" } | { kind: "busy"; text: string } | { kind: "done"; text: string; sig: string } | { kind: "error"; text: string; tokens?: boolean };
const KEEP = 20_000_000n; // leave a little SOL for network fees and account rent

function explain(e: unknown): string {
  const t = String((e as any)?.message ?? e);
  if (/reject|declined|denied/i.test(t)) return "You cancelled it in your wallet. Nothing was sent.";
  if (/StalePool/.test(t)) return "A new Solana epoch just began and the staking pools are still updating. Try again in a few minutes.";
  if (/CapReached/.test(t)) return "The vault is full for now. Try a smaller amount.";
  if (/Rebalancing/.test(t)) return "The vault is moving between pools. Deposits open again when it has finished. You can still withdraw.";
  if (/Paused/.test(t)) return "Deposits are paused. You can still withdraw.";
  if (/Slippage|0x1771|WrongAccounts/.test(t)) return "The price or the pool changed while you were confirming. Nothing moved. Try again.";
  if (/TooSmall/.test(t)) return "That amount is too small.";
  if (/insufficient|0x1\b/i.test(t)) return "There is not enough SOL in your wallet for this and the network fee.";
  return t.length < 140 ? t : "Solana refused the transaction. Nothing moved. Try again in a minute.";
}

export function Money({ v }: { v: ReturnType<typeof useVault> }) {
  const { connection } = useConnection(), w = useWallet();
  const [side, setSide] = useState<"in" | "out">("in"), [text, setText] = useState(""), [status, setStatus] = useState<Status>({ kind: "idle" });
  const picker = useRef<HTMLDialogElement>(null);
  const snap = v.live.state === "live" ? v.live.snap : null;
  const amount = parseAmount(text), balance = side === "in" ? v.sol : v.shares;
  const max = balance === null ? null : side === "in" ? (balance > KEEP ? balance - KEEP : 0n) : balance;
  const out = amount === null ? null : snap ? (side === "in" ? sharesFor(snap, amount) : solFor(snap, amount)) : amount;
  const busy = status.kind === "busy";
  useEffect(() => { if (w.connected) picker.current?.close(); }, [w.connected]);

  async function run(tokens = false) {
    if (!amount || !w.publicKey || !w.signTransaction) return;
    try {
      setStatus({ kind: "busy", text: "Finding the best price" });
      const s = await loadVault(connection); if (!s) throw new Error("hopSOL is not live on this network.");
      const plan: Plan = TEST ? await (side === "in" ? depositTest : withdrawTest)(connection, s, w.publicKey, amount) : side === "in" ? await depositSol(connection, s, w.publicKey, amount) : tokens ? await withdrawTokens(connection, s, w.publicKey, amount) : await withdrawSol(connection, s, w.publicKey, amount);
      const sim = await connection.simulateTransaction(plan.tx, { sigVerify: false });
      if (sim.value.err) throw new Error(errorIn(sim.value.logs) ?? JSON.stringify(sim.value.err));
      setStatus({ kind: "busy", text: "Confirm in your wallet" });
      const signed = await w.signTransaction(plan.tx);
      setStatus({ kind: "busy", text: "Sending to Solana" });
      const sig = await connection.sendRawTransaction(signed.serialize());
      await confirmed(connection, sig, plan.lastValidBlockHeight);
      setStatus({ kind: "done", sig, text: side === "in" ? `Deposited ${fmt(amount)} SOL` : plan.outIsSol ? `Withdrew at least ${fmt(plan.minOut)} SOL` : "Withdrew. The staking tokens are in your wallet" });
      setText(""); v.refresh();
    } catch (e) { setStatus({ kind: "error", text: explain(e), tokens: side === "out" && /Jupiter|route/.test(String(e)) }); }
  }

  let label = side === "in" ? "Deposit" : "Withdraw", off = busy, act: () => void = () => run();
  if (v.live.state === "loading") { label = "Loading"; off = true; }
  else if (v.live.state === "offline") { label = "Retry"; act = v.refresh; }
  else if (v.live.state === "unlaunched") { label = "Not live yet"; off = true; }
  else if (!w.connected) { label = w.connecting ? "Connecting" : "Connect wallet"; off = w.connecting; act = () => picker.current?.showModal(); }
  else if (!amount) { label = "Enter an amount"; off = true; }
  else if (max !== null && amount > max) { label = side === "in" ? "Not enough SOL" : "Not enough hopSOL"; off = true; }
  if (busy) label = (status as any).text;
  const swap = (s: "in" | "out") => { setSide(s); setText(""); setStatus({ kind: "idle" }); };

  return (
    <form className="money" onSubmit={(e) => { e.preventDefault(); if (!off) act(); }}>
      {TEST && <p className="test"><b>Test network.</b> This SOL has no value. Get some free from <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">the Solana faucet</a>, and turn on Testnet Mode in your wallet's developer settings. <a href="/app/">Leave the test</a></p>}
      <div className="sides" role="group" aria-label="Deposit or withdraw">
        <button type="button" aria-pressed={side === "in"} onClick={() => swap("in")} disabled={busy}>Deposit</button>
        <button type="button" aria-pressed={side === "out"} onClick={() => swap("out")} disabled={busy}>Withdraw</button>
      </div>
      <label htmlFor="amount">{side === "in" ? "You deposit" : "You return"}</label>
      <div className="field">
        <input id="amount" inputMode="decimal" autoComplete="off" placeholder="0" value={text} disabled={busy} aria-invalid={!!text && amount === null} onChange={(e) => { if (/^[\d.,]*$/.test(e.target.value)) setText(e.target.value); setStatus({ kind: "idle" }); }} />
        <span>{side === "in" ? "SOL" : "hopSOL"}</span>
      </div>
      <p className="under">{balance === null ? <span /> : <><span>You have {fmt(balance)}</span><button type="button" onClick={() => setText(exact(max!))} disabled={busy || !max}>Use max</button></>}</p>
      <dl>
        <div><dt>You get about</dt><dd>{out === null ? "0" : fmt(out)} {side === "in" ? "hopSOL" : "SOL"}</dd></div>
        <div><dt>Fee on gains</dt><dd>{snap ? `${snap.vault.config.feeBps / 100}%` : "0%"}</dd></div>
        {snap && v.shares ? <div><dt>Your hopSOL is worth</dt><dd>{fmt(solFor(snap, v.shares))} SOL</dd></div> : null}
      </dl>
      <button className="go" disabled={off}>{label}</button>
      <div className="note" role="status" aria-live="polite">
        {v.live.state === "unlaunched" && <p>hopSOL has not launched on Solana yet. {TEST ? "Try again later." : <a href="/app/?net=devnet">Try it with free test SOL</a>}</p>}
        {v.live.state === "offline" && <p>Can't reach Solana right now. Your funds are not affected.</p>}
        {status.kind === "done" && <p>{status.text}. <a href={`https://solscan.io/tx/${status.sig}${TEST ? "?cluster=devnet" : ""}`} target="_blank" rel="noreferrer">See it on Solscan</a></p>}
        {status.kind === "error" && <p>{status.text} {status.tokens && <button type="button" onClick={() => run(true)}>Withdraw the staking tokens instead</button>}</p>}
      </div>
      <dialog ref={picker} aria-labelledby="pick" onClick={(e) => { if (e.target === picker.current) picker.current?.close(); }}>
        <h2 id="pick">Connect a wallet</h2>
        {w.wallets.length === 0 && <p>No Solana wallet found in this browser. <a href="https://phantom.com/download" target="_blank" rel="noreferrer">Get Phantom</a>, then reload this page.</p>}
        {w.wallets.map((x) => <button type="button" key={x.adapter.name} onClick={() => { w.select(x.adapter.name); }}><img src={x.adapter.icon} alt="" width="28" height="28" />{x.adapter.name}</button>)}
        <button type="button" className="close" onClick={() => picker.current?.close()}>Close</button>
      </dialog>
    </form>
  );
}
