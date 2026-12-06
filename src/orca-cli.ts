// Cross-platform Orca CLI bridge for reading live sessions, conversation transcripts,
// and renaming native chat tabs and terminal agent tabs.
import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AgentState, SessionKind } from './protocol'
import type { ConversationMessage } from './title-utils'

export type LiveAgent = {
  orcaSessionId: string
  kind: SessionKind
  agent: string
  state: AgentState
  worktreeId: string
  workspace: string
  repo: string
  hostId: string
  paneKey: string
  terminalHandle: string | null
  title: string
  lastAssistantMessage: string | null
  updatedAt: number
}

export type ConversationTranscript = {
  orcaSessionId: string
  kind: SessionKind
  agent: string
  state: AgentState
  messages: ConversationMessage[]
  totalEntries: number
}

export interface OrcaBridge {
  listAgents(): Promise<LiveAgent[]>
  readConversation(sessionId: string, limit?: number): Promise<ConversationTranscript>
  renameChat(sessionId: string, name: string): Promise<void>
  renameTerminal(terminalHandle: string, title: string): Promise<void>
  resolveTerminalHandle(agent: LiveAgent): Promise<string | null>
}

type CliEnvelope<T> = {
  ok?: boolean
  result?: T
  error?: { code?: string; message?: string }
}

export type ExecResult = {
  stdout: string
  stderr: string
  exitCode: number | null
}

export function spawnProcess(
  command: string,
  args: readonly string[],
  options: {
    stdinText?: string
    timeoutMs: number
    cwd?: string
    env?: Record<string, string | undefined>
    shell?: boolean
  }
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    let settled = false
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: options.shell ?? false,
      windowsHide: true,
      stdio: 'pipe'
    })

    let stdout = ''
    let stderr = ''
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk
    })

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        child.kill('SIGTERM')
      } catch {
        // ignore kill failures
      }
      reject(new Error(`Command timed out after ${Math.round(options.timeoutMs / 1000)}s: ${command}`))
    }, options.timeoutMs)

    child.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ stdout, stderr, exitCode: code })
    })

    if (child.stdin) {
      if (options.stdinText !== undefined) {
        child.stdin.write(options.stdinText, 'utf8')
      }
      child.stdin.end()
    }
  })
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

export async function resolveOrcaExecutable(overridePath?: string): Promise<string> {
  const trimmed = overridePath?.trim()
  if (trimmed) return trimmed

  const fromEnv = process.env.ORCA_CLI_COMMAND?.trim()
  if (fromEnv) return fromEnv

  const candidates: string[] = []

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA
    if (localAppData) {
      candidates.push(join(localAppData, 'Programs', 'orca', 'resources', 'bin', 'orca.exe'))
    }
    // Worker often runs under Electron/Node bundled inside Orca's install dir
    const execDir = dirname(process.execPath)
    candidates.push(join(execDir, 'resources', 'bin', 'orca.exe'))
    candidates.push(join(execDir, '..', 'bin', 'orca.exe'))
    candidates.push(join(execDir, 'orca.exe'))
  } else if (process.platform === 'darwin') {
    const home = homedir()
    candidates.push('/Applications/Orca.app/Contents/Resources/bin/orca')
    candidates.push(join(home, 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin', 'orca'))
    candidates.push('/opt/homebrew/bin/orca')
    candidates.push('/usr/local/bin/orca')
    const execDir = dirname(process.execPath)
    candidates.push(join(execDir, '..', 'Resources', 'bin', 'orca'))
    candidates.push(join(execDir, '..', 'bin', 'orca'))
  } else {
    candidates.push('/usr/local/bin/orca-ide')
    candidates.push('/usr/bin/orca-ide')
    candidates.push(join(homedir(), '.local', 'bin', 'orca-ide'))
  }

  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate
  }

  return process.platform === 'linux' ? 'orca-ide' : 'orca'
}

function parseJsonOutput<T>(raw: string): CliEnvelope<T> {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('Orca CLI returned empty output')
  }
  try {
    return JSON.parse(trimmed) as CliEnvelope<T>
  } catch {
    // Fallback: locate the outermost JSON object if diagnostic text preceded it
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as CliEnvelope<T>
    }
    throw new Error(`Orca CLI returned invalid JSON: ${trimmed.slice(0, 200)}`)
  }
}

function normalizeState(value: unknown): AgentState {
  if (value === 'working' || value === 'blocked' || value === 'waiting' || value === 'done') {
    return value
  }
  return 'unknown'
}

function normalizeKind(value: unknown): SessionKind {
  return value === 'terminal' ? 'terminal' : 'chat'
}

function extractTerminalHandle(raw: Record<string, unknown>): string | null {
  const keys = ['terminalHandle', 'terminal', 'handle', 'terminalId']
  for (const key of keys) {
    const val = raw[key]
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim()
    }
  }
  return null
}

export class CliOrcaBridge implements OrcaBridge {
  private cachedExe: string | null = null
  private cachedOverride: string = ''

  constructor(private readonly getOverridePath: () => string) {}

  private async executable(): Promise<string> {
    const override = this.getOverridePath().trim()
    if (this.cachedExe && this.cachedOverride === override) {
      return this.cachedExe
    }
    const exe = await resolveOrcaExecutable(override)
    this.cachedExe = exe
    this.cachedOverride = override
    return exe
  }

  private async runJson<T>(args: readonly string[], timeoutMs = 15000): Promise<T> {
    const exe = await this.executable()
    const res = await spawnProcess(exe, [...args, '--json'], { timeoutMs })
    let envelope: CliEnvelope<T> | null = null
    if (res.stdout.trim()) {
      try {
        envelope = parseJsonOutput<T>(res.stdout)
      } catch (err) {
        if (res.exitCode !== 0) {
          throw new Error(
            res.stderr.trim() || res.stdout.trim() || `Orca CLI exited with code ${res.exitCode}`
          )
        }
        throw err
      }
    }

    if (envelope && envelope.ok === false) {
      const code = envelope.error?.code ? `[${envelope.error.code}] ` : ''
      throw new Error(`${code}${envelope.error?.message ?? 'Orca CLI returned error'}`)
    }

    if (res.exitCode !== 0 && !envelope?.ok) {
      throw new Error(
        res.stderr.trim() ||
          envelope?.error?.message ||
          `Orca CLI failed with exit code ${res.exitCode}`
      )
    }

    if (!envelope || envelope.result === undefined) {
      throw new Error('Orca CLI returned no result payload')
    }
    return envelope.result
  }

  async listAgents(): Promise<LiveAgent[]> {
    type RawList = { agents?: Array<Record<string, unknown>> }
    const data = await this.runJson<RawList>(['agent', 'list'])
    const rows = Array.isArray(data.agents) ? data.agents : []
    const out: LiveAgent[] = []

    for (const row of rows) {
      const id = typeof row.orcaSessionId === 'string' ? row.orcaSessionId.trim() : ''
      if (!id) continue
      out.push({
        orcaSessionId: id,
        kind: normalizeKind(row.kind),
        agent: typeof row.agent === 'string' ? row.agent : 'unknown',
        state: normalizeState(row.state),
        worktreeId: typeof row.worktreeId === 'string' ? row.worktreeId : '',
        workspace: typeof row.workspace === 'string' ? row.workspace : '',
        repo: typeof row.repo === 'string' ? row.repo : '',
        hostId: typeof row.hostId === 'string' ? row.hostId : 'local',
        paneKey: typeof row.paneKey === 'string' ? row.paneKey : '',
        terminalHandle: extractTerminalHandle(row),
        title: typeof row.title === 'string' ? row.title : '',
        lastAssistantMessage:
          typeof row.lastAssistantMessage === 'string' ? row.lastAssistantMessage : null,
        updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : Date.now()
      })
    }

    return out
  }

  async readConversation(sessionId: string, limit = 100): Promise<ConversationTranscript> {
    type RawEntry = {
      kind?: unknown
      role?: unknown
      text?: unknown
      content?: unknown
    }
    type RawRead = {
      orcaSessionId?: unknown
      kind?: unknown
      agent?: unknown
      state?: unknown
      entries?: RawEntry[]
    }

    const data = await this.runJson<RawRead>([
      'agent',
      'read',
      sessionId,
      '--limit',
      String(Math.max(5, Math.min(100, limit)))
    ])

    const entries = Array.isArray(data.entries) ? data.entries : []
    const messages: ConversationMessage[] = []

    for (const entry of entries) {
      if (entry.kind !== 'message') continue
      const role =
        entry.role === 'user' || entry.role === 'assistant' ? entry.role : null
      if (!role) continue
      const text =
        typeof entry.text === 'string'
          ? entry.text
          : typeof entry.content === 'string'
            ? entry.content
            : ''
      if (text.trim().length > 0) {
        messages.push({ role, text })
      }
    }

    return {
      orcaSessionId: typeof data.orcaSessionId === 'string' ? data.orcaSessionId : sessionId,
      kind: normalizeKind(data.kind),
      agent: typeof data.agent === 'string' ? data.agent : 'unknown',
      state: normalizeState(data.state),
      messages,
      totalEntries: entries.length
    }
  }

  async renameChat(sessionId: string, name: string): Promise<void> {
    await this.runJson(['chat', 'rename', '--session', sessionId, '--name', name])
  }

  async renameTerminal(terminalHandle: string, title: string): Promise<void> {
    await this.runJson(['terminal', 'rename', '--terminal', terminalHandle, '--title', title])
  }

  async resolveTerminalHandle(agent: LiveAgent): Promise<string | null> {
    if (agent.terminalHandle) return agent.terminalHandle
    if (agent.kind !== 'terminal') return null

    // 1. Try `orca agent show <id>` first — places often include the terminal handle directly
    try {
      type RawShow = { places?: Array<Record<string, unknown>> }
      const show = await this.runJson<RawShow>(['agent', 'show', agent.orcaSessionId])
      const places = Array.isArray(show.places) ? show.places : []
      for (const place of places) {
        const handle = extractTerminalHandle(place)
        if (handle) return handle
      }
    } catch {
      // Fall through to terminal list matching
    }

    // 2. Match paneKey ("<tabId>:<leafId>") against `orca terminal list --include-visual-layouts`
    if (!agent.paneKey) return null
    const [tabId, leafId] = agent.paneKey.split(':')
    try {
      type RawTerm = Record<string, unknown>
      type RawTermList = { terminals?: RawTerm[] }
      const list = await this.runJson<RawTermList>([
        'terminal',
        'list',
        '--include-visual-layouts'
      ])
      const terminals = Array.isArray(list.terminals) ? list.terminals : []
      for (const term of terminals) {
        const tPaneKey = typeof term.paneKey === 'string' ? term.paneKey : ''
        const tTabId = typeof term.tabId === 'string' ? term.tabId : ''
        const tLeafId = typeof term.leafId === 'string' ? term.leafId : ''
        const matches =
          (tPaneKey && tPaneKey === agent.paneKey) ||
          (tabId && leafId && tTabId === tabId && tLeafId === leafId)
        if (matches) {
          const handle = extractTerminalHandle(term)
          if (handle) return handle
        }
      }
    } catch {
      return null
    }

    return null
  }
}
