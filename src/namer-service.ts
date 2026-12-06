// Core conversation-naming orchestration engine (fully localized ZH/EN).
import type { JsonValue, OrcaWorkerApi, PluginEvents } from 'orca/worker'
import { getMessages, resolveLocale, type Locale, type Messages } from './i18n'
import type { ConversationTranscript, LiveAgent, OrcaBridge } from './orca-cli'
import type {
  BatchRenameResult,
  ConnectionTestResult,
  HistoryEntry,
  PluginSnapshot,
  RenameResult,
  SessionView
} from './protocol'
import { generateTitle, type GenerateTitleInput, type GenerateTitleOutput } from './providers'
import {
  engineSummary,
  isLocalEndpoint,
  normalizeSettings,
  SECRET_API_KEY,
  type NamerSettings
} from './settings'
import {
  buildConversationExcerpt,
  hashText,
  isDefaultOrcaTitle,
  isGenericTitle,
  normalizeTitle,
  type ConversationMessage
} from './title-utils'

export type SessionRecord = {
  sessionId: string
  kind: 'chat' | 'terminal'
  agent: string
  workspace: string
  terminalHandle: string | null
  lastGeneratedTitle: string | null
  previousTitle: string | null
  lastObservedTitle: string | null
  firstUserMessageHash: string | null
  locked: boolean
  lockReason: 'manual-lock' | 'user-edited' | null
  autoNamed: boolean
  lastRenamedAt: number | null
  lastErrorAt: number | null
  lastError: string | null
  consecutiveErrors: number
}

const STORAGE_RECORDS = 'sessionRecords'
const STORAGE_HISTORY = 'renameHistory'
const MAX_HISTORY_ENTRIES = 60
const MAX_STORED_RECORDS = 300
const DEFAULT_DEBOUNCE_MS = 1200
const DEFAULT_SWEEP_MS = 25000

export type NamerServiceOptions = {
  orca: OrcaWorkerApi
  bridge: OrcaBridge
  generateTitleFn?: (input: GenerateTitleInput) => Promise<GenerateTitleOutput>
  debounceMs?: number
  sweepIntervalMs?: number
  nowFn?: () => number
  initialLocale?: string
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

function backoffDelayMs(consecutiveErrors: number): number {
  if (consecutiveErrors <= 0) return 0
  const base = 30_000 * Math.pow(2, Math.min(consecutiveErrors - 1, 5))
  return Math.min(15 * 60_000, base)
}

function defaultRecord(agent: LiveAgent): SessionRecord {
  return {
    sessionId: agent.orcaSessionId,
    kind: agent.kind,
    agent: agent.agent,
    workspace: agent.workspace,
    terminalHandle: agent.terminalHandle,
    lastGeneratedTitle: null,
    previousTitle: null,
    lastObservedTitle: agent.title,
    firstUserMessageHash: null,
    locked: false,
    lockReason: null,
    autoNamed: false,
    lastRenamedAt: null,
    lastErrorAt: null,
    lastError: null,
    consecutiveErrors: 0
  }
}

function parseRecords(raw: JsonValue | null): Record<string, SessionRecord> {
  if (!isPlainObject(raw)) return {}
  const result: Record<string, SessionRecord> = {}
  for (const [id, entry] of Object.entries(raw)) {
    if (!isPlainObject(entry)) continue
    result[id] = {
      sessionId: typeof entry.sessionId === 'string' ? entry.sessionId : id,
      kind: entry.kind === 'terminal' ? 'terminal' : 'chat',
      agent: typeof entry.agent === 'string' ? entry.agent : 'unknown',
      workspace: typeof entry.workspace === 'string' ? entry.workspace : '',
      terminalHandle: typeof entry.terminalHandle === 'string' ? entry.terminalHandle : null,
      lastGeneratedTitle:
        typeof entry.lastGeneratedTitle === 'string' ? entry.lastGeneratedTitle : null,
      previousTitle: typeof entry.previousTitle === 'string' ? entry.previousTitle : null,
      lastObservedTitle:
        typeof entry.lastObservedTitle === 'string' ? entry.lastObservedTitle : null,
      firstUserMessageHash:
        typeof entry.firstUserMessageHash === 'string' ? entry.firstUserMessageHash : null,
      locked: entry.locked === true,
      lockReason:
        entry.lockReason === 'manual-lock' || entry.lockReason === 'user-edited'
          ? entry.lockReason
          : null,
      autoNamed: entry.autoNamed === true,
      lastRenamedAt: typeof entry.lastRenamedAt === 'number' ? entry.lastRenamedAt : null,
      lastErrorAt: typeof entry.lastErrorAt === 'number' ? entry.lastErrorAt : null,
      lastError: typeof entry.lastError === 'string' ? entry.lastError : null,
      consecutiveErrors:
        typeof entry.consecutiveErrors === 'number' && Number.isFinite(entry.consecutiveErrors)
          ? Math.max(0, Math.round(entry.consecutiveErrors))
          : 0
    }
  }
  return result
}

function parseHistory(raw: JsonValue | null): HistoryEntry[] {
  if (!Array.isArray(raw)) return []
  const items: HistoryEntry[] = []
  for (const item of raw) {
    if (!isPlainObject(item)) continue
    if (typeof item.id !== 'string' || typeof item.sessionId !== 'string') continue
    const entry: HistoryEntry = {
      id: item.id,
      sessionId: item.sessionId,
      kind: item.kind === 'terminal' ? 'terminal' : 'chat',
      agent: typeof item.agent === 'string' ? item.agent : 'unknown',
      workspace: typeof item.workspace === 'string' ? item.workspace : '',
      oldTitle: typeof item.oldTitle === 'string' ? item.oldTitle : '',
      newTitle: typeof item.newTitle === 'string' ? item.newTitle : '',
      trigger:
        item.trigger === 'auto' ||
        item.trigger === 'manual' ||
        item.trigger === 'command' ||
        item.trigger === 'undo' ||
        item.trigger === 'batch'
          ? item.trigger
          : 'manual',
      engine: typeof item.engine === 'string' ? item.engine : '',
      durationMs:
        typeof item.durationMs === 'number' && Number.isFinite(item.durationMs)
          ? item.durationMs
          : 0,
      timestamp:
        typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
          ? item.timestamp
          : 0,
      ok: item.ok === true
    }
    if (typeof item.error === 'string') {
      entry.error = item.error
    }
    items.push(entry)
  }
  return items.slice(0, MAX_HISTORY_ENTRIES)
}

/** Strips any accidental undefined / non-finite fields so Orca's strict JSON IPC never rejects a payload. */
function toStrictJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export class NamerService {
  private readonly orca: OrcaWorkerApi
  private readonly bridge: OrcaBridge
  private readonly generateTitleFn: (input: GenerateTitleInput) => Promise<GenerateTitleOutput>
  private readonly debounceMs: number
  private readonly sweepIntervalMs: number
  private readonly nowFn: () => number

  private settings: NamerSettings
  private runtimeLocale: string | null
  private records: Record<string, SessionRecord> = {}
  private history: HistoryEntry[] = []
  private liveAgents: LiveAgent[] = []
  private hasApiKey = false
  private secretsProtection: 'os-keyring' | 'unavailable' = 'os-keyring'
  private cliAvailable = true
  private cliError: string | null = null
  private focusedWorkspace: string | null = null
  private focusedTerminals: Set<string> = new Set()
  private lastRefreshedAt = 0

  private readonly inFlight = new Set<string>()
  private readonly observedWorkingKeys = new Set<string>()
  private readonly pendingTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private sweepTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false
  private initialized = false
  private initPromise: Promise<void> | null = null
  private lastGlobalError: string | null = null

  constructor(options: NamerServiceOptions) {
    this.orca = options.orca
    this.bridge = options.bridge
    this.generateTitleFn = options.generateTitleFn ?? ((input) => generateTitle(input))
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.sweepIntervalMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_MS
    this.nowFn = options.nowFn ?? (() => Date.now())
    this.runtimeLocale = options.initialLocale ?? process.env.LC_ALL ?? process.env.LANG ?? null
    this.settings = normalizeSettings(null)
  }

  getSettings(): NamerSettings {
    return this.settings
  }

  getLocale(): Locale {
    return resolveLocale(this.settings.uiLanguage, this.runtimeLocale)
  }

  getMessages(): Messages {
    return getMessages(this.getLocale())
  }

  setRuntimeLocale(locale?: string): void {
    const trimmed = locale?.trim()
    if (!trimmed) return
    const prev = this.getLocale()
    this.runtimeLocale = trimmed
    if (this.initialized && this.getLocale() !== prev) {
      void this.updateStatusBar()
    }
  }

  async init(): Promise<void> {
    if (this.initialized) return
    if (this.initPromise) return this.initPromise
    this.initPromise = this.doInit()
    await this.initPromise
  }

  private async doInit(): Promise<void> {
    await this.reloadConfig()
    const [storedRecords, storedHistory] = await Promise.all([
      this.orca.storage.get(STORAGE_RECORDS).catch(() => null),
      this.orca.storage.get(STORAGE_HISTORY).catch(() => null)
    ])
    this.records = parseRecords(storedRecords)
    this.history = parseHistory(storedHistory)

    try {
      const ctx = await this.orca.host.call('workspace.readContext')
      this.applyWorkspaceContext(ctx)
    } catch {
      // ignore when no workspace is focused
    }

    try {
      const prot = await this.orca.host.call('secrets.protection')
      this.secretsProtection = prot.status
    } catch {
      this.secretsProtection = 'os-keyring'
    }

    this.initialized = true
    await this.updateStatusBar()

    if (this.sweepIntervalMs > 0 && !this.disposed) {
      // Warm up live session list in the background so opening the panel feels instant
      void this.refreshLiveAgents().then(() => {
        if (!this.disposed) this.broadcastSnapshot()
      })
      this.sweepTimer = setInterval(() => {
        if (!this.disposed) {
          void this.sweepForUnnamed()
        }
      }, this.sweepIntervalMs)
      const maybeTimer = this.sweepTimer as unknown as { unref?: () => void }
      maybeTimer.unref?.()
    }
  }

  async reloadConfig(): Promise<void> {
    try {
      const raw = await this.orca.settings.get()
      this.settings = normalizeSettings(raw)
    } catch {
      this.settings = normalizeSettings(null)
    }

    try {
      const key = await this.orca.secrets.get(SECRET_API_KEY)
      this.hasApiKey = Boolean(key && key.trim().length > 0)
    } catch {
      this.hasApiKey = false
    }
  }

  dispose(): void {
    this.disposed = true
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer)
    }
    this.pendingTimers.clear()
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer)
      this.sweepTimer = null
    }
  }

  applyWorkspaceContext(
    ctx: { workspaceId?: string; branch: string; displayName: string; terminals: { id: string; title?: string }[] } | null
  ): void {
    this.focusedWorkspace = ctx?.displayName ?? null
    this.focusedTerminals = new Set((ctx?.terminals ?? []).map((t) => t.id))
  }

  async handleWorkspaceChanged(payload: PluginEvents['workspace.changed']): Promise<void> {
    await this.init()
    this.applyWorkspaceContext(payload.context)
    this.broadcastSnapshot()
  }

  async handleSettingsChanged(): Promise<void> {
    await this.init()
    await this.reloadConfig()
    this.lastGlobalError = null
    await this.updateStatusBar()
    this.broadcastSnapshot()
  }

  async handleAgentStatusChanged(payload: PluginEvents['agent.status.changed']): Promise<void> {
    await this.init()
    const key = payload.sessionId || payload.paneKey
    if (!key) return

    if (payload.state === 'working') {
      this.observedWorkingKeys.add(payload.paneKey)
      if (payload.sessionId) this.observedWorkingKeys.add(payload.sessionId)
      return
    }

    if (!this.settings.autoRename) return
    if (payload.state !== 'done' && payload.state !== 'waiting' && payload.state !== 'blocked') {
      return
    }

    const existing = this.pendingTimers.get(key)
    if (existing) clearTimeout(existing)

    const run = async () => {
      this.pendingTimers.delete(key)
      if (this.disposed) return
      await this.evaluateTargetAfterEvent(payload)
    }

    if (this.debounceMs <= 0) {
      await run()
    } else {
      const timer = setTimeout(() => {
        void run()
      }, this.debounceMs)
      const maybeTimer = timer as unknown as { unref?: () => void }
      maybeTimer.unref?.()
      this.pendingTimers.set(key, timer)
    }
  }

  private async evaluateTargetAfterEvent(
    payload: PluginEvents['agent.status.changed']
  ): Promise<void> {
    await this.refreshLiveAgents()
    const match = this.liveAgents.find(
      (a) =>
        (payload.sessionId && a.orcaSessionId === payload.sessionId) ||
        (payload.paneKey && a.paneKey === payload.paneKey) ||
        (payload.terminalId && a.terminalHandle === payload.terminalId)
    )

    if (match) {
      const wasWorking =
        this.observedWorkingKeys.has(match.orcaSessionId) ||
        this.observedWorkingKeys.has(match.paneKey) ||
        (payload.paneKey ? this.observedWorkingKeys.has(payload.paneKey) : false)
      await this.maybeAutoRenameAgent(match, wasWorking)
    } else {
      await this.sweepForUnnamed(false)
    }
  }

  async sweepForUnnamed(shouldRefresh = true): Promise<void> {
    await this.init()
    if (!this.settings.autoRename || this.disposed) return
    if (!this.isEngineConfigured()) return

    if (shouldRefresh) {
      await this.refreshLiveAgents()
    }

    for (const agent of this.liveAgents) {
      if (this.disposed) break
      const wasWorking =
        this.observedWorkingKeys.has(agent.orcaSessionId) ||
        this.observedWorkingKeys.has(agent.paneKey)
      await this.maybeAutoRenameAgent(agent, wasWorking)
    }
  }

  private isEngineConfigured(): boolean {
    if (this.settings.backend === 'cli') return true
    if (!this.settings.apiModel.trim()) return false
    if (this.hasApiKey) return true
    return (
      this.settings.apiProvider === 'openai-compatible' &&
      isLocalEndpoint(this.settings.apiBaseUrl)
    )
  }

  async refreshLiveAgents(): Promise<LiveAgent[]> {
    try {
      const agents = await this.bridge.listAgents()
      this.liveAgents = agents
      this.cliAvailable = true
      this.cliError = null
      this.lastRefreshedAt = this.nowFn()
      await this.reconcileRecordsWithLiveAgents(agents)
    } catch (err) {
      this.cliAvailable = false
      this.cliError = errorMessage(err)
      this.orca.log(`[smart-chat-namer] Failed to list agents via Orca CLI: ${this.cliError}`)
    }
    return this.liveAgents
  }

  private async reconcileRecordsWithLiveAgents(agents: LiveAgent[]): Promise<void> {
    let dirty = false
    for (const agent of agents) {
      let rec = this.records[agent.orcaSessionId]
      if (!rec) {
        rec = defaultRecord(agent)
        this.records[agent.orcaSessionId] = rec
        dirty = true
      } else {
        if (rec.workspace !== agent.workspace && agent.workspace) {
          rec.workspace = agent.workspace
          dirty = true
        }
        if (agent.terminalHandle && rec.terminalHandle !== agent.terminalHandle) {
          rec.terminalHandle = agent.terminalHandle
          dirty = true
        }
        if (
          !rec.locked &&
          rec.lastGeneratedTitle &&
          agent.title.trim().length > 0 &&
          normalizeTitle(agent.title) !== normalizeTitle(rec.lastGeneratedTitle) &&
          !isGenericTitle(agent.title, agent.agent)
        ) {
          rec.locked = true
          rec.lockReason = 'user-edited'
          dirty = true
          this.orca.log(
            `[smart-chat-namer] Detected manual rename for ${agent.orcaSessionId}: "${agent.title}" (locked)`
          )
        }
        if (rec.lastObservedTitle !== agent.title) {
          rec.lastObservedTitle = agent.title
          dirty = true
        }
      }
    }

    if (dirty) {
      await this.persistRecords()
    }
  }

  private async maybeAutoRenameAgent(agent: LiveAgent, observedWorking: boolean): Promise<void> {
    if (!this.settings.autoRename) return
    if (agent.kind === 'chat' && !this.settings.renameChats) return
    if (agent.kind === 'terminal' && !this.settings.renameTerminals) return
    if (!this.isEngineConfigured()) return
    if (this.inFlight.has(agent.orcaSessionId)) return

    const turnReady =
      agent.state === 'done' ||
      ((agent.state === 'waiting' || agent.state === 'blocked') &&
        Boolean(agent.lastAssistantMessage && agent.lastAssistantMessage.trim().length > 0))
    if (!turnReady) return

    const rec = this.records[agent.orcaSessionId] ?? defaultRecord(agent)
    if (rec.locked) return

    if (rec.lastErrorAt && rec.consecutiveErrors > 0) {
      const waitMs = backoffDelayMs(rec.consecutiveErrors)
      if (this.nowFn() - rec.lastErrorAt < waitMs) return
    }

    if (
      rec.autoNamed &&
      rec.lastGeneratedTitle &&
      normalizeTitle(agent.title) === normalizeTitle(rec.lastGeneratedTitle) &&
      !observedWorking
    ) {
      return
    }

    let transcript: ConversationTranscript
    try {
      transcript = await this.bridge.readConversation(agent.orcaSessionId, 100)
    } catch (err) {
      this.orca.log(
        `[smart-chat-namer] Could not read conversation ${agent.orcaSessionId}: ${errorMessage(err)}`
      )
      return
    }

    const messages = this.extractEffectiveMessages(transcript, agent)
    const firstUser = messages.find((m) => m.role === 'user')?.text ?? ''
    const hasAssistant = messages.some((m) => m.role === 'assistant')
    if (!firstUser || !hasAssistant) return

    const firstHash = hashText(firstUser)
    if (rec.autoNamed && rec.firstUserMessageHash === firstHash) {
      this.observedWorkingKeys.delete(agent.orcaSessionId)
      this.observedWorkingKeys.delete(agent.paneKey)
      return
    }

    const looksDefault = isDefaultOrcaTitle(agent.title, agent.agent, firstUser)
    const isFreshFirstTurn = observedWorking && !rec.autoNamed && messages.length <= 4
    const isRestartedChat =
      Boolean(rec.firstUserMessageHash) &&
      rec.firstUserMessageHash !== firstHash &&
      !rec.locked

    if (!looksDefault && !isFreshFirstTurn && !isRestartedChat) {
      return
    }

    await this.performRename(agent, {
      trigger: 'auto',
      transcript,
      messages,
      firstUserHash: firstHash
    })
  }

  private extractEffectiveMessages(
    transcript: ConversationTranscript,
    agent: LiveAgent
  ): ConversationMessage[] {
    const messages = [...transcript.messages]
    const hasAssistant = messages.some((m) => m.role === 'assistant')
    if (!hasAssistant && agent.lastAssistantMessage && agent.lastAssistantMessage.trim()) {
      messages.push({ role: 'assistant', text: agent.lastAssistantMessage.trim() })
    }
    return messages
  }

  private async performRename(
    agent: LiveAgent,
    opts: {
      trigger: 'auto' | 'manual' | 'command' | 'batch'
      transcript?: ConversationTranscript
      messages?: ConversationMessage[]
      firstUserHash?: string
    }
  ): Promise<RenameResult> {
    const locale = this.getLocale()
    const m = getMessages(locale)
    const sessionId = agent.orcaSessionId
    if (this.inFlight.has(sessionId)) {
      return { ok: false, sessionId, error: m.errAlreadyNaming }
    }

    this.inFlight.add(sessionId)
    await this.updateStatusBar()
    this.broadcastSnapshot()

    const startedAt = this.nowFn()
    const oldTitle = agent.title || m.untitledLabel
    const rec = this.records[sessionId] ?? defaultRecord(agent)
    this.records[sessionId] = rec

    try {
      const transcript =
        opts.transcript ?? (await this.bridge.readConversation(sessionId, 100))
      const messages = opts.messages ?? this.extractEffectiveMessages(transcript, agent)
      if (messages.length === 0) {
        throw new Error(m.errNoMessages)
      }

      const firstUser = messages.find((msg) => msg.role === 'user')?.text ?? messages[0].text
      const firstHash = opts.firstUserHash ?? hashText(firstUser)
      const excerpt = buildConversationExcerpt(messages, agent.workspace)
      if (!excerpt) {
        throw new Error(m.errEmptyConversation)
      }

      const apiKey =
        this.settings.backend === 'api'
          ? await this.orca.secrets.get(SECRET_API_KEY).catch(() => null)
          : null

      const generated = await this.generateTitleFn({
        excerpt,
        settings: this.settings,
        apiKey,
        locale
      })

      await this.applyRenameToOrca(agent, generated.title)

      const durationMs = Math.max(1, this.nowFn() - startedAt)
      agent.title = generated.title
      rec.previousTitle = oldTitle
      rec.lastGeneratedTitle = generated.title
      rec.lastObservedTitle = generated.title
      rec.firstUserMessageHash = firstHash
      rec.autoNamed = true
      rec.lastRenamedAt = this.nowFn()
      rec.lastError = null
      rec.lastErrorAt = null
      rec.consecutiveErrors = 0
      if (opts.trigger !== 'auto' && rec.lockReason === 'user-edited') {
        rec.locked = false
        rec.lockReason = null
      }
      this.observedWorkingKeys.delete(sessionId)
      this.observedWorkingKeys.delete(agent.paneKey)
      this.lastGlobalError = null

      this.pushHistory({
        id: `${sessionId}-${this.nowFn()}`,
        sessionId,
        kind: agent.kind,
        agent: agent.agent,
        workspace: agent.workspace,
        oldTitle,
        newTitle: generated.title,
        trigger: opts.trigger,
        engine: generated.engine,
        durationMs,
        timestamp: this.nowFn(),
        ok: true
      })

      await Promise.all([this.persistRecords(), this.persistHistory()])
      this.orca.log(
        `[smart-chat-namer] Renamed ${agent.kind} ${sessionId}: "${oldTitle}" -> "${generated.title}" (${durationMs}ms, ${generated.engine})`
      )

      return {
        ok: true,
        sessionId,
        oldTitle,
        newTitle: generated.title,
        durationMs
      }
    } catch (err) {
      const msg = errorMessage(err)
      const durationMs = Math.max(1, this.nowFn() - startedAt)
      rec.lastError = msg
      rec.lastErrorAt = this.nowFn()
      rec.consecutiveErrors = (rec.consecutiveErrors || 0) + 1
      this.lastGlobalError = msg

      this.pushHistory({
        id: `${sessionId}-${this.nowFn()}`,
        sessionId,
        kind: agent.kind,
        agent: agent.agent,
        workspace: agent.workspace,
        oldTitle,
        newTitle: '',
        trigger: opts.trigger,
        engine: engineSummary(this.settings, locale),
        durationMs,
        timestamp: this.nowFn(),
        ok: false,
        error: msg
      })

      await Promise.all([this.persistRecords(), this.persistHistory()])
      this.orca.log(`[smart-chat-namer] Failed to rename ${sessionId}: ${msg}`)

      if (opts.trigger === 'auto' && this.settings.notifyOnError) {
        void this.orca.host
          .call('notifications.show', {
            title: m.appTitle,
            body: m.notifyAutoFailBody(msg)
          })
          .catch(() => {})
      }

      return {
        ok: false,
        sessionId,
        oldTitle,
        durationMs,
        error: msg
      }
    } finally {
      this.inFlight.delete(sessionId)
      await this.updateStatusBar()
      this.broadcastSnapshot()
    }
  }

  private async applyRenameToOrca(agent: LiveAgent, newTitle: string): Promise<void> {
    const m = this.getMessages()
    if (agent.kind === 'chat') {
      await this.bridge.renameChat(agent.orcaSessionId, newTitle)
      return
    }
    const handle = await this.bridge.resolveTerminalHandle(agent)
    if (!handle) {
      throw new Error(m.errNoTerminalHandle(agent.title || agent.agent))
    }
    agent.terminalHandle = handle
    if (this.records[agent.orcaSessionId]) {
      this.records[agent.orcaSessionId].terminalHandle = handle
    }
    await this.bridge.renameTerminal(handle, newTitle)
  }

  async renameSessionById(
    sessionId: string,
    trigger: 'manual' | 'command' = 'manual'
  ): Promise<RenameResult> {
    await this.init()
    const m = this.getMessages()
    await this.refreshLiveAgents()
    const agent = this.liveAgents.find((a) => a.orcaSessionId === sessionId)
    if (!agent) {
      return { ok: false, sessionId, error: m.errSessionInactive }
    }
    return this.performRename(agent, { trigger })
  }

  async renameCurrentConversation(): Promise<RenameResult> {
    await this.init()
    const m = this.getMessages()
    try {
      const ctx = await this.orca.host.call('workspace.readContext')
      this.applyWorkspaceContext(ctx)
    } catch {
      // keep last known workspace
    }

    await this.refreshLiveAgents()
    if (this.liveAgents.length === 0) {
      return { ok: false, sessionId: '', error: m.errNoActiveSessions }
    }

    const candidates = this.liveAgents.filter((a) => {
      if (a.kind === 'chat' && !this.settings.renameChats) return false
      if (a.kind === 'terminal' && !this.settings.renameTerminals) return false
      return true
    })

    const pool = candidates.length > 0 ? candidates : this.liveAgents
    const inFocused = pool.filter((a) => this.isInFocusedWorkspace(a))
    const ranked = [...(inFocused.length > 0 ? inFocused : pool)].sort(
      (a, b) => b.updatedAt - a.updatedAt
    )

    const target = ranked[0]
    if (!target) {
      return { ok: false, sessionId: '', error: m.errNoMatchingSession }
    }

    return this.performRename(target, { trigger: 'command' })
  }

  async renameAllUnnamed(force = false): Promise<BatchRenameResult> {
    await this.init()
    await this.refreshLiveAgents()

    const results: RenameResult[] = []
    let renamed = 0
    let skipped = 0
    let failed = 0

    for (const agent of this.liveAgents) {
      if (agent.kind === 'chat' && !this.settings.renameChats) {
        skipped++
        continue
      }
      if (agent.kind === 'terminal' && !this.settings.renameTerminals) {
        skipped++
        continue
      }
      const rec = this.records[agent.orcaSessionId]
      if (rec?.locked) {
        skipped++
        continue
      }

      if (!force) {
        let firstUser = ''
        try {
          const transcript = await this.bridge.readConversation(agent.orcaSessionId, 100)
          firstUser = transcript.messages.find((msg) => msg.role === 'user')?.text ?? ''
        } catch {
          // ignore
        }
        const looksDefault = isDefaultOrcaTitle(agent.title, agent.agent, firstUser)
        if (!looksDefault) {
          skipped++
          continue
        }
      }

      const res = await this.performRename(agent, { trigger: 'batch' })
      results.push(res)
      if (res.ok) renamed++
      else failed++
    }

    return {
      total: this.liveAgents.length,
      renamed,
      skipped,
      failed,
      results
    }
  }

  async setCustomTitle(
    sessionId: string,
    title: string,
    lock = true
  ): Promise<RenameResult> {
    await this.init()
    const m = this.getMessages()
    const cleaned = title.replace(/[\r\n\t]+/g, ' ').trim()
    if (!cleaned) {
      return { ok: false, sessionId, error: m.errEmptyTitle }
    }

    await this.refreshLiveAgents()
    const agent = this.liveAgents.find((a) => a.orcaSessionId === sessionId)
    if (!agent) {
      return { ok: false, sessionId, error: m.errSessionInactive }
    }

    const oldTitle = agent.title
    const startedAt = this.nowFn()
    try {
      await this.applyRenameToOrca(agent, cleaned)
      agent.title = cleaned
      const rec = this.records[sessionId] ?? defaultRecord(agent)
      this.records[sessionId] = rec
      rec.previousTitle = oldTitle
      rec.lastObservedTitle = cleaned
      rec.lastRenamedAt = this.nowFn()
      rec.lastError = null
      if (lock) {
        rec.locked = true
        rec.lockReason = 'manual-lock'
      }

      this.pushHistory({
        id: `${sessionId}-${this.nowFn()}`,
        sessionId,
        kind: agent.kind,
        agent: agent.agent,
        workspace: agent.workspace,
        oldTitle,
        newTitle: cleaned,
        trigger: 'manual',
        engine: 'manual',
        durationMs: Math.max(1, this.nowFn() - startedAt),
        timestamp: this.nowFn(),
        ok: true
      })

      await Promise.all([this.persistRecords(), this.persistHistory()])
      this.broadcastSnapshot()
      return { ok: true, sessionId, oldTitle, newTitle: cleaned }
    } catch (err) {
      return { ok: false, sessionId, oldTitle, error: errorMessage(err) }
    }
  }

  async undoRename(sessionId: string): Promise<RenameResult> {
    await this.init()
    const m = this.getMessages()
    await this.refreshLiveAgents()
    const rec = this.records[sessionId]
    if (!rec?.previousTitle) {
      return { ok: false, sessionId, error: m.errNoPreviousTitle }
    }
    const agent = this.liveAgents.find((a) => a.orcaSessionId === sessionId)
    if (!agent) {
      return { ok: false, sessionId, error: m.errSessionInactive }
    }

    const currentTitle = agent.title
    const restoreTo = rec.previousTitle
    try {
      await this.applyRenameToOrca(agent, restoreTo)
      agent.title = restoreTo
      rec.previousTitle = currentTitle
      rec.lastObservedTitle = restoreTo
      rec.locked = true
      rec.lockReason = 'manual-lock'

      this.pushHistory({
        id: `${sessionId}-undo-${this.nowFn()}`,
        sessionId,
        kind: agent.kind,
        agent: agent.agent,
        workspace: agent.workspace,
        oldTitle: currentTitle,
        newTitle: restoreTo,
        trigger: 'undo',
        engine: 'undo',
        durationMs: 1,
        timestamp: this.nowFn(),
        ok: true
      })

      await Promise.all([this.persistRecords(), this.persistHistory()])
      this.broadcastSnapshot()
      return { ok: true, sessionId, oldTitle: currentTitle, newTitle: restoreTo }
    } catch (err) {
      return { ok: false, sessionId, error: errorMessage(err) }
    }
  }

  async setLocked(sessionId: string, locked: boolean): Promise<{ ok: boolean; locked: boolean }> {
    await this.init()
    const agent = this.liveAgents.find((a) => a.orcaSessionId === sessionId)
    const rec =
      this.records[sessionId] ??
      (agent
        ? defaultRecord(agent)
        : {
            sessionId,
            kind: 'chat' as const,
            agent: 'unknown',
            workspace: '',
            terminalHandle: null,
            lastGeneratedTitle: null,
            previousTitle: null,
            lastObservedTitle: null,
            firstUserMessageHash: null,
            locked: false,
            lockReason: null,
            autoNamed: false,
            lastRenamedAt: null,
            lastErrorAt: null,
            lastError: null,
            consecutiveErrors: 0
          })
    this.records[sessionId] = rec
    rec.locked = locked
    rec.lockReason = locked ? 'manual-lock' : null
    await this.persistRecords()
    this.broadcastSnapshot()
    return { ok: true, locked }
  }

  async updateSettings(patch: Partial<NamerSettings>): Promise<{ settings: NamerSettings }> {
    await this.init()
    const allowedKeys = Object.keys(this.settings) as Array<keyof NamerSettings>
    for (const key of allowedKeys) {
      if (key in patch && patch[key] !== undefined) {
        await this.orca.settings.set(key, patch[key] as JsonValue)
      }
    }
    await this.reloadConfig()
    this.lastGlobalError = null
    await this.updateStatusBar()
    this.broadcastSnapshot()
    return { settings: this.settings }
  }

  async saveApiKey(apiKey: string): Promise<{ ok: boolean; hasApiKey: boolean; error?: string }> {
    await this.init()
    const trimmed = apiKey.trim()
    try {
      if (!trimmed) {
        await this.orca.secrets.delete(SECRET_API_KEY)
        this.hasApiKey = false
      } else {
        await this.orca.secrets.set(SECRET_API_KEY, trimmed)
        this.hasApiKey = true
      }
      this.lastGlobalError = null
      await this.updateStatusBar()
      this.broadcastSnapshot()
      return { ok: true, hasApiKey: this.hasApiKey }
    } catch (err) {
      return { ok: false, hasApiKey: this.hasApiKey, error: errorMessage(err) }
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    await this.init()
    const locale = this.getLocale()
    const startedAt = this.nowFn()
    const engine = engineSummary(this.settings, locale)
    try {
      const apiKey =
        this.settings.backend === 'api'
          ? await this.orca.secrets.get(SECRET_API_KEY).catch(() => null)
          : null

      const sampleExcerpt =
        locale === 'zh'
          ? [
              'Workspace: orca_plugin',
              'User: Orca自带的对话命名功能不好用，帮我写一个自动命名插件来替代它',
              'Assistant: 好的，我先检查 Orca 插件 API 和 CLI，设计一个支持自定义 LLM API 和本机 CLI 的自动命名插件。'
            ].join('\n\n')
          : [
              'Workspace: orca_plugin',
              'User: Replace Orca built-in chat naming with a smarter plugin using custom LLM APIs',
              'Assistant: Sure, I will build an Orca worker plugin supporting OpenAI-compatible APIs, Anthropic, Gemini, and local CLIs.'
            ].join('\n\n')

      const res = await this.generateTitleFn({
        excerpt: sampleExcerpt,
        settings: this.settings,
        apiKey,
        locale
      })

      this.lastGlobalError = null
      await this.updateStatusBar()
      return {
        ok: true,
        sampleTitle: res.title,
        durationMs: Math.max(1, this.nowFn() - startedAt),
        engine: res.engine
      }
    } catch (err) {
      return {
        ok: false,
        durationMs: Math.max(1, this.nowFn() - startedAt),
        engine,
        error: errorMessage(err)
      }
    }
  }

  async clearHistory(): Promise<{ ok: true }> {
    await this.init()
    this.history = []
    await this.persistHistory()
    this.broadcastSnapshot()
    return { ok: true }
  }

  async toggleAutoRename(): Promise<boolean> {
    await this.init()
    const next = !this.settings.autoRename
    await this.updateSettings({ autoRename: next })
    return next
  }

  async getSnapshot(refresh = false, locale?: string): Promise<PluginSnapshot> {
    await this.init()
    if (locale) {
      this.setRuntimeLocale(locale)
    }
    if (refresh || this.lastRefreshedAt === 0) {
      await this.refreshLiveAgents()
    } else if (this.nowFn() - this.lastRefreshedAt > 8_000) {
      void this.refreshLiveAgents().then(() => {
        if (!this.disposed) this.broadcastSnapshot()
      })
    }
    return this.buildSnapshot()
  }

  private isInFocusedWorkspace(agent: LiveAgent): boolean {
    if (agent.terminalHandle && this.focusedTerminals.has(agent.terminalHandle)) return true
    if (this.focusedWorkspace && agent.workspace === this.focusedWorkspace) return true
    return false
  }

  private buildSnapshot(): PluginSnapshot {
    const m = this.getMessages()
    const sessions: SessionView[] = this.liveAgents
      .map((agent) => {
        const rec = this.records[agent.orcaSessionId]
        const focused = this.isInFocusedWorkspace(agent)
        const needsNaming =
          !rec?.locked &&
          (isGenericTitle(agent.title, agent.agent) || !rec?.autoNamed)
        return {
          sessionId: agent.orcaSessionId,
          kind: agent.kind,
          agent: agent.agent,
          state: agent.state,
          workspace: agent.workspace || agent.repo || m.workspaceFallback,
          worktreeId: agent.worktreeId,
          paneKey: agent.paneKey,
          terminalHandle: agent.terminalHandle,
          title: agent.title || m.untitledLabel,
          updatedAt: agent.updatedAt,
          isFocusedWorkspace: focused,
          lastGeneratedTitle: rec?.lastGeneratedTitle ?? null,
          previousTitle: rec?.previousTitle ?? null,
          locked: rec?.locked ?? false,
          lockReason: rec?.lockReason ?? null,
          autoNamed: rec?.autoNamed ?? false,
          isRenaming: this.inFlight.has(agent.orcaSessionId),
          needsNaming,
          lastError: rec?.lastError ?? null
        }
      })
      .sort((a, b) => {
        if (a.isFocusedWorkspace !== b.isFocusedWorkspace) {
          return a.isFocusedWorkspace ? -1 : 1
        }
        return b.updatedAt - a.updatedAt
      })

    return toStrictJson({
      settings: this.settings,
      hasApiKey: this.hasApiKey,
      secretsProtection: this.secretsProtection,
      sessions,
      history: this.history,
      activeRenames: this.inFlight.size,
      cliAvailable: this.cliAvailable,
      cliError: this.cliError,
      focusedWorkspace: this.focusedWorkspace,
      lastRefreshedAt: this.lastRefreshedAt
    })
  }

  private broadcastSnapshot(): void {
    try {
      this.orca.panels.post('namer.stateChanged', this.buildSnapshot())
    } catch {
      // No open panels
    }
  }

  private async updateStatusBar(): Promise<void> {
    const locale = this.getLocale()
    const m = getMessages(locale)
    let text = m.statusBarIdle
    let tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' = 'neutral'
    let tooltip = m.statusBarTooltipIdle(engineSummary(this.settings, locale))

    if (this.inFlight.size > 0) {
      text =
        this.inFlight.size > 1
          ? m.statusBarNamingMany(this.inFlight.size)
          : m.statusBarNamingOne
      tone = 'accent'
      tooltip = m.statusBarTooltipNaming
    } else if (!this.settings.autoRename) {
      text = m.statusBarPaused
      tone = 'neutral'
      tooltip = m.statusBarTooltipPaused
    } else if (!this.isEngineConfigured()) {
      text = m.statusBarSetup
      tone = 'warning'
      tooltip = m.statusBarTooltipSetup
    } else if (this.lastGlobalError) {
      text = m.statusBarError
      tone = 'danger'
      tooltip = m.statusBarTooltipError(this.lastGlobalError)
    }

    try {
      await this.orca.host.call('statusBar.update', {
        id: 'status',
        text,
        tone,
        tooltip
      })
    } catch {
      // Status bar may be unavailable in headless/test hosts
    }
  }

  private pushHistory(entry: HistoryEntry): void {
    this.history = [entry, ...this.history].slice(0, MAX_HISTORY_ENTRIES)
  }

  private async persistRecords(): Promise<void> {
    const entries = Object.entries(this.records)
    if (entries.length > MAX_STORED_RECORDS) {
      entries.sort((a, b) => (b[1].lastRenamedAt ?? 0) - (a[1].lastRenamedAt ?? 0))
      this.records = Object.fromEntries(entries.slice(0, MAX_STORED_RECORDS))
    }
    try {
      await this.orca.storage.set(STORAGE_RECORDS, this.records as unknown as JsonValue)
    } catch {
      // ignore storage errors
    }
  }

  private async persistHistory(): Promise<void> {
    try {
      await this.orca.storage.set(STORAGE_HISTORY, this.history as unknown as JsonValue)
    } catch {
      // ignore storage errors
    }
  }
}
