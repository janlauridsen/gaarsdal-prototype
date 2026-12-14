// components/SamtaleNuKnap.tsx
//
// "Samtale nu"-knap. Vises KUN når Jan har sat sig til tilgængelig i /admin-samtale.
// Tjekker status løbende (hvert 30. sek., kun når fanen er synlig), så en besøgende,
// der allerede har siden åben, ser knappen dukke op, når Jan går online.
// variant="header": til menuen (Tailwind). variant="inline": til CTA-bokse på emnesider.

import Link from "next/link"
import { useRouter } from "next/router"
import { useEffect, useState } from "react"

const POLL_MS = 30_000

// Deler ét kald mellem flere knapper på samme side (cache i 5 sek.)
let cached: { at: number; promise: Promise<boolean> } | null = null
export function fetchSamtaleAvailable(): Promise<boolean> {
  if (cached && Date.now() - cached.at < 5_000) return cached.promise
  const promise = fetch("/api/samtale/request", { cache: "no-store" })
    .then(r => r.json())
    .then(d => Boolean(d.available))
    .catch(() => false)
  cached = { at: Date.now(), promise }
  return promise
}

export function useSamtaleAvailable(): boolean {
  const router = useRouter()
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let alive = true
    const check = () => {
      if (document.visibilityState !== "visible") return
      fetchSamtaleAvailable().then(a => { if (alive) setAvailable(a) })
    }
    check()
    const t = setInterval(check, POLL_MS)
    document.addEventListener("visibilitychange", check)
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", check) }
  }, [router.asPath])

  return available
}

export default function SamtaleNuKnap({ variant = "inline", onClick }: { variant?: "header" | "inline"; onClick?: () => void }) {
  const router = useRouter()
  const available = useSamtaleAvailable()

  if (!available || router.pathname === "/samtale-nu") return null

  const dot = (
    <span aria-hidden style={{ display: "inline-block", width: "8px", height: "8px", borderRadius: "50%", background: "#3FA34D", marginRight: "8px", verticalAlign: "middle" }} />
  )

  if (variant === "header") {
    return (
      <Link
        href="/samtale-nu"
        onClick={onClick}
        className="border border-accent text-accent px-3 py-2 rounded-lg hover:bg-accent/10 transition whitespace-nowrap"
      >
        {dot}Samtale nu
      </Link>
    )
  }

  return (
    <Link
      href="/samtale-nu"
      onClick={onClick}
      style={{ fontSize: "14px", color: "#5A7049", textDecoration: "none", fontWeight: 500, padding: "7px 14px", border: "1px solid #627A52", borderRadius: "4px", background: "#fff" }}
    >
      {dot}Samtale nu – Jan er online
    </Link>
  )
}
