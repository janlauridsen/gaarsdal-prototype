// pages/admin-chat.tsx
//
// Jans indbakke til "Skriv med Jan". Mobilvenlig: liste -> tråd -> svar.

import Head from "next/head"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"

interface Thread { id: string; name: string; email: string; createdAt: number; lastAt: number; lastFrom: string; unreadForJan: number; urgent: boolean }
interface Msg { from: "visitor" | "jan" | "system"; text: string; at: number }

const fmt = (ms: number) => new Date(ms).toLocaleString("da-DK", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })
const SECRET_KEY = "gaarsdal_admin_secret"

export default function AdminChat() {
  const [secret, setSecret] = useState("")
  const [pw, setPw] = useState("")
  const [threads, setThreads] = useState<Thread[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [thread, setThread] = useState<Thread | null>(null)
  const [messages, setMessages] = useState<Msg[]>([])
  const [draft, setDraft] = useState("")
  const [info, setInfo] = useState("")
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => { try { const s = localStorage.getItem(SECRET_KEY); if (s) setSecret(s) } catch { /* ignorer */ } }, [])
  // Åbn direkte via ?id= (fx fra et bogmærke)
  useEffect(() => { const id = new URLSearchParams(window.location.search).get("id"); if (id) setOpenId(id) }, [])

  const loadList = useCallback(async () => {
    if (!secret) return
    const res = await fetch(`/api/admin/chat-jan?secret=${encodeURIComponent(secret)}`, { cache: "no-store" })
    if (res.status === 401) { setSecret(""); return }
    const d = await res.json()
    setThreads(d.threads || [])
  }, [secret])

  const loadThread = useCallback(async () => {
    if (!secret || !openId) return
    const res = await fetch(`/api/admin/chat-jan?secret=${encodeURIComponent(secret)}&id=${openId}`, { cache: "no-store" })
    if (!res.ok) return
    const d = await res.json()
    setThread(d.thread); setMessages(d.messages || [])
  }, [secret, openId])

  useEffect(() => {
    if (!secret) return
    const tick = () => { if (document.visibilityState === "visible") { openId ? loadThread() : loadList() } }
    tick()
    const t = setInterval(tick, openId ? 5000 : 10000)
    document.addEventListener("visibilitychange", tick)
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick) }
  }, [secret, openId, loadList, loadThread])

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }) }, [messages.length])

  async function reply(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.trim() || !openId) return
    setBusy(true); setInfo("")
    try {
      const res = await fetch("/api/admin/chat-jan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret, id: openId, text: draft }) })
      const d = await res.json()
      if (!res.ok) { setInfo(d.error || "Fejl"); return }
      setDraft("")
      setInfo(d.email === "sent" ? "Sendt – klienten har fået mail." : d.email === "visitor_active" ? "Sendt – klienten har samtalen åben." : `Sendt (mail: ${d.email}).`)
      await loadThread()
    } finally { setBusy(false) }
  }

  async function resolveUrgent() {
    if (!openId) return
    await fetch("/api/admin/chat-jan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret, id: openId, action: "resolve" }) })
    loadThread()
  }

  const page = { maxWidth: "720px", margin: "0 auto", padding: "16px", fontFamily: "system-ui, sans-serif", color: "#2C2A28" } as const
  const btn = { padding: "10px 16px", border: "none", borderRadius: "6px", color: "#fff", background: "#627A52", cursor: "pointer", fontSize: "16px" } as const
  const unread = threads.reduce((n, t) => n + (t.unreadForJan || 0), 0)

  if (!secret) return (
    <main style={page}>
      <Head><title>Chat – admin</title><meta name="robots" content="noindex, nofollow" /><meta name="viewport" content="width=device-width, initial-scale=1" /></Head>
      <h1 style={{ fontSize: "20px" }}>Skriv med Jan – admin</h1>
      <input type="password" placeholder="Adgangskode" value={pw} onChange={e => setPw(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && pw.trim()) { setSecret(pw.trim()); try { localStorage.setItem(SECRET_KEY, pw.trim()) } catch { /* ignorer */ } } }}
        style={{ padding: "12px", fontSize: "16px", width: "100%" }} />
    </main>
  )

  // ── Én tråd ──
  if (openId) return (
    <main style={{ ...page, display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <Head><title>{thread?.name || "Chat"} – admin</title><meta name="robots" content="noindex, nofollow" /><meta name="viewport" content="width=device-width, initial-scale=1" /></Head>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
        <button onClick={() => { setOpenId(null); setThread(null); setMessages([]); setInfo(""); window.history.replaceState(null, "", "/admin-chat") }}
          style={{ background: "none", border: "none", fontSize: "22px", cursor: "pointer" }} aria-label="Tilbage">←</button>
        <div>
          <strong>{thread?.name}</strong>
          <div style={{ fontSize: "13px", color: "#6B675F" }}>{thread?.email}</div>
        </div>
      </div>
      {thread?.urgent && (
        <div style={{ background: "#FCE4E4", padding: "10px 12px", borderRadius: "6px", marginBottom: "10px", fontSize: "14px" }}>
          ⚠️ Mulig krise registreret – automatisk svar med Livslinien/112 er sendt.{" "}
          <button onClick={resolveUrgent} style={{ background: "none", border: "none", textDecoration: "underline", cursor: "pointer" }}>Markér som håndteret</button>
        </div>
      )}
      <div style={{ flex: 1, overflowY: "auto", paddingBottom: "10px" }}>
        {messages.map((m, i) => (
          <div key={i} style={{ display: "flex", justifyContent: m.from === "jan" ? "flex-end" : "flex-start", marginBottom: "8px" }}>
            <div style={{
              maxWidth: "85%", padding: "9px 13px", borderRadius: "12px", whiteSpace: "pre-wrap", fontSize: "15px",
              background: m.from === "jan" ? "#627A52" : m.from === "visitor" ? "#F0EEEA" : "#FFF3D6",
              color: m.from === "jan" ? "#fff" : "#2C2A28",
            }}>
              {m.from === "system" && <div style={{ fontSize: "11px", fontWeight: 600 }}>Automatisk</div>}
              {m.text}
              <div style={{ fontSize: "11px", opacity: 0.7, marginTop: 3 }}>{fmt(m.at)}</div>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form onSubmit={reply} style={{ display: "flex", gap: "8px", position: "sticky", bottom: 0, background: "#fff", paddingTop: "8px" }}>
        <textarea value={draft} onChange={e => setDraft(e.target.value)} placeholder="Svar…" style={{ flex: 1, padding: "10px", fontSize: "16px", minHeight: "52px", borderRadius: "6px", border: "1px solid #D8D3C8" }} />
        <button type="submit" style={btn} disabled={busy || !draft.trim()}>Send</button>
      </form>
      {info && <p style={{ fontSize: "13px", color: "#6B675F" }}>{info}</p>}
    </main>
  )

  // ── Oversigt ──
  return (
    <main style={page}>
      <Head><title>{unread ? `(${unread}) ` : ""}Chat – admin</title><meta name="robots" content="noindex, nofollow" /><meta name="viewport" content="width=device-width, initial-scale=1" /></Head>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h1 style={{ fontSize: "20px" }}>Skriv med Jan</h1>
        <Link href="/admin-samtale" style={{ fontSize: "14px", color: "#5A7049" }}>Online-status →</Link>
      </div>
      {threads.length === 0 && <p style={{ color: "#6B675F" }}>Ingen samtaler.</p>}
      {threads.map(t => (
        <button key={t.id} onClick={() => { setOpenId(t.id); window.history.replaceState(null, "", `/admin-chat?id=${t.id}`) }}
          style={{ display: "block", width: "100%", textAlign: "left", background: t.urgent ? "#FCE4E4" : "#fff", border: "1px solid #E3DFD5", borderRadius: "8px", padding: "12px 14px", marginBottom: "8px", cursor: "pointer", fontSize: "15px" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <strong>{t.urgent ? "⚠️ " : ""}{t.name}</strong>
            <span style={{ fontSize: "12px", color: "#6B675F" }}>{fmt(t.lastAt)}</span>
          </div>
          <div style={{ fontSize: "13px", color: "#6B675F", marginTop: "2px" }}>
            {t.unreadForJan > 0
              ? <span style={{ background: "#627A52", color: "#fff", borderRadius: "10px", padding: "1px 8px" }}>{t.unreadForJan} ny</span>
              : t.lastFrom === "jan" ? "Du svarede" : "Læst"}
          </div>
        </button>
      ))}
    </main>
  )
}
