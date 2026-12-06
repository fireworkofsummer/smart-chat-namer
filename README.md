# Smart Chat Namer / 智能对话命名

An Orca plugin that replaces Orca's default conversation naming with fast, concise, customizable AI-generated titles for both **native chat tabs** and **terminal agent tabs** — with full **English & Simplified Chinese** i18n and seamless **Windows & macOS** support.

一个用于替代 Orca 自带对话命名功能的原生插件，同时支持 **Orca 原生对话标签页** 与 **终端 Agent 标签页**，内置**中英双语自动适配**与 **Windows / macOS 系统代理自动穿透**。

---

## Features / 核心特性

- **Dual Title-Generation Engines / 双引擎支持**
  - **Custom LLM API (Recommended)**: OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, Ollama, etc.), Anthropic Messages API, and Google Gemini API. API keys are encrypted in your OS keyring via Orca `secrets:own`.
  - **Local Agent CLI (No API Key)**: Invokes locally authenticated `codex exec --ephemeral`, `claude -p --no-session-persistence --tools ""`, or `pi -p --no-session --no-tools` without polluting session history.
- **Built-in Cross-Platform Proxy Tunnel / 内置跨平台代理隧道**
  - Automatically tunnels HTTPS requests through `HTTPS_PROXY`/`HTTP_PROXY`, Windows System Proxy, or macOS System Proxy (`scutil --proxy`), while bypassing `localhost` / `127.0.0.1` / `NO_PROXY`. Fixes Cloudflare / regional `403` errors when calling OpenRouter, OpenAI, Gemini, or Anthropic behind a local proxy.
- **Native Chats + Terminal Agents / 全覆盖**
  - Renames native chats (`orca chat rename`) and terminal agent tabs (`orca terminal rename`), with separate toggles in Settings.
- **Auto-Naming + Manual Title Protection / 自动命名且绝不覆盖手动改名**
  - Auto-generates a title right after the first completed turn, replacing Orca's generic placeholders (`Antigravity Chat`, `Codex`) and raw truncated first messages.
  - Automatically detects and locks any title you edit manually. Supports inline editing, lock/unlock, one-click Undo, and batch naming.
- **Bilingual UI (EN / 简体中文) / 完整国际化**
  - Automatically follows Orca's interface language (`env.locale`), with an explicit `Auto / 简体中文 / English` switcher in the panel and Settings.
- **Up-to-Date Fast Model Presets / 最新高速轻量预设**
  - OpenAI (`gpt-6-luna`), DeepSeek (`deepseek-chat`), OpenRouter (`deepseek/deepseek-v4.1-flash`), Google Gemini (`gemini-4-hydrogen`), Anthropic (`claude-haiku-5-5`), Ollama (`qwen3.5:4b`).

---

## Install / 安装方式

### Option 1: Orca Plugin Marketplace / 从插件市场安装
Search for **Smart Chat Namer** in Orca **Settings → Plugins** (community directory: `onorca.dev/plugins/fireworkofsummer/smart-chat-namer`).

### Option 2: Install Directly via Orca CLI (macOS / Windows / Linux)
```bash
orca plugin install fireworkofsummer/smart-chat-namer
```
Follow the printed approval prompt to enable the plugin, then open the **Smart Chat Namer** panel in Orca's right sidebar.

To update later:
```bash
orca plugin update fireworkofsummer.smart-chat-namer
```

---

## Shortcuts & Commands / 快捷键与命令

- **`Cmd+Alt+R` (macOS) / `Ctrl+Alt+R` (Windows/Linux)**: Rename the current active conversation (`Smart Chat Namer: Rename Current Conversation`)
- **Command Palette**:
  - `Smart Chat Namer: Rename Current Conversation`
  - `Smart Chat Namer: Rename All Unnamed Conversations`
  - `Smart Chat Namer: Toggle Auto-Naming`
- **Status Bar**: Click the `Namer` / `命名` item to immediately regenerate the current conversation's title.

---

## Development / 本地开发

```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev load . --json
```

## License

MIT
