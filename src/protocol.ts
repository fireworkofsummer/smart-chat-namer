// Typed panel <-> worker RPC contract and shared view DTOs.
// Both src/panel.tsx and src/worker.ts import this file.
import type { NamerSettings } from './settings'

export type SessionKind = 'chat' | 'terminal'
export type AgentState = 'working' | 'blocked' | 'waiting' | 'done' | 'unknown'

export type SessionView = {
  sessionId: string
  kind: SessionKind
  agent: string
  state: AgentState
  workspace: string
  worktreeId: string
  paneKey: string
  terminalHandle: string | null
  title: string
  updatedAt: number
  isFocusedWorkspace: boolean
  /** Title our plugin last generated and applied. */
  lastGeneratedTitle: string | null
  /** Previous title before last rename (enables Undo). */
  previousTitle: string | null
  /** Protected from auto-rename (manual lock or user manual edit). */
  locked: boolean
  lockReason: 'manual-lock' | 'user-edited' | null
  autoNamed: boolean
  isRenaming: boolean
  /** True when the current title looks like Orca's generic/first-message default. */
  needsNaming: boolean
  lastError: string | null
}

export type HistoryEntry = {
  id: string
  sessionId: string
  kind: SessionKind
  agent: string
  workspace: string
  oldTitle: string
  newTitle: string
  trigger: 'auto' | 'manual' | 'command' | 'undo' | 'batch'
  engine: string
  durationMs: number
  timestamp: number
  ok: boolean
  error?: string
}

export type PluginSnapshot = {
  settings: NamerSettings
  hasApiKey: boolean
  secretsProtection: 'os-keyring' | 'unavailable'
  sessions: SessionView[]
  history: HistoryEntry[]
  activeRenames: number
  cliAvailable: boolean
  cliError: string | null
  focusedWorkspace: string | null
  lastRefreshedAt: number
}

export type RenameResult = {
  ok: boolean
  sessionId: string
  oldTitle?: string
  newTitle?: string
  durationMs?: number
  error?: string
}

export type BatchRenameResult = {
  total: number
  renamed: number
  skipped: number
  failed: number
  results: RenameResult[]
}

export type ConnectionTestResult = {
  ok: boolean
  sampleTitle?: string
  durationMs: number
  engine: string
  error?: string
}

declare module 'orca' {
  interface PluginRequests {
    'namer.getState': {
      input?: { refresh?: boolean; locale?: string }
      output: PluginSnapshot
    }
    'namer.renameSession': {
      input: { sessionId: string; trigger?: 'manual' | 'command' }
      output: RenameResult
    }
    'namer.setCustomTitle': {
      input: { sessionId: string; title: string; lock?: boolean }
      output: RenameResult
    }
    'namer.undoRename': {
      input: { sessionId: string }
      output: RenameResult
    }
    'namer.setLocked': {
      input: { sessionId: string; locked: boolean }
      output: { ok: boolean; locked: boolean }
    }
    'namer.renameAllUnnamed': {
      input?: { force?: boolean }
      output: BatchRenameResult
    }
    'namer.updateSettings': {
      input: Partial<NamerSettings>
      output: { settings: NamerSettings }
    }
    'namer.saveApiKey': {
      input: { apiKey: string }
      output: { ok: boolean; hasApiKey: boolean; error?: string }
    }
    'namer.testConnection': {
      output: ConnectionTestResult
    }
    'namer.clearHistory': {
      output: { ok: true }
    }
  }

  interface PluginPanelEvents {
    'namer.stateChanged': PluginSnapshot
  }
}
