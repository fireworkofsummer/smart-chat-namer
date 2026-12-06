// Smart Chat Namer — Native Orca TSX components sidebar panel (auto ZH/EN i18n via env.locale).
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  EmptyState,
  env,
  Heading,
  IconButton,
  Input,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
  Textarea,
  type PanelContext
} from 'orca'
import {
  getMessages,
  resolveLocale,
  type Locale,
  type Messages,
  type UiLanguageSetting
} from './i18n'
import type {
  ConnectionTestResult,
  HistoryEntry,
  PluginSnapshot,
  SessionView
} from './protocol'
import {
  DEFAULT_SETTINGS,
  engineSummary,
  getProviderPresets,
  isLocalEndpoint,
  type ApiProvider,
  type BackendMode,
  type CliAgent,
  type NamerSettings,
  type TitleStyle
} from './settings'

type ActiveTab = 'sessions' | 'engine' | 'history'

type BannerState = {
  tone: 'success' | 'danger' | 'warning' | 'accent' | 'neutral'
  title: string
  message: string
} | null

type FormDraft = {
  uiLanguage: UiLanguageSetting
  backend: BackendMode
  apiProvider: ApiProvider
  apiBaseUrl: string
  apiModel: string
  proxyUrl: string
  cliAgent: CliAgent
  cliModel: string
  titleStyle: TitleStyle
  maxTitleLength: string
  customSystemPrompt: string
  timeoutSeconds: string
  notifyOnError: boolean
  orcaCliPath: string
}

function settingsToDraft(s: NamerSettings): FormDraft {
  return {
    uiLanguage: s.uiLanguage,
    backend: s.backend,
    apiProvider: s.apiProvider,
    apiBaseUrl: s.apiBaseUrl,
    apiModel: s.apiModel,
    proxyUrl: s.proxyUrl,
    cliAgent: s.cliAgent,
    cliModel: s.cliModel,
    titleStyle: s.titleStyle,
    maxTitleLength: String(s.maxTitleLength),
    customSystemPrompt: s.customSystemPrompt,
    timeoutSeconds: String(s.timeoutSeconds),
    notifyOnError: s.notifyOnError,
    orcaCliPath: s.orcaCliPath
  }
}

const snapshotAtom = atom<PluginSnapshot | null>(null)
const activeTabAtom = atom<ActiveTab>('activeTab', 'sessions', { persist: 'plugin' })
const filterTextAtom = atom<string>('')
const busyRefreshAtom = atom<boolean>(false)
const busyBatchAtom = atom<boolean>(false)
const busyTestAtom = atom<boolean>(false)
const busySaveAtom = atom<boolean>(false)
const bannerAtom = atom<BannerState>(null)
const testResultAtom = atom<ConnectionTestResult | null>(null)

const editingSessionIdAtom = atom<string | null>(null)
const editingTitleAtom = atom<string>('')

const formDraftAtom = atom<FormDraft>(settingsToDraft(DEFAULT_SETTINGS))
const formDirtyAtom = atom<boolean>(false)
const apiKeyInputAtom = atom<string>('')
const selectedPresetAtom = atom<string>('')

function currentLocale(snap?: PluginSnapshot | null): Locale {
  const s = snap ?? read(snapshotAtom)
  const setting = s?.settings.uiLanguage ?? read(formDraftAtom).uiLanguage
  return resolveLocale(setting, env.locale)
}

function currentMessages(snap?: PluginSnapshot | null): Messages {
  return getMessages(currentLocale(snap))
}

function applySnapshot(next: PluginSnapshot): void {
  set(snapshotAtom, next)
  if (!read(formDirtyAtom)) {
    set(formDraftAtom, settingsToDraft(next.settings))
  }
}

async function refreshState(showSpinner = true): Promise<void> {
  if (showSpinner) set(busyRefreshAtom, true)
  try {
    const data = await plugin.request('namer.getState', {
      refresh: true,
      locale: env.locale
    })
    applySnapshot(data)
  } catch (err) {
    const m = currentMessages()
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerRefreshFailed,
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    if (showSpinner) set(busyRefreshAtom, false)
  }
}

async function toggleSettingFlag(
  key: 'autoRename' | 'renameChats' | 'renameTerminals' | 'notifyOnError',
  value: boolean
): Promise<void> {
  try {
    const res = await plugin.request('namer.updateSettings', { [key]: value })
    const cur = read(snapshotAtom)
    if (cur) {
      set(snapshotAtom, { ...cur, settings: res.settings })
    }
    if (key === 'notifyOnError') {
      set(formDraftAtom, { ...read(formDraftAtom), notifyOnError: value })
    }
  } catch (err) {
    const m = currentMessages()
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerSettingFailed,
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

async function renameOne(sessionId: string): Promise<void> {
  set(bannerAtom, null)
  const m = currentMessages()
  try {
    const res = await plugin.request('namer.renameSession', { sessionId, trigger: 'manual' })
    if (res.ok) {
      set(bannerAtom, {
        tone: 'success',
        title: m.bannerRenameOk,
        message: m.bannerRenameOkMsg(res.newTitle ?? '', res.durationMs ?? 0)
      })
    } else {
      set(bannerAtom, {
        tone: 'danger',
        title: m.bannerRenameFailed,
        message: res.error ?? m.unknownError
      })
    }
  } catch (err) {
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerRenameFailed,
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

async function renameAllUnnamed(): Promise<void> {
  set(busyBatchAtom, true)
  set(bannerAtom, null)
  const m = currentMessages()
  try {
    const res = await plugin.request('namer.renameAllUnnamed', { force: false })
    if (res.failed > 0) {
      set(bannerAtom, {
        tone: 'warning',
        title: m.bannerBatchWarnTitle,
        message: m.bannerBatchWarnMsg(res.renamed, res.skipped, res.failed)
      })
    } else if (res.renamed === 0) {
      set(bannerAtom, {
        tone: 'neutral',
        title: m.bannerBatchNoneTitle,
        message: m.bannerBatchNoneMsg
      })
    } else {
      set(bannerAtom, {
        tone: 'success',
        title: m.bannerBatchOkTitle,
        message: m.bannerBatchOkMsg(res.renamed, res.skipped)
      })
    }
  } catch (err) {
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerBatchFailTitle,
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    set(busyBatchAtom, false)
  }
}

async function saveCustomTitle(sessionId: string): Promise<void> {
  const title = read(editingTitleAtom).trim()
  if (!title) return
  const m = currentMessages()
  try {
    const res = await plugin.request('namer.setCustomTitle', { sessionId, title, lock: true })
    if (res.ok) {
      set(editingSessionIdAtom, null)
      set(editingTitleAtom, '')
      set(bannerAtom, {
        tone: 'success',
        title: m.bannerCustomOkTitle,
        message: m.bannerCustomOkMsg(res.newTitle ?? title)
      })
    } else {
      set(bannerAtom, {
        tone: 'danger',
        title: m.bannerCustomFailTitle,
        message: res.error ?? m.unknownError
      })
    }
  } catch (err) {
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerCustomFailTitle,
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

async function toggleLock(session: SessionView): Promise<void> {
  try {
    await plugin.request('namer.setLocked', {
      sessionId: session.sessionId,
      locked: !session.locked
    })
  } catch (err) {
    const m = currentMessages()
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerLockFailTitle,
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

async function undoSession(sessionId: string): Promise<void> {
  const m = currentMessages()
  try {
    const res = await plugin.request('namer.undoRename', { sessionId })
    if (res.ok) {
      set(bannerAtom, {
        tone: 'neutral',
        title: m.bannerUndoOkTitle,
        message: m.bannerUndoOkMsg(res.newTitle ?? '')
      })
    } else {
      set(bannerAtom, {
        tone: 'danger',
        title: m.bannerUndoFailTitle,
        message: res.error ?? m.unknownError
      })
    }
  } catch (err) {
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerUndoFailTitle,
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

function updateDraft(patch: Partial<FormDraft>): void {
  set(formDraftAtom, { ...read(formDraftAtom), ...patch })
  set(formDirtyAtom, true)
}

function applyPreset(presetId: string): void {
  set(selectedPresetAtom, presetId)
  const preset = getProviderPresets(currentLocale()).find((p) => p.id === presetId)
  if (!preset) return
  updateDraft({
    backend: 'api',
    apiProvider: preset.apiProvider,
    apiBaseUrl: preset.apiBaseUrl,
    apiModel: preset.apiModel
  })
}

async function saveAllConfig(): Promise<void> {
  const draft = read(formDraftAtom)
  const maxLen = Math.max(8, Math.min(80, Number.parseInt(draft.maxTitleLength, 10) || 36))
  const timeoutSec = Math.max(5, Math.min(120, Number.parseInt(draft.timeoutSeconds, 10) || 25))
  set(busySaveAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('namer.updateSettings', {
      uiLanguage: draft.uiLanguage,
      backend: draft.backend,
      apiProvider: draft.apiProvider,
      apiBaseUrl: draft.apiBaseUrl.trim(),
      apiModel: draft.apiModel.trim(),
      proxyUrl: draft.proxyUrl.trim(),
      cliAgent: draft.cliAgent,
      cliModel: draft.cliModel.trim(),
      titleStyle: draft.titleStyle,
      maxTitleLength: maxLen,
      customSystemPrompt: draft.customSystemPrompt,
      timeoutSeconds: timeoutSec,
      notifyOnError: draft.notifyOnError,
      orcaCliPath: draft.orcaCliPath.trim()
    })
    set(formDirtyAtom, false)
    set(formDraftAtom, settingsToDraft(res.settings))
    const cur = read(snapshotAtom)
    if (cur) set(snapshotAtom, { ...cur, settings: res.settings })
    const locale = resolveLocale(res.settings.uiLanguage, env.locale)
    const m = getMessages(locale)
    set(bannerAtom, {
      tone: 'success',
      title: m.bannerSaveOkTitle,
      message: m.bannerSaveOkMsg(engineSummary(res.settings, locale))
    })
  } catch (err) {
    const m = currentMessages()
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerSaveFailTitle,
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    set(busySaveAtom, false)
  }
}

async function saveApiKey(clear = false): Promise<void> {
  const m = currentMessages()
  const key = clear ? '' : read(apiKeyInputAtom).trim()
  if (!clear && !key) {
    set(bannerAtom, {
      tone: 'warning',
      title: m.bannerEmptyKeyTitle,
      message: m.bannerEmptyKeyMsg
    })
    return
  }
  set(busySaveAtom, true)
  set(bannerAtom, null)
  try {
    const res = await plugin.request('namer.saveApiKey', { apiKey: key })
    if (res.ok) {
      set(apiKeyInputAtom, '')
      const cur = read(snapshotAtom)
      if (cur) set(snapshotAtom, { ...cur, hasApiKey: res.hasApiKey })
      set(bannerAtom, {
        tone: 'success',
        title: clear ? m.bannerKeyClearedTitle : m.bannerKeySavedTitle,
        message: clear ? m.bannerKeyClearedMsg : m.bannerKeySavedMsg
      })
    } else {
      set(bannerAtom, {
        tone: 'danger',
        title: m.bannerKeyFailTitle,
        message: res.error ?? m.unknownError
      })
    }
  } catch (err) {
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerKeyFailTitle,
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    set(busySaveAtom, false)
  }
}

async function testConnection(): Promise<void> {
  if (read(formDirtyAtom)) {
    await saveAllConfig()
  }
  set(busyTestAtom, true)
  set(testResultAtom, null)
  try {
    const res = await plugin.request('namer.testConnection', undefined, { timeoutMs: 60000 })
    set(testResultAtom, res)
  } catch (err) {
    const locale = currentLocale()
    set(testResultAtom, {
      ok: false,
      durationMs: 0,
      engine: engineSummary(read(snapshotAtom)?.settings ?? DEFAULT_SETTINGS, locale),
      error: err instanceof Error ? err.message : String(err)
    })
  } finally {
    set(busyTestAtom, false)
  }
}

async function clearHistory(): Promise<void> {
  try {
    await plugin.request('namer.clearHistory')
  } catch (err) {
    const m = currentMessages()
    set(bannerAtom, {
      tone: 'danger',
      title: m.bannerClearHistoryFail,
      message: err instanceof Error ? err.message : String(err)
    })
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('namer.stateChanged', (next) => {
      if (!ctx.signal.aborted) applySnapshot(next)
    })
  )

  void plugin
    .request('namer.getState', { refresh: false, locale: env.locale }, { signal: ctx.signal })
    .then((data) => {
      if (!ctx.signal.aborted) {
        set(bannerAtom, null)
        applySnapshot(data)
      }
    })
    .catch((err) => {
      if (!ctx.signal.aborted) {
        const m = getMessages(resolveLocale('auto', env.locale))
        set(bannerAtom, {
          tone: 'danger',
          title: m.bannerLoadWorkerFail,
          message: err instanceof Error ? err.message : String(err)
        })
      }
    })
}

function stateBadge(
  session: SessionView,
  m: Messages
): { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' } {
  if (session.isRenaming) return { label: m.stateNaming, tone: 'accent' }
  switch (session.state) {
    case 'working':
      return { label: m.stateWorking, tone: 'accent' }
    case 'waiting':
    case 'blocked':
      return { label: m.stateWaiting, tone: 'warning' }
    case 'done':
      return { label: m.stateDone, tone: 'success' }
    default:
      return { label: m.stateIdle, tone: 'neutral' }
  }
}

function triggerLabel(trigger: HistoryEntry['trigger'], m: Messages): string {
  switch (trigger) {
    case 'auto':
      return m.triggerAuto
    case 'manual':
      return m.triggerManual
    case 'command':
      return m.triggerCommand
    case 'batch':
      return m.triggerBatch
    case 'undo':
      return m.triggerUndo
  }
}

function SessionCard(props: { session: SessionView; m: Messages }) {
  const { session, m } = props
  const editing = read(editingSessionIdAtom) === session.sessionId
  const editValue = read(editingTitleAtom)
  const badge = stateBadge(session, m)
  const kindLabel = session.kind === 'chat' ? m.kindChat : m.kindTerminal

  return (
    <Box border radius="md" padding="sm" background="card" direction="column" gap="xs">
      <Row justify="between" align="center" gap="xs">
        <Text weight="semibold" truncate>
          {session.title}
        </Text>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </Row>

      <Row gap="xs" align="center" wrap>
        <Text size="xs" muted>
          {kindLabel} · {session.agent} · {session.workspace}
        </Text>
        {session.isFocusedWorkspace ? <Badge tone="accent">{m.badgeFocused}</Badge> : null}
        {session.locked ? (
          <Badge tone="warning">
            {session.lockReason === 'user-edited' ? m.badgeUserEdited : m.badgeLocked}
          </Badge>
        ) : session.autoNamed ? (
          <Badge tone="success">{m.badgeAiNamed}</Badge>
        ) : null}
      </Row>

      {editing ? (
        <Stack gap="xs">
          <Input
            label={m.customTitleInputLabel}
            labelHidden
            value={editValue}
            placeholder={m.customTitlePlaceholder}
            onChange={(val) => set(editingTitleAtom, val)}
            onSubmit={() => void saveCustomTitle(session.sessionId)}
          />
          <Row gap="xs">
            <Button
              size="xs"
              variant="solid"
              onPress={() => void saveCustomTitle(session.sessionId)}
            >
              {m.save}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onPress={() => {
                set(editingSessionIdAtom, null)
                set(editingTitleAtom, '')
              }}
            >
              {m.cancel}
            </Button>
          </Row>
        </Stack>
      ) : (
        <Row justify="between" align="center" gap="xs">
          <Row gap="xs" align="center">
            <Button
              size="xs"
              variant="outline"
              icon="lightbulb"
              disabled={session.isRenaming}
              onPress={() => void renameOne(session.sessionId)}
            >
              {session.isRenaming ? m.aiNamingBtn : m.aiNameBtn}
            </Button>
            <IconButton
              size="xs"
              variant="ghost"
              icon="edit"
              label={m.editTitleLabel(session.title)}
              tooltip={m.editTitleTooltip}
              onPress={() => {
                set(editingSessionIdAtom, session.sessionId)
                set(editingTitleAtom, session.title)
              }}
            />
            <IconButton
              size="xs"
              variant="ghost"
              icon={session.locked ? 'check' : 'flag'}
              label={session.locked ? m.unlockLabel : m.lockLabel}
              tooltip={session.locked ? m.unlockTooltip : m.lockTooltip}
              tone={session.locked ? 'warning' : 'neutral'}
              onPress={() => void toggleLock(session)}
            />
            {session.previousTitle ? (
              <IconButton
                size="xs"
                variant="ghost"
                icon="refresh"
                label={m.undoLabel}
                tooltip={m.undoTooltip(session.previousTitle)}
                onPress={() => void undoSession(session.sessionId)}
              />
            ) : null}
          </Row>
          <Text size="xs" muted>
            <RelativeTime at={session.updatedAt} />
          </Text>
        </Row>
      )}

      {session.lastError ? (
        <Text size="xs" tone="danger">
          {session.lastError}
        </Text>
      ) : null}
    </Box>
  )
}

function SessionsTab(props: { snap: PluginSnapshot; m: Messages }) {
  const { snap, m } = props
  const filter = read(filterTextAtom).trim().toLowerCase()
  const batching = read(busyBatchAtom)
  const filtered = filter
    ? snap.sessions.filter(
        (s) =>
          s.title.toLowerCase().includes(filter) ||
          s.workspace.toLowerCase().includes(filter) ||
          s.agent.toLowerCase().includes(filter)
      )
    : snap.sessions

  const unnamedCount = snap.sessions.filter((s) => s.needsNaming && !s.locked).length

  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Button
          size="sm"
          variant="solid"
          icon="zap"
          disabled={batching || snap.sessions.length === 0}
          onPress={() => void renameAllUnnamed()}
        >
          {batching
            ? m.batchNaming
            : unnamedCount > 0
              ? m.batchNameUnnamed(unnamedCount)
              : m.batchCheckAll}
        </Button>
        <Text size="xs" muted>
          {m.activeCount(snap.sessions.length)}
        </Text>
      </Row>

      {snap.sessions.length > 2 ? (
        <Input
          type="search"
          label={m.filterLabel}
          labelHidden
          value={read(filterTextAtom)}
          placeholder={m.filterPlaceholder}
          onChange={(val) => set(filterTextAtom, val)}
        />
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon="bot"
          title={snap.sessions.length === 0 ? m.emptyNoSessionsTitle : m.emptyNoMatchTitle}
          description={snap.sessions.length === 0 ? m.emptyNoSessionsDesc : m.emptyNoMatchDesc}
        />
      ) : (
        <Stack gap="xs">
          {filtered.map((session) => (
            <SessionCard key={session.sessionId} session={session} m={m} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function EngineTab(props: { snap: PluginSnapshot; locale: Locale; m: Messages }) {
  const { snap, locale, m } = props
  const draft = read(formDraftAtom)
  const dirty = read(formDirtyAtom)
  const saving = read(busySaveAtom)
  const testing = read(busyTestAtom)
  const testRes = read(testResultAtom)
  const apiKeyDraft = read(apiKeyInputAtom)
  const presets = getProviderPresets(locale)

  return (
    <Stack gap="md">
      <Card title={m.scopeCardTitle} description={m.scopeCardDesc}>
        <Stack gap="xs">
          <Switch
            label={m.scopeChatsLabel}
            checked={snap.settings.renameChats}
            onChange={(checked) => void toggleSettingFlag('renameChats', checked)}
          />
          <Switch
            label={m.scopeTerminalsLabel}
            checked={snap.settings.renameTerminals}
            onChange={(checked) => void toggleSettingFlag('renameTerminals', checked)}
          />
        </Stack>
      </Card>

      <Card title={m.engineCardTitle} description={m.engineCardDesc}>
        <Stack gap="sm">
          <Select
            label={m.engineModeLabel}
            value={draft.backend}
            options={[
              { value: 'api', label: m.engineModeApi },
              { value: 'cli', label: m.engineModeCli }
            ]}
            onChange={(val) => updateDraft({ backend: val as BackendMode })}
          />

          {draft.backend === 'api' ? (
            <Stack gap="sm">
              <Select
                label={m.presetLabel}
                value={read(selectedPresetAtom)}
                placeholder={m.presetPlaceholder}
                options={presets.map((p) => ({ value: p.id, label: p.label }))}
                onChange={(val) => applyPreset(val)}
              />
              <Select
                label={m.protocolLabel}
                value={draft.apiProvider}
                options={[
                  { value: 'openai-compatible', label: m.protocolOpenAi },
                  { value: 'anthropic', label: m.protocolAnthropic },
                  { value: 'gemini', label: m.protocolGemini }
                ]}
                onChange={(val) => updateDraft({ apiProvider: val as ApiProvider })}
              />
              <Input
                label={m.baseUrlLabel}
                value={draft.apiBaseUrl}
                placeholder="https://api.openai.com/v1"
                onChange={(val) => updateDraft({ apiBaseUrl: val })}
              />
              <Input
                label={m.modelLabel}
                value={draft.apiModel}
                placeholder="gpt-6-luna / deepseek-chat / deepseek/deepseek-v4.1-flash"
                onChange={(val) => updateDraft({ apiModel: val })}
              />
              <Input
                label={m.proxyLabel}
                value={draft.proxyUrl}
                placeholder={m.proxyPlaceholder}
                onChange={(val) => updateDraft({ proxyUrl: val })}
              />

              <Separator />

              <Stack gap="xs">
                <Row justify="between" align="center">
                  <Text size="xs" weight="medium">
                    {m.apiKeyHeader}
                  </Text>
                  <Badge tone={snap.hasApiKey ? 'success' : 'warning'}>
                    {snap.hasApiKey ? m.apiKeySaved : m.apiKeyNotSet}
                  </Badge>
                </Row>
                <Input
                  type="password"
                  label="API Key"
                  labelHidden
                  value={apiKeyDraft}
                  placeholder={
                    snap.hasApiKey ? m.apiKeyPlaceholderSaved : m.apiKeyPlaceholderEmpty
                  }
                  onChange={(val) => set(apiKeyInputAtom, val)}
                  onSubmit={() => void saveApiKey(false)}
                />
                <Row gap="xs">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={saving || !apiKeyDraft.trim()}
                    onPress={() => void saveApiKey(false)}
                  >
                    {m.saveKeyBtn}
                  </Button>
                  {snap.hasApiKey ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      tone="danger"
                      disabled={saving}
                      onPress={() => void saveApiKey(true)}
                    >
                      {m.clearKeyBtn}
                    </Button>
                  ) : null}
                </Row>
                {snap.secretsProtection === 'unavailable' ? (
                  <Text size="xs" tone="warning">
                    {m.keyringUnavailableWarn}
                  </Text>
                ) : null}
              </Stack>
            </Stack>
          ) : (
            <Stack gap="sm">
              <Select
                label={m.cliAgentLabel}
                value={draft.cliAgent}
                options={[
                  { value: 'codex', label: m.cliCodexOption },
                  { value: 'claude', label: m.cliClaudeOption },
                  { value: 'pi', label: m.cliPiOption }
                ]}
                onChange={(val) => updateDraft({ cliAgent: val as CliAgent })}
              />
              <Input
                label={m.cliModelLabel}
                value={draft.cliModel}
                placeholder={m.cliModelPlaceholder}
                onChange={(val) => updateDraft({ cliModel: val })}
              />
            </Stack>
          )}

          <Row gap="xs">
            <Button
              size="sm"
              variant="solid"
              disabled={saving || !dirty}
              onPress={() => void saveAllConfig()}
            >
              {saving ? m.savingBtn : dirty ? m.saveChangesBtn : m.savedBtn}
            </Button>
            <Button
              size="sm"
              variant="outline"
              icon="play"
              disabled={testing}
              onPress={() => void testConnection()}
            >
              {testing ? m.testingBtn : m.testEngineBtn}
            </Button>
          </Row>

          {testRes ? (
            <Callout
              tone={testRes.ok ? 'success' : 'danger'}
              title={testRes.ok ? m.testSuccessTitle(testRes.durationMs) : m.testFailTitle}
            >
              <Text size="xs">
                {testRes.ok
                  ? m.testSuccessBody(testRes.sampleTitle ?? '')
                  : testRes.error ?? m.unknownError}
              </Text>
            </Callout>
          ) : null}
        </Stack>
      </Card>

      <Card title={m.styleCardTitle} description={m.styleCardDesc}>
        <Stack gap="sm">
          <Select
            label={m.uiLanguageLabel}
            value={draft.uiLanguage}
            options={[
              { value: 'auto', label: m.uiLanguageAuto },
              { value: 'zh', label: m.uiLanguageZh },
              { value: 'en', label: m.uiLanguageEn }
            ]}
            onChange={(val) => updateDraft({ uiLanguage: val as UiLanguageSetting })}
          />
          <Select
            label={m.titleStyleLabel}
            value={draft.titleStyle}
            options={[
              { value: 'concise', label: m.titleStyleConcise },
              { value: 'emoji', label: m.titleStyleEmoji },
              { value: 'zh', label: m.titleStyleZh },
              { value: 'en', label: m.titleStyleEn }
            ]}
            onChange={(val) => updateDraft({ titleStyle: val as TitleStyle })}
          />
          <Row gap="xs">
            <Input
              label={m.maxLenLabel}
              value={draft.maxTitleLength}
              placeholder="36"
              onChange={(val) => updateDraft({ maxTitleLength: val })}
            />
            <Input
              label={m.timeoutLabel}
              value={draft.timeoutSeconds}
              placeholder="25"
              onChange={(val) => updateDraft({ timeoutSeconds: val })}
            />
          </Row>
          <Textarea
            label={m.customPromptLabel}
            rows={3}
            value={draft.customSystemPrompt}
            placeholder={m.customPromptPlaceholder}
            onChange={(val) => updateDraft({ customSystemPrompt: val })}
          />
          <Switch
            label={m.notifyOnErrorLabel}
            checked={draft.notifyOnError}
            onChange={(checked) => updateDraft({ notifyOnError: checked })}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={saving || !dirty}
            onPress={() => void saveAllConfig()}
          >
            {saving ? m.savingBtn : m.saveStyleBtn}
          </Button>
        </Stack>
      </Card>
    </Stack>
  )
}

function HistoryRow(props: { entry: HistoryEntry; m: Messages }) {
  const { entry, m } = props
  return (
    <Box border radius="md" padding="xs" background="card" direction="column" gap="xs">
      <Row justify="between" align="center" gap="xs">
        <Badge tone={entry.ok ? 'success' : 'danger'}>
          {entry.ok ? triggerLabel(entry.trigger, m) : m.historyFailedBadge}
        </Badge>
        <Text size="xs" muted>
          {entry.durationMs}ms · <RelativeTime at={entry.timestamp} />
        </Text>
      </Row>
      {entry.ok ? (
        <Stack gap="none">
          <Text size="xs" weight="semibold" truncate>
            {entry.newTitle}
          </Text>
          <Text size="xs" muted truncate>
            {m.historyOldPrefix}
            {entry.oldTitle}
          </Text>
        </Stack>
      ) : (
        <Text size="xs" tone="danger">
          {entry.error ?? m.unknownError}
        </Text>
      )}
      <Text size="xs" muted truncate>
        {entry.agent} · {entry.workspace} · {entry.engine}
      </Text>
    </Box>
  )
}

function HistoryTab(props: { snap: PluginSnapshot; m: Messages }) {
  const { snap, m } = props
  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Text size="xs" muted>
          {m.historyCount(snap.history.length)}
        </Text>
        {snap.history.length > 0 ? (
          <Button size="xs" variant="ghost" onPress={() => void clearHistory()}>
            {m.clearHistoryBtn}
          </Button>
        ) : null}
      </Row>

      {snap.history.length === 0 ? (
        <EmptyState
          icon="file-text"
          title={m.historyEmptyTitle}
          description={m.historyEmptyDesc}
        />
      ) : (
        <Stack gap="xs">
          {snap.history.map((entry) => (
            <HistoryRow key={entry.id} entry={entry} m={m} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}

export default function Panel() {
  const snap = read(snapshotAtom)
  const banner = read(bannerAtom)
  const refreshing = read(busyRefreshAtom)
  const tab = read(activeTabAtom)
  const locale = currentLocale(snap)
  const m = getMessages(locale)

  if (!snap) {
    if (banner) {
      return (
        <Stack gap="sm">
          <Heading level={2}>{m.appTitle}</Heading>
          <Callout tone={banner.tone} title={banner.title}>
            <Stack gap="xs">
              <Text size="xs">{banner.message}</Text>
              <Button
                size="xs"
                variant="outline"
                icon="refresh"
                disabled={refreshing}
                onPress={() => void refreshState(true)}
              >
                {m.refreshLabel}
              </Button>
            </Stack>
          </Callout>
        </Stack>
      )
    }
    return (
      <Stack gap="md" align="center">
        <Spinner label={m.loadingSpinner} />
        <Text size="xs" muted>
          {m.connectingWorker}
        </Text>
      </Stack>
    )
  }

  const needsApiKey =
    snap.settings.backend === 'api' &&
    !snap.hasApiKey &&
    !(
      snap.settings.apiProvider === 'openai-compatible' &&
      isLocalEndpoint(snap.settings.apiBaseUrl)
    )

  const headerStatus =
    snap.activeRenames > 0
      ? { label: m.statusNaming(snap.activeRenames), tone: 'accent' as const }
      : !snap.settings.autoRename
        ? { label: m.statusPaused, tone: 'neutral' as const }
        : needsApiKey
          ? { label: m.statusSetupNeeded, tone: 'warning' as const }
          : { label: m.statusActive, tone: 'success' as const }

  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Heading level={2}>{m.appTitle}</Heading>
        <Row gap="xs" align="center">
          <Badge tone={headerStatus.tone}>{headerStatus.label}</Badge>
          <IconButton
            size="xs"
            variant="ghost"
            icon="refresh"
            label={m.refreshLabel}
            tooltip={m.refreshTooltip}
            disabled={refreshing}
            onPress={() => void refreshState(true)}
          />
        </Row>
      </Row>

      <Stack gap="xs">
        <Switch
          label={m.autoNameSwitch}
          checked={snap.settings.autoRename}
          onChange={(checked) => void toggleSettingFlag('autoRename', checked)}
        />
        <Text size="xs" muted truncate>
          {m.currentEnginePrefix}
          {engineSummary(snap.settings, locale)}
        </Text>
      </Stack>

      {!snap.cliAvailable && snap.cliError ? (
        <Callout tone="danger" title={m.cliUnavailableTitle}>
          <Text size="xs">{snap.cliError}</Text>
        </Callout>
      ) : null}

      {needsApiKey ? (
        <Callout tone="warning" title={m.setupCalloutTitle}>
          <Stack gap="xs">
            <Text size="xs">{m.setupCalloutBody}</Text>
            <Button
              size="xs"
              variant="outline"
              onPress={() => set(activeTabAtom, 'engine')}
            >
              {m.setupCalloutAction}
            </Button>
          </Stack>
        </Callout>
      ) : null}

      {banner ? (
        <Callout tone={banner.tone} title={banner.title}>
          <Row justify="between" align="center" gap="xs">
            <Text size="xs">{banner.message}</Text>
            <IconButton
              size="xs"
              variant="ghost"
              icon="close"
              label={m.dismissNotice}
              onPress={() => set(bannerAtom, null)}
            />
          </Row>
        </Callout>
      ) : null}

      <Tabs
        label={m.tabsLabel}
        value={tab}
        onChange={(next) => set(activeTabAtom, next as ActiveTab)}
      >
        <Tab value="sessions" label={m.tabSessions} icon="bot">
          <SessionsTab snap={snap} m={m} />
        </Tab>
        <Tab value="engine" label={m.tabEngine} icon="settings">
          <EngineTab snap={snap} locale={locale} m={m} />
        </Tab>
        <Tab value="history" label={m.tabHistory} icon="file-text">
          <HistoryTab snap={snap} m={m} />
        </Tab>
      </Tabs>
    </Stack>
  )
}
