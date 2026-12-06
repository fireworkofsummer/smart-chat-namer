import { assert, describe, test } from 'orca/testing'
import { DEFAULT_SETTINGS } from './settings'
import {
  buildConversationExcerpt,
  buildSystemPrompt,
  hashText,
  isDefaultOrcaTitle,
  isGenericTitle,
  isRawFirstMessageTitle,
  sanitizeGeneratedTitle
} from './title-utils'

describe('title-utils', () => {
  test('detects generic placeholder titles across agents and shells', () => {
    assert.equal(isGenericTitle('', 'antigravity'), true)
    assert.equal(isGenericTitle('Antigravity Chat', 'antigravity'), true)
    assert.equal(isGenericTitle('Claude Chat', 'claude'), true)
    assert.equal(isGenericTitle('Codex', 'codex'), true)
    assert.equal(isGenericTitle('Pi', 'pi'), true)
    assert.equal(isGenericTitle('New Chat', 'codex'), true)
    assert.equal(isGenericTitle('D:\\WorkSpace\\project\\orca_plugin', 'codex'), true)
    assert.equal(isGenericTitle('重写 Orca 对话命名插件', 'antigravity'), false)
    assert.equal(isGenericTitle('Fix OAuth callback redirect', 'claude'), false)
  })

  test('detects raw or truncated first-user-message titles set by Orca', () => {
    const firstMsg = '你来看一下lab3里面的要求，告诉我要做什么？'
    assert.equal(isRawFirstMessageTitle(firstMsg, firstMsg), true)
    assert.equal(isRawFirstMessageTitle('你来看一下lab3里面的要求...', firstMsg), true)
    assert.equal(isRawFirstMessageTitle('你来看一下lab3里面的要求…', firstMsg), true)
    assert.equal(isRawFirstMessageTitle('分析 Lab3 实验要求', firstMsg), false)

    assert.equal(
      isDefaultOrcaTitle(
        'orca自带的对话命名功能太垃圾了，我要重新写一个...',
        'antigravity',
        'orca自带的对话命名功能太垃圾了，我要重新写一个插件来代替这个功能'
      ),
      true
    )
  })

  test('sanitizes thinking tags, markdown, prefixes, quotes, and length safely', () => {
    assert.equal(
      sanitizeGeneratedTitle('<think>先分析用户的需求...\n应该叫这个</think>\n标题：「重写 Orca 对话命名插件。」', 24),
      '重写 Orca 对话命名插件'
    )
    assert.equal(
      sanitizeGeneratedTitle('Title: **"Fix OAuth callback bug!"**\nExtra explanation line', 30),
      'Fix OAuth callback bug'
    )
    assert.equal(
      sanitizeGeneratedTitle('```\n🔧 重写 Orca 对话命名插件\n```', 24),
      '🔧 重写 Orca 对话命名插件'
    )
    // Preserves surrogate pairs / emojis when truncating
    const truncated = sanitizeGeneratedTitle('🔧 一二三四五六七八九十甲乙丙丁', 10)
    assert.equal(Array.from(truncated).length <= 10, true)
    assert.equal(truncated.startsWith('🔧'), true)

    // Avoids chopping English words mid-word when truncating
    assert.equal(
      sanitizeGeneratedTitle('Fix OAuth callback redirect handling', 24),
      'Fix OAuth callback'
    )
  })

  test('builds compact conversation excerpts and omits huge code blocks', () => {
    const bigCode = '```ts\n' + 'const x = 1\n'.repeat(80) + '```'
    const excerpt = buildConversationExcerpt(
      [
        { role: 'user', text: `请帮我修复这段代码:\n${bigCode}` },
        { role: 'assistant', text: '我定位到了异步竞态问题，已加锁修复。' }
      ],
      'orca_plugin'
    )
    assert.ok(excerpt.includes('Workspace: orca_plugin'))
    assert.ok(excerpt.includes('[code omitted]'))
    assert.ok(excerpt.includes('异步竞态问题'))
  })

  test('applies style and custom prompt instructions', () => {
    const emojiPrompt = buildSystemPrompt({
      ...DEFAULT_SETTINGS,
      titleStyle: 'emoji',
      maxTitleLength: 18,
      customSystemPrompt: 'Always mention module name if clear.'
    })
    assert.ok(emojiPrompt.includes('1 relevant emoji'))
    assert.ok(emojiPrompt.includes('18 characters'))
    assert.ok(emojiPrompt.includes('Always mention module name if clear.'))
  })

  test('hashes normalized messages consistently', () => {
    assert.equal(hashText('Hello   world\n'), hashText('  hello world'))
    assert.notEqual(hashText('Topic A'), hashText('Topic B'))
  })
})
