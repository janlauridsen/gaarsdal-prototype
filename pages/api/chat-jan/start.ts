// pages/api/chat-jan/start.ts
//
// POST { name, email, text, website } -> { id, token }
// Starter en ny tråd i "Skriv med Jan".

import type { NextApiRequest, NextApiResponse } from "next"
import { addMessage, clientIp, createThread, CRISIS_TEXT, looksLikeCrisis, notifyJan, rateLimit } from "../_utils/chat"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).end()
  const { name, email, text, website } = (req.body || {}) as { name?: string; email?: string; text?: string; website?: string }

  if (website && website.trim()) return res.status(200).json({ id: "x", token: "x" }) // honeypot

  const n = (name || "").trim().slice(0, 80)
  const e = (email || "").trim().slice(0, 120)
  const t = (text || "").trim().slice(0, 2000)
  if (!n || !t) return res.status(400).json({ error: "Skriv venligst dit navn og en besked." })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({ error: "Skriv venligst en gyldig e-mail, så du kan få besked, når Jan svarer." })

  const ip = clientIp(req.headers, req.socket.remoteAddress)
  if (!(await rateLimit(`gaarsdal:chat:rate:start:${ip}`, 5, 3600))) {
    return res.status(429).json({ error: "For mange nye samtaler. Prøv igen senere." })
  }

  const thread = await createThread(n, e)
  await addMessage(thread, "visitor", t)

  const crisis = await looksLikeCrisis(t, "")
  if (crisis) {
    thread.urgent = true
    await addMessage(thread, "system", CRISIS_TEXT)
  }
  await notifyJan(crisis)

  return res.status(200).json({ id: thread.id, token: thread.token })
}
