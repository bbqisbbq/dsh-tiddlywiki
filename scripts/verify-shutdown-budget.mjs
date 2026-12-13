#!/usr/bin/env node
/**
 * 退出收尾预算的守门（v0.36.3）——零 TW、零文件系统、毫秒级。
 *
 * 为什么需要这个脚本
 * ------------------
 * DSH 桌面版「安装并重启」的真实链路是：shell 请求停宿主 → host 调
 * `shutdown.shutdown(0)` → `createProcessShutdown(dispose)` 给整棵插件树 **5 秒**
 * （`dsh/src/process-shutdown.ts` 的 `PROCESS_SHUTDOWN_TIMEOUT_MS`）→ 超时就
 * `process.exit(0)`，`shutdown-complete` 永远发不出去 → shell 抛
 * `DesktopHostUncleanExitError` → 弹「未能安全停止任务，更新尚未安装」。
 *
 * 也就是说：**插件退出慢 = 用户的桌面端更新永远装不上**，而且强制退出后没来得及
 * 杀掉的 TW 子进程会留成孤儿（继续占端口、继续被面板连）。这是一种静默到极点的
 * 故障：代码"看起来"没有任何错，日志里也只有一行超时警告。
 *
 * 所以下面这些**结构性**约束必须由脚本钉住，而不是靠注释里的自觉：
 *   1. 退出路径**并行**收尾所有库（耗时 = 最慢的，不是和）；
 *   2. 退出路径的排干是**有界快排干**（只等探针落盘，不等那一整个节流窗）；
 *   3. 整段收尾有**硬截止**，到点 forceKill，绝不把决定权交给 DSH 的 5s 兜底；
 *   4. 重启用路径（`restart()`/`drainStop()`）**不许**被顺手降级成快排干 ——
 *      铁律 #1 仍然是完整的（否则重启会丢写入）。
 *
 * 行为级用例在 `scripts/verify-wiki-farm.mjs`（并行 / 超预算强杀 / 默认快排干）。
 *
 *   node scripts/verify-shutdown-budget.mjs
 *
 * @module dsh-tiddlywiki/scripts/verify-shutdown-budget
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8')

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

/** 从源码里取一个 `export const NAME = <number>` 的值。 */
function constOf(source, name) {
  const match = new RegExp(`export const ${name}\\s*=\\s*([0-9_]+)`).exec(source)
  assert.ok(match !== null, `找不到常量 ${name}`)
  return Number(match[1].replaceAll('_', ''))
}

const budgetSource = read('src/host/shutdown-budget.ts')
const indexSource = read('src/index.ts')
const farmSource = read('src/host/wiki-farm.ts')
const instanceSource = read('src/host/wiki-instance.ts')
const flushSource = read('src/host/seeds-flush.ts')

// ── 预算本身 ────────────────────────────────────────────────────────────────
test('预算常量存在，且最坏总耗时给同一棵树上的其它插件留够余地', () => {
  const grace = constOf(budgetSource, 'DSH_DISPOSE_GRACE_MS')
  const total = constOf(budgetSource, 'SHUTDOWN_BUDGET_MS')
  const startup = constOf(budgetSource, 'SHUTDOWN_STARTUP_WAIT_MS')
  const commit = constOf(budgetSource, 'SHUTDOWN_COMMIT_BUDGET_MS')
  const drain = constOf(budgetSource, 'SHUTDOWN_DRAIN_BUDGET_MS')
  assert.equal(grace, 5_000, 'DSH 的宽限是 5s；这个值变了说明宿主行为变了，先核对 dsh/src/process-shutdown.ts')
  const worst = startup + commit + total
  assert.ok(worst <= grace - 1_000, `最坏 ${worst}ms 必须 ≤ ${grace - 1_000}ms（否则其它插件只剩不到 1s）`)
  assert.ok(drain < total, `单库排干 ${drain}ms 必须小于总预算 ${total}ms`)
  assert.ok(startup <= 1_000, `启动竞速 ${startup}ms 太长了：旧实现 3s 独自就吃掉大半宽限`)
  console.log(`      最坏总耗时 ${worst}ms（启动 ${startup} + 提交 ${commit} + 收尾 ${total}），DSH 宽限 ${grace}ms`)
})

// ── 宿主侧 teardown ────────────────────────────────────────────────────────
test('index.ts 的 teardown：有界启动竞速 + 有界提交 + 快排干并行收尾', () => {
  const start = indexSource.indexOf('dsh-tiddlywiki: host teardown')
  assert.ok(start > 0, '找不到 host teardown 的 effect')
  // effect 体：从最后一次 `ctx.effect(` 之前开始就够，取到文件末尾。
  const body = indexSource.slice(indexSource.lastIndexOf('ctx.effect(', start))
  assert.match(body, /SHUTDOWN_STARTUP_WAIT_MS/, '启动竞速必须用预算常量（旧实现硬编码 3s）')
  assert.doesNotMatch(body, /setTimeout\(r, 3_000\)/, '3s 的启动竞速必须消失（多库下它自己就吃掉大半宽限）')
  assert.match(body, /SHUTDOWN_COMMIT_BUDGET_MS/, 'git 提交必须有界（大仓库 git add -A 可长可短）')
  assert.match(body, /settleWithin\(/, '收尾必须有硬截止')
  assert.match(body, /disposeAll\(\{\s*drain:\s*'quick'/, '收尾必须以快排干调用 farm.disposeAll')
  assert.match(body, /SHUTDOWN_BUDGET_MS/, 'farm 收尾必须传总预算')
})

test('index.ts 的 teardown：release 顺序仍然是 先停实例 → 停 farm → 停提交层', () => {
  const start = indexSource.indexOf('dsh-tiddlywiki: host teardown')
  const body = indexSource.slice(indexSource.lastIndexOf('ctx.effect(', start))
  const disposeAllAt = body.search(/(?<!farm\?\.)disposeAll\(\)/)
  const farmAt = body.indexOf('farm?.disposeAll(')
  const reposAt = body.indexOf('repos.dispose()')
  assert.ok(disposeAllAt > 0, 'disposeAll()（插件级 disposer）必须仍在')
  assert.ok(farmAt > disposeAllAt, 'farm 收尾必须排在插件级 disposer 之后')
  assert.ok(reposAt > farmAt, '提交层收尾必须排在 farm 之后（最后一个写的可能来自 farm）')
})

// ── v0.36.6：退出时间线 + 辅助 disposer 上限 ────────────────────────────────
// 桌面端失败时的报错只说「exit 0, shutdown acknowledged false」，**不说是谁慢**；
// 而 dispose 抛异常时 DSH 会立刻 forceExit(0)，症状与超时一模一样。所以插件必须
// 自己留耐久时间线，并且任何一步都不许抛、不许无界等待。
test('teardown 会把每一步写进耐久时间线（否则失败时无法归因）', () => {
  const start = indexSource.indexOf('dsh-tiddlywiki: host teardown')
  const body = indexSource.slice(indexSource.lastIndexOf('ctx.effect(', start))
  assert.match(body, /createShutdownTrace\(/, 'teardown 必须开一条时间线')
  for (const step of ['start', 'startup-settled', 'commit-settled', 'plugin-disposers', 'farm-disposed', 'repos-disposed']) {
    assert.match(body, new RegExp(`trace\\.step\\('${step}'`), `缺少时间线节点 ${step}`)
  }
  assert.match(body, /trace\.done\(\)/, '跑完必须落下 done（这一条本身就是"我们没超时"的结论）')
  for (const guarded of ['startup-error', 'commit-error', 'plugin-disposers-error', 'farm-error']) {
    assert.match(body, new RegExp(`trace\\.step\\('${guarded}'`), `每一步都必须有 error 分支（异常 = 立刻 forceExit）`)
  }
  assert.ok(indexSource.includes("from './host/shutdown-trace.ts'"), 'index.ts 必须引入 shutdown-trace')
})

test('辅助 effect disposer 也有硬上限（剪藏桥 server.close 可被 keep-alive 拖住）', () => {
  const budget = constOf(budgetSource, 'SHUTDOWN_EFFECT_BUDGET_MS')
  assert.ok(budget > 0 && budget <= 1_000, `辅助 disposer 上限 ${budget}ms 必须很小`)
  const start = indexSource.indexOf('createClipSurface({')
  const body = indexSource.slice(start, start + 1_600)
  assert.match(body, /SHUTDOWN_EFFECT_BUDGET_MS/, '剪藏桥的 effect 必须带上限')
  assert.match(body, /settleWithin\(/, '必须用 settleWithin 兜住它')
  assert.match(body, /createShutdownTrace\(/, '辅助 disposer 也要留痕')
})

// ── farm：并行 + 硬截止 + 强杀 ─────────────────────────────────────────────
test('farm.disposeAll：Promise.allSettled 并行，且不许出现串行的逐库 await', () => {
  const start = farmSource.indexOf('async disposeAll(')
  assert.ok(start > 0, '找不到 farm.disposeAll')
  const body = farmSource.slice(start, farmSource.indexOf('\n  private record(', start))
  assert.match(body, /Promise\.allSettled\(/, '必须并行收尾（串行 = 每库相加，正是 6s 超时的根因）')
  assert.doesNotMatch(body, /for\s*\([^)]*\)\s*\{?\s*await this\.stopEntry\(/, '不许再串行 await stopEntry')
  assert.match(body, /settleWithin\(/, '必须有硬截止')
  assert.match(body, /forceKill\?\.\(\)/, '预算到点必须 forceKill 剩余子进程（否则孤儿占端口）')
  assert.match(body, /options\.drain \?\? 'quick'/, 'disposeAll 的默认必须是快排干')
})

test('farm.stopEntry：只有 full 才走 runtime.stop()，quick/none 交给 dispose 内部处理', () => {
  const start = farmSource.indexOf('async stopEntry(')
  const body = farmSource.slice(start, farmSource.indexOf('async disposeAll(', start))
  assert.match(body, /if \(drain === 'full'\) await runtime\.stop\(\)/, 'full 模式必须仍然跑完整排干（铁律 #1）')
  assert.match(body, /runtime\.dispose\(drain === 'full' \? \{\} : \{\s*drain,\s*drainBudgetMs:\s*options\.drainBudgetMs\s*\}\)/, '其它模式必须把 drain 意图交给 dispose')
})

// ── 实例：快排干是真的（且不碰重启路径）──────────────────────────────────────
test('WikiInstance.dispose({drain:quick})：有界排干 + 跳过节流窗 + 最后才杀子进程', () => {
  const start = instanceSource.indexOf('async dispose(')
  const body = instanceSource.slice(start, instanceSource.indexOf('/** Emergency child kill', start))
  assert.match(body, /options\.drain === 'quick'/, 'dispose 必须认 quick 模式')
  assert.match(body, /drainTimeoutMs:\s*options\.drainBudgetMs \?\? SHUTDOWN_DRAIN_BUDGET_MS/, '快排干必须带预算')
  assert.match(body, /skipThrottleWait:\s*true/, '快排干必须跳过节流窗（它是 ≥1.4s 的那一段）')
  const drainAt = body.indexOf('drainThenStop(')
  const killAt = body.indexOf('this.server.stop()')
  assert.ok(drainAt > 0 && killAt > drainAt, '排干必须在杀子进程之前（否则排干没有意义）')
})

test('重启路径没被顺手降级：restart()/drainStop() 仍然是完整两段排干', () => {
  const restart = instanceSource.slice(instanceSource.indexOf('async restart('), instanceSource.indexOf('async stop('))
  assert.doesNotMatch(restart, /skipThrottleWait/, 'restart() 不许跳过节流窗（会丢写入）')
  assert.doesNotMatch(restart, /drainTimeoutMs/, 'restart() 用默认 12s 预算')
  assert.doesNotMatch(instanceSource.slice(instanceSource.indexOf('async drainStop('), instanceSource.indexOf('async stop(')), /skipThrottleWait|drainTimeoutMs/)
})

test('flushPendingWrites：skipThrottleWait 在节流窗之前返回（不是把窗口缩短了事）', () => {
  const start = flushSource.indexOf('export async function flushPendingWrites(')
  const body = flushSource.slice(start, flushSource.indexOf('export function needsRestartAfterSeeds(', start))
  const skipAt = body.indexOf('options.skipThrottleWait === true')
  const throttleAt = body.indexOf('readSyncThrottleMs(')
  assert.ok(skipAt > 0, 'flushPendingWrites 必须认 skipThrottleWait')
  assert.ok(throttleAt > 0, '完整模式仍必须读节流窗')
  assert.ok(skipAt < throttleAt, 'skipThrottleWait 必须在读取节流窗之前返回')
  assert.match(flushSource, /drainTimeoutMs \?\? 12_000/, 'drainThenStop 的默认预算必须仍是 12s（重启路径不能被拖快）')
})

console.log(failures === 0 ? '\nSHUTDOWN BUDGET OK' : `\nSHUTDOWN BUDGET FAILED (${failures})`)
process.exit(failures === 0 ? 0 : 1)
