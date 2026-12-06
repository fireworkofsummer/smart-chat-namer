// Orca trusted-worker entry point for Smart Chat Namer (ZH/EN i18n).
import type { OrcaWorkerApi } from 'orca/worker'
import { NamerService, type NamerServiceOptions } from './namer-service'
import { CliOrcaBridge } from './orca-cli'
import './protocol'

let activeService: NamerService | null = null

export function createActivation(
  overrides?: Partial<
    Pick<
      NamerServiceOptions,
      'bridge' | 'generateTitleFn' | 'debounceMs' | 'sweepIntervalMs' | 'nowFn' | 'initialLocale'
    >
  >
) {
  return async function activateWithDeps(orca: OrcaWorkerApi): Promise<void> {
    let serviceRef: NamerService | null = null
    const bridge =
      overrides?.bridge ??
      new CliOrcaBridge(() => serviceRef?.getSettings().orcaCliPath ?? '')

    const service = new NamerService({
      orca,
      bridge,
      generateTitleFn: overrides?.generateTitleFn,
      debounceMs: overrides?.debounceMs,
      sweepIntervalMs: overrides?.sweepIntervalMs,
      nowFn: overrides?.nowFn,
      initialLocale: overrides?.initialLocale
    })
    serviceRef = service
    activeService = service

    orca.panels.handle('namer.getState', async (input) =>
      service.getSnapshot(input?.refresh ?? false, input?.locale)
    )
    orca.panels.handle('namer.renameSession', async (input) =>
      service.renameSessionById(input.sessionId, input.trigger ?? 'manual')
    )
    orca.panels.handle('namer.setCustomTitle', async (input) =>
      service.setCustomTitle(input.sessionId, input.title, input.lock ?? true)
    )
    orca.panels.handle('namer.undoRename', async (input) =>
      service.undoRename(input.sessionId)
    )
    orca.panels.handle('namer.setLocked', async (input) =>
      service.setLocked(input.sessionId, input.locked)
    )
    orca.panels.handle('namer.renameAllUnnamed', async (input) =>
      service.renameAllUnnamed(input?.force ?? false)
    )
    orca.panels.handle('namer.updateSettings', async (input) =>
      service.updateSettings(input)
    )
    orca.panels.handle('namer.saveApiKey', async (input) =>
      service.saveApiKey(input.apiKey)
    )
    orca.panels.handle('namer.testConnection', async () => service.testConnection())
    orca.panels.handle('namer.clearHistory', async () => service.clearHistory())

    orca.commands.register('smartChatNamer.renameCurrent', async () => {
      const res = await service.renameCurrentConversation()
      const m = service.getMessages()
      if (!res.ok) {
        return m.cmdRenameFailed(res.error ?? m.unknownError)
      }
      return m.cmdRenameOk(res.newTitle ?? '')
    })

    orca.commands.register('smartChatNamer.renameAll', async () => {
      const res = await service.renameAllUnnamed(false)
      const m = service.getMessages()
      if (res.renamed === 0 && res.failed === 0) {
        return m.cmdRenameAllNone
      }
      return m.cmdRenameAllSummary(res.renamed, res.skipped, res.failed)
    })

    orca.commands.register('smartChatNamer.toggleAuto', async () => {
      const enabled = await service.toggleAutoRename()
      const m = service.getMessages()
      return enabled ? m.cmdAutoEnabled : m.cmdAutoPaused
    })

    orca.events.on('agent.status.changed', (payload) => service.handleAgentStatusChanged(payload))
    orca.events.on('workspace.changed', (payload) => service.handleWorkspaceChanged(payload))
    orca.settings.onDidChange(() => {
      void service.handleSettingsChanged()
    })

    await service.init()
    orca.log('[smart-chat-namer] Worker activated')
  }
}

const defaultActivate = createActivation()

export default function activate(orca: OrcaWorkerApi): Promise<void> {
  return defaultActivate(orca)
}

export function deactivate(): void {
  activeService?.dispose()
  activeService = null
}
