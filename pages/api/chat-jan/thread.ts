// pages/api/chat-jan/thread.ts
//
// GET  ?id&t                 -> { name, messages, janOnline }   (besøgende læser tråden)
// POST { id, t, text }       -> { ok }                          (besøgende skriver)

import type { NextApiRequest, NextApiResponse } from "next"
import { addMessage, CRISIS_TEXT, getMessages, getThread, looksLikeCrisis, notifyJan, rateLimit, saveThread, tokensMatch } from "../_utils/chat"
import { isAvailable } from "../_utils/samtale"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store")
  const src = req.method === "GET" ? req.query : (req.body || {})
  const id = String(src.id || "")
  const token = String(src.t || "")

  const thread = await getThread(id)
  if (!thread || !token || !tokensMatch(token, thread.token)) {
    return res.status(404).json({ error: "Samtalen findes ikke eller er udløbet." })
  }

  if (req.method === "GET") {
    thread.visitorSeenAt = Date.now()
    await saveThread(thread)
    const messages = await getMessages(id)
    return res.status(200).json({ name: thread.name, messages, janOnline: await isAvailable() })
  }

  if (req.method !== "POST") return res.status(405).end()

  const text = String(req.body?.text || "").trim().slice(0, 2000)
  if (!text) return res.status(400).json({ error: "Tom besked." })
  if (!(await rateLimit(`gaarsdal:chat:rate:msg:${id}`, 30, 3600))) {
    return res.status(429).json({ error: "For mange beskeder. Prøv igen om lidt." })
  }

  const recent = (await getMessages(id)).slice(-4).map(m => `${m.from}: ${m.text}`).join("\n")
  thread.visitorSeenAt = Date.now()
  await addMessage(thread, "visitor", text)

  const crisis = await looksLikeCrisis(text, recent)
  if (crisis) {
    thread.urgent = true
    await addMessage(thread, "system", CRISIS_TEXT)
  }
  await notifyJan(crisis)

  return res.status(200).json({ ok: true })
}
