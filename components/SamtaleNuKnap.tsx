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

  if (variant === "header") {
    // Foto af Jan med pulserende grøn "online"-prik (kendt mønster fra Messenger/Teams)
    return (
      <Link
        href="/samtale-nu"
        onClick={onClick}
        aria-label="Jan er online nu – start en gratis forsamtale"
        title="Jan er online nu – start en gratis forsamtale"
        className="flex items-center gap-2 rounded-full pr-1 hover:opacity-85 transition"
      >
        <span className="relative inline-block" style={{ width: 34, height: 34 }}>
          <img
            src="/jan-gaarsdal.jpg"
            alt=""
            width={34}
            height={34}
            className="rounded-full object-cover"
            style={{ width: 34, height: 34, border: "2px solid #fff" }}
          />
          <span className="absolute" style={{ right: -1, bottom: -1, width: 12, height: 12 }}>
            <span className="absolute inline-flex h-full w-full rounded-full animate-ping" style={{ background: "#3FA34D", opacity: 0.6 }} />
            <span className="relative inline-flex rounded-full" style={{ width: 12, height: 12, background: "#3FA34D", border: "2px solid #fff" }} />
          </span>
        </span>
        <span className="hidden sm:inline text-sm font-medium whitespace-nowrap" style={{ color: "#2E6B36" }}>Online nu</span>
      </Link>
    )
  }

  return (
    <Link
      href="/samtale-nu"
      onClick={onClick}
      style={{ fontSize: "14px", color: "#5A7049", textDecoration: "none", fontWeight: 500, padding: "7px 14px", border: "1px solid #627A52", borderRadius: "4px", background: "#fff" }}
    >
      <span aria-hidden style={{ display: "inline-block", width: "8px", height: "8px", borderRadius: "50%", background: "#3FA34D", marginRight: "8px", verticalAlign: "middle" }} />
      Samtale nu – Jan er online
    </Link>
  )
}
