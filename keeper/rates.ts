/** Our own record of what each staking token is worth, one line a day, for pools nobody publishes yields for. */
import { valueOf, type Rate } from "../sdk/client";
export type Log = Record<string, Record<string, number>>; // mint -> day -> SOL per token
const day = (d: Date) => d.toISOString().slice(0, 10), PATH = process.env.RATES_FILE ?? "keeper/rates.json";
export async function record(now: { mint: string; rate: Rate }[], at = new Date()): Promise<Log> {
  const f = Bun.file(PATH), log: Log = (await f.exists()) ? await f.json() : {};
  for (const { mint, rate } of now) (log[mint] ??= {})[day(at)] = Number(valueOf(rate, 10n ** 15n)) / 1e15;
  await Bun.write(PATH, JSON.stringify(log, null, 1));
  return log;
}
/** Yearly yield from the growth over the last `days`, or null until there is a record that old. */
export function recordedApy(days: Record<string, number> | undefined, lookback: number, at = new Date()): number | null {
  const now = days?.[day(at)]; if (!now) return null;
  for (let back = lookback; back <= lookback + 5; back++) {
    const then = days![day(new Date(at.getTime() - back * 864e5))];
    if (then) return ((now / then) ** (365 / back) - 1) * 100;
  }
  return null;
}
