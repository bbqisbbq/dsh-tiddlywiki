#!/usr/bin/env node
/**
 * 侧边栏入口行的**放置位置**守门（v0.36.2）。
 *
 * 为什么值得单独一个脚本：这条规则错了**不会报错**，入口只是静默挪到别处 ——
 * DSH 0.2.2-rc.5 把「新建会话」按钮包进 `.newSessionRow` 之后，旧代码算出的锚点是
 * `button.nextElementSibling` = **null**，`insertBefore(entry, null)` 于是把三行入口
 * 追加到侧边栏**末尾**（账户/设置行下面）。作者 2026-12-09 报障「左侧入口怎么跑到了
 * 左侧下面」，没有任何红色信号。
 *
 * 判据：
 *   1. 锚点必须是**根列的直接子元素**（按钮深一层也不能拿去当锚点）；
 *   2. `top` = 会话列表区（`.scrollRegion`）之前 —— rc.5 结构与老结构（按钮是直接子元素）
 *      都要落到同一处；
 *   3. `bottom` = 侧边栏 foot（`.footArea`）之前，且反复放置不漂；
 *   4. 值归一化：非法/缺省一律 `top`（**绝不** `hidden`，拼错不能把入口变没）。
 *
 *   npx tsx scripts/verify-sidebar-placement.mjs
 *
 * @module dsh-tiddlywiki/scripts/verify-sidebar-placement
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/* ───────────────────────── 最小 DOM 打桩 ───────────────────────── */

/** `data-dsh-tw-entry` → `dshTwEntry`（dataset 的驼峰化规则，只处理我们用到的那几个）。 */
const datasetKey = (attr) => attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase())

class StubElement {
  constructor(tag, { classes = [], dataset = {}, attrs = {} } = {}) {
    this.tagName = String(tag).toUpperCase()
    this.children = []
    this.parent = null
    this.className = classes.join(' ')
    this.dataset = { ...dataset }
    this._attrs = { ...attrs }
    this.hidden = false
    this.textContent = ''
  }
  get parentElement() { return this.parent }
  get nextElementSibling() {
    if (this.parent === null) return null
    const list = this.parent.children
    const at = list.indexOf(this)
    return at < 0 ? null : (list[at + 1] ?? null)
  }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node) } }
  remove() {
    if (this.parent === null) return
    this.parent.children = this.parent.children.filter((child) => child !== this)
    this.parent = null
  }
  insertBefore(node, ref) {
    node.remove()
    node.parent = this
    const at = ref === null ? -1 : this.children.indexOf(ref)
    if (at < 0) this.children.push(node)
    else this.children.splice(at, 0, node)
  }
  contains(node) {
    for (const child of this.children) if (child === node || child.contains(node)) return true
    return false
  }
  matches(selector) { return selector.split(',').some((part) => matchOne(this, part.trim())) }
  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches(selector)) return child
      const nested = child.querySelector(selector)
      if (nested !== null) return nested
    }
    return null
  }
  querySelectorAll(selector) {
    const found = []
    for (const child of this.children) {
      if (child.matches(selector)) found.push(child)
      found.push(...child.querySelectorAll(selector))
    }
    return found
  }
}

/** Only the selector shapes `sidebar-entry.ts` actually uses. */
function matchOne(el, selector) {
  if (/^[a-z]+$/.test(selector)) return el.tagName === selector.toUpperCase()
  const data = /^\[(data-[a-z-]+)\]$/.exec(selector)
  if (data !== null) return datasetKey(data[1]) in el.dataset
  const klass = /^(?:([a-z]+))?\[class\*=("|')(.+)\2\]$/.exec(selector)
  if (klass !== null) {
    if (klass[1] !== undefined && el.tagName !== klass[1].toUpperCase()) return false
    return el.className.includes(klass[3])
  }
  const aria = /^([a-z]+)\[aria-label(\*?)=(["'])(.+)\3(\s+i)?\]$/.exec(selector)
  if (aria !== null) {
    if (el.tagName !== aria[1].toUpperCase()) return false
    const label = el._attrs['aria-label'] ?? ''
    const wanted = aria[4]
    if (aria[2] === '*') {
      return aria[5] === undefined ? label.includes(wanted) : label.toLowerCase().includes(wanted.toLowerCase())
    }
    return aria[5] === undefined ? label === wanted : label.toLowerCase() === wanted.toLowerCase()
  }
  throw new Error(`stub 不认识的 selector：${selector}（扩展 matchOne 或改实现）`)
}

/**
 * 源码去掉**注释**再断言（v0.36.2，照 verify-wiki-focus 的做法）。
 *
 * 模块头注释逐字引用了「旧写法 `button.nextElementSibling`」来解释这次事故，
 * 不剥注释的话反向断言会被**自己的文档**满足（真代码删掉了也照样绿）。
 */
const stripComments = (src) =>
  src.replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '')

globalThis.HTMLElement = StubElement
globalThis.HTMLButtonElement = class StubButton extends StubElement {}
const button = (options) => new globalThis.HTMLButtonElement('button', options)
const div = (options) => new StubElement('div', options)

const { placementAnchor, normalizePlacement } = await import(
  pathToFileURL(path.join(repoRoot, 'src/client/sidebar-entry.ts')).href
)

/* ───────────────────────── 用例 ───────────────────────── */

let failures = 0
function test(name, fn) {
  try {
    fn()
    console.log(`  ok  ${name}`)
  } catch (err) {
    failures++
    console.error(`FAIL  ${name}\n      ${err && err.message ? err.message : err}`)
  }
}

/** DSH 0.2.2-rc.5 的列结构：logoRow → newSessionRow(button) → scrollRegion → footArea。 */
function shellRc5() {
  const root = div({ classes: ['SidebarRoot_root'] })
  const logoRow = div({ classes: ['SidebarRoot_logoRow'] })
  const newSessionRow = div({ classes: ['SidebarRoot_newSessionRow'] })
  const newSession = button({ classes: ['SidebarRoot_newSession'] })
  newSessionRow.append(newSession)
  const scrollRegion = div({ classes: ['SidebarRoot_scrollRegion'] })
  const footArea = div({ classes: ['SidebarRoot_footArea'] })
  root.append(logoRow, newSessionRow, scrollRegion, footArea)
  return { root, logoRow, newSessionRow, newSession, scrollRegion, footArea }
}

/** 老结构（按钮是根列的直接子元素）：`top` 也必须落在会话列表之前。 */
function shellLegacy() {
  const root = div({ classes: ['root'] })
  const logoRow = div({ classes: ['logoRow'] })
  const newSession = button({ classes: ['newSession'] })
  const scrollRegion = div({ classes: ['scrollRegion'] })
  const footArea = div({ classes: ['footArea'] })
  root.append(logoRow, newSession, scrollRegion, footArea)
  return { root, newSession, scrollRegion, footArea }
}

test('top：rc.5 结构下锚点是「会话列表区」，不是 null（作者 2026-12-09 报障的根因）', () => {
  const { root, scrollRegion } = shellRc5()
  const anchor = placementAnchor(root, 'top')
  assert.notEqual(anchor, null, '锚点塌成 null 就是 insertBefore(entry, null) = 追加到侧边栏末尾')
  assert.equal(anchor, scrollRegion, '入口必须插在会话列表区之前（新建会话那一行之后）')
})

test('top：老结构（按钮是直接子元素）同样落在会话列表之前', () => {
  const { root, scrollRegion } = shellLegacy()
  assert.equal(placementAnchor(root, 'top'), scrollRegion)
})

test('top：「新建会话」不可用时退回 logoRow 之后，仍然不是末尾', () => {
  const { root, logoRow, scrollRegion } = shellRc5()
  // canStartSession=false：shell 根本不渲染 newSessionRow。
  root.children = root.children.filter((child) => !child.className.includes('newSessionRow'))
  assert.equal(placementAnchor(root, 'top'), scrollRegion, '没有新建会话按钮时用 logoRow 定位')
  assert.equal(logoRow.nextElementSibling.className.includes('scrollRegion'), true)
})

test('top：已经放好的同族行不能当锚点（否则每轮自愈都会重排）', () => {
  const { root, scrollRegion } = shellRc5()
  const rowA = button({ classes: ['dsh-tw-entry'], dataset: { dshTwEntry: '' } })
  const rowB = button({ classes: ['dsh-tw-entry'], dataset: { dshTwEntry: '' } })
  root.insertBefore(rowA, scrollRegion)
  root.insertBefore(rowB, scrollRegion)
  assert.equal(placementAnchor(root, 'top'), scrollRegion, '同族行必须跳过，锚点还是会话列表区')
})

test('bottom：锚点是侧边栏 foot（设置/账户行），反复放置不漂', () => {
  const { root, footArea } = shellRc5()
  assert.equal(placementAnchor(root, 'bottom'), footArea)
  const rowA = button({ classes: ['dsh-tw-entry'], dataset: { dshTwEntry: '' } })
  root.insertBefore(rowA, footArea)
  assert.equal(placementAnchor(root, 'bottom'), footArea, '已经插在 foot 之前时锚点保持不变')
})

test('值归一化：非法 / 缺省一律 top，且永不回落 hidden', () => {
  assert.equal(normalizePlacement(undefined), 'top')
  assert.equal(normalizePlacement(''), 'top')
  assert.equal(normalizePlacement('TOP'), 'top', '大小写不敏感地当非法值处理')
  assert.equal(normalizePlacement('trash'), 'top', '拼错的值不能把入口变没')
  assert.equal(normalizePlacement('bottom'), 'bottom')
  assert.equal(normalizePlacement('hidden'), 'hidden')
})

/* ───────────────────────── 源码级：这些实现不许退回 ───────────────────────── */

const sidebar = stripComments(fs.readFileSync(path.join(repoRoot, 'src/client/sidebar-entry.ts'), 'utf8'))

test('放置必须走 placementAnchor()，不许再用 button.nextElementSibling', () => {
  const at = sidebar.indexOf('function placeEntry(')
  assert.ok(at > 0, '找不到 placeEntry')
  const body = sidebar.slice(at, at + 700)
  assert.match(body, /placementAnchor\(root, placement\)/, 'placeEntry 必须复用 placementAnchor')
  // 反向：那个写法正是本次事故（锚点塌成 null → 追加到末尾）。
  assert.ok(!/button\.nextElementSibling/.test(sidebar), '不得再拿「新建会话」按钮自己的 nextElementSibling 当锚点（它有可能是包裹层里的唯一子元素 = null）')
  assert.ok(!/base\.nextElementSibling/.test(sidebar), '旧变量 base 的写法不许回来')
})

test('hidden 分支必须在自愈之前短路（否则 MutationObserver 立刻把行塞回去）', () => {
  const at = sidebar.indexOf('const tryPlace = ')
  assert.ok(at > 0, '找不到 tryPlace')
  const body = sidebar.slice(at, at + 900)
  const hiddenAt = body.indexOf("if (placement === 'hidden')")
  assert.ok(hiddenAt >= 0, 'hidden 必须在 tryPlace 开头处理')
  assert.ok(hiddenAt < body.indexOf('sidebarRoot()'), '这条短路要排在放置逻辑之前')
  assert.match(body.slice(hiddenAt, hiddenAt + 400), /rootObserver\.disconnect\(\)/, 'hidden 时必须停掉自愈观察器')
  assert.match(body.slice(hiddenAt, hiddenAt + 400), /stopRetry\(\)/, 'hidden 时也要停掉兜底轮询')
})

test('挂载先读位置配置再插入（hidden 不能先闪一下再消失）', () => {
  assert.match(sidebar, /let placementReady = false/, '必须有「配置未读回之前不放行」的闸门')
  const at = sidebar.indexOf('const tryPlace = ')
  assert.match(sidebar.slice(at, at + 500), /if \(!placementReady\) return/, 'tryPlace 必须受闸门约束')
  assert.match(sidebar, /void applyPlacement\(\)/, '挂载末尾必须触发首次放置')
  assert.match(sidebar, /subscribeUiConfig\(\(\) => \{ void applyLabel\(\); void applyPlacement\(\) \}\)/, '设置保存后要重读位置并重放')
})

test('设置页必须有位置下拉（三档），并走 selectField', () => {
  const page = fs.readFileSync(path.join(repoRoot, 'src/client/settings-page-config.ts'), 'utf8')
  const at = page.indexOf("selectField('ui.sidebarEntryPosition'")
  assert.ok(at > 0, '设置页必须渲染 ui.sidebarEntryPosition')
  const body = page.slice(at, at + 400)
  for (const value of ["'top'", "'bottom'", "'hidden'"]) {
    assert.ok(body.includes(`value: ${value}`), `位置下拉缺少 ${value}`)
  }
  const catalog = fs.readFileSync(path.join(repoRoot, 'src/client/i18n-config.ts'), 'utf8')
  for (const key of ['config.ui.sidebarEntryPosition', 'config.ui.sidebarEntryPositionTop', 'config.ui.sidebarEntryPositionBottom', 'config.ui.sidebarEntryPositionHidden']) {
    assert.ok(catalog.includes(`'${key}'`), `i18n 目录缺少 ${key}`)
  }
})

if (failures > 0) {
  console.error(`\n${failures} 条失败`)
  process.exit(1)
}
console.log('\n侧边栏入口位置守门通过')
