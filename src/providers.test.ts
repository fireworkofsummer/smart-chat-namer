import { assert, describe, test } from 'orca/testing'
import {
  generateTitle,
  parseMacScutilProxy,
  parseWindowsProxyServer,
  resolveProxyUrl,
  shouldBypassProxy
} from './providers'
import { DEFAULT_SETTINGS, PROVIDER_PRESETS, type NamerSettings } from './settings'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

describe('providers', () => {
  test('calls OpenAI-compatible API and falls back to max_completion_tokens on reasoning models', async () => {
    const bodies: Array<Record<string, unknown>> = []
    let calls = 0
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      calls++
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
      if (calls === 1) {
        return jsonResponse(
          { error: { message: "Unsupported parameter: 'max_tokens' is not supported, use 'max_completion_tokens'." } },
          400
        )
      }
      return jsonResponse({
        choices: [{ message: { content: '<think>ok</think>\n"重写 Orca 对话命名插件。"' } }]
      })
    }) as typeof fetch

    const res = await generateTitle(
      {
        excerpt: 'User: 重写 Orca 对话命名插件',
        settings: { ...DEFAULT_SETTINGS, apiModel: 'gpt-6-luna' },
        apiKey: 'sk-test-123'
      },
      { fetchFn }
    )

    assert.equal(calls, 2)
    assert.equal(bodies[0].max_tokens, 512)
    assert.equal(bodies[1].max_completion_tokens, 512)
    assert.equal(bodies[1].temperature, undefined)
    assert.equal(res.title, '重写 Orca 对话命名插件')
  })

  test('sends OpenRouter attribution headers and appends proxy guidance on 403 security policy', async () => {
    let seenHeaders: Record<string, string> = {}
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      seenHeaders = (init?.headers ?? {}) as Record<string, string>
      return jsonResponse({ success: false, error: 'Access denied by security policy.' }, 403)
    }) as typeof fetch

    await assert.rejects(
      () =>
        generateTitle(
          {
            excerpt: 'User: 测试 OpenRouter',
            settings: {
              ...DEFAULT_SETTINGS,
              apiBaseUrl: 'https://openrouter.ai/api/v1',
              apiModel: 'deepseek/deepseek-v4.1-flash'
            },
            apiKey: 'sk-or-test',
            locale: 'zh'
          },
          { fetchFn }
        ),
      /HTTP 403: Access denied by security policy.*代理/
    )

    assert.equal(seenHeaders['HTTP-Referer'], 'https://orca.so')
    assert.equal(seenHeaders['X-Title'], 'Orca Smart Chat Namer')
  })

  test('allows empty API key for local Ollama OpenAI-compatible endpoint', async () => {
    let seenAuth: string | undefined
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>
      seenAuth = headers?.Authorization
      return jsonResponse({ choices: [{ message: { content: '本地 Ollama 标题' } }] })
    }) as typeof fetch

    const res = await generateTitle(
      {
        excerpt: 'User: test ollama',
        settings: {
          ...DEFAULT_SETTINGS,
          apiBaseUrl: 'http://127.0.0.1:11434/v1',
          apiModel: 'qwen3.5:4b'
        },
        apiKey: null
      },
      { fetchFn }
    )

    assert.equal(seenAuth, undefined)
    assert.equal(res.title, '本地 Ollama 标题')
  })

  test('calls Anthropic Messages API with x-api-key header', async () => {
    let seenUrl = ''
    let seenKey = ''
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      seenUrl = String(url)
      seenKey = (init?.headers as Record<string, string>)['x-api-key'] ?? ''
      return jsonResponse({
        content: [{ type: 'text', text: 'Fix OAuth callback redirect' }]
      })
    }) as typeof fetch

    const res = await generateTitle(
      {
        excerpt: 'User: fix oauth',
        settings: {
          ...DEFAULT_SETTINGS,
          apiProvider: 'anthropic',
          apiBaseUrl: 'https://api.anthropic.com/v1',
          apiModel: 'claude-haiku-5-5'
        },
        apiKey: 'sk-ant-test'
      },
      { fetchFn }
    )

    assert.equal(seenUrl, 'https://api.anthropic.com/v1/messages')
    assert.equal(seenKey, 'sk-ant-test')
    assert.equal(res.title, 'Fix OAuth callback redirect')
  })

  test('calls Gemini API and ignores thinking parts', async () => {
    let seenUrl = ''
    let seenKey = ''
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      seenUrl = String(url)
      seenKey = (init?.headers as Record<string, string>)['x-goog-api-key'] ?? ''
      return jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'Let me think carefully about the title...' },
                { text: '优化图片压缩管线' }
              ]
            }
          }
        ]
      })
    }) as typeof fetch

    const res = await generateTitle(
      {
        excerpt: 'User: 优化图片压缩',
        settings: {
          ...DEFAULT_SETTINGS,
          apiProvider: 'gemini',
          apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          apiModel: 'models/gemini-4-hydrogen'
        },
        apiKey: 'gem-key'
      },
      { fetchFn }
    )

    assert.equal(
      seenUrl,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent'
    )
    assert.equal(seenKey, 'gem-key')
    assert.equal(res.title, '优化图片压缩管线')
  })

  test('calls local claude CLI in ephemeral no-tools print mode via stdin', async () => {
    let capturedArgs: readonly string[] = []
    let capturedStdin = ''

    const settings: NamerSettings = {
      ...DEFAULT_SETTINGS,
      backend: 'cli',
      cliAgent: 'claude',
      cliModel: 'haiku'
    }

    const res = await generateTitle(
      {
        excerpt: 'User: Refactor auth middleware\nAssistant: Done',
        settings,
        apiKey: null
      },
      {
        resolveCliFn: async () => ({ command: 'claude', prefixArgs: [] }),
        execFn: async (_cmd, args, opts) => {
          capturedArgs = args
          capturedStdin = opts.stdinText ?? ''
          return { stdout: 'Refactor auth middleware\n', stderr: '', exitCode: 0 }
        }
      }
    )

    assert.ok(capturedArgs.includes('-p'))
    assert.ok(capturedArgs.includes('--no-session-persistence'))
    assert.ok(capturedArgs.includes('--tools'))
    assert.ok(capturedArgs.includes('--model'))
    assert.ok(capturedArgs.includes('haiku'))
    assert.ok(capturedStdin.includes('Refactor auth middleware'))
    assert.equal(res.title, 'Refactor auth middleware')
  })

  test('resolves proxy rules, Windows proxy formats, and bypasses localhost / NO_PROXY', async () => {
    assert.equal(
      parseWindowsProxyServer('127.0.0.1:10808', 'https:'),
      'http://127.0.0.1:10808'
    )
    assert.equal(
      parseWindowsProxyServer('http=127.0.0.1:7890;https=127.0.0.1:7891', 'https:'),
      'http://127.0.0.1:7891'
    )
    assert.equal(shouldBypassProxy(new URL('http://127.0.0.1:11434/v1'), ''), true)
    assert.equal(
      shouldBypassProxy(new URL('https://internal.corp.example/v1'), 'localhost,.corp.example'),
      true
    )
    assert.equal(
      shouldBypassProxy(new URL('https://openrouter.ai/api/v1'), 'localhost,127.0.0.1'),
      false
    )

    const resolved = await resolveProxyUrl(
      new URL('https://openrouter.ai/api/v1/chat/completions'),
      '',
      { HTTPS_PROXY: 'http://127.0.0.1:10808', NO_PROXY: 'localhost,127.0.0.1' }
    )
    assert.equal(resolved, 'http://127.0.0.1:10808')

    const manual = await resolveProxyUrl(
      new URL('https://openrouter.ai/api/v1/chat/completions'),
      '127.0.0.1:7890',
      {}
    )
    assert.equal(manual, 'http://127.0.0.1:7890')

    const localSkipped = await resolveProxyUrl(
      new URL('http://127.0.0.1:11434/v1/chat/completions'),
      'http://127.0.0.1:10808',
      {}
    )
    assert.equal(localSkipped, null)

    // macOS scutil --proxy parsing
    const macScutil = [
      '<dictionary> {',
      '  HTTPEnable : 1',
      '  HTTPPort : 7890',
      '  HTTPProxy : 127.0.0.1',
      '  HTTPSEnable : 1',
      '  HTTPSPort : 7891',
      '  HTTPSProxy : 127.0.0.1',
      '}'
    ].join('\n')
    assert.equal(parseMacScutilProxy(macScutil, 'https:'), 'http://127.0.0.1:7891')
    assert.equal(parseMacScutilProxy(macScutil, 'http:'), 'http://127.0.0.1:7890')
    assert.equal(parseMacScutilProxy('<dictionary> {\n  HTTPSEnable : 0\n}', 'https:'), null)
  })

  test('exposes up-to-date 2026 fast model presets while keeping deepseek-chat', () => {
    const byId = Object.fromEntries(PROVIDER_PRESETS.map((p) => [p.id, p.apiModel]))
    assert.equal(byId.openai, 'gpt-6-luna')
    assert.equal(byId.deepseek, 'deepseek-chat')
    assert.equal(byId.openrouter, 'deepseek/deepseek-v4.1-flash')
    assert.equal(byId.gemini, 'gemini-4-hydrogen')
    assert.equal(byId.anthropic, 'claude-haiku-5-5')
    assert.equal(byId.ollama, 'qwen3.5:4b')
  })
})
