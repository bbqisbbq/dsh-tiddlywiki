/**
 * 插件**自己**的退出收尾预算，以及一个「有界等待」原语（v0.36.3）。
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * DSH 桌面版安装更新时走的是这条链（0.2.2-rc.5 实测）：
 *
 *   shell: install() → beforeRestart() → backend.stop()
 *   host : { type: 'shutdown' } → running.shutdown.shutdown(0)
 *          → createProcessShutdown(dispose) → **5 秒**后 `process.exit(0)`
 *          → 发 `shutdown-complete` → 进程退出
 *   shell: 必须收到 `shutdown-complete` 且进程退出码为 0，否则
 *          `DesktopHostUncleanExitError` ⇒ 弹「未能安全停止任务，更新尚未安装」
 *
 * 也就是**整棵插件树的 dispose 必须在 5 秒内结束**（`dsh/src/process-shutdown.ts`
 * 的 `PROCESS_SHUTDOWN_TIMEOUT_MS`）。超时的后果不是"慢"，而是：更新装不上，
 * 而且宿主被强制 `process.exit` 后，插件**没来得及杀掉的 TW 子进程会留成孤儿**
 * （继续占端口、继续被面板连）。v0.36.2 及之前，多库用户必然踩到：退出路径按库
 * **串行**排干，而每次 `flushPendingWrites` 光节流窗就 ≥1.4s ⇒ 3 个库 ≈ 6s。
 *
 * THEREFORE 退出路径的三条硬约束（`scripts/verify-shutdown-budget.mjs` 守门）：
 *   1. **并行**收尾所有库（耗时 ≈ 最慢的那个，不是它们的和）；
 *   2. 退出时的排干是**有界快排干**：只等"探针落盘"这一段，不再等那一整个节流窗；
 *   3. 整体有**硬截止**：到点就 `forceKill` 剩余子进程并返回，绝不让 DSH 的
 *      5 秒兜底替我们做决定。
 *
 * 数值口径：最坏总耗时 = 启动竞速 400 + git 提交 600 + 全库收尾 2000 ≈ 3.0s，
 * 给同一棵树上其它插件留 2s。
 *
 * @module dsh-tiddlywiki/host/shutdown-budget
 */

/**
 * DSH 给整棵插件树 dispose 的宽限（`PROCESS_SHUTDOWN_TIMEOUT_MS`）。
 * 只作参照与守门上限——**这不是我们能改的值**。
 */
export const DSH_DISPOSE_GRACE_MS = 5_000

/** 全部知识库收尾（并行快排干 + 停子进程）的总预算。 */
export const SHUTDOWN_BUDGET_MS = 1_200

/** 收尾时单库快排干的预算（并行执行，所以不是总预算）。 */
export const SHUTDOWN_DRAIN_BUDGET_MS = 600

/** 收尾时那次 git 提交的预算（大仓库 `git add -A` 可能很慢，必须能放弃）。 */
export const SHUTDOWN_COMMIT_BUDGET_MS = 400

/** 收尾时等启动任务"看见 disposed"的预算（旧值是 3s，独自就吃掉大半宽限）。 */
export const SHUTDOWN_STARTUP_WAIT_MS = 200

/**
 * 收尾时**每一个辅助 effect disposer** 的上限（v0.36.6）。
 *
 * cordis 的 `fiber.dispose()` 会 await 插件注册的**每一个** effect disposer；它们
 * 与我们自己的 teardown effect 是**并列**的，所以任何一条卡住都会让整棵树超时——
 * 表现和"我们慢"一模一样（`exit 0` 且没有 `shutdown-complete`）。剪藏桥的
 * `server.close()` 就是这类：只要还有一个 keep-alive 连接没断，它就不结算。
 * 因此这里给每条辅助 disposer 一个硬上限，到点就放行。
 */
export const SHUTDOWN_EFFECT_BUDGET_MS = 300

/**
 * 等待一个 Promise 最多 `budgetMs`，返回它是否在预算内结算（结算含失败）。
 *
 * 不抛错：调用方几乎都处在 "进程马上就要没了" 的路径上，那里唯一有价值的
 * 语义是「继续往下走」。
 *
 * ⚠️ 计时器**故意不 `unref`**（v0.36.3 实测教训）：`unref` 之后，如果事件循环里
 * 只剩待结算的 promise（它们不撑住循环），Node 会直接空转退出，这条截止线永远
 * 不会触发 —— 表现是「守卫根本不存在」。而它的全部意义就是**必须**炸响；代价
 * 只是最坏情况下把进程多留 ≤2s，而这正是我们要的「有界」。
 */
export async function settleWithin(promise: Promise<unknown>, budgetMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const expire = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => { resolve(false) }, budgetMs)
  })
  const settled = promise.then(() => true, () => true)
  try {
    return await Promise.race([settled, expire])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
