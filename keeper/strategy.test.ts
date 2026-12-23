import { expect, test } from "bun:test";
import { decide, steadyApy } from "./strategy";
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
