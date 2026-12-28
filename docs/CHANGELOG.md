# 版本记录

> **只记「这一版改了什么、为什么」，不写推演过程**。完整来龙去脉见 git log / [GitHub Releases](https://github.com/bbqisbbq/dsh-tiddlywiki/releases)；当前状态与踩过的坑见 AGENTS.md §2 与 wiki「dsh-tiddlywiki 事实总表」。

> **维护规则**：「最近版本」保持 8 条详细条目，新条目加在最上面；超过 8 条就把最老的一条压成历史表的一行。历史表一行只需说清「改了什么」，别把守门条数、行数对比这些过程数据抄进来。

## 最近版本（详细）

- **v0.36.12**（2026-12-28）：**对齐 DSH 0.4.0-rc.1** —— 放宽 `engines.dsh` 到 `>=0.2.1-rc.3 <0.5.0`，并修掉一处被 0.4.0 改签名后静默失效的 `sessionPersistence.list()` 读法（「工作模式」徽章此前恒为 null）。
- **为什么必须动 `engines.dsh`**：`dsh-app-boot` 的判定是 `semver.satisfies(运行版本, 范围, { includePrerelease: true })`。旧的 `<0.4.0` **能**放行 `0.4.0-rc.1`（所以这次桌面端升级后插件照常加载，看不出问题），但 `0.4.0` 正式版一发布就会被挡在门外 —— 宿主直接跳过 bundle、知识库入口整块消失。核对方法与 v0.36.5 一致（只读查 0.4.0-rc.1 的包与它自带的 `docs/upgrade-guide`）：
  - **升级指南逐条过**：0.3.0-rc.1 → 0.4.0-rc.1 的几十条里没有一条点名我们的挂点（`tools.register` / `systemPrompt.section` / `commands` / `skills` / `webServer` / `documentPreviews` / `contextMenus` / 9 个客户端座位）。点得到的迁移点都不落在我们身上：`transcript-width-variables` 的两个宽度变量我们**一个都没用**（全仓 grep `--dsh-chat-content-width` 零命中，样式只用 `--dsw-*` token）；`workspace-environment` 删的是 `Workspace.path` / `status()`，我们只用 `workspaceRegistry.create(path)` 的 `.id`；`session-search-service` 把全文搜索挪去 `ctx.sessionSearch`，我们调的是 `sessionQuery.readSession` / `traceSession`（0.4.0 仍在）；`new-file-preview-removal` 动的是 `ui-sidebar-documentpreview` 的 `newFilePreview` 配置，不是我们的 `documentPreviews.register`。
  - **逐服务核对 0.4.0-rc.1 真实契约**（`cordis_inspect` 的 Service 目录）：`tools.register` / `systemPrompt.section`（`AssembleContext.scope` 仍是 Agent —— 本次会话日志里插件注入的「本会话作用域：工作（work）」证明按会话取作用域仍工作）/ `commands.register` / `skills.register` / `webServer.register` 签名照旧；9 个客户端座位全部在宿主 161 条座位目录里（`verify-dsh-contract` 实跑 OK）；`contextMenus` 的 session 目标仍是 `{ sessionId, displayTitle }`；`documentPreviews` 仍由 `ctx.reflect.provide` 提供；`sessionController.list/create/prompt`、`agentPresets`、`permissionPresets`、`sessions` 均可用。
  - **真机冒烟**（0.4.0-rc.1 桌面端）：侧边栏三库入口、输入框左侧库选择器、快速笔记、会话「知识库」Tab、工具返回均正常；`/status`、`/agent/modes`、`/agent/sessions`、`/session/wiki`、`/session/summary` 实测 200 且内容正确。
- **修 `sessionPersistence.list()`（本版唯一代码缺陷）**：0.4.0 的 `SessionPersistenceSnapshot` 是 `{ header: SessionHeader, … }` —— `id` 与 `agentPreset` 搬进了 `header`，签名也从 `list(signal?)` 变成 `list(options?: { signal? })`。我们的结构面还写着扁平的 `{ id, agentPreset }` 并把 `AbortSignal` 直接当参数，`/dsh-tiddlywiki/agent/sessions` 于是对 240+ 个会话全部回 `agentPreset: null`（TW 侧「发送给 AI」选择器的工作模式徽章永远不显示，且没有报错）。现在两种形状都读（`header.id/agentPreset` 优先，旧扁平字段兜底）、两种签名都调，`scripts/selftest.mjs` 分别用 0.4 形状与旧形状各断言一次。
- **lock 同步**：`package-lock.json` 的 `engines.dsh` 还是 v0.36.5 之前的 `<0.3.0`（`verify-lock-sync` 不查 engines，所以一直没红）—— 这次随版本 bump 一起改成 `<0.5.0`。

- **v0.36.11**（2026-12-14）：**把「内置 = 兜底、自定义 = 覆盖」写成一条规则**（作者 2026-12-14 的口径）。此前这只是**顺序**（`prompt.extra` 追加在正文之后），从没有一句话说明后者是来覆盖前者的。
- **为什么必须说出来**：两处都写成强硬祈使句时模型没有依据判覆盖 —— 内置「**淘汰只由人决定**，别自行删除」vs 某库 extra 的「过期的wiki当删除则删除」，表现是各取一半，或干脆照着前一句不敢动。新块 `### 规则优先级`：`以上是默认约定（兜底）；本段末尾若还有用户追加的约定，两者冲突时**以追加的为准**。`
- **位置是有意义的**：它是**最后一个**治理块（`governanceBlocks()` 末尾）。排在中间会被读成"只覆盖它之前那几条"；排在 `extra` 之后则管不到自己前面的话。守门 `verify-prompt.mjs` 新增一条用例，三条断言分别钉住：声明在场 / 判据写成"以追加的为准" / 它在 `extra` **之前**且是最后一个治理块。
- **代价与理由**：slim 1441 → **1498**（+57，预算仍 1550）。本轮唯一一次"加回去"，买的是**所有**后续 extra 冲突的判据 —— 也说明 v0.36.10 那次去重与这条规则同向：重复内置规则不再是"保险"，而是给覆盖层掺水。
- **`prompt.override` 不走这条路**：它整段取代正文，本块因此不存在也不需要（用户已写全规则）。

- **v0.36.10**（2026-12-14）：**注入提示词去重（slim 1498 → 1441 字符），并把原本靠 profile 补丁删掉的重复表述收回到源头**。
- **删掉的两句（都只是复述工具 schema）**：① `tiddlywiki_get` 那句「超长会分页、按回执里的 offset 续读」—— 该工具的 description 与 `offset` 参数说明各写了一整遍（连 12000 / 80000 的上下限都有），提示词里这是第三遍；② `tiddlywiki_git_resolve` 的冲突处理把 `files` / `strategy` / `keep-local` / `keep-remote` 逐字又抄了一遍（与该工具 description 的 5-gram 覆盖 56%），现在只留 schema 表达不了的那一层 —— **顺序**：先 resolve，再 pull/sync。
- **`prompt.extra` 同步瘦身（本机三库）**：默认库那份 473 → **215**；只留 schema 与内置正文都没有的东西（标签方案 / 语法限定 / 分库指引），分层表里唯一独有的「已验证结论别另起旁注」压成一句。「个人」「书籍」两库只去掉与内置「时效与去重」重复的段落，各自的独有句子（该记什么、大 wiki 拆小）保留。**此前这些重复句是在 profile 的 `cordis.patch.yml` 里用 `stripPhrases` 逐条删的** —— 源头干净后那几条补丁应当退休，否则"下发文本改一半、补丁删一半"。
- **守门**：`verify-prompt.mjs` 的「委派的规则必须在 schema 里」新增两条（`offset`、`keep-local` 必须仍在 schema 里），并加反向断言（`超长会分页`、`files=[冲突文件]` 不得回到 slim）—— 从提示词删 ≠ 丢了。`SLIM_BUDGET` 不动：它守的是"别再长回工具手册"，不是逐字追着当前字数跑。
- **顺手修掉一条从 v0.36.9 起就红的 e2e**：`verify-seeds-admin.mjs` 还在拿**旧的绝对代理路径**（`TW_PROXY_PATH`）断言 `$:/config/tiddlyweb/host`，而 v0.36.9 已把 seed 值换成文档相对基址 `./` ⇒ `npm run verify`（以及 CI 的 `verify:e2e`、`prepublishOnly`）在 `force-all` 那一步必红。现在断言改引用同一个常量（`TW_WEB_HOST_RELATIVE`，由 `index.ts` 导出），下次再换基址不会又漏一处。

- **v0.36.9**（2026-12-14）：**修 0.36.8 引入的回归 —— 桌面端打开 wiki 报 `Sync error while processing save of '$:/StoryList': 404`**。
- **根因**：`$:/config/tiddlyweb/host`（TW 用它拼**所有** API URL）被 seed 成绝对路径 `/dsh-tiddlywiki/tw/<id>/`。这在"文档也由 DSH 代理提供"时成立（网页版），但 0.36.8 让桌面端 iframe 直连 **TW 子进程自己的 origin**，于是 TW 把保存请求拼成 `http://127.0.0.1:<twport>/dsh-tiddlywiki/tw/<id>/recipes/…` —— 子进程上没有这个路径 ⇒ 404（读得到、写不了）。
- **改法**：seed 值改成**文档相对基址 `./`**（`TW_WEB_HOST_RELATIVE`）。同一个值在两种嵌入下都正确：网页版文档在 `/dsh-tiddlywiki/tw/<id>/` → `./recipes/…` 仍走代理；桌面版文档在 `http://127.0.0.1:<port>/` → `./recipes/…` 直连子进程。`isOurProxyBase()` 同时把 `./` 认作"我们写的值"，老库升级时会被自动替换。
- **守门**：`selftest`、`verify-seeds-admin`、`verify-wiki-farm-boot` 的期望值同步改为 `./`（`verify-wiki-farm-boot` 的用例名也从「各自 /tw/<id>/」改成「文档相对」）。

- **v0.36.8**（2026-12-14）：**桌面端知识库面板的「一劳永逸」修法 —— 内嵌的 TW 改指向该库 TW 子进程自己的回环 origin，并把整套「绝对孪生」旧机制删干净**。
- **为什么 0.36.7 不够**：0.36.7 让插件路由声明 `auth: 'anonymous'`，无凭据请求确实 200 了，但桌面壳的页面源是 `dsh-app://app`，而 `dsh-client-connection` 的请求信任围栏（`api-request-trust.ts`）**在凭据之前**就按 `Origin` / `Sec-Fetch-Site` 判定，**连匿名路由也回 403 `forbidden`**（实测：`Origin: dsh-app://app` → 403；同源 Origin → 200）。同时 TiddlyWiki 的 `tiddlywebadaptor.js` 只在 `http(s)` 文档里注册同步适配器 —— 于是"指向宿主代理"必被围栏拦、"指向 dsh-app: 自身"必只读，两头都堵。
- **修法**：桌面端（页面非 http(s)）把 iframe 指向 **该库 TW 子进程自己的回环 origin**（`status.url` / 新增的 `wikis[].url`）：那是另一个服务器、宿主不参与（无围栏），文档协议是 http（同步适配器正常加载），TW 的 REST 与文档同源。http(s) 页面照旧用相对代理路径（同源、带鉴权、过 `isBlockedProxyTitle` 等守卫）。
- **清理（同时进行的去腐）**：删除 `absoluteHostBase()`、`twProxyAbsolute`、`twUrlAbsolute`、`twProxyAbsoluteBase` 这整套 v0.26.7 的「绝对孪生」——它是为绕开旧限制而生，现在既不必要也不可能工作。服务端少一个 URL 构造器与两处响应字段，客户端少一个 status 字段与三处取参。
- **守门**：`verify-tw-origin.mjs` 整体重写为「TW 嵌入地址」守门（5 条行为级：http 页面用相对、桌面用直接 origin、未运行退回相对、`directTwUrlFor` 名册择取、`twProxyFor` 后缀规则；3 条源码级：**反向断言**旧孪生不许回来（先剥注释）、`/status` 名册带 `url` 且 `/edit` 回 `twDirect`、`tw-frame` 两处 iframe 都经 `directTwUrlFor`）。`verify-frame-surface` / `verify-wiki-focus` / `selftest` 同步改判断依据。

- **v0.36.7**（2026-12-13）：**修「升级到 DSH 0.3.0-rc.1 后知识库面板打不开」——插件路由在 0.3.0 上默认要鉴权，浏览器拿不到 Peer 就被 403**（面板正中显示的就是宿主回的 `forbidden`）。
- **根因**：`dsh-host-webserver` 0.3.0 的 `WebRoute.auth` 文档写得很直白：「**Defaults to required**」，`authPolicy()` 里也是 `auth ?? 'required'`。宿主自己的页面走带 Peer 的连接所以一切正常；而**插件注册的路由**没声明策略时，就从 0.2.x 的"匿名可读"悄悄变成"必须有 Peer/凭据"——面板里的 iframe（`/dsh-tiddlywiki/tw/`）和普通 `fetch` 都没有 Peer ⇒ 网页服务器直接 `res.statusCode = 403; res.end('forbidden')`。整条链路没有异常、没有日志，只有那三个字母。
- **改法**：新增 `anonymousRoutes(ws)`（`src/host/routes.ts`），在 `index.ts` 里把 webserver **包一层**再交给路由装配：0.3.0+ 的宿主（用 `'protocol' in ws` 探测，鉴权插件读的就是它）每条路由都补 `auth: 'anonymous'`，0.2.x 老宿主原样返回、不塞未知属性。**这与 0.2.x 的行为完全对齐**（那时压根没有宿主鉴权），而我们的写路径本来就有自己的同源 / `x-requested-with` 守卫（`rejectCrossSiteWrite`）。
- **守门**：新增 `scripts/verify-route-auth.mjs`（进 `verify:unit`，3 条：`anonymousRoutes` 必须探测 `protocol` 后才补 `auth` 且老宿主原样返回；`index.ts` 必须经它包装；`index.ts` 里不得再有绕过包装的裸注册）。
- **给同类的教训**：0.3.0 起**任何**第三方插件的 HTTP 路由都要自己声明 `auth`，否则浏览器一律 403。`dshmarket@1.88.1` 的市场页同样打不开，原因相同、需要它自己修（我们不动 registry 装的副本）。

- **v0.36.6**（2026-12-13）：**给退出收尾装上"归因时间线"，并把我们这半边再压到 1.8s**（v0.36.3 的修复在作者的机器上仍不够：重试后依旧报同一条失败）。
- **这次的报错原文**：`desktop update: Host did not complete graceful task teardown (exit 0, signal null, shutdown acknowledged false, graceful deadline exceeded false)`。读法：宿主**以 0 退出**、没被信号杀、10 秒内退出（`graceful` 为 true），但**从未发出 `shutdown-complete`**。这条签名只对应 DSH 的两个分支：① `createProcessShutdown` 的 **5s 兜底**到点 `process.exit(0)`；② **某个 disposer 抛异常** ⇒ 同一函数立刻 `forceExit(0)`。两者症状完全一样，而宿主在 `stopping` 状态下**不写崩溃日志**，所以插件侧过去无法自证。
- **新增耐久时间线**：`$DSH_HOME/dsh-tiddlywiki/shutdown-trace.jsonl`（`flush:true`，`process.exit()` 也留得下），逐步记录 `start → startup-settled → commit-settled → plugin-disposers → farm-disposed → repos-disposed → done`，每步都有 `*-error` 分支。**判读**：最后一条是 `done` ⇒ 我们的收尾跑完了（超时在别的插件）；停在某步 ⇒ 卡在那；出现 `*-error` ⇒ 那步抛了。文件超 128KB 自动清空。
- **我们这半边再收紧**：总预算 2000 → **1200ms**，启动竞速 400 → **200ms**，git 提交 600 → **400ms**，单库快排干 1000 → **600ms**（最坏 ≈1.8s，给同一棵树上的其它插件留 3.2s）。
- **补上一个真实的漏点**：cordis 的 `fiber.dispose()` 会 await 插件注册的**每一条** effect disposer，它们与我们自己的 teardown effect 是**并列**的——剪藏桥的 `server.close()` 只要还有一个 keep-alive 连接没断就不结算，整棵树于是超时，而报错只会说"没有 ack"。现在**每一条辅助 disposer 都套上 `SHUTDOWN_EFFECT_BUDGET_MS`（300ms）硬上限并留痕**。
- **每一步都 try/catch**：任何一步抛异常都会让 DSH 立刻 `forceExit(0)`（症状与超时相同），所以收尾链路里**不允许有裸露的 await**。
- **守门**：`verify-shutdown-budget.mjs` 8 → **10 条**（新增「时间线节点齐全 + 每一步都有 error 分支」「辅助 disposer 有上限且留痕」）。

- **v0.36.5**（2026-12-13）：**把 `engines.dsh` 放宽到 `>=0.2.1-rc.3 <0.4.0`**，让插件能留在 DSH **0.3.x** 上（作者要在 0.3.0-rc.1 上验证「桌面端安装更新」的修复，而上界 `<0.3.0` 会让插件被宿主直接跳过、知识库入口消失）。
- **核对方法（只读，逐项查 0.3.0-rc.1 的 npm 包与它自带的升级指南）**：
  - **工具注册**：`@deepseek-ai/dsh-tools@0.3.0-rc.1` 的 `ToolsService` 仍 `implements ToolRegistry`，`register(tool: ToolDefinition): () => void` **签名不变**（`lib/types/index.d.ts:77`）。被移除的只是 `register(tool, { when })` 这类**条件注册** API 与 `resolve()/executable()/definitions()/schemas()`——我全仓 grep 过：我们从没调用 `tools.get/getAll/execute/setRoot`，只用 `register`，**零影响**。
  - **客户端座位**：在 0.3.0-rc.1 的 `dsh-client-ui-{settings,conversation,sidebar-right,tool,chat}` 包里逐个 grep，我们用的 9 个座位**全部仍在**（`settings.section`、`settings.section.icon`、`conversation.input.dock/left`、`conversation.view`、`sidebar.right.pane.tab`、`sidebar.right.tab.document`、`tool.call.toolview`、`conversation.chat.markdown.fence`）；`ctx.documentPreviews` / `ctx.contextMenus` 在 0.3.0-rc.1 文档里仍被描述为现役服务。
  - **engines 判定**：0.3.0-rc.1 的 `dsh-app-boot/src/plugin-compatibility.ts` 逻辑与 0.2.2 一致（`semver.satisfies(…, { includePrerelease: true })`），`<0.4.0` 能覆盖 `0.3.0-rc.1`。
  - **官方升级指南**：0.2.2-rc.5 → 0.3.0-rc.1 之间 30 余条（`docs/upgrade-guide`）**没有一条**点名我们要用的挂点（`tools.register` / `systemPrompt.section` / `commands` / `skills` / `webServer` / `documentPreviews` / `contextMenus` 座位），涉及的 `tool-registry-roots` / `react-19` / `hoc children` / `useTheme` / `responsive-document props` 等条目都不落在我们手工构造的用法上。
- **仍然存在的风险（写在明处）**：客户端跑在宿主提供的 **React 19** 上（我们 `deps.neverBundle: ['react']`，不打包副本；组件都是函数组件，不用 `ReactDOM.render`/`defaultProps`，但**没有在 0.3.x 上做过真机 UI 冒烟**）。所以 0.3.x 第一次装上后请把知识库面板、设置页、工具卡、`.tid` 预览各点一遍。
- **为什么不直接等宿主放宽**：`engines.dsh` 是宿主的硬门，被跳过时用户只看到一行 warning、知识库整个消失——比"可能有个别 UI 小问题"更糟。

## 历史版本（一句话，167 条，新的在上）

| 版本 | 日期 | 变更 |
|---|---|---|
| v0.36.4 | 2026-12-13 | 只抬版本号（v0.36.3 被 npm 暂存收走；事后实测只是处理延迟、版本未被烧掉；发版判据是 registry 上 tarball 可见）|
| v0.36.3 | 2026-12-13 | 修「桌面端每次安装更新都失败」：退出收尾超出 DSH 给整棵插件树的 5s dispose 宽限 ⇒ `disposeAll()` 改并行 + 退出走有界快排干 `dispose({drain:'quick'})` + 硬截止，自限 ≤1.8s（预算常量集中在 `shutdown-budget.ts`）|
| v0.36.2 | 2026-12-09 | 修侧边栏入口掉到侧边栏末尾（rc.5 把新建会话按钮包进 `.newSessionRow`，`nextElementSibling` 恒 null）+ 新增 `ui.sidebarEntryPosition`（top/bottom/hidden，非法值按 top）|
| v0.36.1 | 2026-12-01 | 注入提示词的「先查再答」重写成无条件「第 0 步：先搜 wiki 再动手」（旧措辞只在提问式请求上生效，实测首调即 wiki 比例掉到 4%）|
| v0.36.0 | 2026-11-16 | 对齐 DSH 0.2.2-rc.3：消息内 `tid`/`tiddlywiki` 代码块就地渲染（`conversation.chat.markdown.fence`），并修 `verify-dsh-contract` 的座座位目录解析假绿 |
| v0.35.1 | 2026-11-13 | 代码审计修复批次（48 项）：render 命名空间封锁、写侧守卫、`ConfigStore` 缓存、会话作用域唯一临时名、`WikiServer` 启动竞态、设置页基线刷新等 |
| v0.35.0 | 2026-11-06 | 对齐 DSH 0.2.2-rc.1 的契约审计与两批落地（engines 加上界、插件卡元数据、`settings.section.icon`、会话右键「绑定本会话知识库」、`verify-dsh-contract` 假绿修复）|
| v0.34.1 | 2026-11-06 | `tiddlywiki_search` 支持纯标签筛选（issue #1：此前崩 `reading 'split'`、修掉后又被空 query 判成 0 条、回执还把 `undefined` 交回宿主）|
| v0.34.0 | 2026-10-27 | 移除「发布到微信公众号」整块（三条 /wechat/* 路由 + wechat.* 配置 + opencli spawn 链 + 随之没人用的 seed gate 机制），已写进 wiki 的内容不代删 |
| v0.33.4 | 2026-10-26 | 四路只读审计修复批（trashbin 恢复丢标签、写侧缺 isBlockedProxyTitle、MutationLock.end() 无所有权校验、多库链接正则漏 /tw/<id>/、一堆确定缺陷与死代码）|
| v0.33.3 | 2026-10-26 | `.tid` 预览改为先看内容：新增 `summarizeTid()` 只单列 title/tags/时间，机械字段折进「另外 N 个字段」；实现名改成「真 TiddlyWiki 渲染」以便在宿主的实现选择菜单里认出来 |
| v0.33.2 | 2026-10-26 | `.tid` 预览仍不生效的真因是**加载顺序**：抢在 `documentPreviews` 服务出现前 `ctx.get` 只拿到 undefined，改为 250ms×40 短轮询 + 逐步诊断日志 |
| v0.33.1 | 2026-10-26 | `.tid` 预览真正生效：正文改成按 `key` 注册（写成 `id:` 会静默退化成内置纯文本），priority/title/wrap/pages 四个形状照抄宿主 |
| v0.33.0 | 2026-10-26 | 客户端文案目录注册进宿主 locale 服务（宿主优先、本地表兜底）；目录仍只有一份 |
| v0.32.0 | 2026-10-26 | 新增 `.tid`/`.tiddler` 侧栏预览（元数据 + 正文成对注册，正文走 `/render` 净化管道换成真 TW 渲染；绝不白屏） |
| v0.31.1 | 2026-10-26 | 新增 `tiddlywiki_export`（笔记落盘：md/tid/json，同名拒绝覆盖、系统条目拒绝）+ 工具数 16→17 |
| v0.31.0 | 2026-10-26 | 对齐 DSH 0.2.1 的改造（选库入口搬到 `conversation.input.left`、`verify-dsh-contract`、`get` 分页、16 个工具补 `output.schema`、skill 走 `ctx.skills.register`、新增 `/note` 命令、提示词加「先查再答」「时效与去重」） |
| v0.30.65 | 2026-10-09 | 新增 tiddlywiki_replace 工具（笔记正文局部替换） |
| v0.30.63 | 2026-10-09 | 默认提示词把「笔记内引用」与「聊天引用」拆成两条链接规则；`config.prompt.override` 设置页说明勘误 |
| v0.30.62 | 2026-10-09 | 第二轮审查三类修复（回收站两种格式合并 / `git_sync`·`git_resolve` 改用会话作用域目录 / 剪藏目标库没在跑改 503 点名）+ 提示词 −14% |
| v0.30.61 | 2026-10-09 | 修 tiddlywiki_trash list 少报一条 —— TW 给块级片段的首元素套 <p> |
| v0.30.60 | 2026-10-09 | 修 v0.30.59 的 tiddlywiki_trash 静默谎报「回收站是空的」 |
| v0.30.59 | 2026-10-09 | 软删除改为「跟着 wiki 已有的回收站机制走」；同时把一条会误导人的注释改成实测事实 |
| v0.30.58 | 2026-10-09 | tiddlywiki_git_sync 不再要求显式配 git.remote —— 配置为空时回落到该库所在仓库自己的 origin |
| v0.30.57 | 2026-09-30 | 给 AGENTS.md 的注入预算装上守门 |
| v0.30.56 | 2026-09-30 | AGENTS.md 的 wiki 指针现在有守门了 |
| v0.30.55 | 2026-09-30 | 把新守门接进 prepublishOnly + 修 verify-all 的收尾 |
| v0.30.54 | 2026-09-30 | 铁律 #12 终于有了执行者 —— 范围本身一致 |
| v0.30.53 | 2026-09-30 | 让「本地全绿 = 可以提交」这条等式真正成立 |
| v0.30.52 | 2026-09-30 | 新增 `verify:sync` —— `lib/` 与 `src/` 的同步此前只有 CI 查（全仓唯一「本地全绿、CI 才红」的类别） |
| v0.30.51 | 2026-09-30 | 把「barrel 公共面」从人肉纪律变成机器棘轮 |
| v0.30.50 | 2026-09-30 | index.ts 724 → 674：拆出自举阶段 `index-startup.ts` |
| v0.30.49 | 2026-09-30 | 修 v0.30.48 引入的真缺陷 + 补「barrel 公共面」守门 |
| v0.30.48 | 2026-09-30 | index.ts 955 → 724：拆出路由 / admin 装配 `index-routes.ts` |
| v0.30.47 | 2026-09-30 | note-widget 588 → 573：拆出底栏 `note-widget-foot.ts` |
| v0.30.46 | 2026-09-30 | note-widget 615 → 588：拆出上传接线 `note-widget-upload-ui.ts` |
| v0.30.45 | 2026-09-29 | note-widget.ts 拆分第四轮 —— 抽出「保存 / 在 TW 中编辑」整组（677 → 615 行），并在同一轮 —— 其余守门一条都不用改 |
| v0.30.44 | 2026-09-29 | note-widget 750 → 677：拆出草稿生命周期整族（两个状态跟着函数走） |
| v0.30.43 | 2026-09-29 | note-widget 817 → 750：拆出卡片定位与拖动 `note-widget-placement.ts`；顺手修 7 处写错版本号的注释 |
| v0.30.42 | 2026-09-29 | index.ts 1036 → 955：拆出纯配置面 `index-config.ts`（先切纯的那半边） |
| v0.30.41 | 2026-09-29 | note-widget.ts 拆分第一轮 —— 抽出两片，993 → 817 行 —— 守门同步三处（都是"钉语义不钉排版"） |
| v0.30.40 | 2026-09-29 | tw-frame.ts 内核抽出 tw-frame-hash.ts —— 关键设计：只读状态用访问器传，不改名；守门同步 |
| v0.30.39 | 2026-09-29 | tw-frame 状态合并第二片：`pendingHash` / `wikiSwitchPending` 进 `surfaceState`（行为零变化） |
| v0.30.38 | 2026-09-29 | tw-frame.ts 内核：第一步「状态合并」起手 —— 为什么不是"直接抽取"；先量爆炸半径再动手 |
| v0.30.37 | 2026-09-29 | 给 v0.30.36 补上缺的那条行为守门 |
| v0.30.36 | 2026-09-29 | 补完 v0.30.35 的另一半：未知变化 ⇒ 保守重启该仓库下的全部库 —— 仍未加行为守门 |
| v0.30.35 | 2026-09-29 | `pull` 的 diff 失败不再被当成「没有变化 ⇒ 不重启任何库」（本版修「不再沉默」那一半） |
| v0.30.34 | 2026-09-29 | 把三个「手动浏览器守门」写进文档 |
| v0.30.33 | 2026-09-29 | ConfigStore 的写路径：核实后决定「不改」，并把理由写具体 |
| v0.30.32 | 2026-09-29 | 给「共享写策略」补上调用点守门 |
| v0.30.31 | 2026-09-29 | 把「共享写策略」的例外清单写进代码与铁律 |
| v0.30.30 | 2026-09-29 | $:/language 的条件写入改走共享写策略 |
| v0.30.29 | 2026-09-29 | wechat-publish.ts 拆出「契约层」 —— 先核实再动手 |
| v0.30.28 | 2026-09-29 | tw-frame.ts 拆出「公共 API 层」 —— 先证明了无环才动手；两处 tabLabel 直接读改成 getTabLabel() |
| v0.30.27 | 2026-09-29 | seeds.ts 拆出「注册表装配层」 —— 分界线是「策略 vs 编排」；依赖方向单向；搬迁手法升级为「编译器驱动」 |
| v0.30.26 | 2026-09-29 | 补上 v0.30.22 漏掉的用户文档 |
| v0.30.25 | 2026-09-29 | admin-routes.ts 拆出最后两条业务路由 —— 依赖面这次是「按代码生成」而不是手抄；两次自我纠错值得记下来 |
| v0.30.24 | 2026-09-29 | admin-routes.ts 再拆出「状态 / 插件·主题·语言」那一组 |
| v0.30.23 | 2026-09-29 | 核实后把一条审计假阳性（两条看似冗余的 id 正则）就地钉死 |
| v0.30.22 | 2026-09-29 | 修 tiddlywiki_attach 把文本文件存成 base64 |
| v0.30.21 | 2026-09-29 | 修掉剪藏桥「同一秒内连剪两次会撞名」 |
| v0.30.20 | 2026-09-29 | admin-routes.ts 再拆出「一次性预置（seed）」那一组 —— 为什么这一组值得单独出去 |
| v0.30.19 | 2026-09-29 | admin-routes.ts（746 行）拆出「知识库列表 / 位置」那一组 —— 「什么都没丢」的证据 |
| v0.30.18 | 2026-09-29 | src/host/session-summary.ts（633 行）拆出扫描层 —— 顺手纠正速查表里的一个错；搬迁纪律；"什么都没丢"的证据 |
| v0.30.17 | 2026-09-29 | 公众号三条路由补上「已登记但没在跑 → 503 点名」+ 铁律「行尾必须 LF」终于有了执行者 —— 过程中揪出一处静默的仓库不一致 |
| v0.30.16 | 2026-09-29 | 数值配置项的「同一组数字」收成一条通用守门 |
| v0.30.15 | 2026-09-29 | 就绪窗口的上下界收成「唯一来源」+ 一条反向验证过的守门 |
| v0.30.14 | 2026-09-29 | 客户端 i18n 全量落地 + `tool-views.ts` 拆成 7 个模块 + 设置页重启后顺手重载面板 |
| v0.30.13 | 2026-09-29 | 客户端 i18n 收尾（第 3 条裁定，283 键 / 20 个文件已转，只剩 3 个） —— 顺手修掉三处语言相关的真缺陷；守门同步 |
| v0.30.12 | 2026-09-29 | 两个真缺陷 + 三条新守门 —— tiddlywiki_append 的 heading 会把 Markdown 图片当成标题；变更锁只覆盖了一半 |
| v0.30.11 | 2026-09-29 | 客户端 i18n 继续推进（283 键 / 20 个文件已转）+ 守门解析器加固 |
| v0.30.10 | 2026-09-29 | routes.ts 拆分第 3 步（笔记组）+ 修掉 /upload 的多库 URL 缺陷 —— 顺手修的真缺陷 |
| v0.30.9 | 2026-09-29 | routes.ts 拆分（第 5 条裁定）—— 两步纯搬迁/工厂抽取，行为零变化 —— 守门铺路的第三处 |
| v0.30.8 | 2026-09-29 | 给 routes.ts 的拆分铺路：两处守门改成按模块族读 |
| v0.30.7 | 2026-09-29 | `tools-notes.ts` 683 → 14 行 barrel：七个工具工厂按职责搬进 `tools-notes-{write,structure,lifecycle}.ts` |
| v0.30.6 | 2026-09-29 | 客户端 i18n 层落地 —— 唯一入口；目录按区域分片；语言来源是同一个 uiLanguage |
| v0.30.5 | 2026-09-29 | `git_sync` 改为同步「所有可同步的库」：按仓库去重、逐仓库独立成败、回执逐仓库标注 |
| v0.30.4 | 2026-09-29 | 剪藏桥「不做认证、对任意页面开放」的姿态落地（只拒 `$:/` 系统命名空间）+ 守门加固 |
| v0.30.3 | 2026-09-29 | `clip-bridge.ts` 574 → 414：payload 层独立成 `clip-bridge-payload.ts` |
| v0.30.2 | 2026-09-29 | `routes-session.ts` 632 → 274：432 行的 `createSessionRoutes()` 按族拆成两条工厂 |
| v0.30.1 | 2026-09-29 | 纯搬迁：`styles.ts` 945 → 47 行（CSS 进 `styles-css.ts`）、剪藏桥出 SSRF 层、seeds 出排干层 |
| v0.30.0 | 2026-09-29 | 第二轮全面审计修复（`get` 漏密钥命名空间守卫 / 剪藏桥可写系统命名空间 / `bridge.wiki` 运行期恒被丢掉 / `git_sync` 排干是空守护） |
| v0.29.0 | 2026-09-29 | 只读审计修复（快速笔记 native 路径不解析目标库 / 已登记未运行的库静默回落默认库 / 两处裸 `server.restart()` / 提示词 −47%） |
| v0.28.14 | 2026-09-29 | 修「点击切换知识库感觉会卡那么一下」 —— 先量再改；两段来源分开处理；侧边栏不再重复打 /status |
| v0.28.13 | 2026-09-29 | 修「左侧多 wiki 入口有时候要点两次才能切到对应的库」 —— 顺带修好一个长期红着没人看的守门 |
| v0.28.12 | 2026-09-29 | 「默认库」不再是一个名字：哪里都直接用被设为默认的那个库的真实显示名 —— 会话选择器；快速笔记「写入」目标；设置页剪藏目标 |
| v0.28.11 | 2026-09-29 | 卡片「在 TW 打开」跳错库 + 新会话出现两个选择器；README 不再放版本记录 |
| v0.28.10 | 2026-09-28 | 修「图标弹层出现在设置弹窗后面、被遮挡」 —— 根因是层级用错了数；顺带补 styles.ts 模板串守门；这条守门的第一版是错的，值得单独记 |
| v0.28.9 | 2026-09-28 | 修「点击图标没有正常弹出」 —— 守门为什么没拦住（本版最重要的部分）；新守门（双向）；新守门当场抓出第二处漏写 |
| v0.28.8 | 2026-09-28 | 多库第五批反馈（12 条一次做完）+ 拆大文件 —— 图标选择器接上 DSH 官方图标系统；修「选了图标立刻变回默认」；多库下设置页按作用域分页 |
| v0.28.7 | 2026-09-28 | 会话知识库选择器改成与「快速笔记」同一行 + 单库专属配置项不再在多库下出现 —— 选择器"没和对话框对齐"；「侧边栏 TW 入口显示名称」在多库下不该出现 |
| v0.28.6 | 2026-09-28 | 修两个多库界面的真机报障 —— 「插件管理 / 主题管理 / 语言包 / 初始化」看起来是混在一起管理的；左侧入口点一个却三个都高亮 |
| v0.28.5 | 2026-09-28 | 修「多库模式下侧边栏多出一个没有库名的 TiddlyWiki 入口」 |
| v0.28.4 | 2026-09-28 | 每库自定义图标 + 修「右键菜单切库后选中项不更新」 —— 右侧「知识库」菜单的选中项停在旧值；每个库的入口图标可自定义 |
| v0.28.3 | 2026-09-28 | 三个真机报障 + 插件说明补「多库 / 升级」两节 |
| v0.28.2 | 2026-09-28 | 设置页去掉重复的「知识库位置」 |
| v0.28.1 | 2026-09-28 | 修「拆库 skill 在 wiki 启动慢 / 起不来时永远装不上」+ 快速笔记的目标库可切换（R7） —— 真实事故；R7 快速笔记目标 |
| v0.28.0 | 2026-09-28 | 多知识库 |
| v0.27.0 | 2026-09-28 | 重新定位：从「AI 记忆工具」改写成「你和 Agent 共用的本地文档中心」——纯元数据 + 文档发布，运行时行为零变化 |
| v0.26.7 | 2026-09-26 | 修「DSH 桌面版里 TW 面板没有『添加条目』按钮」——嵌入式 TW 被渲染在自定义 scheme 上，于是它根本没有同步器 |
| v0.26.6 | 2026-09-26 | 修 tiddlywiki_append 的 heading 在 CRLF 笔记上完全失效、且静默回退到文末 |
| v0.26.5 | 2026-09-23 | 修 P0：fields 参数被按字符拆成几十个垃圾字段 |
| v0.26.4 | 2026-09-23 | 修「发送给 Agent」因配置被浏览器自动填充而 404 + 设置页文本框防自动填充 |
| v0.26.3 | 2026-09-23 | 修正 starter-docs 教程里一处技术性错误说法 |
| v0.26.2 | 2026-09-22 | catalog 标题不再用目录名推导（`codemirror-fullscreen-editing` 的真名不同） |
| v0.26.1 | 2026-09-22 | 修 P0：设置页插件/主题/语言的勾选框全部显示为「未勾选」，且误点「应用」会把启动清单整个清空 |
| v0.26.0 | 2026-09-22 | 修「设置页插件管理与 TW 实际状态对不上」——两套真相源不再互相说谎 |
| v0.25.1 | 2026-09-21 | 修「回复流里的 wiki 链接点了打不开」 |
| v0.25.0 | 2026-09-20 | 第五轮代码审计修复（只留 `/render` title 分支 `{{…}}` 转写一条，判定单机可接受） |
| v0.24.2 | 2026-09-20 | 修「$:/language 每次 dsh web 启动都被无条件重写 → 两台机器每次 pull 都冲突」 |
| v0.24.1 | 2026-09-20 | 修「重启/停止 TW 的四个路径里有三个没排干 syncer 队列」——一类静默丢写入的缺陷 |
| v0.24.0 | 2026-09-20 | 三处「Agent 读写 wiki 的规矩」按用户要求改进 + 一个 lint 误报修复 |
| v0.23.5 | 2026-09-18 | 修 15 处审计缺陷（最重：`delete` 先删条目后读回收站索引 ⇒ 未进索引的永久孤儿） |
| v0.23.4 | 2026-09-18 | 三处硬化，全部来自 v0.23.3 上线当天暴露的真实事故 —— 提交前拦冲突（数据安全）；配置解析失败拒绝写（数据丢失）；adapter 版本校验 |
| v0.23.3 | 2026-09-18 | TW 笔记工具栏新增「发布到公众号」按钮 —— 标题不进 argv；任务化而非同步请求；可选功能默认不打扰 |
| v0.23.2 | 2026-09-17 | 多图发布命令 publish-note-imgs + 发布策略定为「到草稿箱为止」 |
| v0.23.1 | 2026-09-17 | 新增 wechat-setup seed——「微信公众号发布指南」也随插件分发 |
| v0.23.0 | 2026-09-17 | 新增「发布到微信公众号」+ 发布元数据 |
| v0.22.10 | 2026-09-17 | 修「写入丢失 created/modified，新笔记在按修改时间排序的页面上沉到最后一名」 |
| v0.22.9 | 2026-09-16 | 修「TiddlyWiki 编辑者署名被静默清空」 |
| v0.22.8 | 2026-09-15 | 第六轮代码审计修复 —— 数据丢失（P0）；设置页超时（P0）；净化器崩服务 |
| v0.22.7 | 2026-09-14 | 设置页「预览注入文本」改为按表单当前值渲染 |
| v0.22.6 | 2026-09-14 | 修「快速笔记」两处用户实测报障 —— 原生编辑弹窗里删掉笔记后，弹窗变永久白板、再点「快速笔记」也回不来；card 模式底部操作条把按钮文字压成两行 |
| v0.22.5 | 2026-09-14 | 修「大知识库冷启动被误判为启动失败」 |
| v0.22.4 | 2026-09-13 | 重构：把 TW frame 的生命周期收敛成唯一一份实现 |
| v0.22.3 | 2026-09-12 | 客户端审计修复（`iframe` 空 `src` 被当成合法地址使用 / 主题「活动」单选等） |
| v0.22.2 | 2026-09-12 | 修「主题汇总页·模板」seed 内容被渲染成几千遍重复 |
| v0.22.1 | 2026-09-11 | 修首页「快速记笔记」创建出的条目日期时间错误 |
| v0.22.0 | 2026-09-11 | 设置页运行期切换知识库位置 + seed 文档「过期」检测 + 一个隐藏很久的数据丢失竞态 |
| v0.21.0 | 2026-09-11 | 注入提示词改为「默认精简 + 可配置 + 不再过期」 —— 保存后无需重启 dsh web |
| v0.20.1 | 2026-09-11 | 修复「覆盖已有条目时内容类型被静默重置」 |
| v0.20.0 | 2026-09-11 | 第四轮代码审计修复（`/render` 未拦插件命名空间 ⇒ 可读出配置与 token 等） |
| v0.19.5 | 2026-09-11 | 第三轮代码审计修复（`attach` 不读旧条目就 PUT ⇒ 撞名静默覆盖既有笔记 等） |
| v0.19.4 | 2026-09-11 | 标签列表全面「有界」——最后一个没有上限的列表接口 |
| v0.19.3 | 2026-09-11 | 清掉审计剩余中优先级项（`/admin/state` 与 `/admin/config` 回包把 token / PAT 打码 等） |
| v0.19.2 | 2026-09-11 | v0.19.1 的内容 + 让 flush 哨兵真正生效 |
| v0.19.1 | 2026-09-11 | 第二轮代码审计的修复版 + 让 CI 重新变绿 |
| v0.19.0 | 2026-09-11 | 按审计结论全量修复 + 新能力（每个路由校验 HTTP 方法：`GET /sync` 曾能 push 等） |
| v0.18.0 | 2026-09-10 | 全量审计后 40+ 项修复（重头：seed 只在真 404 时才认为条目缺失，瞬时故障曾会覆盖笔记） |
| v0.17.0 | 2026-09-10 | 移除：DSH Better Sidebar（dsh-better-sidebar）Tab 集成 |
| v0.16.28 | 2026-09-10 | 修：拖拽版剪藏书签在知乎等真实页面报 SyntaxError: Unexpected token ';' |
| v0.16.27 | 2026-09-10 | 剪藏书签支持「拖拽安装」 |
| v0.16.26 | 2026-09-10 | 修：剪藏书签在真实页面上崩溃 |
| v0.16.25 | 2026-09-10 | 剪藏桥支持图片剪藏（浮层选图） |
| v0.16.24 | 2026-09-09 | 新：本地剪藏桥 + 书签小工具 |
| v0.16.23 | 2026-09-09 | 新：DSH Better Sidebar（dsh-better-sidebar）集成 |
| v0.16.22 | 2026-09-09 | seed 体系三层化 + 文档中心起步包 |
| v0.16.21 | 2026-09-09 | 新：DSH 右侧边栏（rightbar）集成 |
| v0.16.20 | 2026-09-09 | 修 search / recent 在大 wiki 上超时 |
| v0.16.19 | 2026-09-07 | 修：会话「知识库」Tab 把汇总当源码显示 |
| v0.16.18 | 2026-09-07 | README 全面精简重写；seed 优化——首页 seed 跟随 wiki 现状、修「所有文章」回主页死链、doc-note 文案修正 |
| v0.16.17 | 2026-09-07 | 点击快速笔记可选直达 TW 原生编辑页（ui.quickNoteMode）+ 修「在 TW 中编辑」弹窗 ✕ 关不掉 |
| v0.16.16 | 2026-09-07 | 修会话知识库 Tab 误入编辑草稿显示源码——三层防误编辑（清残留草稿/吞草稿创建/禁 ✏️） |
| v0.16.15 | 2026-09-07 | put/batch_put 未指定类型自动默认 text/markdown；警告 fields.type 是内容类型保留字段 |
| v0.16.14 | 2026-09-07 | 修知识库 Tab「佚失条目」根因——浏览器端 TW 天生排除 $:/temp，改为 iframe 就绪后注入 + 原生 hash 导航 |
| v0.16.11 | 2026-09-06 | 新增会话顶部「知识库」Tab（本会话相关 wiki 汇总，volatile $:/temp） |
| v0.16.0 | 2026-09-05 | 回复流原生 TW 工具卡片 + 可点击 wiki 链接（新增 render-route seed） |
| v0.15.0 | 2026-09-05 | 初始化不强制 + 可反初始化（seed 拆核心/可选两层） |
| v0.14.0 | 2026-09-05 | 「发送给 Agent」按钮独立图标 + 附加说明 + 权限选择 |
| v0.13.0 | 2026-09-04 | menubar 顶栏主题自适应 |
| v0.12.0 | 2026-09-04 | 新默认主页 + 「所有文章」两列分页页 |
| v0.11.0 | 2026-09-04 | 「发送给 Agent」支持选择工作模式（Agent 预设） |
| v0.10.0 | 2026-09-04 | 统一 seed 注册表 + 设置页「初始化」 |
| v0.8.0 | 2026-09-04 | 嵌入式 TW 跟随 DSH 深浅主题 |
| v0.7.0 | 2026-09-03 | TW 一键把当前笔记发送到 dsh 会话 |
| v0.6.0 | 2026-09-03 | 同源代理（远程访问核心） |
| v0.5.0 | 2026-09-03 | Agent 工具扩充 + 快速笔记草稿自动保存 + 统一知识库 FAB |
