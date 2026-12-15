// pages/samtale-nu.tsx
//
// Spontan forsamtale online. Trin 1: besøgende sender forespørgsel.
// Trin 2: Jan accepterer -> Meet-link vises her (eller Jan ringer op).

import Head from "next/head"
import Link from "next/link"
import { useEffect, useState } from "react"
import Header from "../components/Header"
import Footer from "../components/Footer"
import { fetchSamtaleAvailable } from "../components/SamtaleNuKnap"

type Phase = "loading" | "unavailable" | "form" | "sending" | "waiting" | "accepted" | "declined" | "timeout"

const box = { padding: "24px", background: "#F5F3EE", borderRadius: "10px", marginBottom: "24px" } as const
const input = { width: "100%", padding: "10px 12px", fontSize: "16px", border: "1px solid #D8D3C8", borderRadius: "6px", marginBottom: "14px", fontFamily: "inherit" } as const
const btn = { fontSize: "16px", color: "#fff", background: "#627A52", border: "none", fontWeight: 500, padding: "10px 20px", borderRadius: "4px", cursor: "pointer" } as const
const label = { display: "block", fontSize: "14px", fontWeight: 500, marginBottom: "4px" } as const

const BASE_TITLE = "Samtale nu – gratis forsamtale online | Gaarsdal"

function GreenDot() {
  return <span aria-hidden style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "50%", background: "#3FA34D", boxShadow: "0 0 0 3px rgba(63,163,77,0.2)", marginRight: "8px", verticalAlign: "middle" }} />
}

export default function SamtaleNu() {
  const [phase, setPhase] = useState<Phase>("loading")
  const [form, setForm] = useState({ name: "", phone: "", topic: "", notAcute: false, preferPhone: false, website: "" })
  const [error, setError] = useState("")
  const [id, setId] = useState<string | null>(null)
  const [meetUrl, setMeetUrl] = useState<string | null>(null)
  const [title, setTitle] = useState(BASE_TITLE)
  const [wentOffline, setWentOffline] = useState(false)

  useEffect(() => {
    fetchSamtaleAvailable().then(a => setPhase(a ? "form" : "unavailable"))
  }, [])

  // Løbende status, mens siden står åben (hvert 20. sek., kun synlig fane):
  // offline -> formular når Jan kommer online; formular -> markér offline uden at slette input
  useEffect(() => {
    if (phase !== "unavailable" && phase !== "form") return
    const check = () => {
      if (document.visibilityState !== "visible") return
      fetchSamtaleAvailable().then(a => {
        if (phase === "unavailable" && a) setPhase("form")
        if (phase === "form") setWentOffline(!a)
      })
    }
    const t = setInterval(check, 20_000)
    document.addEventListener("visibilitychange", check)
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", check) }
  }, [phase])

  useEffect(() => {
    if (phase !== "waiting" || !id) return
    const t = setInterval(async () => {
      try {
        const d = await fetch(`/api/samtale/status?id=${id}`).then(r => r.json())
        if (d.status === "accepted") { setMeetUrl(d.meetUrl); setPhase("accepted"); setTitle("● Jan er klar! – Gaarsdal") }
        else if (d.status === "declined") { setPhase("declined"); setTitle(BASE_TITLE) }
        else if (d.status === "timeout") { setPhase("timeout"); setTitle(BASE_TITLE) }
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
      setTitle("Venter på Jan… – Gaarsdal")
    } catch {
      setError("Noget gik galt. Prøv igen.")
      setPhase("form")
    }
  }

  const online = (phase === "form" && !wentOffline) || phase === "sending" || phase === "waiting" || phase === "accepted"

  return (
    <>
      <Header />
      <Head>
        <title>{title}</title>
        <meta name="description" content="Gratis forsamtale online med Jan Gaarsdal, når han er tilgængelig. Send en forespørgsel, og få svar inden for få minutter." />
        <meta name="robots" content="noindex, follow" />
      </Head>

      <main style={{ maxWidth: "640px", margin: "0 auto", padding: "120px 20px 80px", fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif", lineHeight: 1.7, color: "#2C2A28" }}>

        {/* STATUS + FOTO */}
        <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "20px" }}>
          <img src="/jan-gaarsdal.jpg" alt="Jan Gaarsdal" width={72} height={72} style={{ width: "72px", height: "72px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
          <div>
            <h1 style={{ fontSize: "28px", fontWeight: 600, lineHeight: 1.2, margin: 0 }}>Samtale nu</h1>
            {phase !== "loading" && (
              <div style={{ fontSize: "16px", fontWeight: 500, marginTop: "4px", color: online ? "#2E6B36" : "#6B675F" }}>
                {online ? <><GreenDot />Jan er online nu</> : "Jan er ikke online lige nu"}
              </div>
            )}
          </div>
        </div>

        <p style={{ fontSize: "17px", color: "#4A463F", marginBottom: "24px" }}>
          <strong>Gratis og uforpligtende forsamtale</strong> på ca. 15–20 minutter. Vi taler om, hvad du ønsker hjælp til, og om hypnoterapi er det rette for dig.
        </p>

        {phase === "loading" && <p>Et øjeblik…</p>}

        {phase === "unavailable" && (
          <div style={box}>
            <p style={{ margin: "0 0 12px" }}>Jan er ikke tilgængelig til en samtale lige nu. Lad siden stå åben – den opdaterer sig selv, når Jan kommer online.</p>
            <Link href="/skriv-med-jan" style={{ color: "#5A7049", fontWeight: 500 }}>Skriv til Jan i stedet – han svarer samme dag →</Link>
          </div>
        )}

        {(phase === "form" || phase === "sending") && (
          <>
            {/* SÅDAN FOREGÅR DET */}
            <ol style={{ fontSize: "16px", color: "#4A463F", paddingLeft: "22px", marginBottom: "24px", listStyleType: "decimal" }}>
              <li>Du sender en forespørgsel herunder.</li>
              <li>Jan svarer normalt inden for få minutter – bliv på siden.</li>
              <li>Du får et link til en videosamtale i Google Meet. På computer kræver det ingen app. Vil du hellere tale i telefon, ringer Jan dig op.</li>
            </ol>
            <p style={{ fontSize: "15px", color: "#4A463F", margin: "-12px 0 20px" }}>
              Vil du hellere skrive? <Link href="/skriv-med-jan" style={{ color: "#5A7049", fontWeight: 500 }}>Skriv med Jan →</Link>
            </p>

            <form onSubmit={submit} style={box}>
              <label style={label}>Navn</label>
              <input style={input} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <label style={label}>Telefon</label>
              <input style={input} type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
              <label style={label}>Hvad drejer det sig om? (valgfrit)</label>
              <textarea style={{ ...input, minHeight: "80px" }} value={form.topic} onChange={e => setForm({ ...form, topic: e.target.value })} />
              {/* Honeypot */}
              <input style={{ display: "none" }} tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} />
              <label style={{ display: "flex", gap: "10px", alignItems: "flex-start", fontSize: "15px", marginBottom: "10px" }}>
                <input type="checkbox" checked={form.preferPhone} onChange={e => setForm({ ...form, preferPhone: e.target.checked })} style={{ marginTop: "6px" }} />
                <span>Ring mig hellere op i stedet for video</span>
              </label>
              <label style={{ display: "flex", gap: "10px", alignItems: "flex-start", fontSize: "15px", marginBottom: "16px" }}>
                <input type="checkbox" checked={form.notAcute} onChange={e => setForm({ ...form, notAcute: e.target.checked })} style={{ marginTop: "6px" }} />
                <span>Jeg bekræfter, at det ikke er akut. Ved akut psykisk krise: ring 1813 eller 112.</span>
              </label>
              {error && <p style={{ color: "#A33", margin: "0 0 12px" }}>{error}</p>}
              {wentOffline ? (
                <p style={{ margin: 0 }}>
                  Jan er gået offline. Siden åbner igen, når han er tilbage – eller{" "}
                  <Link href="/kontakt" style={{ color: "#5A7049", fontWeight: 500 }}>skriv til Jan</Link>.
                </p>
              ) : (
                <button type="submit" style={btn} disabled={phase === "sending"}>
                  {phase === "sending" ? "Sender…" : "Bed om samtale nu"}
                </button>
              )}
            </form>
          </>
        )}

        {phase === "waiting" && (
          <div style={box}>
            <p style={{ margin: "0 0 8px", fontWeight: 500 }}>Forespørgslen er sendt – Jan har fået besked.</p>
            <p style={{ margin: 0 }}>
              {form.preferPhone
                ? "Jan svarer normalt inden for få minutter og ringer dig op. Bliv gerne på siden – her ser du, når han er klar."
                : "Jan svarer normalt inden for få minutter. Bliv på siden – linket til videosamtalen dukker op her."}
            </p>
          </div>
        )}

        {phase === "accepted" && (
          <div style={{ ...box, background: "#E8EBE2" }}>
            <p style={{ margin: "0 0 12px", fontWeight: 600, fontSize: "18px" }}><GreenDot />Jan er klar</p>
            {meetUrl
              ? <a href={meetUrl} target="_blank" rel="noopener noreferrer" style={{ ...btn, display: "inline-block", textDecoration: "none" }}>Gå til videosamtalen →</a>
              : <p style={{ margin: 0 }}>Jan ringer dig op om lidt på {form.phone}.</p>}
            {meetUrl && (
              <ul style={{ fontSize: "15px", color: "#4A463F", marginTop: "16px", paddingLeft: "20px" }}>
                <li>Find et roligt sted, hvor du ikke bliver forstyrret.</li>
                <li>Brug gerne høretelefoner.</li>
                <li>Du kommer først i et venterum – Jan lukker dig ind.</li>
              </ul>
            )}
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
