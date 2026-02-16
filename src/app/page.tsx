"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Pusher, { Channel } from "pusher-js";
import { encryptMsg, decryptMsg } from "../lib/crypto";

type MsgStatus = "pending" | "ok" | "fail";
interface Msg { id: string; sender: string; cipher: string; plain?: string; status: MsgStatus; ts: number; me: boolean; }

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function genCode() {
  let s = "";
  for (let i = 0; i < 8; i++) { if (i === 4) s += "-"; s += CHARS[Math.floor(Math.random() * CHARS.length)]; }
  return s;
}
function genName() {
  const w = ["ANON","GHOST","NULL","VOID","ZERO","ROOT","CORE","NODE"];
  return w[Math.floor(Math.random() * w.length)] + Math.floor(1000 + Math.random() * 9000);
}
const fmt = (ts: number) => new Date(ts).toLocaleTimeString("en-GB", { hour12: false });

const LOGO = `
 ████████╗███████╗██████╗ ███╗   ███╗
 ╚══██╔══╝██╔════╝██╔══██╗████╗ ████║
    ██║   █████╗  ██████╔╝██╔████╔██║
    ██║   ██╔══╝  ██╔══██╗██║╚██╔╝██║
    ██║   ███████╗██║  ██║██║ ╚═╝ ██║
    ╚═╝   ╚══════╝╚═╝  ╚═╝╚═╝     ╚═╝
 ██████╗██╗  ██╗ █████╗ ████████╗
██╔════╝██║  ██║██╔══██╗╚══██╔══╝
██║     ███████║███████║   ██║
██║     ██╔══██║██╔══██║   ██║
╚██████╗██║  ██║██║  ██║   ██║
 ╚═════╝╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝`.trim();

export default function App() {
  // ── Hydration-safe: no random values on server ──────────────
  const [mounted, setMounted] = useState(false);
  const [myCode,  setMyCode]  = useState("");
  const [myName,  setMyName]  = useState("");

  const [alias,   setAlias]   = useState("");
  const [joinVal, setJoinVal] = useState("");
  const [joinErr, setJoinErr] = useState("");
  const [copied,  setCopied]  = useState(false);

  const [screen,  setScreen]  = useState<"lobby"|"room">("lobby");
  const [room,    setRoom]    = useState("");
  const [msgs,    setMsgs]    = useState<Msg[]>([]);
  const [txt,     setTxt]     = useState("");
  const [sending, setSending] = useState(false);
  const [conn,    setConn]    = useState<"connecting"|"on"|"err">("connecting");
  const [err,     setErr]     = useState("");

  const pusherRef = useRef<Pusher | null>(null);
  const chanRef   = useRef<Channel | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef  = useRef<HTMLInputElement>(null);
  const nameRef   = useRef(""); // always-current name, safe inside Pusher callbacks

  // ── Client-only init ────────────────────────────────────────
  useEffect(() => {
    const code = genCode();
    const name = genName();
    setMyCode(code);
    setMyName(name);
    nameRef.current = name;
    setMounted(true);
  }, []);

  useEffect(() => { nameRef.current = alias.trim() || myName; }, [alias, myName]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);
  useEffect(() => () => { pusherRef.current?.disconnect(); }, []);

  const name = alias.trim() || myName;

  // ── Join room ───────────────────────────────────────────────
  const joinRoom = useCallback(async (code: string) => {
    const c = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (c.length < 4) { setJoinErr("Code too short."); return; }

    pusherRef.current?.disconnect();
    setRoom(c); setMsgs([]); setScreen("room"); setConn("connecting"); setErr("");

    const pusher = new Pusher(process.env.NEXT_PUBLIC_PUSHER_KEY!, {
      cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
      forceTLS: true,
    });
    pusher.connection.bind("connected",   () => setConn("on"));
    pusher.connection.bind("error",       () => setConn("err"));
    pusher.connection.bind("unavailable", () => setConn("err"));

    const channel = pusher.subscribe(`room-${c}`);
    channel.bind("msg", async (data: { sender: string; cipher: string; id: string; ts: number }) => {
      const isMe = data.sender === nameRef.current;
      setMsgs(p => [...p, { id: data.id, sender: data.sender, cipher: data.cipher, status: "pending", ts: data.ts, me: isMe }]);
      try {
        const plain = await decryptMsg(data.cipher, c);
        setMsgs(p => p.map(m => m.id === data.id ? { ...m, plain, status: "ok" } : m));
      } catch {
        setMsgs(p => p.map(m => m.id === data.id ? { ...m, plain: "[decrypt failed]", status: "fail" } : m));
      }
    });

    pusherRef.current = pusher;
    chanRef.current   = channel;

    // join announcement
    try {
      const cipher = await encryptMsg(`${nameRef.current} joined`, c);
      await fetch("/api/pusher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room: c, sender: "SYS", cipher, id: `sys-${Date.now()}`, ts: Date.now() }),
      });
    } catch { /* silent */ }
  }, []);

  // ── Send message ────────────────────────────────────────────
  async function send() {
    const t = txt.trim();
    if (!t || t.length > 900 || sending) return;
    setSending(true);
    setTxt("");
    setErr("");
    try {
      const cipher = await encryptMsg(t, room);
      const res = await fetch("/api/pusher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room, sender: nameRef.current, cipher,
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          ts: Date.now(),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErr(data.error || `Server error ${res.status}`);
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  function leave() {
    chanRef.current?.unsubscribe();
    pusherRef.current?.disconnect();
    pusherRef.current = null; chanRef.current = null;
    setScreen("lobby"); setRoom(""); setMsgs([]); setConn("connecting");
  }

  function copy() {
    navigator.clipboard.writeText(myCode).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 2000);
    });
  }

  // ── Blank shell during SSR / before mount ───────────────────
  if (!mounted) return (
    <div className="shell">
      <div className="topbar">
        <span className="topbar-brand">TERMCHAT</span>
        <div className="topbar-right"><span><span className="dot" />BOOTING…</span></div>
      </div>
    </div>
  );

  // ── LOBBY ───────────────────────────────────────────────────
  if (screen === "lobby") return (
    <div className="shell">
      <div className="topbar">
        <span className="topbar-brand">TERMCHAT</span>
        <div className="topbar-right"><span><span className="dot" />STANDBY</span></div>
      </div>
      <div className="lobby">
        <pre className="logo" aria-hidden>{LOGO}</pre>

        <div className="card">
          <div className="card-title">// <span>IDENTITY</span></div>
          <div className="label">DISPLAY NAME (optional)</div>
          <div className="irow">
            <span className="ipfx">$</span>
            <input className="inp" placeholder={myName} value={alias} maxLength={20}
              onChange={e => setAlias(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))} />
          </div>
          <div className="hint">You will appear as <span className="ok">{name}</span></div>
        </div>

        <div className="card">
          <div className="card-title">// <span>CREATE ROOM</span></div>
          <div className="label">YOUR ROOM CODE — share this to invite others</div>
          <div className="codebox">
            <span className="codeval">{myCode}</span>
            <button className="copybtn" onClick={copy}>{copied ? "✓ COPIED" : "COPY"}</button>
          </div>
          <div className="hint" style={{ marginBottom: 14 }}>
            <span className="h">◆</span> Send via WhatsApp, SMS, email, etc.<br />
            <span className="h">◆</span> Messages are <span className="ok">AES-256-GCM encrypted</span> before leaving your browser.<br />
            <span className="h">◆</span> <span className="er">No database. No logs. Ephemeral.</span>
          </div>
          <button className="btn" onClick={() => joinRoom(myCode)}>▶ OPEN ROOM</button>
        </div>

        <div className="sep">OR JOIN EXISTING</div>

        <div className="card">
          <div className="card-title">// <span>JOIN ROOM</span></div>
          <div className="label">ENTER ROOM CODE</div>
          <div className="irow">
            <span className="ipfx">$</span>
            <input className="inp" placeholder="XXXX-XXXX" value={joinVal} maxLength={9}
              onChange={e => { setJoinErr(""); setJoinVal(e.target.value.toUpperCase()); }}
              onKeyDown={e => e.key === "Enter" && joinRoom(joinVal)} />
          </div>
          {joinErr && <div className="hint" style={{ marginBottom: 10 }}><span className="er">{joinErr}</span></div>}
          <button className="btn ghost" onClick={() => joinRoom(joinVal)} disabled={joinVal.length < 4}>
            ▶ JOIN ROOM
          </button>
        </div>
      </div>
    </div>
  );

  // ── CHAT ROOM ───────────────────────────────────────────────
  return (
    <div className="shell">
      <div className="topbar">
        <span className="topbar-brand">TERMCHAT</span>
        <div className="topbar-right">
          <span className="enc">✦ AES-256-GCM</span>
          <span>
            <span className={`dot${conn === "on" ? " on" : conn === "err" ? " err" : ""}`} />
            {conn === "on" ? "CONNECTED" : conn === "err" ? "ERROR" : "CONNECTING…"}
          </span>
        </div>
      </div>
      <div className="chat">
        <div className="chatheader">
          <div className="room-info">
            <span className="room-lbl">ROOM CODE</span>
            <span className="room-code">{room}</span>
          </div>
          <div className="room-right">
            <span className="hint">as <span className="ok">{name}</span></span>
            <button className="leavebtn" onClick={leave}>✕ LEAVE</button>
          </div>
        </div>

        {err && <div className="errbanner">⚠ {err}</div>}

        <div className="msglist">
          <div className="sysmsg">
            <span className="sym">◉</span>
            Room <span style={{ color: "var(--g)" }}>{room}</span> — end-to-end encrypted
          </div>
          {msgs.map(m => {
            if (m.sender === "SYS") return (
              <div key={m.id} className="sysmsg">
                <span className="sym">◈</span>{m.status === "ok" ? m.plain : "…"}
              </div>
            );
            return (
              <div key={m.id} className="msgrow">
                <div className="msgmeta">
                  <span className={`who${m.me ? " me" : ""}`}>{m.sender}</span>
                  <span className="ts">{fmt(m.ts)}</span>
                </div>
                <div className={["msgbody", m.me ? "me" : "", m.status === "pending" ? "pending" : "", m.status === "fail" ? "fail" : ""].filter(Boolean).join(" ")}>
                  {m.status === "pending" ? "decrypting…" : m.plain}
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        <div className="inputbar">
          <span className="inputpfx">{name}@{room}:~$</span>
          <input ref={inputRef} className="msginp"
            placeholder="type and press enter…"
            value={txt} autoFocus autoComplete="off" maxLength={900}
            disabled={sending || conn === "err"}
            onChange={e => setTxt(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") send(); }}
          />
          <button className="sendbtn"
            disabled={!txt.trim() || sending || conn === "err"}
            onClick={send}>
            SEND ↵
          </button>
        </div>
      </div>
    </div>
  );
}
