# 版本记录

> **只记「这一版改了什么、为什么」，不写推演过程**。完整来龙去脉见 git log / [GitHub Releases](https://github.com/bbqisbbq/dsh-tiddlywiki/releases)；当前状态与踩过的坑见 AGENTS.md §2 与 wiki「dsh-tiddlywiki 事实总表」。

> **维护规则**：「最近版本」保持 8 条详细条目，新条目加在最上面；超过 8 条就把最老的一条压成历史表的一行。历史表一行只需说清「改了什么」，别把守门条数、行数对比这些过程数据抄进来。

## 最近版本（详细）

- **v0.36.5**（2026-12-13）：**把 `engines.dsh` 放宽到 `>=0.2.1-rc.3 <0.4.0`**，让插件能留在 DSH **0.3.x** 上（作者要在 0.3.0-rc.1 上验证「桌面端安装更新」的修复，而上界 `<0.3.0` 会让插件被宿主直接跳过、知识库入口消失）。
- **核对方法（只读，逐项查 0.3.0-rc.1 的 npm 包与它自带的升级指南）**：
  - **工具注册**：`@deepseek-ai/dsh-tools@0.3.0-rc.1` 的 `ToolsService` 仍 `implements ToolRegistry`，`register(tool: ToolDefinition): () => void` **签名不变**（`lib/types/index.d.ts:77`）。被移除的只是 `register(tool, { when })` 这类**条件注册** API 与 `resolve()/executable()/definitions()/schemas()`——我全仓 grep 过：我们从没调用 `tools.get/getAll/execute/setRoot`，只用 `register`，**零影响**。
  - **客户端座位**：在 0.3.0-rc.1 的 `dsh-client-ui-{settings,conversation,sidebar-right,tool,chat}` 包里逐个 grep，我们用的 9 个座位**全部仍在**（`settings.section`、`settings.section.icon`、`conversation.input.dock/left`、`conversation.view`、`sidebar.right.pane.tab`、`sidebar.right.tab.document`、`tool.call.toolview`、`conversation.chat.markdown.fence`）；`ctx.documentPreviews` / `ctx.contextMenus` 在 0.3.0-rc.1 文档里仍被描述为现役服务。
  - **engines 判定**：0.3.0-rc.1 的 `dsh-app-boot/src/plugin-compatibility.ts` 逻辑与 0.2.2 一致（`semver.satisfies(…, { includePrerelease: true })`），`<0.4.0` 能覆盖 `0.3.0-rc.1`。
  - **官方升级指南**：0.2.2-rc.5 → 0.3.0-rc.1 之间 30 余条（`docs/upgrade-guide`）**没有一条**点名我们要用的挂点（`tools.register` / `systemPrompt.section` / `commands` / `skills` / `webServer` / `documentPreviews` / `contextMenus` 座位），涉及的 `tool-registry-roots` / `react-19` / `hoc children` / `useTheme` / `responsive-document props` 等条目都不落在我们手工构造的用法上。
- **仍然存在的风险（写在明处）**：客户端跑在宿主提供的 **React 19** 上（我们 `deps.neverBundle: ['react']`，不打包副本；组件都是函数组件，不用 `ReactDOM.render`/`defaultProps`，但**没有在 0.3.x 上做过真机 UI 冒烟**）。所以 0.3.x 第一次装上后请把知识库面板、设置页、工具卡、`.tid` 预览各点一遍。
- **为什么不直接等宿主放宽**：`engines.dsh` 是宿主的硬门，被跳过时用户只看到一行 warning、知识库整个消失——比"可能有个别 UI 小问题"更糟。

- **v0.36.4**（2026-12-13）：**只抬版本号，代码与 v0.36.3 完全一致** —— v0.36.3 被 npm 收进了**暂存区**。
- **发生了什么**：`npm publish` 回执是 `+ dsh-tiddlywiki@0.36.3`（退出码 0），但 registry 上查不到它（`npm view` 与该版本的 tarball URL 都 404），再发同版本报 `E409 Conflict — Cannot publish over previously staged version "0.36.3"`。npm 的**暂存发布（staged publish）**：granular token 的"bypass 2FA"能力正在被收紧（2027-01 关停直发），用它 publish 只进暂存区，必须有人工 2FA 的"存在性证明"才上线；CLI 的 `+ pkg` 只代表"已受理，处理中"。
- **为什么不原地重发**：同一个版本号在处理期间**不能**再发布（暂存的也不行），所以只能抬 patch —— 这也是本仓库第二次栽在 npm 的暂存/处理状态上（上一次是 v0.30.64）。
- **事后修正（22:18 实测）**：0.36.3 其实**没有**被烧掉 —— registry 的 `time` 显示它 13:40 才真正可见，而 13:38 重发时还在报 E409。「版本号被烧掉」当时是**误判**：真实现象是**处理中的版本对读侧不可见、且不可重发**，等几分钟它自己会出来。所以正确做法是「先等 + 查 registry」，bump 只在确认它真的不会再出现（例如 `npm stage list` 里有挂起、或过了很久仍 404）之后才做。
- **教训（已写进 wiki「坑与解法」）**：发版判据永远是 **registry 上 `time[version]` 存在 + tarball `HEAD` 200**，不是 CLI 回执（`+ pkg` 只代表"已受理"）；直发被暂存时，给 token 开 bypass-2FA 或改用人工 2FA 的会话即可直接发布。

- **v0.36.3**（2026-12-13）：**修「桌面端每次安装更新都失败」——根因是插件退出路径超出 DSH 给整棵插件树的 5 秒 dispose 宽限**（作者报障：桌面版更新下载完成后点安装，反复报「未能安全停止任务，更新尚未安装」）。
- **机制（实测链路）**：桌面版安装更新 = 先停宿主。shell 发 `shutdown` → host 调 `shutdown.shutdown(0)` → `createProcessShutdown()` 给**整棵树 5 秒**，超时就 `process.exit(0)`；宿主于是发不出 `shutdown-complete`，shell 判 `DesktopHostUncleanExitError` 并弹「未能安全停止任务」。所以**插件退出慢 = 更新装不上**，而且被强杀后没来得及停的 TW 子进程会留成孤儿（继续占端口）。
- **根因**：旧 teardown 是「3s 启动竞速 + `farm.disposeAll()` 按库**串行**、每库都跑**完整**排干」。而 `flushPendingWrites` 光第二段那个同步节流窗就 **≥1.4s**（`min(1000+400, 4000)`），多数仓 3 个库 ⇒ **≈6s**，稳定超时；本机实测安装失败的宿主就是在下载完成后 5s 被强杀、7s 后又被重新拉起（PID 时间线），全程无报错日志。
- **改法（三条硬约束，都进守门）**：① `disposeAll()` 改 `Promise.allSettled` **并行**（耗时 = 最慢的那个，不是和）；② 退出路径改用**有界快排干** `dispose({ drain: 'quick' })`：只跑第一段「探针落盘」（~0.3s，仍能把刚写的那条笔记带进随后的 git 提交），**跳过**节流窗那一整段；③ 整段收尾有**硬截止**（`settleWithin()`），到点对剩余库 `forceKill()` 并返回，绝不把决定权交给 DSH 的 5s 兜底。启动竞速 3s → 400ms，git 提交 600ms。最坏总耗时 ≈ 3.0s（预算常量集中在新增 `src/host/shutdown-budget.ts`，注释写明为什么要这样切）。
- **没动的部分（重要）**：**铁律 #1 不降级** —— `/restart`、`/sync`、`/admin/restart`、知识库切换、`WikiInstance.restart()`/`drainStop()` 仍然是**完整两段排干 + 12s 预算**；快排干只存在于 `dispose()` 这一条「进程马上要结束」的路径上。
- **顺带修掉的一个真 bug**：`settleWithin()` 的截止计时器最初写成 `unref()`，实测在事件循环里只剩待结算 promise 时会**永远不触发**（Node 直接空转退出，表现是"守卫根本不存在"）；现在不 `unref`——它的意义就是必须炸响。
- **守门**：新增 `scripts/verify-shutdown-budget.mjs`（进 `verify:unit`，8 条源码级断言：预算常量与最坏耗时 ≤ 宽限−1s、teardown 三处预算接线、禁止串行 `await stopEntry`、必须 `forceKill`、默认 quick、重启路径**反向**断言不许出现 `skipThrottleWait`/`drainTimeoutMs`、`skipThrottleWait` 必须排在读节流窗之前）。`verify-wiki-farm.mjs` 新增 3 条**行为级**用例：默认快排干（不再逐库 `stop()`）、并行收尾（3×250ms 实测 <500ms）、超预算立即 `forceKill` 且运行集清空。

- **v0.36.2**（2026-12-09）：**修侧边栏入口「跑到左边最下面」，并新增 `ui.sidebarEntryPosition` 让你自己选位置**（作者报障）。
- **症状**：左侧三个库的入口行（书籍 / 个人 / 工作）掉到了侧边栏**末尾**——账户/设置行的下面，看着像被塞进了底部区域。
- **根因（结构性，不是样式）**：入口行是 DOM 注入，锚点算的是「新建会话按钮的 `nextElementSibling`」。DSH **0.2.2-rc.5** 把该按钮包进了 `.newSessionRow`（列结构变成 `logoRow → newSessionRow → scrollRegion → footArea`），于是按钮的 `nextElementSibling` **恒为 null**，`insertBefore(entry, null)` 就是「追加到列末尾」。整条路径没有异常、没有日志，界面只是安静地挪了位置。
- **改法**：锚点改成「**包含该按钮的根列直接子元素**」的 `nextElementSibling`（= 会话列表区），并跳过同族入口行（否则自愈轮次会拿我们的行当锚点、每轮重排一次）；没有新建会话按钮时退回 `logoRow` 之后。放置改为幂等：已在正确位置就一个 DOM 都不动。
- **新配置 `ui.sidebarEntryPosition`**（设置页「侧边栏入口位置」三档）：`top` = 紧跟「新建会话」、会话列表之上（**默认，历史位置**）；`bottom` = 会话列表下方、设置之上；`hidden` = 不显示入口行（改用右下角「知识库」按钮或输入框左侧的库选择器）。保存后即时生效，不用刷页。**非法值一律按 `top`**——拼错不能把入口变没。
- **顺带修掉的闪烁**：位置配置读回来之前**不插入**行（`/status` 往返实测 300–400ms），否则选 `hidden` 的人会先看到行闪一下再消失。
- **守门**：新增 `scripts/verify-sidebar-placement.mjs`（进 `verify:unit`，10 条：rc.5 结构下锚点不得塌成 null、老结构（按钮是直接子元素）同样落到会话列表前、无按钮时退回 logoRow、同族行不当锚点、bottom 锚点=foot 且不漂、值归一化永不回落 hidden、放置必须走 `placementAnchor()`（反向断言 `button.nextElementSibling` / `base.nextElementSibling` 不许回来，源码先剥注释，否则注释自己会满足断言）、hidden 短路排在放置之前、挂载先读配置、设置页三档 + i18n 键齐备）。

- **v0.36.1**（2026-12-01）：**重写注入提示词里的「先查再答」—— 它此前只在"提问"式请求上生效，真实任务不生效**。作者再报「新会话不主动查 wiki」（例：让它导出腾讯云数据，第一步本该先搜既有的连接信息）。
- **实测（不是推测）**：逐会话解压 `~/.dsh/sessions/**/session.v4.jsonl.zstd` 统计，剔掉 ralph / 定时任务的机器人会话后：首调即 `tiddlywiki_*` 的比例 9–10 月 19% / 31% → 11 月 **4%**。2026-12-01 那个「导出腾讯云服务器上的所有文章清单」会话共 67 次工具调用，**第 38 次**才第一次 `tiddlywiki_search`，且是在**写**笔记那一步；开头两次用的是 DSH 自带的 `session_search`。而 wiki 里正躺着带 `credential` 标签的《腾讯云 x03 生产环境运维手册》。
- **注入没坏**：该会话 `system/message` 里逐字可查这段文本，`/admin/prompt` 也报 `enabled:true`。坏的是措辞 —— 旧版写的是「**问题**可能已沉淀成笔记（项目背景 / 历史决策 / 之前记过的）→ 先 search」，把触发条件收窄成「答不上来」：导数据 / 连服务器 / 改代码这类"活儿"不是"问题"，模型不认为命中。再加上上下文里还有 skill 目录（含整套 `thcli-*` 腾讯云技能）、AGENTS.md、200+ 工具，一条带"可能"的答题规则抢不到注意力。
- **改法**：换成无条件的「### 第 0 步：先搜 wiki 再动手」，**点名触发类**（要连服务器 / 数据库 / 云账号、要密钥密码、要动某个项目 / 域名 / 仓库、要接着做"之前那件事"），并写明成本不对称（一次检索很便宜，凭记忆从零试错最贵）。slim 1390 → **1498** 字符，`SLIM_BUDGET` 1470 → 1550。
- **守门**：`verify-prompt.mjs` 新增「『先搜再动手』是开工规则」用例（无条件措辞 + 三类触发词 + 成本不对称，外加一条**反向**断言：不得退回「问题可能已沉淀成笔记」）；预算上调的理由写进脚本注释。

- **v0.36.0**（2026-11-16）：**跟上 DSH 0.2.2-rc.3，并用上它的新座位：助手消息里的 `tid` / `tiddlywiki` 代码块就地渲染成真 TiddlyWiki**。
- **新功能**：`conversation.chat.markdown.fence`（0.2.2-rc.3 才有的**按语言**包裹型座位，`kind: hoc`）注册两层（`tid` / `tiddlywiki`；官方已占 `diff`/`math`/`patch`，一个不撞）：回复里贴的 tiddler 从「一堆 `title:` 字段行加原始 wikitext」变成真渲染（链接 / 宏 / 样式都生效），右上角「看源码」切回原文；`tid` 语言先用 `parseTidText()` 剥 frontmatter，标题单独显示。三条硬约束：**流式输出期间不预览**（每个 token 都重渲染 = 请求风暴 + 闪烁，直接还宿主的原始代码块）、**请求中 / 失败 / 空正文一律退回原始代码块**（绝不空白）、渲染仍只走宿主 `/render` 净化管线（铁律 #7）。老宿主（rc.2 之前）没有这个座位 ⇒ `slots.inject` 拿不到声明，什么都不注册，聊天里只见原始代码块。
- **这次升级的实测结论（rc.1 → rc.3）**：19 条官方升级指南逐条核过，**0 条硬性必改**。座位表 109 → 116（7 个新增、**零删除、零 kind/scope 变化**），官方 `tool.call.toolview` key 58 → 62（`office_render` / `office_recalculate` / `office_convert` + `subagent_fork`），我们那 17 个 `tiddlywiki_*` 一个不撞；`tools` / `systemPrompt.section` / `commands.register` / `skills.register` / `webServer` / `documentPreviews` / `contextMenus` / 客户端 locale 全部照旧；工具出口校验（`validateJsonSchemaValue` + `ToolOutputError`）仍在 `dsh-tools/lib/pipeline.js`（校验实现挪进了哈希命名的 `lib/shared-<hash>.js` 分块，`lib/json-schema.js` 这个路径已经不存在）。`engines.dsh = ">=0.2.1-rc.3 <0.3.0"` 天然覆盖 rc.3，**不抬下限**（新座位全是可选的）。
- **修掉一个假绿**：`verify-dsh-contract.mjs` 的座位目录解析器写死了双引号，而 rc.3 的构建产物换成了**反引号模板串** ⇒ 解析出 **0 条**座位（「目录解析成功」「我们的座位都在宿主里」两条红），更糟的是 `parseTakenToolKeys` 失效后返回**空集**，于是「17 个工具视图没撞官方已占用的 key」从真检查退化成**永远绿**。现在两种引号都收、值按「切到下一个引号字符」取（不依赖条目边界），并加两条防假绿断言：taken-key 列表**非空**、fence 座位**点名**存在（`MIN_OUR_SLOTS` 8 → 9）。
- **守门**：新增 `scripts/verify-tid-fence.mjs`（进 `verify:unit`，11 条：hoc 三件套 `id`/`key`/`order`、语言表与非官方占用、所有 hook 都在早退之前、流式短路在发请求之前、只走 `/render`、失败与请求中都不空白、`safeMount` 接线与 disposer 回收、外壳 CSS 与 `:focus-visible`、文案全走 `t()` 且键在 `i18n-frame.ts` 两侧齐备）。`npm run build` 后 client bundle 783.7 KB（< 1 MB 上限）。

- **v0.35.1**（2026-11-13）：**代码审计修复批次（48 项中的 P0/P1/P2 与大部分 P3）**。重点不是新增功能，而是把「静默丢数据 / 静默泄露 / 状态假成功」这一类问题逐条封死，并给关键路径补回归断言。
- **安全**：① `/render` 的命名空间封锁不再只靠标题字符串——TW 过滤器可把 `$:/plugins/dsh-tiddlywiki/config` 拆成片段再 `join`，现由 render bundle 0.2.1 在渲染期间临时隐藏整个 `$:/plugins/dsh-tiddlywiki/` 命名空间（`getTiddler`/`getTiddlerText`），host 仍保留配置前缀/密钥输出扫描兜底，并拒绝浏览器直连 `/tw/.../render`（GUI 只走 host `/render`）。② `/sync` 的 `repos[].remote` 也过 `redactRemoteUrl`，不再只打码顶层字段。③ `/admin/info` 真正传入共享 `mutationLock`。④ `/agent/*` 的 send-to-agent 开关/token 改为「所有运行中库都启用才启用」的全局策略，不能再借 `?wiki=` 绕过某个库的关闭状态。
- **数据安全**：① `put`/`append`/`batch_put` 统一 `assertTextWritable()`；`force` 不再被当作二进制→文本的转换许可，只有显式 `fields.type` 才能转换。② `rename` 先写新标题再改引用者，失败不会留下指向不存在标题的链接；`append`/`attach` 的非 heading 路径按目标笔记的 CRLF/LF 写入。③ 内置回收站先写快照和索引、最后删原条目，任一步失败回滚，不再产生不可恢复的孤儿。④ `ConfigStore` 仅在 PUT 成功后更新缓存；会话作用域文件用唯一临时名 + 进程内串行写。⑤ 快速笔记默认标题精确到秒，避免同一分钟覆盖。
- **运行时 / 多库**：① `WikiServer.restart()` 等启动中的 `startPromise` 落定后再发新启动，不会永远停在 stopped；启动自举在每个 await 后检查 `disposed`。② farm 识别失败 runtime（`isRunning()`），启动按钮可重试；目录变更保留手动启动的 `autostart=false` 库；`repointDefault` 回报并回滚启动失败；single 模式只对显式 `set-default/set-mode` 重指运行库。③ 知识库切换 / `/admin/wikis` start-stop 接共享 `mutationLock`；非默认库保存 `git.remote` 会更新它所在仓库的 origin；cordis `config.prompt` 真正进入有效配置。④ 设置页保存后刷新基线，不再永久显示「配置在别处被改动过」；切库/重初始化后重载 TW iframe；会话选择器按 `/status.defaultId` 标记默认库，并订阅 `subscribeSessionWikiId`；快速笔记名册每次 `open()` 重新解析。
- **客户端小修**：错误/重试清 `dataset.loaded`，切 URL 清 pending hash 定时器；标签建议切库即清空；侧边栏 `/status` 失败不再当零库；搜索/最近/标签/批量卡区分加载失败与实际为空；`ui-config` 的回退文案延迟到读取时求值；图标选择器重复打开会关闭旧监听。
- **守门**：`verify-client-i18n`（472 键）、`verify-tools`、`verify-audit-fixes`、`verify-wiki-farm`、`verify-wiki-farm-boot`、`verify-wiki-switch`、`verify-session-scope`、`verify-write-policy`、`verify-git-multi-sync`、`selftest` 等均通过；`selftest` 新增「拆分过滤器不得读出配置」回归。`verify-package-contents` 在本机因缺少 npm 无法生成发布包清单而未能完整执行（与代码无关）。

- **v0.35.0**（2026-11-06）：**对齐 DSH 0.2.2-rc.1（当时 npm `latest`）的契约审计与两批落地**。先说结论：17 个工具、5 个宿主挂点（`tools` / `systemPrompt.section` / `commands` / `skills` / `webServer`）、6 个客户端座位**一个都没有被破坏**——`ToolDefinition`、`ToolOutputDefinition`、`json-schema.js`（出口校验器）、`dsh-commands`、`dsh-skill` 两版**字节相同**，座位表 103 → 109 **零删除**。所以这一版没有"修 bug"，全是"跟上前进 + 用上新能力"。
- **A：契约与元数据校准**。① `engines.dsh` 从 `>=0.2.1-rc.3` 改成 `>=0.2.1-rc.3 <0.3.0`——0.2.2 的 `dsh-app-boot` 会**真校验**它（`engines.dsh` 一旦存在，`peerDependencies` 就被完全忽略），没有上界等于对未来任何破坏版都声明兼容；下限**故意不抬到 0.2.2**：图标/右键菜单都是可选座位，老宿主上静默跳过、别的功能一切照旧。② 插件卡展示元数据补齐：`locale/{zh,en}.json` 只放 `meta.title`/`meta.description`（插件管理页在不激活插件的前提下读它），包根 `icon.svg` 走 `exports["./icon"]`；⚠️ 两样都必须同时在 `exports` 里开出来才生效（宿主用 Node ESM 解析器读，没导出就静默当"没有"）。③ 设置页导航拿到自己的图标：新座位 `settings.section.icon`（0.2.2 才有，`{id, order}` + `{size, active}`；与 `settings.section` **同一个 id**，宿主按 `only: row.id` 精确匹配、卸载即回落默认齿轮）——为此把 id/order 抽成 `SETTINGS_SECTION_ID` / `SETTINGS_SECTION_ORDER` 常量，改一个忘一个会静默失效。
- **B：会话右键菜单「绑定本会话知识库」**（此前只能靠输入框左侧那个下拉）。用 0.2.2 的 `contextMenus` 服务注册一个 `target: 'session'` 的 provider（`resolve` 返回父项 + 可见库子项 + 「跟随默认库」），**不是**占用 `contextMenu.content` 的 key——那个座位的 key 是 target.kind，占 `'session'` 会**顶掉工作区自己的菜单内容**（`replaceRisk: shadows-shipped-ui`）。三条硬约束：解析器**全程同步**（宿主对 Promise 有 1000 ms 竞速预算，超时它会自己弹失败 toast）、可见库 ≤1 时返回 `[]`（单库安装没有"绑定"可言）、以及 `contextMenus` **只能 `ctx.get()` 可选读、绝不能进 `dsh.client.inject`**（进去就等于"没有该服务的宿主上整个插件不加载"）。切库动作抽成 `client/session-wiki.ts` 一份实现，与 composer 选择器共用（选择器那 30 行内联 POST 一并删掉）。
- **顺手修掉的两处真问题**：① `verify-dsh-contract.mjs` 的工具视图切片用 `'] as const'` 当右界，而真实声明是 `: readonly string[] = [`——该子串不存在，`indexOf` 返回 **-1**，切片一路吃到文件尾（当前计数正确纯属巧合）；② 采集器只认 `name: '…'` 字面量，而 `sidebar.right.tab.document` 写在 `tid-parse.ts` 的常量里跨文件传递 ⇒ **v0.33.1 出事的那个 keyed 子槽从来没被守门覆盖过**。现在改成两段式（先建"值带点的字符串常量"表、按目录聚合，再解析 `name: <字面量|常量>`），并加一条**点名断言**——因为总数下限抓不住它：加完新座位是 8 个，常量解析失效会掉回 7，下限 7 照样绿（实测）。
- **清理一个从未发布过的版本号**：全仓 41 处注释写 `v0.30.66`，而 CHANGELOG 从 v0.30.65 直接跳到 v0.31.0、git tag 也没有它。`git log -S` 逐条核对后**全部属于 v0.31.0 那批**，已统一改正（含 `rightbar-tab.ts` 两处、`sdk.ts` 的出口 schema、`/note` 与 skill 内存注册）——留着它，下次考古会找不到任何东西。
- **一处行为变化（改善）**：`wiki-scope.ts` 原本把**失败**的 `/session/wiki` 读也写进 15 s 缓存，一次网络抖动会让"本会话作用域"15 秒内被当成"没有作用域"；现在只缓存真实答案，失败下次立刻重试。
- **守门**：新增 `scripts/verify-context-menu.mjs`（进 `verify:unit`，12 条：可选读法不进 inject、有界重试、resolver 无 await/fetch、预热是 fire-and-forget、单库早退、只取 `agentVisible`、切库只有一份实现、分区与图标共用 id 常量、图标不传 label 且 `{size, active}` 只改描边、`locale/*.json` 只放 meta、`icon.svg` 在 256 KiB 内）；`verify-dsh-contract.mjs` 降低限 7 → 8 并加点名断言；`verify-package-contents.mjs` 把 `locale/{zh,en}.json` 与 `icon.svg` 列入必需（漏了不报错，只会让插件卡静默退回英文描述与默认图标）；`verify-wiki-focus.mjs` 的两条切库规则**原样**跟到 `session-wiki.ts`（不放宽）。反向验证：5 次注入（resolver 加 await / `contextMenus` 塞进 inject / 单库阈值改 ≤0 / 图标 id 改回硬编码 / 选择器自己再 POST）全部精确变红。
- **刻意没做的**：① 「选中聊天文字 → 存成笔记」——0.2.2 只有**用户气泡**和 **reasoning 正文**带 `data-text-interaction-source`，助手 Markdown 正文没有，做了会有"有时候能选中、有时候不能"的观感，留待后续；② `contextMenu.icon`——宿主实现传 `{icon}`、契约目录写 `{key, src?}`，两者矛盾，菜单行没图标不会坏，所以不赌；③ `ToolRegistrationOptions.when`——省的那点声明 token 抵不上"工具声明与注入提示词不一致"的风险；④ `/tw/*`、`/upload`、`/render` 改 `WebResource`——它以 Fetch 语义只答 GET/HEAD，而 TW 写操作要 PUT/DELETE，`/session/wiki` 还是 GET+POST 同路径。

## 历史版本（一句话，160 条，新的在上）

| 版本 | 日期 | 变更 |
|---|---|---|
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