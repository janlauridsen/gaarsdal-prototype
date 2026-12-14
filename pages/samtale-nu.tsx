// pages/samtale-nu.tsx
//
// Spontan forsamtale online. Trin 1: besøgende sender forespørgsel.
// Trin 2: Jan accepterer -> Meet-link vises her.

import Head from "next/head"
import Link from "next/link"
import { useEffect, useState } from "react"
import Header from "../components/Header"
import Footer from "../components/Footer"

type Phase = "loading" | "unavailable" | "form" | "sending" | "waiting" | "accepted" | "declined" | "timeout" | "error"

const box = { padding: "24px", background: "#F5F3EE", borderRadius: "10px", marginBottom: "24px" } as const
const input = { width: "100%", padding: "10px 12px", fontSize: "16px", border: "1px solid #D8D3C8", borderRadius: "6px", marginBottom: "14px", fontFamily: "inherit" } as const
const btn = { fontSize: "16px", color: "#fff", background: "#627A52", border: "none", fontWeight: 500, padding: "10px 20px", borderRadius: "4px", cursor: "pointer" } as const

export default function SamtaleNu() {
  const [phase, setPhase] = useState<Phase>("loading")
  const [form, setForm] = useState({ name: "", phone: "", topic: "", notAcute: false, website: "" })
  const [error, setError] = useState("")
  const [id, setId] = useState<string | null>(null)
  const [meetUrl, setMeetUrl] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/samtale/request")
      .then(r => r.json())
      .then(d => setPhase(d.available ? "form" : "unavailable"))
      .catch(() => setPhase("unavailable"))
  }, [])

  useEffect(() => {
    if (phase !== "waiting" || !id) return
    const t = setInterval(async () => {
      try {
        const d = await fetch(`/api/samtale/status?id=${id}`).then(r => r.json())
        if (d.status === "accepted") { setMeetUrl(d.meetUrl); setPhase("accepted") }
        else if (d.status === "declined") setPhase("declined")
        else if (d.status === "timeout") setPhase("timeout")
      } catch { /* prøv igen ved næste interval */ }
    }, 4000)
    return () => clearInterval(t)
  }, [phase, id])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    if (!form.name.trim() || !form.phone.trim()) { setError("Udfyld venligst navn og telefon."); return }
    if (!form.notAcute) { setError("Bekræft venligst, at det ikke er akut."); return }
    setPhase("sending")
    try {
      const res = await fetch("/api/samtale/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      const d = await res.json()
      if (!res.ok) { setError(d.error || "Noget gik galt."); setPhase(res.status === 409 ? "unavailable" : "form"); return }
      setId(d.id)
      setPhase("waiting")
    } catch {
      setError("Noget gik galt. Prøv igen.")
      setPhase("form")
    }
  }

  return (
    <>
      <Header />
      <Head>
        <title>Samtale nu – gratis forsamtale online | Gaarsdal</title>
        <meta name="description" content="Gratis forsamtale online med Jan Gaarsdal, når han er tilgængelig. Send en forespørgsel, og få svar inden for få minutter." />
        <meta name="robots" content="noindex, follow" />
      </Head>

      <main style={{ maxWidth: "640px", margin: "0 auto", padding: "120px 20px 80px", fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif", lineHeight: 1.7, color: "#2C2A28" }}>
        <h1 style={{ fontSize: "30px", fontWeight: 600, lineHeight: 1.3, marginBottom: "16px" }}>Samtale nu</h1>
        <p style={{ fontSize: "17px", color: "#4A463F", marginBottom: "28px" }}>
          En gratis forsamtale på ca. 15–20 minutter over video. Vi taler om, hvad du ønsker hjælp til, og om hypnoterapi er det rette for dig.
        </p>

        {phase === "loading" && <p>Et øjeblik…</p>}

        {phase === "unavailable" && (
          <div style={box}>
            <p style={{ margin: "0 0 12px" }}>Jan er ikke tilgængelig til en samtale lige nu.</p>
            <Link href="/kontakt" style={{ color: "#5A7049", fontWeight: 500 }}>Skriv til Jan eller book en tid →</Link>
          </div>
        )}

        {(phase === "form" || phase === "sending") && (
          <form onSubmit={submit} style={box}>
            <label style={{ display: "block", fontSize: "14px", fontWeight: 500, marginBottom: "4px" }}>Navn</label>
            <input style={input} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            <label style={{ display: "block", fontSize: "14px", fontWeight: 500, marginBottom: "4px" }}>Telefon</label>
            <input style={input} type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
            <label style={{ display: "block", fontSize: "14px", fontWeight: 500, marginBottom: "4px" }}>Hvad drejer det sig om? (valgfrit)</label>
            <textarea style={{ ...input, minHeight: "80px" }} value={form.topic} onChange={e => setForm({ ...form, topic: e.target.value })} />
            {/* Honeypot */}
            <input style={{ display: "none" }} tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} />
            <label style={{ display: "flex", gap: "10px", alignItems: "flex-start", fontSize: "15px", marginBottom: "16px" }}>
              <input type="checkbox" checked={form.notAcute} onChange={e => setForm({ ...form, notAcute: e.target.checked })} style={{ marginTop: "6px" }} />
              <span>Jeg bekræfter, at det ikke er akut. Ved akut psykisk krise: ring 1813 eller 112.</span>
            </label>
            {error && <p style={{ color: "#A33", margin: "0 0 12px" }}>{error}</p>}
            <button type="submit" style={btn} disabled={phase === "sending"}>
              {phase === "sending" ? "Sender…" : "Send forespørgsel"}
            </button>
          </form>
        )}

        {phase === "waiting" && (
          <div style={box}>
            <p style={{ margin: "0 0 8px", fontWeight: 500 }}>Forespørgslen er sendt.</p>
            <p style={{ margin: 0 }}>Jan svarer normalt inden for få minutter. Bliv på siden – linket til samtalen dukker op her.</p>
          </div>
        )}

        {phase === "accepted" && (
          <div style={box}>
            <p style={{ margin: "0 0 12px", fontWeight: 500 }}>Jan er klar.</p>
            {meetUrl
              ? <a href={meetUrl} target="_blank" rel="noopener noreferrer" style={{ ...btn, display: "inline-block", textDecoration: "none" }}>Gå til samtalen →</a>
              : <p>Jan ringer dig op på det nummer, du har oplyst.</p>}
            <ul style={{ fontSize: "15px", color: "#4A463F", marginTop: "16px", paddingLeft: "20px" }}>
              <li>Find et roligt sted, hvor du ikke bliver forstyrret.</li>
              <li>Brug gerne høretelefoner.</li>
              <li>Du kommer i et venterum – Jan lukker dig ind.</li>
            </ul>
          </div>
        )}

        {(phase === "declined" || phase === "timeout") && (
          <div style={box}>
            <p style={{ margin: "0 0 12px" }}>
              {phase === "declined" ? "Jan kan desværre ikke tage samtalen lige nu." : "Jan nåede ikke at svare denne gang."}
            </p>
            <Link href="/kontakt" style={{ color: "#5A7049", fontWeight: 500 }}>Skriv til Jan eller book en tid →</Link>
          </div>
        )}
      </main>
      <Footer />
    </>
  )
}
