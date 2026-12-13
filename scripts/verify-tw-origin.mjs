#!/usr/bin/env node
/**
 * TW 嵌入地址的守门（v0.36.8，取代原来的"绝对孪生"守门）。
 *
 * 背景（为什么规则变了）
 * ----------------------
 * 桌面版把页面跑在 `dsh-app://app`。旧方案（v0.26.7–v0.36.7）让 iframe 指向
 * **宿主自己的** HTTP 代理（`http://127.0.0.1:<dsh-port>/dsh-tiddlywiki/tw/`），
 * 好让 TW 拿到 http 文档（否则 `tiddlywebadaptor.js` 的
 * `document.location.protocol.substr(0,4) === "http"` 门禁不注册同步适配器，
 * wiki 变只读）。
 *
 * DSH **0.3.0** 起这条路被堵死：`dsh-client-connection` 的请求信任围栏
 * （`api-request-trust.ts`）拒绝 `Sec-Fetch-Site: cross-site`，**对
 * `auth: 'anonymous'` 的路由一样回 403 `forbidden`**。实测：带
 * `Origin: dsh-app://app` 的请求 403，带自身 origin 的 200。
 *
 * 新规则：桌面端把 iframe 指向**该库 TW 子进程自己的回环 origin**
 * （`status.url` / `wikis[].url`）。那是另一个服务器（宿主不参与，无围栏），
 * 文档协议是 http（同步适配器正常加载），TW 的 REST 也与文档同源。
 *
 * 判据
 * ----
 *   ① http(s) 页面 → 相对代理路径（不跨源）；
 *   ② 非 http(s) 页面（桌面）→ 该库的直接 origin；
 *   ③ 仓库里**不许再有** `absoluteHostBase` / `twProxyAbsolute` / `twUrlAbsolute`
 *      这套旧孪生（反向断言，防止又被加回来）；
 *   ④ `/status` 的每库名册带 `url`，`/edit` 回 `twDirect`。
 *
 *   npx tsx scripts/verify-tw-origin.mjs
 *
 * @module dsh-tiddlywiki/scripts/verify-tw-origin
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { directTwUrlFor, resolveTwUrl, twProxyFor } from '../src/client/endpoints.ts'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8')

/**
 * 剥掉注释再断言：解释"为什么删掉旧孪生"的注释里必然会写出那些名字，
 * 不剥注释的反向断言会被自己的说明文字绊倒（本仓库的老教训）。
 */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

let failures = 0
await (async () => {})()
/** 每个用例前后都必须复原 location，否则后面的用例会串。 */
async function test(name, fn) {
  const real = globalThis.location
  try {
    await fn()
    console.log(`  ok  ${name}`)
  } catch (err) {
    failures++
    console.error(`FAIL  ${name}\n      ${err && err.message ? err.message : err}`)
  } finally {
    globalThis.location = real
  }
}

const setLocation = (protocol, origin) => { globalThis.location = { protocol, origin } }

await test('http(s) 页面：用相对代理路径，绝不跨源', () => {
  setLocation('http:', 'http://127.0.0.1:3080')
  assert.equal(resolveTwUrl('/dsh-tiddlywiki/tw/', 'http://127.0.0.1:19387/'), 'http://127.0.0.1:3080/dsh-tiddlywiki/tw/')
  setLocation('https:', 'https://box.example')
  assert.equal(resolveTwUrl('/dsh-tiddlywiki/tw/work/', 'http://127.0.0.1:19387/'), 'https://box.example/dsh-tiddlywiki/tw/work/')
})

await test('桌面（dsh-app:）：用该库 TW 子进程自己的回环 origin（不是宿主代理）', () => {
  setLocation('dsh-app:', 'dsh-app://app')
  assert.equal(resolveTwUrl('/dsh-tiddlywiki/tw/', 'http://127.0.0.1:51468'), 'http://127.0.0.1:51468')
})

await test('桌面但库里没有直接 origin（未运行）：退回相对路径，不留空白', () => {
  setLocation('dsh-app:', 'dsh-app://app')
  assert.equal(resolveTwUrl('/dsh-tiddlywiki/tw/', undefined), 'dsh-app://app/dsh-tiddlywiki/tw/')
})

await test('directTwUrlFor：多库按 id 取名册里的 url；单库用顶层 url', () => {
  const payload = {
    url: 'http://127.0.0.1:1111',
    wikis: [{ id: 'work', url: 'http://127.0.0.1:2222' }, { id: 'books' }],
  }
  assert.equal(directTwUrlFor(payload, 'work'), 'http://127.0.0.1:2222')
  assert.equal(directTwUrlFor(payload, 'books'), undefined, '没在跑的库没有 url')
  assert.equal(directTwUrlFor(payload, undefined), 'http://127.0.0.1:1111')
  assert.equal(directTwUrlFor(payload, 'nope'), undefined)
})

await test('twProxyFor：只有多库且点名时才加 <id>/ 后缀', () => {
  assert.deepEqual(twProxyFor('single', 'work', '/dsh-tiddlywiki/tw/'), { relative: '/dsh-tiddlywiki/tw/' })
  assert.deepEqual(twProxyFor('multi', undefined, '/dsh-tiddlywiki/tw/'), { relative: '/dsh-tiddlywiki/tw/' })
  assert.deepEqual(twProxyFor('multi', 'books', '/dsh-tiddlywiki/tw/'), { relative: '/dsh-tiddlywiki/tw/books/' })
})

// ── 源码级：旧孪生必须彻底消失，新通路必须存在 ──────────────────────────────
const sources = ['src/host/routes.ts', 'src/host/routes-session.ts', 'src/host/routes-session-summary.ts', 'src/host/http.ts', 'src/client/endpoints.ts', 'src/client/status-cache.ts', 'src/client/tw-frame.ts', 'src/client/note-widget.ts']

await test('旧的「绝对孪生」不许回来（absoluteHostBase / twProxyAbsolute / twUrlAbsolute）', () => {
  for (const rel of sources) {
    const text = stripComments(read(rel))
    for (const banned of ['absoluteHostBase', 'twProxyAbsolute', 'twUrlAbsolute']) {
      assert.ok(!text.includes(banned), `${rel} 里还残留 ${banned}`)
    }
  }
})

await test('/status 的每库名册带 url；/edit 回 twDirect', () => {
  const roster = read('src/index-routes.ts')
  assert.match(roster, /url: runtime\.server\.status\(\)\.url/, '名册每项必须带该库的直接 origin')
  const routes = read('src/host/routes.ts')
  assert.match(routes, /twDirect: deps\.server\(req\)\?\.status\(\)\.url/, '/edit 必须回 twDirect（弹窗编辑器用）')
})

await test('tw-frame 的两处 iframe 地址都经 directTwUrlFor（不再读宿主绝对基址）', () => {
  const frame = read('src/client/tw-frame.ts')
  const uses = frame.match(/resolveTwUrl\(bases\.relative, directTwUrlFor\(payload, wiki\)\)/g) ?? []
  assert.equal(uses.length, 2, `两处 iframe 装配都必须走 directTwUrlFor（实际 ${uses.length} 处）`)
  assert.match(frame, /twProxyFor\(payload\.mode, wiki, payload\.twProxy\)/, 'twProxyFor 不再接受绝对基址参数')
})

console.log(failures === 0 ? '\nTW EMBED ORIGIN OK' : `\nTW EMBED ORIGIN FAILED (${failures})`)
process.exit(failures === 0 ? 0 : 1)
