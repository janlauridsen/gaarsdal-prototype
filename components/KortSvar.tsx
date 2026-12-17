import { ReactNode } from "react"

// "Kort svar"-boks øverst på emnesider. Ærligt, citerbart svar på
// "Virker hypnose mod X?" – til læsere, Google og AI-søgning.
export default function KortSvar({ sporgsmaal, children }: { sporgsmaal: string; children: ReactNode }) {
  return (
    <section
      aria-label="Kort svar"
      style={{ marginBottom: "60px", padding: "24px 28px", background: "#fff", border: "1px solid #E3DFD5", borderLeft: "4px solid #5A7049", borderRadius: "8px" }}
    >
      <p style={{ fontSize: "13px", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "#5A7049", margin: "0 0 6px" }}>Kort svar</p>
      <h2 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 10px", lineHeight: 1.4 }}>{sporgsmaal}</h2>
      <div style={{ fontSize: "16px", color: "#2C2A28", lineHeight: 1.7 }}>{children}</div>
    </section>
  )
}
