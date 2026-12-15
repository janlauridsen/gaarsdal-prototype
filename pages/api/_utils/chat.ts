// pages/api/_utils/chat.ts
//
// "Skriv med Jan": menneskelig chat mellem besøgende og Jan.
// Virker både når Jan er online (live) og offline (svar + mail med link).
//
// Redis (Upstash), alle nøgler udløber efter 30 dage uden aktivitet:
//   gaarsdal:chat:thread:<id>   tråd-metadata (JSON)
//   gaarsdal:chat:msgs:<id>     liste af beskeder (JSON)
//   gaarsdal:chat:index         sorted set, score = seneste aktivitet
//
// Env: NTFY_TOPIC, RESEND_API_KEY, HANDOFF_FROM_EMAIL (valgfri), SITE_URL (valgfri)

import crypto from "crypto"
import { getRedisClient } from "../../../chat/persistence/redis"
import { createOpenAiCompatibleClient } from "../../../chat/ai/provider"
import { classifySafety, detectFastCrisis } from "../../../chat/ai/capabilities/shared/safetyClassifier"

export const CHAT_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 dage
const INDEX_KEY = "gaarsdal:chat:index"
const threadKey = (id: string) => `gaarsdal:chat:thread:${id}`
const msgsKey = (id: string) => `gaarsdal:chat:msgs:${id}`

export type ChatFrom = "visitor" | "jan" | "system"

export interface ChatMessage { from: ChatFrom; text: string; at: number }

export interface ChatThread {
  id: string
  token: string          // hemmelig nøgle i besøgendes link
  name: string
  email: string
  createdAt: number
  lastAt: number
  lastFrom: ChatFrom
  unreadForJan: number
  visitorSeenAt: number  // sidst den besøgende havde tråden åben
  urgent: boolean        // mulig krise fundet i en besked
}

export const CRISIS_TEXT =
  "Automatisk besked: Hvis du har det meget svært lige nu eller tanker om at skade dig selv, så vent ikke på svar her. " +
  "Ring til Livslinien på 70 201 201, kontakt din læge eller vagtlæge – eller ring 112 ved akut fare. " +
  "Jan har fået besked og svarer, så snart han kan."

function parse<T>(raw: unknown): T | null {
  if (!raw) return null
  if (typeof raw === "object") return raw as T
  try { return JSON.parse(raw as string) as T } catch { return null }
}

export function tokensMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a), bb = Buffer.from(b)
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb)
}

export async function getThread(id: string): Promise<ChatThread | null> {
  const redis = getRedisClient()
  if (!redis || !/^[0-9a-f-]{36}$/i.test(id)) return null
  return parse<ChatThread>(await redis.get(threadKey(id)))
}

export async function saveThread(t: ChatThread): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  await redis.set(threadKey(t.id), JSON.stringify(t), { ex: CHAT_TTL_SECONDS })
  await redis.expire(msgsKey(t.id), CHAT_TTL_SECONDS)
  await redis.zadd(INDEX_KEY, { score: t.lastAt, member: t.id })
}

export async function getMessages(id: string): Promise<ChatMessage[]> {
  const redis = getRedisClient()
  if (!redis) return []
  const raw = (await redis.lrange(msgsKey(id), 0, -1)) as unknown[]
  return raw.map(r => parse<ChatMessage>(r)).filter((m): m is ChatMessage => Boolean(m))
}

export async function addMessage(t: ChatThread, from: ChatFrom, text: string): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  const msg: ChatMessage = { from, text, at: Date.now() }
  await redis.rpush(msgsKey(t.id), JSON.stringify(msg))
  if (from !== "system") { t.lastAt = msg.at; t.lastFrom = from }
  if (from === "visitor") t.unreadForJan += 1
  await saveThread(t)
}

export async function createThread(name: string, email: string): Promise<ChatThread> {
  const now = Date.now()
  const t: ChatThread = {
    id: crypto.randomUUID(),
    token: crypto.randomBytes(24).toString("hex"),
    name, email, createdAt: now, lastAt: now, lastFrom: "visitor",
    unreadForJan: 0, visitorSeenAt: now, urgent: false,
  }
  await saveThread(t)
  return t
}

export async function listThreads(limit = 50): Promise<ChatThread[]> {
  const redis = getRedisClient()
  if (!redis) return []
  const ids = (await redis.zrange(INDEX_KEY, 0, limit - 1, { rev: true })) as string[]
  const out: ChatThread[] = []
  for (const id of ids) {
    const t = await getThread(String(id))
    if (t) out.push(t)
    else await redis.zrem(INDEX_KEY, id) // udløbet tråd - ryd op i indekset
  }
  return out
}

// Sikkerhedstjek af besøgendes besked. Hurtig frase-kontrol, ellers LLM (temperatur 0).
export async function looksLikeCrisis(text: string, recent: string): Promise<boolean> {
  const fast = detectFastCrisis(text, "standard")
  if (fast) return true
  try {
    const s = await classifySafety(createOpenAiCompatibleClient(), text, recent, false, false, "standard")
    return s.crisis
  } catch {
    return false
  }
}

// Push til Jans telefon. Ingen persondata via ntfy.sh.
export async function notifyJan(urgent: boolean): Promise<void> {
  const topic = process.env.NTFY_TOPIC
  if (!topic) return
  const site = process.env.SITE_URL || "https://gaarsdal.net"
  try {
    await fetch("https://ntfy.sh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        title: urgent ? "HASTER: ny chatbesked" : "Ny chatbesked",
        message: urgent ? "Mulig krise i en besked. Åbn chatten." : "Nogen har skrevet til dig.",
        priority: urgent ? 5 : 4,
        tags: urgent ? ["rotating_light"] : ["speech_balloon"],
        click: `${site}/admin-chat`,
      }),
    })
  } catch { /* må aldrig vælte beskeden */ }
}

// Mail til besøgende om at Jan har svaret. Kun link - ikke selve beskeden.
export async function emailVisitor(t: ChatThread): Promise<string> {
  const key = process.env.RESEND_API_KEY
  if (!key) { console.error(`[chat-jan] mail skipped: RESEND_API_KEY mangler thread=${t.id}`); return "skipped_no_key" }
  if (!t.email.includes("@")) { console.error(`[chat-jan] mail skipped: ugyldig mail thread=${t.id}`); return "skipped_no_email" }
  const site = process.env.SITE_URL || "https://gaarsdal.net"
  const from = process.env.HANDOFF_FROM_EMAIL ?? "noreply@gaarsdal.net"
  const link = `${site}/skriv-med-jan?id=${t.id}&t=${t.token}`
  const html = [
    `<p>Hej ${escapeHtml(t.name)}</p>`,
    `<p>Jan Gaarsdal har svaret på din besked.</p>`,
    `<p><a href="${link}" style="display:inline-block;background:#627A52;color:#fff;padding:10px 18px;border-radius:4px;text-decoration:none">Læs svaret og skriv videre</a></p>`,
    `<p style="color:#888;font-size:12px">Linket er personligt – del det ikke. Samtalen slettes automatisk 30 dage efter sidste besked.</p>`,
  ].join("")
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ from, to: [t.email], subject: "Jan har svaret dig", html }),
    })
    if (r.ok) {
      console.log(`[chat-jan] mail sendt thread=${t.id}`)
      return "sent"
    }
    const body = await r.text().catch(() => "")
    console.error(`[chat-jan] mail fejlede thread=${t.id} status=${r.status} from=${from} body=${body.slice(0, 300)}`)
    return `error_${r.status}`
  } catch (e: any) {
    console.error(`[chat-jan] mail exception thread=${t.id} ${String(e?.message || e).slice(0, 200)}`)
    return "exception"
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string))
}

export function clientIp(headers: Record<string, string | string[] | undefined>, fallback?: string): string {
  const xf = headers["x-forwarded-for"]
  return (Array.isArray(xf) ? xf[0] : xf)?.split(",")[0].trim() || fallback || "unknown"
}

export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const redis = getRedisClient()
  if (!redis) return false
  const n = await redis.incr(key)
  if (n === 1) await redis.expire(key, windowSeconds)
  return n <= max
}
