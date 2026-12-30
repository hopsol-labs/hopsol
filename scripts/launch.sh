#!/bin/zsh
# Puts hopSOL on mainnet, step by step. Without --live it only shows the cost and sends nothing.
#   scripts/launch.sh [--live] [--cap 10]   (no deposit limit unless you give one)
# Safe to run again: steps that are done are skipped.
export NO_COLOR=1; unset FORCE_COLOR # plain numbers, also in a real terminal
set -e; cd "$(dirname "$0")/.."
LIVE=""; CAP=none; while [ $# -gt 0 ]; do case $1 in --live) LIVE=--live;; --cap) CAP=$2; shift;; *) echo "unknown: $1"; exit 2;; esac; shift; done
export RPC_URL="${RPC_URL:-$(sed -n 's/^RPC_UPSTREAM=//p' web/.env.local | tr -d '\"')}" ADMIN_KEY=.keys/mainnet-admin.json PROGRAM_KEY=.keys/program.json SO=target/launch/hopsol.so
KEEPER=6DwqkGXBDVeXKjGvHxdLtqpjokJD8uxoREoNRoYZMaRX WANT=eca4f307ec0797b82622559cf972fab9eae29796a8870a3c7d7cca8f9f02d0a4
[ "$(shasum -a 256 $SO | cut -c1-64)" = $WANT ] || { echo "This is not the file that was tested. Stopping."; exit 1; }
state() { bun -e 'import {Connection,Keypair} from "@solana/web3.js"; import {PROGRAM_DATA,loadVault} from "./sdk/client";
  const c=new Connection(process.env.RPC_URL!,"confirmed"); if((await c.getGenesisHash())!=="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("not mainnet");
  const me=Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json())).publicKey, so=Buffer.from(await Bun.file(process.env.SO!).bytes()), a=await c.getAccountInfo(PROGRAM_DATA), v=a?await loadVault(c):null;
  console.log([a?(a.data.subarray(45,45+so.length).equals(so)?"same":"other"):"none", v?"vault":"novault", v?.vault.pools.length??0, me.toBase58(), (await c.getBalance(me))/1e9].join(" "));'; }
read PROG VAULT POOLS ME BAL <<< "$(state)"
echo "wallet $ME holds $BAL SOL | program: $PROG | $VAULT | pools: $POOLS"
[ "$PROG" = other ] && { echo "A different program is already there. Stopping."; exit 1; }
if [ -z "$LIVE" ]; then bun scripts/deploy.ts; echo "Nothing was sent. Add --live to launch. Deposit limit in SOL: $CAP."; exit 0; fi
[ "$PROG" = none ] && { (( BAL >= 0.17 )) || { echo "Send at least 0.2 SOL to $ME first."; exit 1; }; bun scripts/deploy.ts --live; sleep 15; read PROG VAULT POOLS ME BAL <<< "$(state)"; [ "$PROG" = same ] || { echo "The program on chain is not the tested file. Stopping."; exit 1; }; }
[ "$VAULT" = novault ] && { bun scripts/admin.ts init $KEEPER $ME --live; sleep 5; }
[ "$CAP" = none ] || bun scripts/admin.ts cap $CAP --live
# Deposits stay shut until every pool is listed: a pool added after the first deposit would have to wait 24 hours.
if (( POOLS < $(bun -e 'import {POOLS} from "./sdk/pools"; console.log(String(POOLS.length))') )); then
  bun scripts/admin.ts pause --live; sleep 3; bun scripts/admin.ts add-pools --live; sleep 5
fi
bun scripts/admin.ts unpause --live
# 0.05 SOL so the bot can pay network fees
KEEPER=$KEEPER bun -e 'import {Connection,Keypair,PublicKey,SystemProgram,Transaction,sendAndConfirmTransaction} from "@solana/web3.js";
  const c=new Connection(process.env.RPC_URL!,"confirmed"), me=Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json())), to=new PublicKey(process.env.KEEPER!);
  if((await c.getBalance(to))<2e7) console.log("bot funded", await sendAndConfirmTransaction(c,new Transaction().add(SystemProgram.transfer({fromPubkey:me.publicKey,toPubkey:to,lamports:5e7})),[me]));'
sleep 3; state; echo "Launched. Deposits are open and every pool is ready."
