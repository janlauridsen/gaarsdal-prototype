// pages/api/samtale/status.ts
//
// GET ?id=<uuid> -> { status, meetUrl? }
// Meet-linket udleveres kun, når Jan har accepteret.

import type { NextApiRequest, NextApiResponse } from "next"
import { getRequest } from "../_utils/samtale"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).end()
  const id = String(req.query.id || "")
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Ugyldigt id" })

  const r = await getRequest(id)
  if (!r) return res.status(404).json({ error: "Ikke fundet" })

  res.setHeader("Cache-Control", "no-store")
  return res.status(200).json({
    status: r.status,
    preferPhone: Boolean(r.preferPhone),
    meetUrl: r.status === "accepted" && !r.preferPhone ? process.env.SAMTALE_MEET_URL || null : null,
  })
}
