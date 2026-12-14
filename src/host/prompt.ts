/**
 * System-prompt section for the plugin (v0.21.0).
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * Until v0.20.1 the section text was a hand-written template literal inside
 * `src/index.ts` that **duplicated the tool schemas in prose**. It drifted
 * exactly as expected: the signature catalogue was last touched in v0.19.0,
 * while v0.19.4 (list_tags limit), v0.19.5 (delete/attach/batch_put
 * concurrency tokens + attach's refuse-to-overwrite) and v0.20.1 (append
 * `fields`) all changed the tools — so the injected prompt advertised 6 stale
 * signatures for four releases.
 *
 * The fix has two halves:
 *   1. `slim` (default) drops the parameter catalogue entirely — the model
 *      already receives every tool's schema, so the section only carries the
 *      conventions the schemas CANNOT express (sync discipline, workspace
 *      tags, agent-written/human-edited, clickable wiki links). Nothing left
 *      to drift.
 *   2. `full` still offers a signature index, but it is **generated from the
 *      live tool registry** (`tiddlywikiToolSummary()`), so it can never go
 *      stale again.
 *
 * Both modes are composed from the same governance blocks; the verify script
 * asserts every block survives in both (a re-write may not silently drop a
 * rule the user relies on).
 *
 * v0.22.7 — DRAFT PREVIEW: `normalizePromptPreview()` + `describePrompt()`
 * let the settings page render the text for the values currently in its form
 * (before 保存配置). Until then the preview could only read the SAVED config, so
 * switching 形态 and hitting 预览 showed the old text — byte-identical, which
 * read as "the two modes are the same".
 *
 * @module dsh-tiddlywiki/host/prompt
 */

/**
 * The scope banner prepended to the injected prompt when MORE THAN ONE knowledge
 * base is visible to the agent (v0.28.0).
 *
 * Why a banner at all: with several wikis the model has no way to know which one
 * its `tiddlywiki_*` calls act on, and the failure mode (writing a note into the
 * wrong knowledge base) is silent. The banner names the scope, and every tool
 * result repeats it. With a single visible wiki this returns `''`, so existing
 * installs keep exactly the text they had.
 */
export function scopeBanner(scope: { id?: string; label?: string; reason?: string; ambiguous: boolean }): string {
  if (!scope.ambiguous || scope.id === undefined) return ''
  const why = scope.reason === undefined ? '' : `（${scope.reason}）`
  return `> **本会话作用域：${scope.label ?? scope.id}（${scope.id}）**${why}\n`
    + '> 本会话所有 `tiddlywiki_*` 工具都只作用于这个知识库，每条工具回执也会标明它。'
}

/** Built prompt text plus the optional scope banner (the section's final text). */
export function withScopeBanner(text: string, scope: { id?: string; label?: string; reason?: string; ambiguous: boolean }): string {
  if (text.length === 0) return ''
  const banner = scopeBanner(scope)
  return banner.length === 0 ? text : `${banner}\n\n${text}`
}

/** Prompt section name (stable id; a re-registration replaces the old one). */
export const PROMPT_SECTION_NAME = 'dsh-tiddlywiki'

/** Prompt section order (the plugin's section sits before plan/team policy). */
export const PROMPT_SECTION_ORDER = 100

/** Selectable prompt shapes. `slim` is the default since v0.21.0. */
export const PROMPT_MODES = ['slim', 'full'] as const

/** One selectable prompt shape. */
export type PromptMode = (typeof PROMPT_MODES)[number]

/** Default prompt shape (config `prompt.mode`; v0.21.0 switched to `slim`). */
export const DEFAULT_PROMPT_MODE: PromptMode = 'slim'

/**
 * System-prompt configuration (config tiddler overlay `prompt.*`, editable on
 * the settings page; re-applied live — see `applyPrompt()` in src/index.ts).
 */
export interface PromptConfig {
  /** false = register no section at all (no prompt text is injected). */
  enabled?: boolean
  /** Shape of the built-in text. `override` (when set) wins over this. */
  mode?: PromptMode
  /** Free-form text always APPENDED after the built-in/override body. */
  extra?: string
  /** Replaces the built-in body entirely (`extra` is still appended). */
  override?: string
}

/** One registered tool, as summarised for the `full` catalogue. */
export interface PromptToolSummary {
  name: string
  /** Parameter names in declaration order, with their required flag. */
  params: Array<{ name: string; required: boolean }>
}

/**
 * The four fields the settings page can preview BEFORE saving (v0.22.7).
 *
 * The same shape describes a saved `prompt.*` block, so one builder serves both
 * the live section and the preview — see `describePrompt()`.
 */
export interface PromptPreviewConfig {
  enabled?: boolean
  mode?: PromptMode
  extra?: string
  override?: string
  /**
   * Scope's proxy base for the link convention (v0.30.62).
   *
   * NOT part of the untrusted `POST /admin/prompt` draft (the preview always
   * describes the DEFAULT scope), but `promptTextFor()` passes the session's own
   * base so a scoped session is told to write id-bearing links.
   */
  linkBase?: string
}

/**
 * Whitelist an untrusted preview body (`POST /admin/prompt`) down to the five
 * rendering inputs, with type checks. Unknown keys and wrong types are DROPPED
 * (so a malformed body degrades to the built-in defaults instead of throwing),
 * and `mode` is only accepted when it is a known value — the same
 * "unknown falls back to slim" rule `normalizePromptMode()` applies later.
 */
export function normalizePromptPreview(input: unknown): PromptPreviewConfig {
  const src = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const out: PromptPreviewConfig = {}
  if (typeof src.enabled === 'boolean') out.enabled = src.enabled
  if (src.mode === 'slim' || src.mode === 'full') out.mode = src.mode
  if (typeof src.extra === 'string') out.extra = src.extra
  if (typeof src.override === 'string') out.override = src.override
  return out
}

/** What the preview endpoint (and `applyPrompt()`) reports for one config. */
export interface PromptDescription {
  enabled: boolean
  mode: PromptMode
  text: string
}

/**
 * Describe ONE prompt configuration: the built text plus the effective
 * `enabled`/`mode` the settings page labels it with.
 *
 * Both the saved config (`GET /admin/prompt`, `applyPrompt()`) and the settings
 * form's unsaved draft (`POST /admin/prompt`) go through here, so a preview can
 * never disagree with what a save would inject (v0.22.7).
 */
export function describePrompt(config: PromptPreviewConfig, tools: readonly PromptToolSummary[]): PromptDescription {
  const enabled = config.enabled !== false
  return {
    enabled,
    mode: normalizePromptMode(config.mode),
    text: buildPromptText({ enabled, mode: config.mode, extra: config.extra, override: config.override, tools, linkBase: config.linkBase }),
  }
}

/** Normalise a config value to a known mode (unknown values fall back to slim). */
export function normalizePromptMode(value: unknown): PromptMode {
  return value === 'full' ? 'full' : DEFAULT_PROMPT_MODE
}

/**
 * Neutralise `{{…}}` groups in USER-provided prompt text.
 *
 * DSH interpolates `{{name}}` in every section before delivery and **throws**
 * on an unknown or malformed name — one `{{cwd}}` typed into `prompt.extra`
 * would break system-prompt assembly for every session. A zero-width space
 * between the braces keeps the text readable while making it literal prose
 * (the interpolation scanner no longer sees a `{{` group).
 */
export function escapePromptBraces(text: string): string {
  // `{{{name}}}` used to survive: `replace(/\{\{/g)` only matches
  // NON-OVERLAPPING occurrences, so the 2nd+3rd braces stayed adjacent as `{{`
  // after the first substitution and DSH's scanner still saw a variable group
  // (v0.23.5). Inserting a ZWSP between EVERY adjacent brace pair makes any run
  // of `{` literal, which is the only thing that actually removes the hazard.
  return text.replace(/\{(?=\{)/g, '{\u200B')
}

/**
 * Governance block: how to write without clobbering human edits.
 *
 * v0.29.0 — TRIMMED TO THE PART THE SCHEMAS CANNOT SAY.
 *
 * This block used to restate `tiddlywiki_put` / `append` / `batch_put` / `attach`
 * nearly sentence for sentence: tags/fields/type preservation, `tags: []` meaning
 * "clear", the markdown default for new notes, `fields.type` being TW's content
 * type. All of that is ALREADY in those tools' descriptions — which the model
 * receives on every request — and this section's own intro tells it that the
 * schemas are the contract. Two copies of one rule is not redundancy insurance,
 * it is a second thing to keep in sync (the exact drift that v0.21.0 removed).
 *
 * What is left is the one thing no schema states: after a refused write, read
 * again instead of forcing. `scripts/verify-prompt.mjs` now asserts the delegated
 * rules on the SCHEMA side, so deleting them here can never lose them silently.
 */
const WRITE_RULES = `### 写入约定
- 写入被拒（说明刚有人（在 TW 编辑器里）改过）时**重读一遍再决定**，不要用 \`force\` 硬覆盖。`

/**
 * Governance block: WHEN to come and look (v0.31.0).
 *
 * WHY IT HAS TO BE HERE, AND WHY IT IS FIRST
 * ------------------------------------------
 * 插件过去只讲「怎么写」—— 写入约定 / 同步纪律 / 笔记约定 —— 全是写侧规则，
 * 没有一句讲"什么时候该来查"。工具面小的时候这没问题（模型只有几十个工具可选，
 * 看到 `tiddlywiki_search` 的 description 就会想起来）；工具面一大就不行了：
 * 2026-10-26 实测同一个 profile 的会话里模型可见工具从 57 个涨到 243 个
 * （MCP 批量接入），作者随即报「新会话不会主动去查找 wiki 了」。注入本身没坏
 * （`system/message` 里逐字可查），坏的是**没有任何一条规则要求它先查**。
 *
 * 这条属于「schema 表达不了的约定」里最典型的一类：**时机**。参数/返回契约在
 * 各工具 schema 里，而"什么时候该调"只能写在提示词里。
 *
 * v0.36.1 — REWRITTEN, NOT LENGTHENED FOR ITS OWN SAKE.
 * -----------------------------------------------
 * 第一版写的是「**问题**可能已沉淀成笔记（项目背景、历史决策、"之前记过的东西"）：
 * 先 search」。2026-12-01 作者再报同一现象，逐会话核对后发现它**只在"提问"式请求上
 * 生效**：真实任务（"导下腾讯云的数据"）不是"问题"，模型不认为命中这条。
 * 实测证据（`C:\Users\bbq\.dsh\sessions`，剔掉 ralph/定时任务的机器人会话）：
 *   · 首调即 `tiddlywiki_*` 的比例 9–10 月 19%/31% → 11 月 4%；
 *   · 2026-12-01「导出腾讯云所有文章清单」那个会话共 67 次工具调用，**第 38 次**才第一次
 *     search，而且是在**写**笔记那一步；开头两次用的是 DSH 自带的 `session_search`；
 *     而 wiki 里躺着带 `credential` 标签的《腾讯云 x03 生产环境运维手册》。
 * 注入本身没坏（同会话 `system/message` 逐字可查），坏的是措辞把触发条件收窄成了
 * 「答不上来」—— 后来"一条带 '可能' 的答题规则"在 skill 目录（含整套 `thcli-*` 腾讯云
 * 技能）+ AGENTS.md + 200 多个工具的上下文里几乎抢不到注意力。
 * 因此改成**无条件的第 0 步**并点名触发类（连服务器/数据库/云账号、密钥密码、
 * 项目/域名/仓库、"之前那件事"）：这个措辞的判据是「开工前」而不是「答不出」。
 *
 * v0.36.10 — 第二行结尾的「，超长会分页、按回执里的 offset 续读」删掉：
 * `tiddlywiki_get` 的 description 与 `offset` 参数说明各写了一整遍（连 12000/80000
 * 的上下限都有），这一句是第三遍。留下的「读整篇用 tiddlywiki_get」是唯一只有它
 * 能说的话（哪只手读整篇），因此保留。
 */
const READ_RULES = `### 第 0 步：先搜 wiki 再动手
- **任何任务开工前先 \`tiddlywiki_search\`**，不是"想不起来才搜"：凡是要连服务器/数据库/云账号、要密钥密码、要动某个项目/域名/仓库、要接着做"之前那件事"，先搜既有上下文（连接信息、运维手册、既往方案、踩坑）。搜不到再自己摸，一次检索很便宜，凭记忆从零试错最贵。
- 概念与历史决策同样先搜；命中不足再放宽词或换 tag/field，读整篇用 \`tiddlywiki_get\`。`

/**
 * Governance block: 时效 / 去重 / 不写流水账 (v0.31.0, 作者 2026-10-26 提出)。
 *
 * THE FAILURE IT FIXES
 * --------------------
 * 作者的原话：「agent 在 wiki 里很喜欢写入一些时效性很短的东西，换个会话基本
 * 就很难用上了；以及同样的事情，写了多个内容有差异的东西」——即
 *   ① 写了**短命内容**却没有任何"什么时候还有效"的标记 →
 *      下一个会话读到它，既不知道能不能用，也不知道该不该清；
 *   ② 同一件事被写成**多份互相矛盾**的笔记（没有"先搜再写/原地改"的纪律）→
 *      人和后续 Agent 都不敢用任何一份；
 *   ③ 每次改动都在正文**追加变更流水**（"2026-10-26 改了什么"）→
 *      信息膨胀，而真正有用的始终只有那一小段"现在怎么做"。
 *
 * 这三条都是**时机与纪律**，任何工具 schema 都表达不了（schema 只说怎么调，不说
 * 什么时候该写、该改、该清），所以只能落在提示词里 —— 也正是这个 block 存在的
 * 理由。它会明显推高 slim 的长度预算，这是刻意的：宁可多 400 字符，也不要每个
 * 新会话都重新踩一遍"读完不知道能不能信、信了又被下一份笔记打脸"。
 */
const LIFECYCLE_RULES = `### 时效与去重（写之前先搜，别留短命内容）
- **一件事只留一处权威表述**：先 \`tiddlywiki_search\`；命中就**原地改那一节**，别另起一篇 —— 同主题两份说法不一致，后续会话和人类都不敢用。
- 每条笔记要能看出**还有效到什么时候**：会过期的写 \`valid-until: YYYY-MM-DD\`，该复查的写 \`review-after: YYYY-MM-DD\`，长期不变的正文开头写明「长期有效」；说不清时效的（"今天试了一下"）**别写进 wiki**。
- **不写流水账**：不要追加"某日改了什么"这类变更流水（git 历史里就有），只留「现在正确的做法」。运营日志/复盘/踩坑存档可按时间追加，但正文必须自带存档标记。
- **读到就先判时效**：过期 / 被取代 / 与现状不符 → 当场更新那一处，或明确说"这条已过期、建议清理"，别照着旧内容答；被取代的写 \`superseded-by: [[新笔记]]\` + \`superseded\` 标签并**保留旧笔记**。**淘汰只由人决定**，别自行删除。`

/**
 * Governance block: the three-step git discipline + conflict recovery.
 *
 * v0.36.10 — the conflict sentence is compressed to its irreducible core. The old
 * wording re-stated `tiddlywiki_git_resolve`'s schema almost verbatim (`files`,
 * `strategy`, `keep-local` / `keep-remote`, "需仓库有可用远端" — 5-gram
 * coverage 56% against that tool's description). What the schema cannot say is
 * the ORDER: resolve first, then pull/sync again to take in the rest.
 */
const SYNC_RULES = `### 同步纪律
- 开工先 \`tiddlywiki_git_sync action=pull\`，收工 \`action=sync\`。
- pull 冲突：用 \`tiddlywiki_git_resolve\` 选 keep-local / keep-remote 后再 pull/sync。`

/**
 * Same-origin TW proxy base the agent writes into `[标题](…)` links.
 *
 * In SINGLE mode this bare path IS the only wiki (the default-wiki alias). In a
 * MULTI-wiki install the caller passes `/dsh-tiddlywiki/tw/<id>/` instead — see
 * `noteRules()` for why that matters (v0.30.62).
 */
export const TW_LINK_BASE = '/dsh-tiddlywiki/tw/'

/**
 * Governance block: knowledge-base conventions (tags, memory, links).
 *
 * v0.29.0 — the 「工作区标记自动打」 bullet and the 「检索先窄后宽 / 多词 AND」
 * bullet were REMOVED here because `tiddlywiki_put` and `tiddlywiki_search` already
 * document them verbatim (see verify-prompt.mjs, which now asserts them on the
 * schema side). What stays is what only this section can say: what a note IS for
 * (long-term memory), the todo convention, time-boxing/supersession fields, the
 * `human-edited` counterpart to the automatic `agent-written`, and the clickable
 * link format.
 *
 * v0.30.62 — the link format takes the SCOPE's proxy base. With several wikis the
 * bare `/tw/` is the DEFAULT-wiki alias: a link in the assistant's prose then
 * follows whatever library happens to be focused, and the same link inside a NOTE
 * navigates the embedded TW iframe to another library entirely. Multi-wiki links
 * therefore have to carry the id the banner names.
 */
function noteRules(linkBase: string): string {
  const chatLink = linkBase === TW_LINK_BASE
    ? `\`[标题](${linkBase}#标题)\`（空格等特殊字符做 URL 编码；中文可直写）`
    : `\`[标题](${linkBase}#标题)\`——**多库：必须写上面横幅里那个库 id**（否则会开到别的库）；空格等特殊字符做 URL 编码（中文可直写）`
  return `### 笔记约定
- wiki 是长期记忆：会议纪要、决策记录、调研笔记、随手的想法都存成独立 tiddler（tag 用 inbox/meeting/decision 等便于检索）。
- **值得做但不在当前范围内的想法**：写成独立 tiddler、打 \`todo\`，正文简述来源（会话 / 工作区 / 项目背景），由用户决定是否继续。
- \`agent-written\` 由工具自动补打，别手动加或删；人类编辑过 Agent 笔记后补 \`human-edited\`。
- **笔记内引用**：写 \`[[标题]]\`（文字不同写 \`[[标题|文字]]\`），别用 \`[标题](url)\`（当外链、URL 带空格即失效）。
- **聊天里引用笔记**：写 ${chatLink}，点它打开 TW 面板。`
}

/**
 * Governance block: how the built-in rules relate to the user's own additions
 * (v0.36.11, 作者 2026-12-14 的口径).
 *
 * THE MODEL IT MAKES EXPLICIT
 * ---------------------------
 * 作者对本段的设想一直是「**内置 = 兜底，自定义 = 覆盖**」：插件负责写下每个安装都
 * 成立的默认约定，用户在自己那份 `prompt.extra` 里写本机的例外。但代码里这只是
 * **顺序**（`extra` 追加在正文之后），从来没写成规则 —— 于是当两处都强硬时（内置
 * 「**淘汰只由人决定**，别自行删除」vs 某库 extra 的「过期的wiki当删除则删除」），
 * 模型没有任何依据判断后者是来覆盖前者的，常见表现是各取一半或干脆不敢动。
 *
 * 为什么值得占这几十个字符：它把「追加 ≠ 补充，而是覆盖」这件事从推测变成规则，
 * 于是 ① 用户往 `extra` 里写例外时不必担心被内置正文顶回去；② 去重可以继续做下去
 * —— 重复内置规则不再是"保险"，而是给覆盖层掺水（两处各说一半，还会随升级漂移）。
 *
 * ⚠️ `prompt.override` 走的是另一条路（整段取代正文），那时本块**不存在**，也不需要：
 * 用户已经自己写了全部规则。
 */
const PRECEDENCE_RULES = `### 规则优先级
- 以上是默认约定（兜底）；本段末尾若还有用户追加的约定，两者冲突时**以追加的为准**。`

/**
 * Governance blocks that MUST survive in every mode — exported so
 * `scripts/verify-prompt.mjs` can assert a re-write never silently drops one.
 */
export const PROMPT_GOVERNANCE_BLOCKS: readonly string[] = governanceBlocks(noteRules(TW_LINK_BASE))

/**
 * The governance blocks **in injection order** — the single source for both the
 * built body and the exported list the guard iterates (v0.31.0).
 *
 * Why a function: the previous code had the exported list AND a hand-written
 * array inside `buildPromptText`, so adding a block to one of them silently
 * produced a prompt the guard still considered complete. `verify-prompt.mjs`
 * caught exactly that when `READ_RULES` was added.
 */
function governanceBlocks(notes: string): string[] {
  // `PRECEDENCE_RULES` 必须在**最后**（v0.36.11）：它说的是「上面这些是默认」，
  // 若排在中间，它会被后文的规则读成"只覆盖它之前那几条"。
  return [READ_RULES, LIFECYCLE_RULES, WRITE_RULES, SYNC_RULES, notes, PRECEDENCE_RULES]
}


/**
 * One line per tool: `bullet \`name\`（p1, p2?, …）`; `?` marks an optional
 * parameter. Shared by the `full` prompt catalogue and by the TW-side doc seed
 * (which reuses it as wikitext bullets), so both stay generated (v0.22.0).
 */
export function toolSignatureLines(tools: readonly PromptToolSummary[], bullet = '-'): string[] {
  return tools.map((tool) => {
    if (tool.params.length === 0) return `${bullet} \`${tool.name}\``
    const params = tool.params.map((p) => (p.required ? p.name : `${p.name}?`)).join(', ')
    return `${bullet} \`${tool.name}\`（${params}）`
  })
}

/**
 * Heading + a one-line capability pointer (slim intro).
 *
 * v0.29.0 — the hand-written CATEGORY LIST ("检索/读写/批量/增量追加/重命名…") is
 * gone. Only the COUNT was derived from the live registry, so adding or renaming a
 * tool silently made that sentence wrong, and `verify-prompt.mjs` could not see it
 * (it asserts there is no signature catalogue, not that this list is current). The
 * tools themselves are described in full by their schemas, which the model always
 * has; a second, unmaintainable summary of them is exactly what v0.21.0 removed.
 */
function slimIntro(count: number): string {
  return `## TiddlyWiki 持久知识库

本机的 TiddlyWiki 5 知识库（wiki 文件夹即 git 仓库）由 ${count} 个 \`tiddlywiki_*\` 工具读写：**参数与返回契约见各工具 schema**，本段只写 schema 表达不了的约定。`
}

/** Heading + the generated signature catalogue (full intro). */
function fullIntro(tools: readonly PromptToolSummary[]): string {
  const lines = toolSignatureLines(tools).join('\n')
  return `## TiddlyWiki 持久知识库

本机的 TiddlyWiki 5 知识库（wiki 文件夹即 git 仓库）。可用工具（${tools.length} 个，\`?\` 表示可选参数；详细契约以各工具的 description 为准）：

${lines}`
}

/**
 * Build the section text.
 *
 * Composition order: body → `extra`. The body is `override` when non-empty,
 * otherwise the built-in text for `mode`. User text is brace-escaped (see
 * `escapePromptBraces`); the built-in text is not (it never contains `{{`).
 * Returns `''` when `enabled === false` — callers must then register no
 * section at all rather than an empty one.
 */
export function buildPromptText(options: {
  mode?: PromptMode
  extra?: string
  override?: string
  tools?: readonly PromptToolSummary[]
  enabled?: boolean
  /**
   * Proxy base for the clickable-link convention (v0.30.62).
   *
   * Defaults to `TW_LINK_BASE` (single mode / the default-wiki alias). A session
   * scoped to another library must pass `/dsh-tiddlywiki/tw/<id>/`, otherwise the
   * link opens whatever library happens to be focused (assistant prose) or sends
   * the embedded TW iframe to the DEFAULT wiki (a link inside a note).
   */
  linkBase?: string
}): string {
  if (options.enabled === false) return ''
  const tools = options.tools ?? []
  const override = typeof options.override === 'string' ? options.override.trim() : ''
  const intro = normalizePromptMode(options.mode) === 'full' ? fullIntro(tools) : slimIntro(tools.length)
  const notes = noteRules(options.linkBase ?? TW_LINK_BASE)
  const body = override.length > 0
    ? escapePromptBraces(override)
    : [intro, ...governanceBlocks(notes)].join('\n\n')
  const extra = typeof options.extra === 'string' ? escapePromptBraces(options.extra.trim()) : ''
  return extra.length > 0 ? `${body}\n\n${extra}` : body
}
