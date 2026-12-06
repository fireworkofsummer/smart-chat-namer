// Pure title-detection, transcript formatting, prompt building, and sanitization helpers.
// No Node.js built-ins so both worker and tests can run it anywhere.
import type { NamerSettings, TitleStyle } from './settings'

export type ConversationMessage = {
  role: 'user' | 'assistant'
  text: string
}

const GENERIC_EXACT_TITLES = new Set([
  '',
  'chat',
  'new chat',
  'untitled',
  'untitled chat',
  'conversation',
  'new conversation',
  'session',
  'new session',
  'agent',
  'terminal',
  'shell',
  'bash',
  'zsh',
  'fish',
  'sh',
  'cmd',
  'cmd.exe',
  'powershell',
  'pwsh',
  'pwsh.exe',
  'windows powershell',
  'claude',
  'claude code',
  'claude chat',
  'codex',
  'codex chat',
  'antigravity',
  'antigravity chat',
  'pi',
  'pi chat',
  'gemini',
  'gemini chat',
  'opencode',
  'opencode chat',
  'deepseek harness',
  'dsh',
  'cursor',
  'copilot',
  'kimi',
  'qwen',
  'qwen code',
  '新对话',
  '未命名',
  '未命名对话',
  '对话'
])

/** Normalizes whitespace and case for title comparisons. */
export function normalizeTitle(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Deterministic lightweight FNV-1a 64-bit-like hex hash (no node:crypto needed). */
export function hashText(input: string): string {
  const normalized = normalizeTitle(input).slice(0, 500)
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Checks whether a tab title is a generic placeholder (e.g. "Antigravity Chat", "New Chat",
 * "Claude", "pwsh", or "<agent> Chat").
 */
export function isGenericTitle(title: string | null | undefined, agent?: string | null): boolean {
  const norm = normalizeTitle(title)
  if (!norm) return true
  if (GENERIC_EXACT_TITLES.has(norm)) return true

  if (agent) {
    const agentNorm = normalizeTitle(agent).replace(/[-_]+/g, ' ')
    if (
      norm === agentNorm ||
      norm === `${agentNorm} chat` ||
      norm === `${agentNorm} agent` ||
      norm === `${agentNorm} session`
    ) {
      return true
    }
  }

  // Common terminal prompt / path titles like "D:\WorkSpace\..." or "~/project" or "node"
  if (/^[a-z]:\\/i.test(norm) || norm.startsWith('~/') || norm.startsWith('/')) {
    return true
  }
  if (/^(new\s+)?[a-z0-9_-]+\s+chat(\s+#?\d+)?$/i.test(norm)) {
    return true
  }
  return false
}

/**
 * Detects when Orca's built-in namer simply copied or truncated the user's first message
 * (e.g., "你来看一下lab3里面的要求，告诉我要做什么？" or "orca自带的对话命名功能太垃圾了...").
 */
export function isRawFirstMessageTitle(
  title: string | null | undefined,
  firstUserMessage: string | null | undefined
): boolean {
  const normTitle = normalizeTitle(title)
  const normMsg = normalizeTitle(firstUserMessage)
  if (!normTitle || !normMsg) return false

  const strippedTitle = normTitle.replace(/(?:\.{2,}|…)+\s*$/, '').trim()
  if (strippedTitle.length < 4) return false

  if (normMsg === strippedTitle || normMsg === normTitle) return true
  if (normMsg.startsWith(strippedTitle) && strippedTitle.length >= Math.min(10, normMsg.length)) {
    return true
  }

  // Also catch titles that wrap or lightly strip punctuation from the first message
  const compactTitle = strippedTitle.replace(/[\s"'`.,!?;:()[\]{}，。！？；：（）【】《》]+/g, '')
  const compactMsg = normMsg.replace(/[\s"'`.,!?;:()[\]{}，。！？；：（）【】《》]+/g, '')
  if (
    compactTitle.length >= 6 &&
    (compactMsg === compactTitle || compactMsg.startsWith(compactTitle))
  ) {
    return true
  }

  return false
}

/** Returns true if the title clearly looks like an auto-generated placeholder or verbatim first prompt. */
export function isDefaultOrcaTitle(
  title: string | null | undefined,
  agent?: string | null,
  firstUserMessage?: string | null
): boolean {
  return isGenericTitle(title, agent) || isRawFirstMessageTitle(title, firstUserMessage)
}

function collapseNoisyBlocks(text: string): string {
  // Replace huge fenced code blocks with a brief placeholder so we preserve topic without blowing up tokens.
  const withoutBigCode = text.replace(/```[\s\S]*?```/g, (block) => {
    if (block.length <= 240) return block
    const firstLine = block.split('\n')[0] ?? '```'
    return `${firstLine}\n[code omitted]\n\`\`\``
  })
  return withoutBigCode.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

function truncateText(text: string, maxChars: number): string {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars.slice(0, maxChars - 1).join('').trimEnd()}…`
}

/**
 * Formats conversation messages into a compact, high-signal transcript excerpt
 * (prioritizing the first turn plus recent turns if the conversation is longer).
 */
export function buildConversationExcerpt(
  messages: readonly ConversationMessage[],
  workspace?: string | null
): string {
  const clean = messages
    .map((m) => ({ role: m.role, text: collapseNoisyBlocks(m.text) }))
    .filter((m) => m.text.length > 0)

  if (clean.length === 0) return ''

  // Keep the opening exchange (first 2 messages) plus the latest 2 messages if longer
  let selected: ConversationMessage[]
  if (clean.length <= 4) {
    selected = clean
  } else {
    selected = [...clean.slice(0, 2), ...clean.slice(-2)]
  }

  const lines: string[] = []
  if (workspace && workspace.trim()) {
    lines.push(`Workspace: ${workspace.trim()}`)
  }

  for (const msg of selected) {
    const label = msg.role === 'user' ? 'User' : 'Assistant'
    const budget = msg.role === 'user' ? 700 : 500
    lines.push(`${label}: ${truncateText(msg.text, budget)}`)
  }

  return lines.join('\n\n')
}

function styleInstruction(style: TitleStyle, maxLen: number): string {
  switch (style) {
    case 'emoji':
      return [
        'Use the same primary language as the conversation.',
        'Start with 1 relevant emoji followed by a single space, then a crisp action/topic phrase (e.g. "🔧 重写 Orca 对话命名插件" or "🐛 Fix OAuth callback").',
        `Keep the total length within ${maxLen} characters.`
      ].join(' ')
    case 'zh':
      return [
        'Always write the title in Simplified Chinese (keep technical identifiers like Orca, OAuth, API in English).',
        'Use a concise verb-object or topic phrase (ideally 5–14 Chinese characters, e.g. "重写 Orca 对话命名插件").',
        `Never exceed ${maxLen} characters.`
      ].join(' ')
    case 'en':
      return [
        'Always write the title in concise English (ideally 3–6 words, sentence case, e.g. "Rewrite Orca chat namer plugin").',
        `Never exceed ${maxLen} characters.`
      ].join(' ')
    case 'concise':
    default:
      return [
        'Match the primary language of the user\'s message (Chinese if the user wrote Chinese; English if English; keep technical terms accurate).',
        'Write a crisp verb-object or topic phrase summarizing the core task (e.g. "重写 Orca 对话命名插件" or "Fix OAuth callback redirect").',
        `Keep it short and scannable, strictly within ${maxLen} characters.`
      ].join(' ')
  }
}

export function buildSystemPrompt(settings: NamerSettings): string {
  const baseRules = [
    'You generate short, accurate tab titles for coding/AI chat conversations.',
    styleInstruction(settings.titleStyle, settings.maxTitleLength),
    'Output ONLY the title text on a single line.',
    'Do NOT include quotes, markdown, numbering, prefixes like "Title:" or "标题：", or trailing punctuation (., 。, ?, ？, !, ！).',
    'Never copy a full raw question verbatim; distill the actual goal or subject.'
  ].join('\n')

  const custom = settings.customSystemPrompt.trim()
  if (!custom) return baseRules
  return `${baseRules}\n\nAdditional user preferences:\n${custom}`
}

export function buildUserPrompt(excerpt: string): string {
  return [
    'Generate the best tab title for the following conversation excerpt:',
    '',
    '<conversation>',
    excerpt,
    '</conversation>',
    '',
    'Respond with ONLY the single-line title.'
  ].join('\n')
}

/**
 * Cleans raw LLM / CLI output into a safe, single-line tab title.
 * Handles reasoning tags (<think>...</think>), code fences, markdown bold, quotes,
 * label prefixes ("Title:", "标题："), and character length truncation.
 */
export function sanitizeGeneratedTitle(raw: string, maxLength: number): string {
  if (!raw) return ''

  // Strip reasoning blocks emitted by thinking models (e.g. DeepSeek-R1, Qwen3)
  let text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()

  // Strip fenced code blocks if the model wrapped the answer in ```...```
  text = text.replace(/^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/g, '$1').trim()

  // Take the first meaningful non-empty line
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  text = lines[0] ?? ''

  // Strip common prefixes like "Title:", "标题：", "- ", "* ", "1. "
  text = text
    .replace(/^(?:title|chat title|tab title|subject|标题|对话标题|名称)\s*[:：\-—]\s*/i, '')
    .replace(/^[-*•]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .trim()

  // Strip markdown emphasis / inline code
  text = text
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .replace(/^__(.+)__$/, '$1')
    .replace(/^`(.+)`$/, '$1')
    .trim()

  // Strip surrounding matching quotes or brackets
  const pairs: readonly [string, string][] = [
    ['"', '"'],
    ["'", "'"],
    ['“', '”'],
    ['‘', '’'],
    ['「', '」'],
    ['『', '』'],
    ['《', '》']
  ]
  for (const [open, close] of pairs) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      text = text.slice(open.length, text.length - close.length).trim()
    }
  }

  // Collapse internal whitespace and strip control chars
  text = text.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim()

  // Strip trailing sentence punctuation
  text = text.replace(/[.。!！?？;；:：,，]+$/g, '').trim()

  // Enforce max length safely by Unicode code points (preserves emojis & CJK)
  const limit = Math.max(8, Math.min(80, Math.round(maxLength || 36)))
  const chars = Array.from(text)
  if (chars.length > limit) {
    let sliced = chars.slice(0, limit).join('')
    // Avoid chopping an ASCII word in half when truncating space-separated titles
    const nextChar = chars[limit] ?? ''
    if (/[A-Za-z0-9]/.test(nextChar)) {
      const lastSpace = sliced.lastIndexOf(' ')
      if (lastSpace >= Math.floor(limit * 0.5)) {
        sliced = sliced.slice(0, lastSpace)
      }
    }
    text = sliced.trimEnd()
    // Avoid ending on trailing punctuation after slicing
    text = text.replace(/[\s,，:：;；\-_/]+$/g, '').trim()
  }

  return text
}
