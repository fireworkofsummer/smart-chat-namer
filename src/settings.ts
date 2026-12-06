// Shared settings definitions, defaults, 2026 fast model presets, and locale-aware labels.
// Browser/panel safe: imports no Node.js built-ins.
import type { JsonValue } from 'orca'
import { getMessages, type Locale, type UiLanguageSetting } from './i18n'

export type BackendMode = 'api' | 'cli'
export type ApiProvider = 'openai-compatible' | 'anthropic' | 'gemini'
export type CliAgent = 'codex' | 'claude' | 'pi'
export type TitleStyle = 'concise' | 'emoji' | 'zh' | 'en'

export type NamerSettings = {
  uiLanguage: UiLanguageSetting
  autoRename: boolean
  renameChats: boolean
  renameTerminals: boolean
  backend: BackendMode
  apiProvider: ApiProvider
  apiBaseUrl: string
  apiModel: string
  proxyUrl: string
  cliAgent: CliAgent
  cliModel: string
  titleStyle: TitleStyle
  maxTitleLength: number
  customSystemPrompt: string
  timeoutSeconds: number
  notifyOnError: boolean
  orcaCliPath: string
}

export const SECRET_API_KEY = 'llmApiKey'

export const DEFAULT_SETTINGS: NamerSettings = {
  uiLanguage: 'auto',
  autoRename: true,
  renameChats: true,
  renameTerminals: true,
  backend: 'api',
  apiProvider: 'openai-compatible',
  apiBaseUrl: 'https://api.openai.com/v1',
  apiModel: 'gpt-6-luna',
  proxyUrl: '',
  cliAgent: 'codex',
  cliModel: '',
  titleStyle: 'concise',
  maxTitleLength: 36,
  customSystemPrompt: '',
  timeoutSeconds: 25,
  notifyOnError: false,
  orcaCliPath: ''
}

export type ProviderPreset = {
  id: string
  label: string
  apiProvider: ApiProvider
  apiBaseUrl: string
  apiModel: string
  requiresKey: boolean
}

export function getProviderPresets(locale: Locale = 'en'): readonly ProviderPreset[] {
  const m = getMessages(locale)
  return [
    {
      id: 'openai',
      label: m.presetOpenAi,
      apiProvider: 'openai-compatible',
      apiBaseUrl: 'https://api.openai.com/v1',
      apiModel: 'gpt-6-luna',
      requiresKey: true
    },
    {
      id: 'deepseek',
      label: m.presetDeepSeek,
      apiProvider: 'openai-compatible',
      apiBaseUrl: 'https://api.deepseek.com/v1',
      apiModel: 'deepseek-chat',
      requiresKey: true
    },
    {
      id: 'openrouter',
      label: m.presetOpenRouter,
      apiProvider: 'openai-compatible',
      apiBaseUrl: 'https://openrouter.ai/api/v1',
      apiModel: 'deepseek/deepseek-v4.1-flash',
      requiresKey: true
    },
    {
      id: 'gemini',
      label: m.presetGemini,
      apiProvider: 'gemini',
      apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiModel: 'gemini-4-hydrogen',
      requiresKey: true
    },
    {
      id: 'anthropic',
      label: m.presetAnthropic,
      apiProvider: 'anthropic',
      apiBaseUrl: 'https://api.anthropic.com/v1',
      apiModel: 'claude-haiku-5-5',
      requiresKey: true
    },
    {
      id: 'ollama',
      label: m.presetOllama,
      apiProvider: 'openai-compatible',
      apiBaseUrl: 'http://127.0.0.1:11434/v1',
      apiModel: 'qwen3.5:4b',
      requiresKey: false
    }
  ]
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = getProviderPresets('en')

function asBool(value: JsonValue | undefined, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asString(value: JsonValue | undefined, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function asInt(value: JsonValue | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

function asEnum<T extends string>(
  value: JsonValue | undefined,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

export function normalizeSettings(raw: Record<string, JsonValue> | null | undefined): NamerSettings {
  const s = raw ?? {}
  return {
    uiLanguage: asEnum(s.uiLanguage, ['auto', 'zh', 'en'] as const, DEFAULT_SETTINGS.uiLanguage),
    autoRename: asBool(s.autoRename, DEFAULT_SETTINGS.autoRename),
    renameChats: asBool(s.renameChats, DEFAULT_SETTINGS.renameChats),
    renameTerminals: asBool(s.renameTerminals, DEFAULT_SETTINGS.renameTerminals),
    backend: asEnum(s.backend, ['api', 'cli'] as const, DEFAULT_SETTINGS.backend),
    apiProvider: asEnum(
      s.apiProvider,
      ['openai-compatible', 'anthropic', 'gemini'] as const,
      DEFAULT_SETTINGS.apiProvider
    ),
    apiBaseUrl: asString(s.apiBaseUrl, DEFAULT_SETTINGS.apiBaseUrl).trim(),
    apiModel: asString(s.apiModel, DEFAULT_SETTINGS.apiModel).trim(),
    proxyUrl: asString(s.proxyUrl, DEFAULT_SETTINGS.proxyUrl).trim(),
    cliAgent: asEnum(s.cliAgent, ['codex', 'claude', 'pi'] as const, DEFAULT_SETTINGS.cliAgent),
    cliModel: asString(s.cliModel, DEFAULT_SETTINGS.cliModel).trim(),
    titleStyle: asEnum(
      s.titleStyle,
      ['concise', 'emoji', 'zh', 'en'] as const,
      DEFAULT_SETTINGS.titleStyle
    ),
    maxTitleLength: asInt(s.maxTitleLength, DEFAULT_SETTINGS.maxTitleLength, 8, 80),
    customSystemPrompt: asString(s.customSystemPrompt, DEFAULT_SETTINGS.customSystemPrompt),
    timeoutSeconds: asInt(s.timeoutSeconds, DEFAULT_SETTINGS.timeoutSeconds, 5, 120),
    notifyOnError: asBool(s.notifyOnError, DEFAULT_SETTINGS.notifyOnError),
    orcaCliPath: asString(s.orcaCliPath, DEFAULT_SETTINGS.orcaCliPath).trim()
  }
}

export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl)
    return (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '::1' ||
      url.hostname.endsWith('.local')
    )
  } catch {
    return false
  }
}

export function engineSummary(settings: NamerSettings, locale: Locale = 'en'): string {
  const m = getMessages(locale)
  if (settings.backend === 'cli') {
    const modelPart = settings.cliModel ? ` (${settings.cliModel})` : ''
    return `${m.engineCliPrefix} · ${settings.cliAgent}${modelPart}`
  }
  const model = settings.apiModel || m.engineNoModel
  const providerLabel =
    settings.apiProvider === 'anthropic'
      ? 'Anthropic'
      : settings.apiProvider === 'gemini'
        ? 'Gemini'
        : m.engineOpenAiLabel
  return `${providerLabel} · ${model}`
}
