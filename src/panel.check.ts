// `orca plugin check` 与 `orca plugin shot --scenario` 渲染检查场景。
import { defineCheck } from 'orca/testing'
import type { PluginSnapshot } from './protocol'
import { DEFAULT_SETTINGS } from './settings'

const BASE_NOW = 1796560000000

const emptySnapshot: PluginSnapshot = {
  settings: DEFAULT_SETTINGS,
  hasApiKey: false,
  secretsProtection: 'os-keyring',
  sessions: [],
  history: [],
  activeRenames: 0,
  cliAvailable: true,
  cliError: null,
  focusedWorkspace: 'orca_plugin',
  lastRefreshedAt: BASE_NOW
}

const activeSnapshot: PluginSnapshot = {
  settings: {
    ...DEFAULT_SETTINGS,
    apiBaseUrl: 'https://openrouter.ai/api/v1',
    apiModel: 'deepseek/deepseek-v4.1-flash'
  },
  hasApiKey: true,
  secretsProtection: 'os-keyring',
  sessions: [
    {
      sessionId: 'sess-1',
      kind: 'chat',
      agent: 'antigravity',
      state: 'done',
      workspace: 'orca_plugin',
      worktreeId: 'wt-1',
      paneKey: 'chat-1:pane-1',
      terminalHandle: null,
      title: '重写 Orca 对话命名插件',
      updatedAt: BASE_NOW - 12000,
      isFocusedWorkspace: true,
      lastGeneratedTitle: '重写 Orca 对话命名插件',
      previousTitle: 'Antigravity Chat',
      locked: false,
      lockReason: null,
      autoNamed: true,
      isRenaming: false,
      needsNaming: false,
      lastError: null
    },
    {
      sessionId: 'sess-2',
      kind: 'terminal',
      agent: 'codex',
      state: 'working',
      workspace: 'api-server',
      worktreeId: 'wt-2',
      paneKey: 'tab-2:leaf-2',
      terminalHandle: 'term_42',
      title: 'Codex',
      updatedAt: BASE_NOW - 45000,
      isFocusedWorkspace: false,
      lastGeneratedTitle: null,
      previousTitle: null,
      locked: false,
      lockReason: null,
      autoNamed: false,
      isRenaming: false,
      needsNaming: true,
      lastError: null
    }
  ],
  history: [
    {
      id: 'h-1',
      sessionId: 'sess-1',
      kind: 'chat',
      agent: 'antigravity',
      workspace: 'orca_plugin',
      oldTitle: 'Antigravity Chat',
      newTitle: '重写 Orca 对话命名插件',
      trigger: 'auto',
      engine: 'OpenAI 兼容 · deepseek/deepseek-v4.1-flash',
      durationMs: 420,
      timestamp: BASE_NOW - 12000,
      ok: true
    }
  ],
  activeRenames: 0,
  cliAvailable: true,
  cliError: null,
  focusedWorkspace: 'orca_plugin',
  lastRefreshedAt: BASE_NOW
}

const errorSnapshot: PluginSnapshot = {
  ...activeSnapshot,
  cliAvailable: false,
  cliError: 'Orca 运行时暂不可用。'
}

export default defineCheck({
  setupNeeded: {
    requests: {
      'namer.getState': () => emptySnapshot
    }
  },
  activeSessions: {
    requests: {
      'namer.getState': () => activeSnapshot
    }
  },
  engineTab: {
    persisted: { plugin: { activeTab: 'engine' } },
    requests: {
      'namer.getState': () => activeSnapshot
    }
  },
  cliError: {
    requests: {
      'namer.getState': () => errorSnapshot
    }
  }
})
