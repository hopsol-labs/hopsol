import { useState } from "react";
import { contact } from "../server/launch";

/** Asks for an X handle or email, to tell people when hopSOL opens. */
export function Launch() {
  const [who, setWho] = useState(""), [s, set] = useState<"" | "busy" | "done" | "wrong" | "failed">("");
  async function send() {
    if (!contact(who)) return set("wrong");
    set("busy");
    try { const r = await fetch("/launch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ who }) }); set(r.ok ? "done" : "failed"); } catch { set("failed"); }
  }
  return (
    <form className="launch" onSubmit={(e) => { e.preventDefault(); if (s !== "busy") send(); }}>
      {s === "done" ? <p role="status">You're on the list. We'll tell you when hopSOL opens.</p> : <>
        <label htmlFor="who">Want to know when it opens?</label>
        <div><input id="who" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={120} placeholder="X handle or email" value={who} aria-invalid={s === "wrong"} aria-describedby="who-note" onChange={(e) => { setWho(e.target.value); set(""); }} /><button disabled={s === "busy" || !who.trim()}>{s === "busy" ? "Saving" : "Tell me"}</button></div>
        <p id="who-note" role="status">{s === "wrong" ? "That doesn't look like an X handle or an email." : s === "failed" ? "Couldn't save that. Try again in a minute." : "Used once, for the launch. Never shared."}</p></>}
    </form>
  );
}
