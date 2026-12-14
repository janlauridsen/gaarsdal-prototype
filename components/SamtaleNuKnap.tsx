// components/SamtaleNuKnap.tsx
//
// "Samtale nu"-knap. Vises KUN når Jan har sat sig til tilgængelig i /admin-samtale.
// variant="header": til menuen (Tailwind). variant="inline": til CTA-bokse på emnesider.

import Link from "next/link"
import { useRouter } from "next/router"
import { useEffect, useState } from "react"

// Én fælles forespørgsel pr. sidevisning, selv om knappen optræder flere steder
let availablePromise: Promise<boolean> | null = null
function fetchAvailable(): Promise<boolean> {
  if (!availablePromise) {
    availablePromise = fetch("/api/samtale/request")
      .then(r => r.json())
      .then(d => Boolean(d.available))
      .catch(() => false)
    // Nulstil efter 60 sek., så klient-side navigation får frisk status
    setTimeout(() => { availablePromise = null }, 60_000)
  }
  return availablePromise
}

export default function SamtaleNuKnap({ variant = "inline", onClick }: { variant?: "header" | "inline"; onClick?: () => void }) {
  const router = useRouter()
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let alive = true
    fetchAvailable().then(a => { if (alive) setAvailable(a) })
    return () => { alive = false }
  }, [router.asPath])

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
