import { assert, describe, mockHost, mountWorker, test } from 'orca/testing'
import type { ConversationTranscript, LiveAgent, OrcaBridge } from './orca-cli'
import type { GenerateTitleInput, GenerateTitleOutput } from './providers'
import { createActivation, deactivate } from './worker'

function createFakeBridge(initial: {
  agents: LiveAgent[]
  transcripts: Record<string, ConversationTranscript>
}) {
  const agents = initial.agents.map((a) => ({ ...a }))
  const transcripts = { ...initial.transcripts }
  const chatRenames: Array<{ sessionId: string; name: string }> = []
  const terminalRenames: Array<{ terminalHandle: string; title: string }> = []

  const bridge: OrcaBridge = {
    async listAgents() {
      return agents.map((a) => ({ ...a }))
    },
    async readConversation(sessionId) {
      const t = transcripts[sessionId]
      if (!t) throw new Error(`No transcript for ${sessionId}`)
      return { ...t, messages: [...t.messages] }
    },
    async renameChat(sessionId, name) {
      chatRenames.push({ sessionId, name })
      const a = agents.find((x) => x.orcaSessionId === sessionId)
      if (a) a.title = name
    },
    async renameTerminal(terminalHandle, title) {
      terminalRenames.push({ terminalHandle, title })
      const a = agents.find((x) => x.terminalHandle === terminalHandle)
      if (a) a.title = title
    },
    async resolveTerminalHandle(agent) {
      return agent.terminalHandle
    }
  }

  return { agents, transcripts, chatRenames, terminalRenames, bridge }
}

describe('worker', () => {
  test('auto-renames chat after first turn, protects manual edits, and supports undo', async () => {
    const fake = createFakeBridge({
      agents: [
        {
          orcaSessionId: 'chat-1',
          kind: 'chat',
          agent: 'antigravity',
          state: 'done',
          worktreeId: 'wt-1',
          workspace: 'orca_plugin',
          repo: 'orca_plugin',
          hostId: 'local',
          paneKey: 'structured-agent-session-chat-1:pane-1',
          terminalHandle: null,
          title: 'orca自带的对话命名功能太垃圾了，我要重新写一个...',
          lastAssistantMessage: '我们可以写一个原生 Orca 插件来替代自带命名。',
          updatedAt: 1000
        }
      ],
      transcripts: {
        'chat-1': {
          orcaSessionId: 'chat-1',
          kind: 'chat',
          agent: 'antigravity',
          state: 'done',
          totalEntries: 2,
          messages: [
            { role: 'user', text: 'orca自带的对话命名功能太垃圾了，我要重新写一个插件来代替这个功能' },
            { role: 'assistant', text: '我们可以写一个原生 Orca 插件来替代自带命名。' }
          ]
        }
      }
    })

    let generateCalls = 0
    const generateTitleFn = async (_input: GenerateTitleInput): Promise<GenerateTitleOutput> => {
      generateCalls++
      return {
        title: '重写 Orca 对话命名插件',
        raw: '重写 Orca 对话命名插件',
        engine: 'openai-compatible: gpt-4o-mini',
        durationMs: 120
      }
    }

    const host = mockHost({
      secrets: { llmApiKey: 'sk-test' },
      results: {
        'workspace.readContext': {
          workspaceId: 'wt-1',
          branch: 'main',
          displayName: 'orca_plugin',
          terminals: []
        },
        'secrets.protection': { status: 'os-keyring' },
        'statusBar.update': { ok: true }
      }
    })

    const worker = await mountWorker(
      {
        default: createActivation({
          bridge: fake.bridge,
          generateTitleFn,
          debounceMs: 0,
          sweepIntervalMs: 0
        }),
        deactivate
      },
      { host }
    )

    // Turn 1 starts then finishes -> auto-renames
    await worker.emit('agent.status.changed', {
      workspaceId: 'wt-1',
      paneKey: 'structured-agent-session-chat-1:pane-1',
      sessionId: 'chat-1',
      state: 'working',
      receivedAt: 1001
    })
    await worker.emit('agent.status.changed', {
      workspaceId: 'wt-1',
      paneKey: 'structured-agent-session-chat-1:pane-1',
      sessionId: 'chat-1',
      state: 'done',
      receivedAt: 1002
    })

    assert.equal(generateCalls, 1)
    assert.deepEqual(fake.chatRenames, [
      { sessionId: 'chat-1', name: '重写 Orca 对话命名插件' }
    ])

    // Subsequent turn on same conversation does NOT overwrite automatically
    await worker.emit('agent.status.changed', {
      workspaceId: 'wt-1',
      paneKey: 'structured-agent-session-chat-1:pane-1',
      sessionId: 'chat-1',
      state: 'done',
      receivedAt: 1005
    })
    assert.equal(generateCalls, 1)

    // Undo restores previous title and locks session
    const undoRes = await worker.request('namer.undoRename', { sessionId: 'chat-1' })
    assert.equal(undoRes.ok, true)
    assert.equal(undoRes.newTitle, 'orca自带的对话命名功能太垃圾了，我要重新写一个...')

    const snapAfterUndo = await worker.request('namer.getState', { refresh: true })
    assert.equal(snapAfterUndo.sessions[0].locked, true)

    // Manual edit detection: unlock, rename via AI, then simulate user editing tab directly in Orca
    await worker.request('namer.setLocked', { sessionId: 'chat-1', locked: false })
    await worker.request('namer.renameSession', { sessionId: 'chat-1' })
    assert.equal(generateCalls, 2)

    fake.agents[0].title = '我手动改的标题'
    const snapAfterManualEdit = await worker.request('namer.getState', { refresh: true })
    assert.equal(snapAfterManualEdit.sessions[0].locked, true)
    assert.equal(snapAfterManualEdit.sessions[0].lockReason, 'user-edited')

    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  })

  test('supports terminal agent renaming, commands, and API key management', async () => {
    const fake = createFakeBridge({
      agents: [
        {
          orcaSessionId: 'term-sess-1',
          kind: 'terminal',
          agent: 'codex',
          state: 'waiting',
          worktreeId: 'wt-2',
          workspace: 'backend',
          repo: 'backend',
          hostId: 'local',
          paneKey: 'tab-1:leaf-1',
          terminalHandle: 'term_abc',
          title: 'Codex',
          lastAssistantMessage: '请确认是否继续迁移数据库？',
          updatedAt: 2000
        }
      ],
      transcripts: {
        'term-sess-1': {
          orcaSessionId: 'term-sess-1',
          kind: 'terminal',
          agent: 'codex',
          state: 'waiting',
          totalEntries: 2,
          messages: [
            { role: 'user', text: '帮我把 PostgreSQL 索引迁移脚本补全' },
            { role: 'assistant', text: '请确认是否继续迁移数据库？' }
          ]
        }
      }
    })

    const generateTitleFn = async (): Promise<GenerateTitleOutput> => ({
      title: '补全 PG 索引迁移脚本',
      raw: '补全 PG 索引迁移脚本',
      engine: 'CLI: codex',
      durationMs: 300
    })

    const host = mockHost({
      settings: { backend: 'cli', cliAgent: 'codex' },
      results: {
        'workspace.readContext': {
          workspaceId: 'wt-2',
          branch: 'feat/pg',
          displayName: 'backend',
          terminals: [{ id: 'term_abc', title: 'Codex' }]
        },
        'secrets.protection': { status: 'os-keyring' },
        'statusBar.update': { ok: true }
      }
    })

    const worker = await mountWorker(
      {
        default: createActivation({
          bridge: fake.bridge,
          generateTitleFn,
          debounceMs: 0,
          sweepIntervalMs: 0,
          initialLocale: 'zh-CN'
        }),
        deactivate
      },
      { host }
    )

    // Command: renameCurrent targets focused workspace terminal agent (Chinese locale)
    const cmdOut = await worker.command('smartChatNamer.renameCurrent')
    assert.equal(cmdOut, '已将对话重命名为「补全 PG 索引迁移脚本」')
    assert.deepEqual(fake.terminalRenames, [
      { terminalHandle: 'term_abc', title: '补全 PG 索引迁移脚本' }
    ])

    // Toggle auto-rename command in Chinese, then switch to English and verify EN command output
    const toggle1 = await worker.command('smartChatNamer.toggleAuto')
    assert.equal(toggle1, '智能对话命名：已暂停自动命名。')
    const toggle2 = await worker.command('smartChatNamer.toggleAuto')
    assert.equal(toggle2, '智能对话命名：已开启自动命名。')

    await worker.request('namer.updateSettings', { uiLanguage: 'en' })
    const toggleEn = await worker.command('smartChatNamer.toggleAuto')
    assert.equal(toggleEn, 'Smart Chat Namer: Auto-naming paused.')
    await worker.request('namer.updateSettings', { uiLanguage: 'auto', autoRename: true })

    // Save & clear API key via encrypted secrets
    const saved = await worker.request('namer.saveApiKey', { apiKey: 'sk-secret-999' })
    assert.equal(saved.ok, true)
    assert.equal(saved.hasApiKey, true)
    assert.equal(host.data().secrets.llmApiKey, 'sk-secret-999')

    const cleared = await worker.request('namer.saveApiKey', { apiKey: '' })
    assert.equal(cleared.ok, true)
    assert.equal(cleared.hasApiKey, false)

    // Test connection RPC
    const conn = await worker.request('namer.testConnection')
    assert.equal(conn.ok, true)
    assert.equal(conn.sampleTitle, '补全 PG 索引迁移脚本')

    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  })

  test('reloaded storage history with successful entries contains zero undefined JSON fields', async () => {
    const fake = createFakeBridge({ agents: [], transcripts: {} })
    const host = mockHost({
      storage: {
        renameHistory: [
          {
            id: 'h-ok-1',
            sessionId: 'chat-1',
            kind: 'chat',
            agent: 'antigravity',
            workspace: 'orca_plugin',
            oldTitle: 'Antigravity Chat',
            newTitle: '开发智能对话命名插件',
            trigger: 'auto',
            engine: 'OpenAI 兼容 · deepseek/deepseek-v4.1-flash',
            durationMs: 2800,
            timestamp: 1796564000000,
            ok: true
          }
        ]
      },
      results: {
        'workspace.readContext': null,
        'secrets.protection': { status: 'os-keyring' },
        'statusBar.update': { ok: true }
      }
    })

    const worker = await mountWorker(
      {
        default: createActivation({
          bridge: fake.bridge,
          debounceMs: 0,
          sweepIntervalMs: 0
        }),
        deactivate
      },
      { host }
    )

    const snap = await worker.request('namer.getState', { refresh: false })
    assert.equal(snap.history.length, 1)
    assert.equal('error' in snap.history[0], false)

    // Recursively verify no property value is undefined (strict JSON IPC requirement)
    const assertStrictJson = (val: unknown, path = 'root'): void => {
      assert.notEqual(val, undefined, `Found undefined at ${path}`)
      if (Array.isArray(val)) {
        val.forEach((item, i) => assertStrictJson(item, `${path}[${i}]`))
      } else if (val && typeof val === 'object') {
        for (const [k, v] of Object.entries(val)) {
          assertStrictJson(v, `${path}.${k}`)
        }
      }
    }
    assertStrictJson(snap)

    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  })
})
