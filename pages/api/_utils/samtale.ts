// pages/api/_utils/samtale.ts
//
// Fælles logik for "Samtale nu": spontane forsamtaler med to-trins godkendelse.
// 1) Besøgende sender forespørgsel -> push til Jans telefon (ntfy)
// 2) Jan accepterer/afviser i /admin-samtale -> besøgende får Meet-link
//
// Env:
//   NTFY_TOPIC        hemmeligt ntfy-emne (må ikke committes)
//   SAMTALE_MEET_URL  fast Google Meet-link
//   ADMIN_SECRET      samme som øvrig admin

import { getRedisClient } from "../../../chat/persistence/redis"

export type SamtaleStatus = "pending" | "accepted" | "declined" | "timeout"

export interface SamtaleRequest {
  id: string
  name: string
  phone: string
  topic: string
  preferPhone?: boolean
  status: SamtaleStatus
  createdAt: number
  decidedAt?: number
}

export const AVAILABLE_KEY = "samtale:available"
export const INDEX_KEY = "samtale:index"
export const reqKey = (id: string) => `samtale:req:${id}`

export const REQUEST_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 dage
export const PENDING_TIMEOUT_MS = 10 * 60 * 1000 // 10 min uden svar -> timeout

function parse<T>(raw: unknown): T | null {
  if (!raw) return null
  if (typeof raw === "object") return raw as T
  try { return JSON.parse(raw as string) as T } catch { return null }
}

export async function isAvailable(): Promise<boolean> {
  const redis = getRedisClient()
  if (!redis) return false
  const v = await redis.get(AVAILABLE_KEY)
  return v === true || v === "1" || v === 1 || v === "true"
}

export async function setAvailable(on: boolean): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  if (on) await redis.set(AVAILABLE_KEY, "1")
  else await redis.del(AVAILABLE_KEY)
}

export async function getRequest(id: string): Promise<SamtaleRequest | null> {
  const redis = getRedisClient()
  if (!redis) return null
  const r = parse<SamtaleRequest>(await redis.get(reqKey(id)))
  if (!r) return null
  // Automatisk timeout, hvis Jan ikke har svaret i tide
  if (r.status === "pending" && Date.now() - r.createdAt > PENDING_TIMEOUT_MS) {
    r.status = "timeout"
    r.decidedAt = Date.now()
    await saveRequest(r)
  }
  return r
}

export async function saveRequest(r: SamtaleRequest): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  await redis.set(reqKey(r.id), JSON.stringify(r), { ex: REQUEST_TTL_SECONDS })
  await redis.zadd(INDEX_KEY, { score: r.createdAt, member: r.id })
}

export async function listRecent(limit = 20): Promise<SamtaleRequest[]> {
  const redis = getRedisClient()
  if (!redis) return []
  const ids = (await redis.zrange(INDEX_KEY, 0, limit - 1, { rev: true })) as string[]
  const out: SamtaleRequest[] = []
  for (const id of ids) {
    const r = await getRequest(String(id))
    if (r) out.push(r)
  }
  return out
}

// Push til Jans telefon. Kun neutral tekst - ingen persondata via ntfy.sh.
export async function notifyPhone(): Promise<void> {
  const topic = process.env.NTFY_TOPIC
  if (!topic) return
  const site = process.env.SITE_URL || "https://gaarsdal.net"
  try {
    await fetch("https://ntfy.sh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        title: "Ny samtaleforespørgsel",
        message: "Nogen ønsker en samtale nu. Åbn admin på laptoppen.",
        priority: 5,
        tags: ["telephone_receiver"],
        click: `${site}/admin-samtale`,
      }),
    })
  } catch {
    // Notifikation må aldrig vælte forespørgslen
  }
}
