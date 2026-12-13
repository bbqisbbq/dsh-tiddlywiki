#!/usr/bin/env node
/**
 * 插件路由对浏览器可达性的守门（v0.36.7）。
 *
 * WHY：DSH **0.3.0** 起 `dsh-host-webserver` 给每条路由默认 `auth: 'required'`
 * （`WebRoute.auth` 文档 + `authPolicy()` 的 `auth ?? 'required'`）。宿主页面自带
 * Peer，所以它自己不受影响；**插件注册的路由**没声明策略时就从"匿名可读"变成
 * "要有 Peer"，浏览器里的 iframe / 普通 fetch 拿不到 Peer ⇒ 网页服务器直接回
 * 403 `forbidden`（升级到 0.3.0-rc.1 后「知识库」面板正中就显示了这四个字）。
 *
 * 判据（源码级，零依赖）：
 *   ① `src/host/routes.ts` 导出 `anonymousRoutes()`，且它**探测 `protocol`** 后才补
 *      `auth: 'anonymous'`（老宿主没有这个字段，不能硬塞未知属性）；
 *   ② `src/index.ts` 把 webserver **包一层**再交给路由装配（不许直接把宿主对象传下去）；
 *   ③ `src/index.ts` 里不许再出现 `webCtx.webServer.register(` / `.webServer` 直用。
 *
 *   node scripts/verify-route-auth.mjs
 *
 * @module dsh-tiddlywiki/scripts/verify-route-auth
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

const routesSource = read('src/host/routes.ts')
const indexSource = read('src/index.ts')

test('routes.ts 提供 anonymousRoutes()，并只对新宿主补 auth', () => {
  assert.match(routesSource, /export function anonymousRoutes\(/, '缺少 anonymousRoutes()')
  const body = routesSource.slice(routesSource.indexOf('export function anonymousRoutes('))
  assert.match(body, /'protocol' in/, '必须用 `protocol` 探测宿主版本（0.3.0+ 才有）')
  assert.match(body, /auth: 'anonymous'/, '必须补 auth: anonymous')
  assert.match(body, /if \(!supportsAuth\) return ws/, '老宿主必须原样返回（不塞未知属性）')
})

test('index.ts 把 webserver 包一层再注入路由（不许直传宿主对象）', () => {
  assert.match(indexSource, /anonymousRoutes\(/, 'index.ts 必须使用 anonymousRoutes()')
  const injectAt = indexSource.indexOf("ctx.inject(['webServer']")
  assert.ok(injectAt > 0, '找不到 webServer 注入段')
  const window = indexSource.slice(injectAt, injectAt + 800)
  assert.match(window, /const ws = anonymousRoutes\(/, 'ws 必须由 anonymousRoutes() 产出')
  assert.doesNotMatch(window, /const ws = \(webCtx as unknown as \{ webServer: WebServerFace \}\)\.webServer\n/, '旧的直传写法必须消失')
})

test('index.ts 里没有绕过包装的裸注册', () => {
  assert.doesNotMatch(indexSource, /webServer\.register\(/, '不许在 index.ts 直接 webServer.register(（会绕过 auth）')
  assert.doesNotMatch(indexSource, /webCtx\.webServer\b(?!\)\.webServer)/, '不许再直接访问 webCtx.webServer 的成员')
})

console.log(failures === 0 ? '\nROUTE AUTH OK' : `\nROUTE AUTH FAILED (${failures})`)
process.exit(failures === 0 ? 0 : 1)
