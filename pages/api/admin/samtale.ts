// pages/api/admin/samtale.ts
//
// GET  ?secret=...                      -> { available, requests }
// POST { secret, action, id?, available? }
//   action: "accept" | "decline" | "setAvailable"

import type { NextApiRequest, NextApiResponse } from "next"
import { getRequest, isAvailable, listRecent, saveRequest, setAvailable } from "../_utils/samtale"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const adminSecret = process.env.ADMIN_SECRET
  if (!adminSecret) return res.status(503).json({ error: "ADMIN_SECRET ikke konfigureret" })

  const secret = req.method === "GET" ? req.query.secret : req.body?.secret
  if (secret !== adminSecret) return res.status(401).json({ error: "Ugyldig secret" })

  res.setHeader("Cache-Control", "no-store")

  if (req.method === "GET") {
    return res.status(200).json({
      available: await isAvailable(),
      requests: await listRecent(20),
      meetConfigured: Boolean(process.env.SAMTALE_MEET_URL),
      ntfyConfigured: Boolean(process.env.NTFY_TOPIC),
    })
  }

  if (req.method !== "POST") return res.status(405).end()

  const { action, id, available } = req.body as { action?: string; id?: string; available?: boolean }

  if (action === "setAvailable") {
    await setAvailable(Boolean(available))
    return res.status(200).json({ ok: true, available: Boolean(available) })
  }

  if ((action === "accept" || action === "decline") && id) {
    const r = await getRequest(id)
    if (!r) return res.status(404).json({ error: "Ikke fundet" })
    if (r.status !== "pending") return res.status(409).json({ error: `Allerede ${r.status}` })
    r.status = action === "accept" ? "accepted" : "declined"
    r.decidedAt = Date.now()
    await saveRequest(r)
    return res.status(200).json({ ok: true, status: r.status })
  }

  return res.status(400).json({ error: "Ukendt handling" })
}
