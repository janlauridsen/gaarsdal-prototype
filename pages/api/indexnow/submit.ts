// pages/api/indexnow/submit.ts
// Sender alle URL'er fra sitemap.xml til IndexNow (Bing m.fl.), så nye og ændrede sider opdages hurtigt.
// Ingen hemmelighed: endpointet sender kun sitets egne URL'er og er begrænset til ét kald pr. time.
// Nøglen er offentlig efter IndexNow-protokollen og ligger i public/9afc4e482cb42c684391899b6b512139.txt
import type { NextApiRequest, NextApiResponse } from "next"
import { getRedisClient } from "../../../chat/persistence/redis"

const HOST = "gaarsdal.net"
const KEY = "9afc4e482cb42c684391899b6b512139"
const LOCK_KEY = "gaarsdal:indexnow:lock"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST" && req.method !== "GET") return res.status(405).json({ error: "Method not allowed" })

  const redis = getRedisClient()
  if (redis) {
    const ok = await redis.set(LOCK_KEY, Date.now(), { nx: true, ex: 3600 })
    if (!ok) return res.status(429).json({ error: "Allerede sendt inden for den seneste time" })
  }

  const sitemap = await fetch(`https://${HOST}/sitemap.xml`).then((r) => r.text()).catch(() => "")
  const urlList = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g))
    .map((m) => m[1].trim())
    .filter((u) => u.startsWith(`https://${HOST}/`))
  if (urlList.length === 0) return res.status(500).json({ error: "Ingen URL'er fundet i sitemap.xml" })

  const r = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList }),
  })
  const body = await r.text().catch(() => "")
  console.log(`[indexnow] status=${r.status} urls=${urlList.length} body=${body.slice(0, 200)}`)
  return res.status(200).json({ indexnowStatus: r.status, submitted: urlList.length })
}
