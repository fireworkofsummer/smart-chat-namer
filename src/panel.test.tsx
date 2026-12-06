import { afterEach, assert, describe, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import type { PluginSnapshot } from './protocol'
import { DEFAULT_SETTINGS } from './settings'

let view: TestPanel | undefined
afterEach(async () => {
  await view?.unmount()
  view = undefined
})

function makeSnapshot(overrides?: Partial<PluginSnapshot>): PluginSnapshot {
  return {
    settings: { ...DEFAULT_SETTINGS },
    hasApiKey: false,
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
        title: 'Antigravity Chat',
        updatedAt: 1796560000000,
        isFocusedWorkspace: true,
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
    history: [],
    activeRenames: 0,
    cliAvailable: true,
    cliError: null,
    focusedWorkspace: 'orca_plugin',
    lastRefreshedAt: 1796560000000,
    ...overrides
  }
}

describe('panel', () => {
  test('renders Chinese UI automatically when Orca locale is zh-CN', async () => {
    let snap = makeSnapshot({ hasApiKey: true })
    const calls: string[] = []

    const host = mockHost({
      requests: {
        'namer.getState': () => snap,
        'namer.renameSession': ({ sessionId }) => {
          calls.push(`rename:${sessionId}`)
          snap = {
            ...snap,
            sessions: snap.sessions.map((s) =>
              s.sessionId === sessionId
                ? { ...s, title: '重写 Orca 对话命名插件', previousTitle: s.title, autoNamed: true }
                : s
            )
          }
          return {
            ok: true,
            sessionId,
            oldTitle: 'Antigravity Chat',
            newTitle: '重写 Orca 对话命名插件',
            durationMs: 210
          }
        },
        'namer.setLocked': ({ sessionId, locked }) => {
          calls.push(`lock:${sessionId}:${locked}`)
          return { ok: true, locked }
        }
      }
    })

    view = await mount(panel, { host, locale: 'zh-CN' })
    assert.ok(view.find({ text: '智能对话命名' }))
    assert.ok(view.find({ text: 'Antigravity Chat' }))

    await view.press({ text: 'AI 命名' })
    assert.equal(calls[0], 'rename:sess-1')

    await view.post('namer.stateChanged', snap)
    assert.ok(view.find({ text: '重写 Orca 对话命名插件' }))
    assert.ok(view.find({ label: '撤销重命名' }))

    await view.press({ label: '锁定标题' })
    assert.equal(calls[1], 'lock:sess-1:true')

    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    assert.deepEqual(view.refusals, [])
  })

  test('renders English UI automatically when Orca locale is en-US and saves OpenRouter preset', async () => {
    let snap = makeSnapshot({ hasApiKey: false })
    let savedKey = ''
    let savedSettings: Record<string, unknown> = {}

    const host = mockHost({
      requests: {
        'namer.getState': () => snap,
        'namer.saveApiKey': ({ apiKey }) => {
          savedKey = apiKey
          snap = { ...snap, hasApiKey: Boolean(apiKey) }
          return { ok: true, hasApiKey: Boolean(apiKey) }
        },
        'namer.updateSettings': (patch) => {
          savedSettings = { ...savedSettings, ...patch }
          snap = { ...snap, settings: { ...snap.settings, ...patch } }
          return { settings: snap.settings }
        },
        'namer.testConnection': () => ({
          ok: true,
          sampleTitle: 'Rewrite Orca chat namer plugin',
          durationMs: 180,
          engine: 'OpenAI-Compatible · deepseek/deepseek-v4.1-flash'
        })
      }
    })

    view = await mount(panel, { host, locale: 'en-US' })
    assert.ok(view.find({ text: 'Smart Chat Namer' }))
    assert.ok(view.find({ text: 'Open Engine Setup' }))

    await view.press({ text: 'Open Engine Setup' })
    await view.select({ label: 'Quick Preset' }, 'openrouter')
    await view.type({ label: 'API Key' }, 'sk-or-test-key')
    await view.press({ text: 'Save Key' })

    assert.equal(savedKey, 'sk-or-test-key')

    await view.press({ text: 'Test Engine' })
    assert.equal(savedSettings.apiBaseUrl, 'https://openrouter.ai/api/v1')
    assert.equal(savedSettings.apiModel, 'deepseek/deepseek-v4.1-flash')
    assert.ok(view.find({ text: /Rewrite Orca chat namer plugin/ }))

    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    assert.deepEqual(view.refusals, [])
  })

  test('shows error callout with retry button instead of infinite spinner when getState fails', async () => {
    const host = mockHost({
      requests: {
        'namer.getState': () => {
          throw new Error('simulated worker failure')
        }
      }
    })

    view = await mount(panel, { host, locale: 'zh-CN' })
    assert.ok(view.find({ type: 'Callout' }))
    assert.ok(view.find({ text: /simulated worker failure/ }))
    assert.ok(view.find({ text: '刷新会话列表' }))
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
  })
})
