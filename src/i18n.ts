// Full bilingual (Simplified Chinese + English) i18n module for both panel and worker.
// Browser/panel safe: imports no Node.js built-ins.

export type UiLanguageSetting = 'auto' | 'zh' | 'en'
export type Locale = 'zh' | 'en'

/** Resolves the effective UI locale (`zh` or `en`) from user setting + Orca/system BCP-47 locale. */
export function resolveLocale(
  setting: UiLanguageSetting | string | undefined,
  runtimeLocale?: string | null
): Locale {
  if (setting === 'zh') return 'zh'
  if (setting === 'en') return 'en'
  const raw = (runtimeLocale ?? '').trim().toLowerCase()
  if (raw.startsWith('zh')) return 'zh'
  if (raw.length > 0) return 'en'
  try {
    const sys = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
    return sys.startsWith('zh') ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}

export type Messages = {
  // Header & status
  appTitle: string
  statusNaming: (count: number) => string
  statusPaused: string
  statusSetupNeeded: string
  statusActive: string
  refreshLabel: string
  refreshTooltip: string
  autoNameSwitch: string
  currentEnginePrefix: string
  cliUnavailableTitle: string
  setupCalloutTitle: string
  setupCalloutBody: string
  setupCalloutAction: string
  dismissNotice: string
  loadingSpinner: string
  connectingWorker: string
  tabsLabel: string
  tabSessions: string
  tabEngine: string
  tabHistory: string

  // Sessions tab
  batchNaming: string
  batchNameUnnamed: (count: number) => string
  batchCheckAll: string
  activeCount: (count: number) => string
  filterLabel: string
  filterPlaceholder: string
  emptyNoSessionsTitle: string
  emptyNoSessionsDesc: string
  emptyNoMatchTitle: string
  emptyNoMatchDesc: string
  kindChat: string
  kindTerminal: string
  stateNaming: string
  stateWorking: string
  stateWaiting: string
  stateDone: string
  stateIdle: string
  badgeFocused: string
  badgeUserEdited: string
  badgeLocked: string
  badgeAiNamed: string
  customTitleInputLabel: string
  customTitlePlaceholder: string
  save: string
  cancel: string
  aiNameBtn: string
  aiNamingBtn: string
  editTitleLabel: (title: string) => string
  editTitleTooltip: string
  unlockLabel: string
  lockLabel: string
  unlockTooltip: string
  lockTooltip: string
  undoLabel: string
  undoTooltip: (prev: string) => string

  // Engine tab
  scopeCardTitle: string
  scopeCardDesc: string
  scopeChatsLabel: string
  scopeTerminalsLabel: string
  engineCardTitle: string
  engineCardDesc: string
  engineModeLabel: string
  engineModeApi: string
  engineModeCli: string
  presetLabel: string
  presetPlaceholder: string
  protocolLabel: string
  protocolOpenAi: string
  protocolAnthropic: string
  protocolGemini: string
  baseUrlLabel: string
  modelLabel: string
  proxyLabel: string
  proxyPlaceholder: string
  apiKeyHeader: string
  apiKeySaved: string
  apiKeyNotSet: string
  apiKeyPlaceholderSaved: string
  apiKeyPlaceholderEmpty: string
  saveKeyBtn: string
  clearKeyBtn: string
  keyringUnavailableWarn: string
  cliAgentLabel: string
  cliCodexOption: string
  cliClaudeOption: string
  cliPiOption: string
  cliModelLabel: string
  cliModelPlaceholder: string
  savingBtn: string
  saveChangesBtn: string
  savedBtn: string
  testingBtn: string
  testEngineBtn: string
  testSuccessTitle: (ms: number) => string
  testSuccessBody: (title: string) => string
  testFailTitle: string
  styleCardTitle: string
  styleCardDesc: string
  uiLanguageLabel: string
  uiLanguageAuto: string
  uiLanguageZh: string
  uiLanguageEn: string
  titleStyleLabel: string
  titleStyleConcise: string
  titleStyleEmoji: string
  titleStyleZh: string
  titleStyleEn: string
  maxLenLabel: string
  timeoutLabel: string
  customPromptLabel: string
  customPromptPlaceholder: string
  notifyOnErrorLabel: string
  saveStyleBtn: string

  // History tab
  historyCount: (count: number) => string
  clearHistoryBtn: string
  historyEmptyTitle: string
  historyEmptyDesc: string
  historyFailedBadge: string
  historyOldPrefix: string
  triggerAuto: string
  triggerManual: string
  triggerCommand: string
  triggerBatch: string
  triggerUndo: string

  // Banners
  bannerRefreshFailed: string
  bannerSettingFailed: string
  bannerRenameOk: string
  bannerRenameOkMsg: (title: string, ms: number) => string
  bannerRenameFailed: string
  bannerBatchWarnTitle: string
  bannerBatchWarnMsg: (renamed: number, skipped: number, failed: number) => string
  bannerBatchNoneTitle: string
  bannerBatchNoneMsg: string
  bannerBatchOkTitle: string
  bannerBatchOkMsg: (renamed: number, skipped: number) => string
  bannerBatchFailTitle: string
  bannerCustomOkTitle: string
  bannerCustomOkMsg: (title: string) => string
  bannerCustomFailTitle: string
  bannerLockFailTitle: string
  bannerUndoOkTitle: string
  bannerUndoOkMsg: (title: string) => string
  bannerUndoFailTitle: string
  bannerSaveOkTitle: string
  bannerSaveOkMsg: (engine: string) => string
  bannerSaveFailTitle: string
  bannerEmptyKeyTitle: string
  bannerEmptyKeyMsg: string
  bannerKeyClearedTitle: string
  bannerKeyClearedMsg: string
  bannerKeySavedTitle: string
  bannerKeySavedMsg: string
  bannerKeyFailTitle: string
  bannerClearHistoryFail: string
  bannerLoadWorkerFail: string
  unknownError: string

  // Worker & status bar & commands
  statusBarIdle: string
  statusBarNamingOne: string
  statusBarNamingMany: (count: number) => string
  statusBarPaused: string
  statusBarSetup: string
  statusBarError: string
  statusBarTooltipIdle: (engine: string) => string
  statusBarTooltipNaming: string
  statusBarTooltipPaused: string
  statusBarTooltipSetup: string
  statusBarTooltipError: (err: string) => string
  cmdRenameFailed: (err: string) => string
  cmdRenameOk: (title: string) => string
  cmdRenameAllNone: string
  cmdRenameAllSummary: (renamed: number, skipped: number, failed: number) => string
  cmdAutoEnabled: string
  cmdAutoPaused: string
  notifyAutoFailBody: (err: string) => string

  // Worker / provider errors
  errAlreadyNaming: string
  errNoMessages: string
  errEmptyConversation: string
  errSessionInactive: string
  errNoActiveSessions: string
  errNoMatchingSession: string
  errEmptyTitle: string
  errNoPreviousTitle: string
  errNoTerminalHandle: (label: string) => string
  untitledLabel: string
  workspaceFallback: string
  errApiTimeout: (sec: number) => string
  errUnsupportedProxyProtocol: (proto: string) => string
  errProxyConnectFailed: (proxy: string, msg: string) => string
  errProxyRejected: (status: number, msg: string) => string
  errSecurityPolicyHint: string
  errEmptyModel: string
  errMissingApiKey: string
  errEmptyApiResponse: string
  errEmptyModelAnthropic: string
  errMissingAnthropicKey: string
  errEmptyAnthropicResponse: string
  errEmptyModelGemini: string
  errMissingGeminiKey: string
  errEmptyGeminiResponse: string
  errCliFailed: (cli: string, code: number | null) => string
  errCodexNoOutput: string
  errSanitizedEmpty: string

  // Engine summary labels
  engineCliPrefix: string
  engineNoModel: string
  engineOpenAiLabel: string
  presetOpenAi: string
  presetDeepSeek: string
  presetOpenRouter: string
  presetGemini: string
  presetAnthropic: string
  presetOllama: string
}

const ZH: Messages = {
  appTitle: '智能对话命名',
  statusNaming: (n) => `命名中 (${n})`,
  statusPaused: '已暂停',
  statusSetupNeeded: '待配置',
  statusActive: '已开启',
  refreshLabel: '刷新会话列表',
  refreshTooltip: '刷新活跃对话列表',
  autoNameSwitch: '首轮回复完成后自动命名',
  currentEnginePrefix: '当前引擎：',
  cliUnavailableTitle: 'Orca CLI 暂不可用',
  setupCalloutTitle: '请先配置命名引擎',
  setupCalloutBody: '在「引擎配置」中保存 API Key、选择本地 Ollama，或直接切换为本机 Agent CLI 模式。',
  setupCalloutAction: '前往引擎配置',
  dismissNotice: '关闭提示',
  loadingSpinner: '正在加载智能对话命名…',
  connectingWorker: '正在连接插件后台服务…',
  tabsLabel: '智能对话命名分区',
  tabSessions: '会话',
  tabEngine: '引擎配置',
  tabHistory: '历史记录',

  batchNaming: '批量命名中…',
  batchNameUnnamed: (n) => `一键命名未命名 (${n})`,
  batchCheckAll: '检查并命名全部',
  activeCount: (n) => `共 ${n} 个活跃会话`,
  filterLabel: '筛选对话',
  filterPlaceholder: '按标题、Agent 或工作区筛选…',
  emptyNoSessionsTitle: '暂无活跃对话',
  emptyNoSessionsDesc: '在 Orca 中打开 Chat 或终端 Agent，首轮回复完成后将自动生成精炼标题。',
  emptyNoMatchTitle: '没有匹配的对话',
  emptyNoMatchDesc: '清空搜索关键词即可查看全部活跃对话。',
  kindChat: '对话',
  kindTerminal: '终端',
  stateNaming: '命名中…',
  stateWorking: '运行中',
  stateWaiting: '等待回复',
  stateDone: '已完成',
  stateIdle: '空闲',
  badgeFocused: '当前工作区',
  badgeUserEdited: '手动标题',
  badgeLocked: '已锁定',
  badgeAiNamed: 'AI 命名',
  customTitleInputLabel: '自定义对话标题',
  customTitlePlaceholder: '输入新的对话标题…',
  save: '保存',
  cancel: '取消',
  aiNameBtn: 'AI 命名',
  aiNamingBtn: '命名中…',
  editTitleLabel: (title) => `编辑标题：${title}`,
  editTitleTooltip: '手动编辑标题',
  unlockLabel: '解除锁定',
  lockLabel: '锁定标题',
  unlockTooltip: '已锁定防覆盖（点击解除锁定）',
  lockTooltip: '锁定当前标题，防止后续被自动覆盖',
  undoLabel: '撤销重命名',
  undoTooltip: (prev) => `恢复为「${prev}」`,

  scopeCardTitle: '作用范围',
  scopeCardDesc: '选择需要自动命名的标签页类型。',
  scopeChatsLabel: '原生对话标签页（Antigravity、Claude、Codex…）',
  scopeTerminalsLabel: '终端 Agent 标签页',
  engineCardTitle: '标题生成引擎',
  engineCardDesc: '推荐使用高速 LLM API，也可免 Key 调用本机 CLI。',
  engineModeLabel: '引擎模式',
  engineModeApi: '自定义 LLM API（速度快，推荐）',
  engineModeCli: '本机 Agent CLI（免配 API Key）',
  presetLabel: '快速预设',
  presetPlaceholder: '选择预设一键填入地址与模型…',
  protocolLabel: '接口协议',
  protocolOpenAi: 'OpenAI 兼容接口',
  protocolAnthropic: 'Anthropic Messages',
  protocolGemini: 'Google Gemini',
  baseUrlLabel: 'API Base URL',
  modelLabel: '模型名称',
  proxyLabel: 'HTTP 代理地址（可选）',
  proxyPlaceholder: '留空自动读取系统代理',
  apiKeyHeader: 'API Key（系统钥匙串加密存储）',
  apiKeySaved: '已保存',
  apiKeyNotSet: '未配置',
  apiKeyPlaceholderSaved: '密钥已加密保存 — 输入新密钥可覆盖',
  apiKeyPlaceholderEmpty: '输入 API Key（本地 Ollama 可留空）',
  saveKeyBtn: '保存密钥',
  clearKeyBtn: '清除密钥',
  keyringUnavailableWarn: '当前系统钥匙串不可用，加密保存密钥可能会失败。',
  cliAgentLabel: '本机 Agent CLI',
  cliCodexOption: 'Codex CLI（codex exec 临时无状态）',
  cliClaudeOption: 'Claude Code CLI（claude -p）',
  cliPiOption: 'Pi CLI（pi -p --no-session）',
  cliModelLabel: 'CLI 模型覆盖（可选）',
  cliModelPlaceholder: '留空使用该 CLI 默认模型',
  savingBtn: '保存中…',
  saveChangesBtn: '保存配置',
  savedBtn: '已保存',
  testingBtn: '测试中…',
  testEngineBtn: '测试连通',
  testSuccessTitle: (ms) => `连接成功（${ms}ms）`,
  testSuccessBody: (title) => `生成示例标题：「${title}」`,
  testFailTitle: '连接测试失败',
  styleCardTitle: '界面语言与命名风格',
  styleCardDesc: '自定义插件显示语言、标题格式、字数上限与提示词。',
  uiLanguageLabel: '插件界面语言',
  uiLanguageAuto: '跟随 Orca 语言（自动）',
  uiLanguageZh: '简体中文',
  uiLanguageEn: 'English',
  titleStyleLabel: '标题风格',
  titleStyleConcise: '跟随对话语言 · 简短精炼（默认）',
  titleStyleEmoji: '跟随对话语言 · 带 Emoji 分类前缀',
  titleStyleZh: '始终输出中文 · 简短精炼',
  titleStyleEn: '始终输出英文 · 简短精炼',
  maxLenLabel: '最大字数（8–80）',
  timeoutLabel: '超时（秒）',
  customPromptLabel: '自定义提示词（可选）',
  customPromptPlaceholder: '例如：优先提炼模块名、尽量不超过 12 个汉字…',
  notifyOnErrorLabel: '自动命名失败时弹出桌面通知',
  saveStyleBtn: '保存语言与风格',

  historyCount: (n) => `最近 ${n} 条记录`,
  clearHistoryBtn: '清空记录',
  historyEmptyTitle: '暂无命名历史',
  historyEmptyDesc: '自动命名、手动改名与撤销操作都会在此记录耗时与详情。',
  historyFailedBadge: '失败',
  historyOldPrefix: '原标题：',
  triggerAuto: '自动',
  triggerManual: '手动',
  triggerCommand: '快捷键',
  triggerBatch: '批量',
  triggerUndo: '撤销',

  bannerRefreshFailed: '刷新失败',
  bannerSettingFailed: '更新设置失败',
  bannerRenameOk: '命名成功',
  bannerRenameOkMsg: (title, ms) => `「${title}」（耗时 ${ms}ms）`,
  bannerRenameFailed: '命名失败',
  bannerBatchWarnTitle: '批量命名完成（存在失败项）',
  bannerBatchWarnMsg: (r, s, f) => `成功 ${r} 个，跳过 ${s} 个，失败 ${f} 个。`,
  bannerBatchNoneTitle: '暂无需要命名的对话',
  bannerBatchNoneMsg: '所有未锁定的对话都已经有自定义标题。',
  bannerBatchOkTitle: '批量命名完成',
  bannerBatchOkMsg: (r, s) => `已成功命名 ${r} 个对话（跳过 ${s} 个）。`,
  bannerBatchFailTitle: '批量命名失败',
  bannerCustomOkTitle: '已保存并锁定标题',
  bannerCustomOkMsg: (title) => `已改为「${title}」。`,
  bannerCustomFailTitle: '修改标题失败',
  bannerLockFailTitle: '切换锁定状态失败',
  bannerUndoOkTitle: '已撤销重命名',
  bannerUndoOkMsg: (title) => `已恢复为「${title}」并锁定防覆盖。`,
  bannerUndoFailTitle: '撤销失败',
  bannerSaveOkTitle: '配置已保存',
  bannerSaveOkMsg: (engine) => `当前引擎：${engine}`,
  bannerSaveFailTitle: '保存配置失败',
  bannerEmptyKeyTitle: 'API Key 为空',
  bannerEmptyKeyMsg: '请先输入 API Key 再保存，或点击「清除密钥」删除已保存的密钥。',
  bannerKeyClearedTitle: '已清除 API Key',
  bannerKeyClearedMsg: '已从 Orca 加密密钥库中删除 API Key。',
  bannerKeySavedTitle: 'API Key 已加密保存',
  bannerKeySavedMsg: '已通过系统钥匙串安全加密存储，不会写入明文配置。',
  bannerKeyFailTitle: '保存 API Key 失败',
  bannerClearHistoryFail: '清空历史失败',
  bannerLoadWorkerFail: '连接后台 Worker 失败',
  unknownError: '未知错误',

  statusBarIdle: '命名',
  statusBarNamingOne: '命名中…',
  statusBarNamingMany: (n) => `命名中 (${n})…`,
  statusBarPaused: '命名（已暂停）',
  statusBarSetup: '命名（待配置）',
  statusBarError: '命名 !',
  statusBarTooltipIdle: (engine) => `智能对话命名 · ${engine}`,
  statusBarTooltipNaming: '智能对话命名：正在生成对话标题…',
  statusBarTooltipPaused: '智能对话命名：自动命名已暂停（点击可手动重命名当前对话）',
  statusBarTooltipSetup: '智能对话命名：请在侧边栏配置 API Key 或切换为本机 CLI 模式',
  statusBarTooltipError: (err) => `智能对话命名异常：${err}`,
  cmdRenameFailed: (err) => `重命名失败：${err}`,
  cmdRenameOk: (title) => `已将对话重命名为「${title}」`,
  cmdRenameAllNone: '所有活跃对话均已有自定义标题，无需处理。',
  cmdRenameAllSummary: (r, s, f) => `已重命名 ${r} 个对话（跳过 ${s} 个，失败 ${f} 个）。`,
  cmdAutoEnabled: '智能对话命名：已开启自动命名。',
  cmdAutoPaused: '智能对话命名：已暂停自动命名。',
  notifyAutoFailBody: (err) => `自动命名失败：${err}`,

  errAlreadyNaming: '该对话正在生成标题，请稍候。',
  errNoMessages: '当前对话还没有可读取的消息记录。',
  errEmptyConversation: '对话内容为空，无法生成标题。',
  errSessionInactive: '该会话已关闭或不再活跃。',
  errNoActiveSessions: '当前没有活跃的 Orca 对话。',
  errNoMatchingSession: '未找到可重命名的活跃对话。',
  errEmptyTitle: '标题不能为空。',
  errNoPreviousTitle: '没有可恢复的历史标题记录。',
  errNoTerminalHandle: (label) => `无法定位终端 Agent「${label}」的终端句柄。`,
  untitledLabel: '（未命名）',
  workspaceFallback: '工作区',
  errApiTimeout: (sec) => `API 请求超时（${sec} 秒）`,
  errUnsupportedProxyProtocol: (proto) =>
    `当前代理协议 "${proto}" 暂不支持直接隧道，请在「HTTP 代理地址」中填写 http:// 地址（如 http://127.0.0.1:10808）。`,
  errProxyConnectFailed: (proxy, msg) => `连接代理 ${proxy} 失败：${msg}`,
  errProxyRejected: (status, msg) => `代理服务器拒绝建立连接（HTTP ${status} ${msg}）`,
  errSecurityPolicyHint:
    '（被安全策略或地区限制拦截：请在「引擎配置」中确认 HTTP 代理地址正确，或切换代理节点）',
  errEmptyModel: 'API 模型名为空，请先在「引擎配置」或设置中填写模型名。',
  errMissingApiKey: '未配置 API Key，请先在「引擎配置」标签页保存 API Key。',
  errEmptyApiResponse: 'LLM API 返回了空标题内容',
  errEmptyModelAnthropic: 'API 模型名为空，请填写 Anthropic 模型名（如 claude-haiku-5-5）。',
  errMissingAnthropicKey: '未配置 Anthropic API Key，请先在「引擎配置」中保存密钥。',
  errEmptyAnthropicResponse: 'Anthropic API 返回了空标题内容',
  errEmptyModelGemini: 'API 模型名为空，请填写 Gemini 模型名（如 gemini-4-hydrogen）。',
  errMissingGeminiKey: '未配置 Gemini API Key，请先在「引擎配置」中保存密钥。',
  errEmptyGeminiResponse: 'Gemini API 返回了空标题内容',
  errCliFailed: (cli, code) => `${cli} CLI 执行失败（退出码 ${code}）`,
  errCodexNoOutput: 'codex exec 未返回任何标题输出',
  errSanitizedEmpty: '模型返回的内容经清洗后为空，请检查模型配置或稍后重试',

  engineCliPrefix: '本机 CLI',
  engineNoModel: '未设置模型',
  engineOpenAiLabel: 'OpenAI 兼容',
  presetOpenAi: 'OpenAI（gpt-6-luna）',
  presetDeepSeek: 'DeepSeek 官方（deepseek-chat）',
  presetOpenRouter: 'OpenRouter（deepseek/deepseek-v4.1-flash）',
  presetGemini: 'Google Gemini（gemini-4-hydrogen）',
  presetAnthropic: 'Anthropic（claude-haiku-5-5）',
  presetOllama: 'Ollama 本地（qwen3.5:4b）'
}

const EN: Messages = {
  appTitle: 'Smart Chat Namer',
  statusNaming: (n) => `Naming (${n})`,
  statusPaused: 'Paused',
  statusSetupNeeded: 'Setup Needed',
  statusActive: 'Auto On',
  refreshLabel: 'Refresh conversations',
  refreshTooltip: 'Refresh active conversations',
  autoNameSwitch: 'Auto-name after 1st turn',
  currentEnginePrefix: 'Engine: ',
  cliUnavailableTitle: 'Orca CLI unavailable',
  setupCalloutTitle: 'Configure title engine',
  setupCalloutBody:
    'Save an API key in the Engine tab, pick local Ollama, or switch to Local Agent CLI mode.',
  setupCalloutAction: 'Open Engine Setup',
  dismissNotice: 'Dismiss notice',
  loadingSpinner: 'Loading Smart Chat Namer…',
  connectingWorker: 'Connecting to background worker…',
  tabsLabel: 'Smart Chat Namer sections',
  tabSessions: 'Sessions',
  tabEngine: 'Engine',
  tabHistory: 'History',

  batchNaming: 'Naming…',
  batchNameUnnamed: (n) => `Name Unnamed (${n})`,
  batchCheckAll: 'Check & Name All',
  activeCount: (n) => `${n} active`,
  filterLabel: 'Filter conversations',
  filterPlaceholder: 'Filter by title, agent, or workspace…',
  emptyNoSessionsTitle: 'No active conversations',
  emptyNoSessionsDesc:
    'Open a chat or terminal agent in Orca. Completed first turns are named automatically.',
  emptyNoMatchTitle: 'No matching conversations',
  emptyNoMatchDesc: 'Clear your search filter to see all active conversations.',
  kindChat: 'Chat',
  kindTerminal: 'Terminal',
  stateNaming: 'Naming…',
  stateWorking: 'Working',
  stateWaiting: 'Waiting',
  stateDone: 'Done',
  stateIdle: 'Idle',
  badgeFocused: 'Focused',
  badgeUserEdited: 'Manual',
  badgeLocked: 'Locked',
  badgeAiNamed: 'AI',
  customTitleInputLabel: 'Custom conversation title',
  customTitlePlaceholder: 'Enter custom title…',
  save: 'Save',
  cancel: 'Cancel',
  aiNameBtn: 'AI Name',
  aiNamingBtn: 'Naming…',
  editTitleLabel: (title) => `Edit title for ${title}`,
  editTitleTooltip: 'Edit title manually',
  unlockLabel: 'Unlock auto-rename',
  lockLabel: 'Lock title',
  unlockTooltip: 'Protected from auto-rename (click to unlock)',
  lockTooltip: 'Lock title to prevent auto-rename',
  undoLabel: 'Undo rename',
  undoTooltip: (prev) => `Restore "${prev}"`,

  scopeCardTitle: 'Scope',
  scopeCardDesc: 'Choose which Orca tabs are auto-named.',
  scopeChatsLabel: 'Native Chat tabs (Antigravity, Claude, Codex…)',
  scopeTerminalsLabel: 'Terminal Agent tabs',
  engineCardTitle: 'Title Generator',
  engineCardDesc: 'Use a fast custom LLM API or an installed local agent CLI.',
  engineModeLabel: 'Engine Mode',
  engineModeApi: 'Custom LLM API (Fast & Recommended)',
  engineModeCli: 'Local Agent CLI (No API Key)',
  presetLabel: 'Quick Preset',
  presetPlaceholder: 'Pick a preset to fill URL & model…',
  protocolLabel: 'API Protocol',
  protocolOpenAi: 'OpenAI-Compatible',
  protocolAnthropic: 'Anthropic Messages',
  protocolGemini: 'Google Gemini',
  baseUrlLabel: 'API Base URL',
  modelLabel: 'Model',
  proxyLabel: 'HTTP Proxy URL (optional)',
  proxyPlaceholder: 'Auto-detect system proxy when empty',
  apiKeyHeader: 'API Key (OS Keyring Encrypted)',
  apiKeySaved: 'Saved',
  apiKeyNotSet: 'Not set',
  apiKeyPlaceholderSaved: 'Saved securely — type new key to replace',
  apiKeyPlaceholderEmpty: 'Enter API key (leave empty for Ollama)',
  saveKeyBtn: 'Save Key',
  clearKeyBtn: 'Clear Key',
  keyringUnavailableWarn: 'OS keyring is unavailable on this host; secrets storage may fail.',
  cliAgentLabel: 'Local Agent CLI',
  cliCodexOption: 'Codex CLI (codex exec --ephemeral)',
  cliClaudeOption: 'Claude Code CLI (claude -p)',
  cliPiOption: 'Pi CLI (pi -p --no-session)',
  cliModelLabel: 'CLI Model Override (optional)',
  cliModelPlaceholder: 'Leave blank to use CLI default',
  savingBtn: 'Saving…',
  saveChangesBtn: 'Save Changes',
  savedBtn: 'Saved',
  testingBtn: 'Testing…',
  testEngineBtn: 'Test Engine',
  testSuccessTitle: (ms) => `Connected (${ms}ms)`,
  testSuccessBody: (title) => `Sample title: "${title}"`,
  testFailTitle: 'Connection test failed',
  styleCardTitle: 'Language & Title Style',
  styleCardDesc: 'Configure plugin UI language, title style, length, and custom prompt.',
  uiLanguageLabel: 'Plugin UI Language',
  uiLanguageAuto: 'Follow Orca Language (Auto)',
  uiLanguageZh: '简体中文',
  uiLanguageEn: 'English',
  titleStyleLabel: 'Title Style',
  titleStyleConcise: 'Follow Conversation Language · Concise',
  titleStyleEmoji: 'Follow Conversation Language · Emoji Prefix',
  titleStyleZh: 'Always Chinese · Concise',
  titleStyleEn: 'Always English · Concise',
  maxLenLabel: 'Max Length (8–80)',
  timeoutLabel: 'Timeout (s)',
  customPromptLabel: 'Custom Prompt Instructions (optional)',
  customPromptPlaceholder: 'e.g. Prefer module prefixes like [Auth] or keep under 6 words…',
  notifyOnErrorLabel: 'Desktop notification on auto-rename error',
  saveStyleBtn: 'Save Language & Style',

  historyCount: (n) => `${n} recent event(s)`,
  clearHistoryBtn: 'Clear',
  historyEmptyTitle: 'No naming history yet',
  historyEmptyDesc: 'Automatic and manual renames will be logged here with timing and engine details.',
  historyFailedBadge: 'failed',
  historyOldPrefix: 'from: ',
  triggerAuto: 'auto',
  triggerManual: 'manual',
  triggerCommand: 'command',
  triggerBatch: 'batch',
  triggerUndo: 'undo',

  bannerRefreshFailed: 'Refresh failed',
  bannerSettingFailed: 'Could not update setting',
  bannerRenameOk: 'Renamed',
  bannerRenameOkMsg: (title, ms) => `"${title}" (${ms}ms)`,
  bannerRenameFailed: 'Rename failed',
  bannerBatchWarnTitle: 'Batch rename completed with errors',
  bannerBatchWarnMsg: (r, s, f) => `Renamed ${r}, skipped ${s}, failed ${f}.`,
  bannerBatchNoneTitle: 'Nothing to rename',
  bannerBatchNoneMsg: 'All unlocked conversations already have custom titles.',
  bannerBatchOkTitle: 'Batch rename complete',
  bannerBatchOkMsg: (r, s) => `Renamed ${r} conversation(s) (${s} skipped).`,
  bannerBatchFailTitle: 'Batch rename failed',
  bannerCustomOkTitle: 'Title updated & locked',
  bannerCustomOkMsg: (title) => `Set to "${title}".`,
  bannerCustomFailTitle: 'Could not save title',
  bannerLockFailTitle: 'Lock update failed',
  bannerUndoOkTitle: 'Restored previous title',
  bannerUndoOkMsg: (title) => `Restored "${title}" and locked from auto-rename.`,
  bannerUndoFailTitle: 'Undo failed',
  bannerSaveOkTitle: 'Settings saved',
  bannerSaveOkMsg: (engine) => `Active engine: ${engine}`,
  bannerSaveFailTitle: 'Failed to save settings',
  bannerEmptyKeyTitle: 'Empty API key',
  bannerEmptyKeyMsg: 'Enter an API key before saving, or press Clear Key to remove the stored key.',
  bannerKeyClearedTitle: 'API key removed',
  bannerKeyClearedMsg: 'Removed key from Orca encrypted secrets.',
  bannerKeySavedTitle: 'API key saved securely',
  bannerKeySavedMsg: 'Stored in OS keyring via Orca encrypted secrets.',
  bannerKeyFailTitle: 'Could not store API key',
  bannerClearHistoryFail: 'Could not clear history',
  bannerLoadWorkerFail: 'Failed to load worker state',
  unknownError: 'Unknown error',

  statusBarIdle: 'Namer',
  statusBarNamingOne: 'Naming…',
  statusBarNamingMany: (n) => `Naming (${n})…`,
  statusBarPaused: 'Namer (Off)',
  statusBarSetup: 'Namer (Setup)',
  statusBarError: 'Namer !',
  statusBarTooltipIdle: (engine) => `Smart Chat Namer · ${engine}`,
  statusBarTooltipNaming: 'Smart Chat Namer: Generating conversation title…',
  statusBarTooltipPaused: 'Smart Chat Namer: Auto-naming paused (click to rename current chat)',
  statusBarTooltipSetup: 'Smart Chat Namer: Add an API key in the panel or switch to Local CLI mode',
  statusBarTooltipError: (err) => `Smart Chat Namer error: ${err}`,
  cmdRenameFailed: (err) => `Rename failed: ${err}`,
  cmdRenameOk: (title) => `Renamed conversation to "${title}"`,
  cmdRenameAllNone: 'All active conversations already have custom titles.',
  cmdRenameAllSummary: (r, s, f) =>
    `Renamed ${r} conversation(s) (${s} skipped, ${f} failed).`,
  cmdAutoEnabled: 'Smart Chat Namer: Auto-naming enabled.',
  cmdAutoPaused: 'Smart Chat Namer: Auto-naming paused.',
  notifyAutoFailBody: (err) => `Failed to name conversation: ${err}`,

  errAlreadyNaming: 'Already generating a title for this conversation.',
  errNoMessages: 'Conversation has no messages yet.',
  errEmptyConversation: 'Conversation text is empty.',
  errSessionInactive: 'Session is no longer active in Orca.',
  errNoActiveSessions: 'No active Orca conversations found.',
  errNoMatchingSession: 'No matching conversation found.',
  errEmptyTitle: 'Title cannot be empty.',
  errNoPreviousTitle: 'No previous title recorded to restore.',
  errNoTerminalHandle: (label) =>
    `Could not resolve live terminal handle for terminal agent "${label}".`,
  untitledLabel: '(untitled)',
  workspaceFallback: 'Workspace',
  errApiTimeout: (sec) => `API request timed out after ${sec}s`,
  errUnsupportedProxyProtocol: (proto) =>
    `Proxy protocol "${proto}" is not supported directly. Set an http:// proxy URL (e.g. http://127.0.0.1:10808).`,
  errProxyConnectFailed: (proxy, msg) => `Failed to connect to proxy ${proxy}: ${msg}`,
  errProxyRejected: (status, msg) => `Proxy rejected CONNECT tunnel (HTTP ${status} ${msg})`,
  errSecurityPolicyHint:
    ' (Blocked by security or regional policy: verify your HTTP proxy URL in the Engine tab or switch proxy region)',
  errEmptyModel: 'API model is empty. Set a model name in the Engine tab or Settings.',
  errMissingApiKey: 'Missing API key. Save your API key in the Engine tab first.',
  errEmptyApiResponse: 'LLM API returned an empty title response',
  errEmptyModelAnthropic: 'API model is empty. Set an Anthropic model (e.g. claude-haiku-5-5).',
  errMissingAnthropicKey: 'Missing Anthropic API key. Save your key in the Engine tab.',
  errEmptyAnthropicResponse: 'Anthropic API returned an empty title response',
  errEmptyModelGemini: 'API model is empty. Set a Gemini model (e.g. gemini-4-hydrogen).',
  errMissingGeminiKey: 'Missing Gemini API key. Save your key in the Engine tab.',
  errEmptyGeminiResponse: 'Gemini API returned an empty title response',
  errCliFailed: (cli, code) => `${cli} CLI failed with exit code ${code}`,
  errCodexNoOutput: 'codex exec produced no title output',
  errSanitizedEmpty: 'Model returned an empty or unusable title after sanitization',

  engineCliPrefix: 'CLI',
  engineNoModel: '(no model)',
  engineOpenAiLabel: 'OpenAI-Compatible',
  presetOpenAi: 'OpenAI (gpt-6-luna)',
  presetDeepSeek: 'DeepSeek (deepseek-chat)',
  presetOpenRouter: 'OpenRouter (deepseek/deepseek-v4.1-flash)',
  presetGemini: 'Google Gemini (gemini-4-hydrogen)',
  presetAnthropic: 'Anthropic (claude-haiku-5-5)',
  presetOllama: 'Ollama Local (qwen3.5:4b)'
}

export function getMessages(locale: Locale): Messages {
  return locale === 'zh' ? ZH : EN
}
