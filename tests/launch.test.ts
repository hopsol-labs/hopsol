import { expect, test } from "bun:test";
import { contact, join } from "../web/server/launch";
const U = "https://site.test/launch", post = (body: string, origin = "https://site.test") => new Request(U, { method: "POST", headers: { origin }, body });
test("tidies handles and emails, refuses the rest", () => {
  for (const x of ["@Some_One", "some_one", " https://x.com/Some_One?s=21 ", "twitter.com/some_one/"]) expect(contact(x)).toBe("@some_one");
  expect(contact(" A.b+c@Mail.Example.com ")).toBe("a.b+c@mail.example.com");
  for (const x of ["", "@", "two words", "a@b", "<b>@x.com", "sixteen_letters_", "a@b.com, c@d.com", null, 7, {}]) expect(contact(x)).toBeNull();
});
test("saves only good requests from the site itself", async () => {
  const kept = new Map<string, string>(), store = { put: async (k: string, v: string) => void kept.set(k, v) }, code = async (r: Request, s: any = store) => (await join(r, s)).status;
  expect(await code(post('{"who":"@me"}'))).toBe(200); expect(await code(post('{"who":"ME"}'))).toBe(200); expect([...kept.keys()]).toEqual(["@me"]);
  expect(await code(post('{"who":"@me"}', "https://other.test"))).toBe(403); expect(await code(new Request(U))).toBe(405);
  expect(await code(post("nope"))).toBe(400); expect(await code(post("null"))).toBe(400); expect(await code(post('{"who":"a b"}'))).toBe(400); expect(await code(post("x".repeat(500)))).toBe(413);
  expect(await code(post('{"who":"@me"}'), undefined)).toBe(200); expect((await join(post('{"who":"@me"}'), undefined)).status).toBe(503);
  expect(await code(post('{"who":"@me"}'), { put: async () => { throw new Error("full"); } })).toBe(503); expect(kept.size).toBe(1);
});
