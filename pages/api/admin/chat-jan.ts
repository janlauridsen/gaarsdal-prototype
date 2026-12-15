// pages/api/admin/chat-jan.ts
//
// GET  ?secret                -> { threads }                  (oversigt)
// GET  ?secret&id             -> { thread, messages }         (én tråd, markeres læst)
// POST { secret, id, text }   -> { ok, email }                (Jan svarer)
// POST { secret, id, action: "resolve" } -> fjerner "haster"-markering

import type { NextApiRequest, NextApiResponse } from "next"
import { addMessage, emailVisitor, getMessages, getThread, listThreads, saveThread } from "../_utils/chat"

const VISITOR_ACTIVE_MS = 60 * 1000 // besøgende har tråden åben -> ingen mail

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const adminSecret = process.env.ADMIN_SECRET
  if (!adminSecret) return res.status(503).json({ error: "ADMIN_SECRET ikke konfigureret" })
  const secret = req.method === "GET" ? req.query.secret : req.body?.secret
  if (secret !== adminSecret) return res.status(401).json({ error: "Ugyldig secret" })
  res.setHeader("Cache-Control", "no-store")

  if (req.method === "GET") {
    const id = req.query.id ? String(req.query.id) : ""
    if (!id) {
      const threads = (await listThreads(50)).map(({ token, ...rest }) => rest)
      return res.status(200).json({ threads })
    }
    const thread = await getThread(id)
    if (!thread) return res.status(404).json({ error: "Ikke fundet" })
    if (thread.unreadForJan) { thread.unreadForJan = 0; await saveThread(thread) }
    const { token, ...safe } = thread
    return res.status(200).json({ thread: safe, messages: await getMessages(id) })
  }

  if (req.method !== "POST") return res.status(405).end()

  const { id, text, action } = req.body as { id?: string; text?: string; action?: string }
  const thread = id ? await getThread(id) : null
  if (!thread) return res.status(404).json({ error: "Ikke fundet" })

  if (action === "resolve") {
    thread.urgent = false
    await saveThread(thread)
    return res.status(200).json({ ok: true })
  }

  const msg = String(text || "").trim().slice(0, 4000)
  if (!msg) return res.status(400).json({ error: "Tom besked" })

  thread.unreadForJan = 0
  await addMessage(thread, "jan", msg)

  // Mail kun, hvis den besøgende ikke sidder med tråden åben lige nu
  const visitorActive = Date.now() - thread.visitorSeenAt < VISITOR_ACTIVE_MS
  const email = visitorActive ? "visitor_active" : await emailVisitor(thread)
  console.log(`[chat-jan] svar thread=${thread.id} email=${email} visitorSeenSec=${Math.round((Date.now() - thread.visitorSeenAt) / 1000)}`)

  return res.status(200).json({ ok: true, email })
}
