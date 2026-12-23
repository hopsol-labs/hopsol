import { expect, test } from "bun:test";
import { decide, steadyApy, fitsBudget, heading } from "./strategy";
const flat = (x: number, n = 30) => Array(n).fill(x);
test("one freak day does not move the average", () => expect(steadyApy([...flat(5, 29), 90], 30)).toBeCloseTo(5));
test("too little history means no opinion", () => expect(steadyApy(flat(5, 10), 30)).toBeNull());
test("small leads are not worth a hop", () => expect(decide("a", { a: 5, b: 5.3 }, 11).hop).toBe(false));
test("big leads are", () => expect(decide("a", { a: 4.5, b: 5.5 }, 11)).toMatchObject({ hop: true, to: "b" }));
test("an expensive route stops the same hop", () => expect(decide("a", { a: 4.5, b: 5.5 }, 20).hop).toBe(false));
test("never leaves a pool it has no data for", () => expect(decide("x", { a: 9 }, 1).hop).toBe(false));

test("our own rate record gives a yield only once it is 30 days old", async () => {
  const { recordedApy } = await import("./rates"); const at = new Date("2027-02-01T12:00:00Z");
  expect(recordedApy({ "2027-02-01": 1.1, "2027-01-20": 1.09 }, 30, at)).toBeNull(); expect(recordedApy(undefined, 30, at)).toBeNull();
  expect(recordedApy({ "2027-02-01": 1.05 ** (30 / 365), "2027-01-02": 1 }, 30, at)!).toBeCloseTo(5, 6);
});

test("deposits never stay pointed at a pool the vault is not in", () => {
  expect(heading(1, 0, true, 0)).toEqual({ reopen: 1, to: 0, finishing: false }); // hop done, second step lost, and going back is not worth it
  expect(heading(1, 0, false, null).reopen).toBe(1); // even with no yield data at all
  expect(heading(1, 1, true, 2)).toEqual({ reopen: null, to: 2, finishing: false });
  expect(heading("empty", 0, true, 2)).toEqual({ reopen: null, to: 2, finishing: false });
});
test("a half finished move goes on to the same pool, with or without fresh yields", () => {
  expect(heading("split", 1, true, 2)).toEqual({ reopen: null, to: 1, finishing: true });
  expect(heading("split", 1, true, null).to).toBe(1);
  expect(heading("split", 1, false, 2).to).toBe(2); // unless that pool was switched off meanwhile
});
test("the bot counts the epoch budget like the program", () => {
  expect(fitsBudget(4n, 1000n, 0n, 40)).toBe(false); expect(fitsBudget(3_999_999n, 1_000_000_000n, 0n, 40)).toBe(true);
  expect(fitsBudget(2n, 1000n, 2_500_000n, 40)).toBe(false); expect(fitsBudget(0n, 1000n, 4_000_000n, 40)).toBe(true);
});
