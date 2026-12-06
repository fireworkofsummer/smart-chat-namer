// Title generation backends:
// 1) Custom LLM APIs: OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, Ollama, etc.), Anthropic, Gemini.
//    Built-in zero-dependency HTTP CONNECT proxy tunnel honoring HTTPS_PROXY/HTTP_PROXY,
//    Windows system proxy (registry), and macOS system proxy (`scutil --proxy`).
// 2) Local installed agent CLIs: codex exec, claude -p, pi -p (ephemeral, tool-disabled).
import { randomUUID } from 'node:crypto'
import { access, readFile, unlink } from 'node:fs/promises'
import * as http from 'node:http'
import * as https from 'node:https'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import * as tls from 'node:tls'
import { getMessages, type Locale } from './i18n'
import { spawnProcess, type ExecResult } from './orca-cli'
import { engineSummary, isLocalEndpoint, type CliAgent, type NamerSettings } from './settings'
import {
  buildSystemPrompt,
  buildUserPrompt,
  sanitizeGeneratedTitle
} from './title-utils'

export type GenerateTitleInput = {
  excerpt: string
  settings: NamerSettings
  apiKey: string | null
  locale?: Locale
}

export type GenerateTitleOutput = {
  title: string
  raw: string
  engine: string
  durationMs: number
}

export type ProviderDeps = {
  fetchFn?: typeof fetch
  execFn?: (
    command: string,
    args: readonly string[],
    options: {
      stdinText?: string
      timeoutMs: number
      cwd?: string
      env?: Record<string, string | undefined>
      shell?: boolean
    }
  ) => Promise<ExecResult>
  resolveCliFn?: (agent: CliAgent) => Promise<{ command: string; prefixArgs: string[] }>
  resolveProxyFn?: (targetUrl: URL, overrideProxy?: string) => Promise<string | null>
}

type HttpJsonResult = {
  status: number
  ok: boolean
  text: string
  json: unknown
}

const SYSTEM_PROXY_CACHE_TTL_MS = 30_000
let windowsProxyCache: { checkedAt: number; proxyServer: string | null } | null = null
let macProxyCache: { checkedAt: number; rawScutil: string | null } | null = null

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

function normalizeProxyUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed
  }
  return `http://${trimmed}`
}

export function parseWindowsProxyServer(raw: string, targetProtocol: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!trimmed.includes('=')) {
    return normalizeProxyUrl(trimmed)
  }

  const pairs = trimmed.split(';').map((s) => s.trim()).filter(Boolean)
  const map: Record<string, string> = {}
  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const scheme = pair.slice(0, eq).trim().toLowerCase()
    const addr = pair.slice(eq + 1).trim()
    if (addr) map[scheme] = addr
  }

  const want = targetProtocol.replace(/:$/, '').toLowerCase()
  const picked = map[want] ?? map.https ?? map.http ?? null
  return picked ? normalizeProxyUrl(picked) : null
}

/** Parses macOS `scutil --proxy` dictionary output into an http:// proxy URL. */
export function parseMacScutilProxy(raw: string, targetProtocol: string): string | null {
  if (!raw.trim()) return null
  const readVal = (key: string): string | null => {
    const match = raw.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'm'))
    return match?.[1]?.trim() ?? null
  }

  const isHttps = targetProtocol === 'https:'
  const httpsEnabled = readVal('HTTPSEnable') === '1'
  const httpsHost = readVal('HTTPSProxy')
  const httpsPort = readVal('HTTPSPort')
  const httpEnabled = readVal('HTTPEnable') === '1'
  const httpHost = readVal('HTTPProxy')
  const httpPort = readVal('HTTPPort')

  if (isHttps && httpsEnabled && httpsHost && httpsPort) {
    return `http://${httpsHost}:${httpsPort}`
  }
  if (httpEnabled && httpHost && httpPort) {
    return `http://${httpHost}:${httpPort}`
  }
  if (!isHttps && httpsEnabled && httpsHost && httpsPort) {
    return `http://${httpsHost}:${httpsPort}`
  }
  return null
}

export function shouldBypassProxy(
  targetUrl: URL,
  noProxyRaw: string | undefined = process.env.NO_PROXY ?? process.env.no_proxy
): boolean {
  const host = targetUrl.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local')
  ) {
    return true
  }

  if (!noProxyRaw) return false
  const entries = noProxyRaw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  for (const entry of entries) {
    if (entry === '*') return true
    const cleanEntry = entry.replace(/:\d+$/, '')
    if (!cleanEntry) continue
    if (cleanEntry.startsWith('.')) {
      if (host === cleanEntry.slice(1) || host.endsWith(cleanEntry)) return true
    } else if (host === cleanEntry || host.endsWith(`.${cleanEntry}`)) {
      return true
    }
  }
  return false
}

async function readWindowsSystemProxyServer(): Promise<string | null> {
  if (process.platform !== 'win32') return null
  const now = Date.now()
  if (windowsProxyCache && now - windowsProxyCache.checkedAt < SYSTEM_PROXY_CACHE_TTL_MS) {
    return windowsProxyCache.proxyServer
  }

  try {
    const res = await spawnProcess(
      'reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      { timeoutMs: 2500 }
    )
    if (res.exitCode !== 0) {
      windowsProxyCache = { checkedAt: now, proxyServer: null }
      return null
    }

    const enableMatch = res.stdout.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-f]+)/i)
    const enabled = enableMatch ? Number.parseInt(enableMatch[1], 16) === 1 : false
    if (!enabled) {
      windowsProxyCache = { checkedAt: now, proxyServer: null }
      return null
    }

    const serverMatch = res.stdout.match(/ProxyServer\s+REG_SZ\s+(.+)/i)
    const server = serverMatch?.[1]?.trim() || null
    windowsProxyCache = { checkedAt: now, proxyServer: server }
    return server
  } catch {
    windowsProxyCache = { checkedAt: now, proxyServer: null }
    return null
  }
}

async function readMacSystemProxyRaw(): Promise<string | null> {
  if (process.platform !== 'darwin') return null
  const now = Date.now()
  if (macProxyCache && now - macProxyCache.checkedAt < SYSTEM_PROXY_CACHE_TTL_MS) {
    return macProxyCache.rawScutil
  }

  try {
    const res = await spawnProcess('/usr/sbin/scutil', ['--proxy'], { timeoutMs: 2500 })
    const raw = res.exitCode === 0 ? res.stdout : null
    macProxyCache = { checkedAt: now, rawScutil: raw }
    return raw
  } catch {
    macProxyCache = { checkedAt: now, rawScutil: null }
    return null
  }
}

export async function resolveProxyUrl(
  targetUrl: URL,
  overrideProxy?: string,
  env: Record<string, string | undefined> = process.env
): Promise<string | null> {
  if (shouldBypassProxy(targetUrl, env.NO_PROXY ?? env.no_proxy)) {
    return null
  }

  const manual = overrideProxy ? normalizeProxyUrl(overrideProxy) : null
  if (manual) return manual

  const isHttps = targetUrl.protocol === 'https:'
  const envProxy = isHttps
    ? env.HTTPS_PROXY ?? env.https_proxy ?? env.HTTP_PROXY ?? env.http_proxy
    : env.HTTP_PROXY ?? env.http_proxy

  if (envProxy && envProxy.trim()) {
    return normalizeProxyUrl(envProxy)
  }

  const winServer = await readWindowsSystemProxyServer()
  if (winServer) {
    return parseWindowsProxyServer(winServer, targetUrl.protocol)
  }

  const macScutil = await readMacSystemProxyRaw()
  if (macScutil) {
    return parseMacScutilProxy(macScutil, targetUrl.protocol)
  }

  return null
}

function parseMaybeJson(text: string): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function requestViaHttpProxy(
  targetUrl: URL,
  proxyUrlStr: string,
  method: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
  locale: Locale
): Promise<HttpJsonResult> {
  const m = getMessages(locale)
  const proxy = new URL(proxyUrlStr)
  if (proxy.protocol !== 'http:' && proxy.protocol !== 'https:') {
    return Promise.reject(new Error(m.errUnsupportedProxyProtocol(proxy.protocol)))
  }

  const proxyHost = proxy.hostname
  const proxyPort = proxy.port
    ? Number.parseInt(proxy.port, 10)
    : proxy.protocol === 'https:'
      ? 443
      : 80
  const proxyAuth =
    proxy.username || proxy.password
      ? `Basic ${btoa(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`)}`
      : null

  return new Promise((resolve, reject) => {
    let settled = false
    const done = (err: Error | null, value?: HttpJsonResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) reject(err)
      else if (value) resolve(value)
    }

    const activeReqs: http.ClientRequest[] = []
    const timer = setTimeout(() => {
      for (const req of activeReqs) {
        try {
          req.destroy()
        } catch {
          // ignore
        }
      }
      done(new Error(m.errApiTimeout(Math.round(timeoutMs / 1000))))
    }, timeoutMs)

    const bodyByteLength = new TextEncoder().encode(body).length
    const finalHeaders: Record<string, string> = {
      ...headers,
      'Content-Length': String(bodyByteLength)
    }

    if (targetUrl.protocol === 'http:') {
      if (proxyAuth) finalHeaders['Proxy-Authorization'] = proxyAuth
      const req = http.request(
        {
          hostname: proxyHost,
          port: proxyPort,
          path: targetUrl.href,
          method,
          headers: {
            Host: targetUrl.host,
            ...finalHeaders
          }
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            text += chunk
          })
          res.on('end', () => {
            const status = res.statusCode ?? 0
            done(null, {
              status,
              ok: status >= 200 && status < 300,
              text,
              json: parseMaybeJson(text)
            })
          })
          res.on('error', (err) => done(err))
        }
      )
      activeReqs.push(req)
      req.on('error', (err) => done(err))
      req.write(body, 'utf8')
      req.end()
      return
    }

    // HTTPS target over HTTP CONNECT tunnel
    const targetPort = targetUrl.port ? Number.parseInt(targetUrl.port, 10) : 443
    const connectHeaders: Record<string, string> = {
      Host: `${targetUrl.hostname}:${targetPort}`
    }
    if (proxyAuth) connectHeaders['Proxy-Authorization'] = proxyAuth

    const connectReq = (proxy.protocol === 'https:' ? https : http).request({
      hostname: proxyHost,
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetUrl.hostname}:${targetPort}`,
      headers: connectHeaders
    })
    activeReqs.push(connectReq)

    connectReq.on('error', (err) => {
      done(new Error(m.errProxyConnectFailed(proxyUrlStr, err.message)))
    })

    connectReq.on('connect', (connectRes, socket) => {
      if (connectRes.statusCode !== 200) {
        socket.destroy()
        done(
          new Error(m.errProxyRejected(connectRes.statusCode ?? 0, connectRes.statusMessage ?? ''))
        )
        return
      }

      const apiReq = https.request(
        {
          hostname: targetUrl.hostname,
          port: targetPort,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method,
          headers: {
            Host: targetUrl.host,
            ...finalHeaders
          },
          createConnection: () =>
            tls.connect({
              socket,
              servername: targetUrl.hostname
            })
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            text += chunk
          })
          res.on('end', () => {
            const status = res.statusCode ?? 0
            done(null, {
              status,
              ok: status >= 200 && status < 300,
              text,
              json: parseMaybeJson(text)
            })
          })
          res.on('error', (err) => done(err))
        }
      )
      activeReqs.push(apiReq)
      apiReq.on('error', (err) => done(err))
      apiReq.write(body, 'utf8')
      apiReq.end()
    })

    connectReq.end()
  })
}

async function postJsonWithTimeout(
  urlStr: string,
  headers: Record<string, string>,
  payload: unknown,
  settings: NamerSettings,
  deps: ProviderDeps,
  locale: Locale
): Promise<HttpJsonResult> {
  const m = getMessages(locale)
  const timeoutMs = settings.timeoutSeconds * 1000
  const body = JSON.stringify(payload)
  const targetUrl = new URL(urlStr)

  if (!deps.fetchFn) {
    const proxyResolver = deps.resolveProxyFn ?? resolveProxyUrl
    const proxyUrl = await proxyResolver(targetUrl, settings.proxyUrl)
    if (proxyUrl) {
      return requestViaHttpProxy(targetUrl, proxyUrl, 'POST', headers, body, timeoutMs, locale)
    }
  }

  const fetchFn = deps.fetchFn ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchFn(urlStr, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    })
    const text = await response.text()
    return {
      status: response.status,
      ok: response.ok,
      text,
      json: parseMaybeJson(text)
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(m.errApiTimeout(Math.round(timeoutMs / 1000)))
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

function extractHttpError(status: number, json: unknown, text: string, locale: Locale): string {
  const m = getMessages(locale)
  let detail = ''
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>
    const errField = obj.error
    if (typeof errField === 'string' && errField.trim()) {
      detail = errField.trim()
    } else if (errField && typeof errField === 'object') {
      const msg = (errField as Record<string, unknown>).message
      if (typeof msg === 'string' && msg.trim()) {
        detail = msg.trim()
      }
    } else if (typeof obj.message === 'string' && obj.message.trim()) {
      detail = obj.message.trim()
    }
  }
  if (!detail) {
    detail = text.trim().slice(0, 220)
  }

  const base = detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`
  if (status === 403 && /security policy|cloudflare/i.test(detail)) {
    return `${base}${m.errSecurityPolicyHint}`
  }
  return base
}

function extractOpenAiContent(json: unknown): string {
  if (!json || typeof json !== 'object') return ''
  const choices = (json as Record<string, unknown>).choices
  if (!Array.isArray(choices) || choices.length === 0) return ''
  const first = choices[0] as Record<string, unknown>
  const message = first.message as Record<string, unknown> | undefined
  if (!message) {
    return typeof first.text === 'string' ? first.text : ''
  }
  const content = message.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>
          if (p.type === 'text' && typeof p.text === 'string') return p.text
        }
        return ''
      })
      .join('')
  }
  return ''
}

async function callOpenAiCompatible(
  systemPrompt: string,
  userPrompt: string,
  settings: NamerSettings,
  apiKey: string | null,
  deps: ProviderDeps,
  locale: Locale
): Promise<string> {
  const m = getMessages(locale)
  const base = stripTrailingSlash(settings.apiBaseUrl || 'https://api.openai.com/v1')
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
  const model = settings.apiModel.trim()
  if (!model) throw new Error(m.errEmptyModel)

  const key = apiKey?.trim() ?? ''
  if (!key && !isLocalEndpoint(base)) {
    throw new Error(m.errMissingApiKey)
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
  if (key) {
    headers.Authorization = `Bearer ${key}`
  }
  if (/openrouter\.ai/i.test(url)) {
    headers['HTTP-Referer'] = 'https://orca.so'
    headers['X-Title'] = 'Orca Smart Chat Namer'
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ]

  let res = await postJsonWithTimeout(
    url,
    headers,
    {
      model,
      messages,
      temperature: 0.2,
      max_tokens: 512
    },
    settings,
    deps,
    locale
  )

  // Fallback for reasoning models requiring max_completion_tokens / no temperature
  if (
    !res.ok &&
    res.status === 400 &&
    /max_completion_tokens|temperature|unsupported/i.test(res.text)
  ) {
    res = await postJsonWithTimeout(
      url,
      headers,
      {
        model,
        messages,
        max_completion_tokens: 512
      },
      settings,
      deps,
      locale
    )
  }

  if (!res.ok) {
    throw new Error(extractHttpError(res.status, res.json, res.text, locale))
  }

  const content = extractOpenAiContent(res.json)
  if (!content.trim()) {
    throw new Error(m.errEmptyApiResponse)
  }
  return content
}

async function callAnthropic(
  systemPrompt: string,
  userPrompt: string,
  settings: NamerSettings,
  apiKey: string | null,
  deps: ProviderDeps,
  locale: Locale
): Promise<string> {
  const m = getMessages(locale)
  const base = stripTrailingSlash(settings.apiBaseUrl || 'https://api.anthropic.com/v1')
  const url = base.endsWith('/messages') ? base : `${base}/messages`
  const model = settings.apiModel.trim()
  if (!model) throw new Error(m.errEmptyModelAnthropic)

  const key = apiKey?.trim() ?? ''
  if (!key) {
    throw new Error(m.errMissingAnthropicKey)
  }

  const res = await postJsonWithTimeout(
    url,
    {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01'
    },
    {
      model,
      max_tokens: 256,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }]
    },
    settings,
    deps,
    locale
  )

  if (!res.ok) {
    throw new Error(extractHttpError(res.status, res.json, res.text, locale))
  }

  const blocks =
    res.json && typeof res.json === 'object'
      ? (res.json as Record<string, unknown>).content
      : null
  const text = Array.isArray(blocks)
    ? blocks
        .map((block) => {
          if (block && typeof block === 'object') {
            const b = block as Record<string, unknown>
            if (b.type === 'text' && typeof b.text === 'string') return b.text
          }
          return ''
        })
        .join('')
    : ''

  if (!text.trim()) {
    throw new Error(m.errEmptyAnthropicResponse)
  }
  return text
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  settings: NamerSettings,
  apiKey: string | null,
  deps: ProviderDeps,
  locale: Locale
): Promise<string> {
  const m = getMessages(locale)
  const base = stripTrailingSlash(
    settings.apiBaseUrl || 'https://generativelanguage.googleapis.com/v1beta'
  )
  const rawModel = settings.apiModel.trim().replace(/^models\//, '')
  if (!rawModel) {
    throw new Error(m.errEmptyModelGemini)
  }

  const key = apiKey?.trim() ?? ''
  if (!key) {
    throw new Error(m.errMissingGeminiKey)
  }

  const url = `${base}/models/${encodeURIComponent(rawModel)}:generateContent`
  const res = await postJsonWithTimeout(
    url,
    {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-goog-api-key': key
    },
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 512
      }
    },
    settings,
    deps,
    locale
  )

  if (!res.ok) {
    throw new Error(extractHttpError(res.status, res.json, res.text, locale))
  }

  const candidates =
    res.json && typeof res.json === 'object'
      ? (res.json as Record<string, unknown>).candidates
      : null
  const first = Array.isArray(candidates) && candidates.length > 0 ? candidates[0] : null
  const parts =
    first &&
    typeof first === 'object' &&
    (first as Record<string, unknown>).content &&
    typeof (first as Record<string, unknown>).content === 'object'
      ? ((first as Record<string, unknown>).content as Record<string, unknown>).parts
      : null

  const text = Array.isArray(parts)
    ? parts
        .filter((part) => {
          if (!part || typeof part !== 'object') return false
          const p = part as Record<string, unknown>
          return p.thought !== true && typeof p.text === 'string'
        })
        .map((part) => String((part as Record<string, unknown>).text ?? ''))
        .join('')
    : ''

  if (!text.trim()) {
    throw new Error(m.errEmptyGeminiResponse)
  }
  return text
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

function buildAugmentedCliEnv(): Record<string, string | undefined> {
  if (process.platform === 'win32') return process.env
  const home = homedir()
  const extraDirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(home, '.local', 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.volta', 'bin'),
    join(home, '.bun', 'bin')
  ]
  const current = (process.env.PATH ?? '').split(':').filter(Boolean)
  const merged = [...current]
  for (const dir of extraDirs) {
    if (!merged.includes(dir)) merged.push(dir)
  }
  return { ...process.env, PATH: merged.join(':') }
}

async function resolveLocalCli(agent: CliAgent): Promise<{ command: string; prefixArgs: string[] }> {
  const home = homedir()

  if (process.platform !== 'win32') {
    const searchDirs = [
      ...(process.env.PATH ?? '').split(':').filter(Boolean),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      join(home, '.local', 'bin'),
      join(home, '.npm-global', 'bin'),
      join(home, '.volta', 'bin'),
      join(home, '.bun', 'bin')
    ]
    for (const dir of searchDirs) {
      const candidate = join(dir, agent)
      if (await fileExists(candidate)) {
        return { command: candidate, prefixArgs: [] }
      }
    }
    return { command: agent, prefixArgs: [] }
  }

  const candidates: string[] = []
  if (agent === 'claude') {
    candidates.push(join(home, '.local', 'bin', 'claude.exe'))
  }

  const pathDirs = (process.env.PATH ?? '').split(';').filter(Boolean)
  for (const dir of pathDirs) {
    candidates.push(join(dir, `${agent}.exe`))
    candidates.push(join(dir, `${agent}.cmd`))
  }

  for (const candidate of candidates) {
    if (!(await fileExists(candidate))) continue
    if (candidate.toLowerCase().endsWith('.exe')) {
      return { command: candidate, prefixArgs: [] }
    }
    if (candidate.toLowerCase().endsWith('.cmd')) {
      try {
        const shim = await readFile(candidate, 'utf8')
        const match = shim.match(/"%dp0%\\([^"]+\.(?:js|mjs|cjs))"/i)
        if (match && match[1]) {
          const scriptPath = join(dirname(candidate), match[1])
          if (await fileExists(scriptPath)) {
            const siblingNode = join(dirname(candidate), 'node.exe')
            const nodeExe = (await fileExists(siblingNode)) ? siblingNode : 'node'
            return { command: nodeExe, prefixArgs: [scriptPath] }
          }
        }
      } catch {
        // Fallback to cmd.exe
      }
      return { command: 'cmd.exe', prefixArgs: ['/d', '/s', '/c', candidate] }
    }
  }

  return { command: agent, prefixArgs: [] }
}

async function callLocalCli(
  systemPrompt: string,
  userPrompt: string,
  settings: NamerSettings,
  deps: ProviderDeps,
  locale: Locale
): Promise<string> {
  const m = getMessages(locale)
  const execFn = deps.execFn ?? spawnProcess
  const resolveFn = deps.resolveCliFn ?? resolveLocalCli
  const timeoutMs = settings.timeoutSeconds * 1000
  const agent = settings.cliAgent
  const model = settings.cliModel.trim()
  const resolved = await resolveFn(agent)
  const env = buildAugmentedCliEnv()

  if (agent === 'claude') {
    const args = [
      ...resolved.prefixArgs,
      '-p',
      '--output-format',
      'text',
      '--no-session-persistence',
      '--tools',
      '',
      '--disable-slash-commands',
      '--system-prompt',
      systemPrompt
    ]
    if (model) {
      args.push('--model', model)
    }

    const res = await execFn(resolved.command, args, {
      stdinText: userPrompt,
      timeoutMs,
      cwd: tmpdir(),
      env
    })
    if (res.exitCode !== 0 && !res.stdout.trim()) {
      throw new Error(res.stderr.trim() || m.errCliFailed('claude', res.exitCode))
    }
    return res.stdout
  }

  if (agent === 'codex') {
    const outFile = join(tmpdir(), `orca-smart-namer-${randomUUID()}.txt`)
    const combinedPrompt = `${systemPrompt}\n\n${userPrompt}`
    const args = [
      ...resolved.prefixArgs,
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--color',
      'never',
      '-c',
      'model_reasoning_effort="low"',
      '-o',
      outFile
    ]
    if (model) {
      args.push('-m', model)
    }
    args.push('-')

    try {
      const res = await execFn(resolved.command, args, {
        stdinText: combinedPrompt,
        timeoutMs,
        cwd: tmpdir(),
        env
      })
      let fileOutput = ''
      try {
        fileOutput = await readFile(outFile, 'utf8')
      } catch {
        fileOutput = ''
      }

      if (fileOutput.trim()) {
        return fileOutput
      }
      if (res.exitCode !== 0) {
        throw new Error(res.stderr.trim() || m.errCliFailed('codex', res.exitCode))
      }
      if (res.stdout.trim()) {
        return res.stdout
      }
      throw new Error(m.errCodexNoOutput)
    } finally {
      await unlink(outFile).catch(() => {})
    }
  }

  // Pi CLI
  const args = [
    ...resolved.prefixArgs,
    '-p',
    '--no-session',
    '--no-tools',
    '--system-prompt',
    systemPrompt
  ]
  if (model) {
    args.push('--model', model)
  }
  args.push(userPrompt)

  const res = await execFn(resolved.command, args, {
    timeoutMs,
    cwd: tmpdir(),
    env
  })
  if (res.exitCode !== 0 && !res.stdout.trim()) {
    throw new Error(res.stderr.trim() || m.errCliFailed('pi', res.exitCode))
  }
  return res.stdout
}

export async function generateTitle(
  input: GenerateTitleInput,
  deps: ProviderDeps = {}
): Promise<GenerateTitleOutput> {
  const locale = input.locale ?? 'en'
  const m = getMessages(locale)
  const startedAt = Date.now()
  const systemPrompt = buildSystemPrompt(input.settings)
  const userPrompt = buildUserPrompt(input.excerpt)
  const engine = engineSummary(input.settings, locale)

  let raw: string
  if (input.settings.backend === 'cli') {
    raw = await callLocalCli(systemPrompt, userPrompt, input.settings, deps, locale)
  } else {
    switch (input.settings.apiProvider) {
      case 'anthropic':
        raw = await callAnthropic(systemPrompt, userPrompt, input.settings, input.apiKey, deps, locale)
        break
      case 'gemini':
        raw = await callGemini(systemPrompt, userPrompt, input.settings, input.apiKey, deps, locale)
        break
      case 'openai-compatible':
      default:
        raw = await callOpenAiCompatible(
          systemPrompt,
          userPrompt,
          input.settings,
          input.apiKey,
          deps,
          locale
        )
        break
    }
  }

  const title = sanitizeGeneratedTitle(raw, input.settings.maxTitleLength)
  if (!title) {
    throw new Error(m.errSanitizedEmpty)
  }

  return {
    title,
    raw,
    engine,
    durationMs: Math.max(1, Date.now() - startedAt)
  }
}
