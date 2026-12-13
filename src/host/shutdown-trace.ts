/**
 * 退出收尾的**耐久**时间线（v0.36.6）。
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * 桌面版「安装并重启」失败时，shell 只给出一句
 * `Host did not complete graceful task teardown (exit 0, signal null,
 *  shutdown acknowledged false, graceful deadline exceeded false)` —— 它说明
 * **宿主以 0 退出却没发 `shutdown-complete`**，也就是 DSH 的 5 秒 dispose 兜底
 * （`dsh/src/process-shutdown.ts`）替我们做了决定，但**不说是谁慢**。
 * 宿主自己的 stderr 环形缓冲在 `stopping` 状态下不会落盘（走 update 路径时
 * 崩溃日志被刻意跳过），所以插件侧必须自己留下证据，否则只能靠猜。
 *
 * 时间线写到 `$DSH_HOME/dsh-tiddlywiki/shutdown-trace.jsonl`，每条都 `flush:true`
 * （进程被 `process.exit()` 立刻带走时也能活下来）。判读方法：
 *
 *   - 最后一条是 `done`            → 我们的收尾跑完了，超时在**别人**身上；
 *   - 停在某个 `step` 且没有 done  → 卡在那一步（例如 `plugin-disposers`）；
 *   - 出现 `*-error`               → 那一步抛了异常（DSH 会立刻 forceExit(0)，
 *                                    同样表现为「exit 0 且没有 ack」）。
 *
 * 开销：一次退出写 5–10 行、几 KB；文件超 128KB 自动清空（只看最近几次）。
 *
 * @module dsh-tiddlywiki/host/shutdown-trace
 */
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { dshHomePath } from '../sdk.ts'

/** 超过这个大小就清空：只保留最近几次退出，避免无限增长。 */
const MAX_TRACE_BYTES = 128 * 1024

export interface ShutdownTrace {
  /** 记一步（`elapsedMs` 是相对本次退出开始的毫秒数）。 */
  step(name: string, detail?: Record<string, unknown>): void
  /** 收尾真的跑完了（这一条本身就是结论）。 */
  done(detail?: Record<string, unknown>): void
}

function traceFile(): string | undefined {
  try {
    const file = dshHomePath('dsh-tiddlywiki', 'shutdown-trace.jsonl')
    mkdirSync(dirname(file), { recursive: true })
    return file
  } catch {
    return undefined
  }
}

/**
 * 开一条时间线。**永不抛错**：它跑在进程即将结束的路径上，诊断本身不能再制造故障。
 */
export function createShutdownTrace(label: string): ShutdownTrace {
  const startedAt = Date.now()
  const runId = `${startedAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const file = traceFile()
  const write = (record: Record<string, unknown>): void => {
    if (file === undefined) return
    try {
      if (statSync(file).size > MAX_TRACE_BYTES) writeFileSync(file, '')
    } catch { /* 文件还不存在（首次） */ }
    try {
      appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), label, runId, ...record })}\n`, { flush: true })
    } catch { /* best-effort：写不进去也不能影响退出 */ }
  }
  write({ event: 'start', pid: process.pid })
  return {
    step(name, detail) {
      write({ event: 'step', name, elapsedMs: Date.now() - startedAt, ...detail })
    },
    done(detail) {
      write({ event: 'done', elapsedMs: Date.now() - startedAt, ...detail })
    },
  }
}
