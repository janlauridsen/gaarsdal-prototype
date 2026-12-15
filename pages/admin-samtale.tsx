// pages/admin-samtale.tsx
//
// Jans styring af "Samtale nu": tilgængelig on/off + Accepter/Afvis forespørgsler.

import Head from "next/head"
import { useCallback, useEffect, useState } from "react"

interface Req { id: string; name: string; phone: string; topic: string; preferPhone?: boolean; status: string; createdAt: number }

const fmt = (ms: number) => new Date(ms).toLocaleString("da-DK", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })

export default function AdminSamtale() {
  const [secret, setSecret] = useState("")
  const [input, setInput] = useState("")
  const [data, setData] = useState<{ available: boolean; requests: Req[]; meetConfigured: boolean; ntfyConfigured: boolean } | null>(null)
  const [err, setErr] = useState("")

  useEffect(() => {
    try { const s = localStorage.getItem("gaarsdal_admin_secret"); if (s) setSecret(s) } catch { /* ignorer */ }
  }, [])

  const load = useCallback(async () => {
    if (!secret) return
    const res = await fetch(`/api/admin/samtale?secret=${encodeURIComponent(secret)}`)
    if (res.status === 401) { setErr("Forkert adgangskode"); setSecret(""); return }
    setErr("")
    setData(await res.json())
  }, [secret])

  useEffect(() => {
    if (!secret) return
    load()
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [secret, load])

  async function act(body: Record<string, unknown>) {
    await fetch("/api/admin/samtale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret, ...body }) })
    load()
  }

  const page = { maxWidth: "720px", margin: "0 auto", padding: "32px 20px", fontFamily: "system-ui, sans-serif", color: "#2C2A28" } as const
  const b = (bg: string) => ({ padding: "8px 16px", border: "none", borderRadius: "4px", color: "#fff", background: bg, cursor: "pointer", fontSize: "15px" })

  if (!secret) return (
    <main style={page}>
      <Head><title>Samtale nu – admin</title><meta name="robots" content="noindex, nofollow" /></Head>
      <h1 style={{ fontSize: "22px" }}>Samtale nu – admin</h1>
      {err && <p style={{ color: "#A33" }}>{err}</p>}
      <input type="password" placeholder="Adgangskode" value={input} onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && input.trim()) { setSecret(input.trim()); try { localStorage.setItem("gaarsdal_admin_secret", input.trim()) } catch { /* ignorer */ } } }}
        style={{ padding: "10px", fontSize: "16px", width: "100%", maxWidth: "320px" }} />
    </main>
  )

  const pending = data?.requests.filter(r => r.status === "pending") ?? []
  const done = data?.requests.filter(r => r.status !== "pending") ?? []

  return (
    <main style={page}>
      <Head><title>{pending.length ? `(${pending.length}) ` : ""}Samtale nu – admin</title><meta name="robots" content="noindex, nofollow" /></Head>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h1 style={{ fontSize: "22px", marginBottom: "16px" }}>Samtale nu – admin</h1>
        <a href="/admin-chat" style={{ fontSize: "14px", color: "#5A7049" }}>Chat-indbakke →</a>
      </div>

      {data && (!data.meetConfigured || !data.ntfyConfigured) && (
        <p style={{ background: "#FFF3D6", padding: "10px 14px", borderRadius: "6px" }}>
          Mangler env: {!data.meetConfigured && "SAMTALE_MEET_URL "}{!data.ntfyConfigured && "NTFY_TOPIC"}
        </p>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "14px", padding: "16px", background: data?.available ? "#E8EBE2" : "#F0EEEA", borderRadius: "8px", marginBottom: "24px" }}>
        <strong>{data?.available ? "Tilgængelig nu" : "Ikke tilgængelig"}</strong>
        <button style={b(data?.available ? "#8A6A5A" : "#627A52")} onClick={() => act({ action: "setAvailable", available: !data?.available })}>
          {data?.available ? "Sæt til ikke tilgængelig" : "Sæt til tilgængelig"}
        </button>
      </div>

      <h2 style={{ fontSize: "17px" }}>Venter ({pending.length})</h2>
      {pending.length === 0 && <p style={{ color: "#6B675F" }}>Ingen forespørgsler.</p>}
      {pending.map(r => (
        <div key={r.id} style={{ border: "1px solid #E3DFD5", borderRadius: "8px", padding: "14px", marginBottom: "12px" }}>
          <div><strong>{r.name}</strong> · {r.phone} · {fmt(r.createdAt)}{r.preferPhone && <span style={{ marginLeft: "8px", background: "#FFF3D6", padding: "2px 8px", borderRadius: "10px", fontSize: "13px" }}>📞 Ring op</span>}</div>
          {r.topic && <div style={{ color: "#4A463F", margin: "6px 0" }}>{r.topic}</div>}
          <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
            <button style={b("#627A52")} onClick={() => act({ action: "accept", id: r.id })}>Accepter</button>
            <button style={b("#8A6A5A")} onClick={() => act({ action: "decline", id: r.id })}>Afvis</button>
          </div>
        </div>
      ))}

      <h2 style={{ fontSize: "17px", marginTop: "28px" }}>Seneste</h2>
      {done.map(r => (
        <div key={r.id} style={{ fontSize: "14px", color: "#4A463F", padding: "6px 0", borderBottom: "1px solid #EEE" }}>
          {fmt(r.createdAt)} · {r.name} · {r.phone}{r.preferPhone ? " · 📞" : ""} · <em>{r.status}</em>
        </div>
      ))}
    </main>
  )
}
