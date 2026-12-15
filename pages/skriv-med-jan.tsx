// pages/skriv-med-jan.tsx
//
// "Skriv med Jan" - menneskelig chat. Uden ?id&t: startformular. Med: tråden.
// Live, når Jan er online (opdaterer hvert 5. sek.); ellers hvert 30. sek. + mail ved svar.

import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { useCallback, useEffect, useRef, useState } from "react"
import Header from "../components/Header"
import Footer from "../components/Footer"

interface Msg { from: "visitor" | "jan" | "system"; text: string; at: number }

const STORE_KEY = "gaarsdal_chat_jan"
const box = { padding: "24px", background: "#F5F3EE", borderRadius: "10px", marginBottom: "24px" } as const
const input = { width: "100%", padding: "10px 12px", fontSize: "16px", border: "1px solid #D8D3C8", borderRadius: "6px", marginBottom: "14px", fontFamily: "inherit" } as const
const btn = { fontSize: "16px", color: "#fff", background: "#627A52", border: "none", fontWeight: 500, padding: "10px 20px", borderRadius: "4px", cursor: "pointer" } as const
const label = { display: "block", fontSize: "14px", fontWeight: 500, marginBottom: "4px" } as const

const fmt = (ms: number) => new Date(ms).toLocaleString("da-DK", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })

export default function SkrivMedJan() {
  const router = useRouter()
  const [ids, setIds] = useState<{ id: string; t: string } | null>(null)
  const [messages, setMessages] = useState<Msg[]>([])
  const [janOnline, setJanOnline] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [form, setForm] = useState({ name: "", email: "", text: "", website: "" })
  const [draft, setDraft] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  // Find tråd fra link (?id&t) eller fra tidligere besøg i samme browser
  useEffect(() => {
    if (!router.isReady) return
    const id = typeof router.query.id === "string" ? router.query.id : ""
    const t = typeof router.query.t === "string" ? router.query.t : ""
    if (id && t) {
      setIds({ id, t })
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ id, t })) } catch { /* ignorer */ }
      return
    }
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null")
      if (saved?.id && saved?.t) setIds(saved)
    } catch { /* ignorer */ }
  }, [router.isReady, router.query.id, router.query.t])

  const load = useCallback(async () => {
    if (!ids) return
    const res = await fetch(`/api/chat-jan/thread?id=${ids.id}&t=${ids.t}`, { cache: "no-store" })
    if (res.status === 404) {
      setNotFound(true)
      try { localStorage.removeItem(STORE_KEY) } catch { /* ignorer */ }
      return
    }
    const d = await res.json()
    setMessages(d.messages || [])
    setJanOnline(Boolean(d.janOnline))
  }, [ids])

  // Hurtig opdatering når Jan er online, langsom ellers. Kun synlig fane.
  useEffect(() => {
    if (!ids) return
    load()
    const t = setInterval(() => { if (document.visibilityState === "visible") load() }, janOnline ? 5000 : 30000)
    const onVis = () => { if (document.visibilityState === "visible") load() }
    document.addEventListener("visibilitychange", onVis)
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis) }
  }, [ids, janOnline, load])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }) }, [messages.length])

  async function start(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setBusy(true)
    try {
      const res = await fetch("/api/chat-jan/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) })
      const d = await res.json()
      if (!res.ok) { setError(d.error || "Noget gik galt."); return }
      const next = { id: d.id, t: d.token }
      try { localStorage.setItem(STORE_KEY, JSON.stringify(next)) } catch { /* ignorer */ }
      setIds(next)
      router.replace(`/skriv-med-jan?id=${d.id}&t=${d.token}`, undefined, { shallow: true })
    } catch {
      setError("Noget gik galt. Prøv igen.")
    } finally { setBusy(false) }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!ids || !draft.trim()) return
    setBusy(true)
    setError("")
    try {
      const res = await fetch("/api/chat-jan/thread", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: ids.id, t: ids.t, text: draft }) })
      const d = await res.json()
      if (!res.ok) { setError(d.error || "Beskeden blev ikke sendt."); return }
      setDraft("")
      await load()
    } finally { setBusy(false) }
  }

  function newConversation() {
    try { localStorage.removeItem(STORE_KEY) } catch { /* ignorer */ }
    setIds(null); setMessages([]); setNotFound(false)
    router.replace("/skriv-med-jan", undefined, { shallow: true })
  }

  const status = (
    <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "20px" }}>
      <img src="/jan-gaarsdal.jpg" alt="Jan Gaarsdal" width={64} height={64} style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
      <div>
        <h1 style={{ fontSize: "26px", fontWeight: 600, lineHeight: 1.2, margin: 0 }}>Skriv med Jan</h1>
        <div style={{ fontSize: "15px", marginTop: "4px", color: janOnline ? "#2E6B36" : "#6B675F" }}>
          {janOnline
            ? <><span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", background: "#3FA34D", marginRight: 8 }} />Jan er online – svarer inden for få minutter</>
            : "Jan er ikke online – han svarer normalt samme dag, og du får besked på mail"}
        </div>
      </div>
    </div>
  )

  return (
    <>
      <Header />
      <Head>
        <title>Skriv med Jan | Gaarsdal Hypnoterapi</title>
        <meta name="description" content="Skriv direkte med hypnoterapeut Jan Gaarsdal. Han svarer selv – live når han er online, ellers samme dag." />
        <meta name="robots" content="noindex, follow" />
      </Head>

      <main style={{ maxWidth: "640px", margin: "0 auto", padding: "120px 20px 80px", fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif", lineHeight: 1.6, color: "#2C2A28" }}>
        {status}

        {!ids && (
          <>
            <p style={{ fontSize: "16px", color: "#4A463F", marginBottom: "20px" }}>
              Her skriver du med <strong>Jan selv</strong> – ikke med en AI. Skriv kort, hvad du gerne vil have hjælp til. Du får en mail med et personligt link, når Jan svarer.
            </p>
            <form onSubmit={start} style={box}>
              <label style={label}>Navn</label>
              <input style={input} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <label style={label}>E-mail (så du får besked, når Jan svarer)</label>
              <input style={input} type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
              <label style={label}>Din besked</label>
              <textarea style={{ ...input, minHeight: "120px" }} value={form.text} onChange={e => setForm({ ...form, text: e.target.value })} />
              <input style={{ display: "none" }} tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} />
              <p style={{ fontSize: "13px", color: "#6B675F", margin: "0 0 14px" }}>
                Ved akut krise: ring 112 eller Livslinien 70 201 201. Samtalen slettes automatisk 30 dage efter sidste besked.
              </p>
              {error && <p style={{ color: "#A33", margin: "0 0 12px" }}>{error}</p>}
              <button type="submit" style={btn} disabled={busy}>{busy ? "Sender…" : "Send til Jan"}</button>
            </form>
          </>
        )}

        {ids && notFound && (
          <div style={box}>
            <p style={{ margin: "0 0 12px" }}>Samtalen findes ikke længere. Den kan være udløbet efter 30 dage.</p>
            <button style={btn} onClick={newConversation}>Start en ny samtale</button>
          </div>
        )}

        {ids && !notFound && (
          <>
            <div style={{ ...box, padding: "16px", minHeight: "200px" }}>
              {messages.map((m, i) => (
                <div key={i} style={{ display: "flex", justifyContent: m.from === "visitor" ? "flex-end" : "flex-start", marginBottom: "10px" }}>
                  <div style={{
                    maxWidth: "85%", padding: "10px 14px", borderRadius: "12px", whiteSpace: "pre-wrap",
                    background: m.from === "visitor" ? "#627A52" : m.from === "jan" ? "#fff" : "#FFF3D6",
                    color: m.from === "visitor" ? "#fff" : "#2C2A28",
                    border: m.from === "jan" ? "1px solid #E3DFD5" : "none",
                  }}>
                    {m.from === "jan" && <div style={{ fontSize: "12px", fontWeight: 600, color: "#5A7049", marginBottom: 2 }}>Jan</div>}
                    {m.text}
                    <div style={{ fontSize: "11px", opacity: 0.7, marginTop: 4 }}>{fmt(m.at)}</div>
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <form onSubmit={send} style={{ display: "flex", gap: "10px", alignItems: "flex-end" }}>
              <textarea style={{ ...input, marginBottom: 0, minHeight: "56px", flex: 1 }} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Skriv en besked…" />
              <button type="submit" style={btn} disabled={busy || !draft.trim()}>Send</button>
            </form>
            {error && <p style={{ color: "#A33" }}>{error}</p>}
            <p style={{ fontSize: "13px", color: "#6B675F", marginTop: "16px" }}>
              Gem mailen med linket – så kan du altid vende tilbage til samtalen. Vil du hellere tale sammen?{" "}
              <Link href="/kontakt" style={{ color: "#5A7049" }}>Book en gratis forsamtale</Link>.
            </p>
          </>
        )}
      </main>
      <Footer />
    </>
  )
}
