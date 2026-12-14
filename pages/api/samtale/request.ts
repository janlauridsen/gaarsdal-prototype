// pages/api/samtale/request.ts
//
// POST: besøgende anmoder om en spontan forsamtale.
// GET:  er Jan tilgængelig lige nu? -> { available }

import type { NextApiRequest, NextApiResponse } from "next"
import crypto from "crypto"
import { getRedisClient } from "../../../chat/persistence/redis"
import { isAvailable, notifyPhone, saveRequest, SamtaleRequest } from "../_utils/samtale"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === "GET") {
    return res.status(200).json({ available: await isAvailable() })
  }
  if (req.method !== "POST") return res.status(405).end()

  const { name, phone, topic, notAcute, website, preferPhone } = (req.body || {}) as {
    name?: string; phone?: string; topic?: string; notAcute?: boolean; website?: string; preferPhone?: boolean
  }

  // Honeypot
  if (website && website.trim()) return res.status(200).json({ ok: true, id: "x" })

  if (!name?.trim() || !phone?.trim()) {
    return res.status(400).json({ error: "Udfyld venligst navn og telefon." })
  }
  if (!notAcute) {
    return res.status(400).json({ error: "Bekræft venligst, at det ikke er akut." })
  }

  const redis = getRedisClient()
  if (!redis) return res.status(503).json({ error: "Tjenesten er ikke tilgængelig lige nu." })

  if (!(await isAvailable())) {
    return res.status(409).json({ error: "Jan er ikke tilgængelig lige nu." })
  }

  // Rate limit: max 3 forespørgsler pr. IP pr. time
  const ip = req.headers["x-forwarded-for"]?.toString().split(",")[0].trim() || req.socket.remoteAddress || "unknown"
  const rateKey = `samtale:rate:${ip}`
  const count = await redis.incr(rateKey)
  if (count === 1) await redis.expire(rateKey, 60 * 60)
  if (count > 3) return res.status(429).json({ error: "For mange forespørgsler. Prøv igen senere." })

  const r: SamtaleRequest = {
    id: crypto.randomUUID(),
    name: name.trim().slice(0, 80),
    phone: phone.trim().slice(0, 30),
    topic: (topic || "").trim().slice(0, 300),
    preferPhone: Boolean(preferPhone),
    status: "pending",
    createdAt: Date.now(),
  }
  await saveRequest(r)
  await notifyPhone()

  return res.status(200).json({ ok: true, id: r.id })
}
