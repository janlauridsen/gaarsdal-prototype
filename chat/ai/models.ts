// chat/ai/models.ts
// Én fælles standardmodel for alle LLM-kald, der ikke har en egen env-variabel.
// Skift model i Vercel: LLM_DEFAULT_MODEL (fx gpt-6-luna). HYPNO_MODEL og TTM_MODEL
// har stadig forrang de steder, hvor de bruges.
//
// Baggrund: gpt-4o, gpt-4o-mini, gpt-4.1 og gpt-4.1-mini lukkes i OpenAI's API 2027-01-14.

export function defaultModel(): string {
  return process.env.LLM_DEFAULT_MODEL ?? "gpt-4o-mini"
}

// GPT-5/GPT-6-familien er reasoning-modeller. Uden reasoning_effort bruger de
// "medium" som standard, hvilket giver langsommere og dyrere svar.
export function isReasoningModel(model: string): boolean {
  return /^gpt-(5|6)/.test(model)
}

// Ekstra parametre til OpenAI /chat/completions for den givne model.
// Styr evt. via env LLM_REASONING_EFFORT (none | low | medium | high).
export function openAiModelParams(model: string): Record<string, unknown> {
  return isReasoningModel(model) ? { reasoning_effort: process.env.LLM_REASONING_EFFORT ?? "none" } : {}
}
