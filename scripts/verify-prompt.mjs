#!/usr/bin/env node
/**
 * 系统提示词守门（v0.21.0）——不 spawn TW、不写文件，秒级：
 *
 * 背景：注入提示词曾手抄一份**工具参数清单**，最后一次更新停在 v0.19.0，
 * 而 v0.19.4 / v0.19.5 / v0.20.1 都改过工具层 —— 于是模型看到 6 处过期签名
 * （delete 缺并发令牌、append 缺 fields、attach 缺覆盖保护、batch_put 缺
 * overwrite、trash 缺 title/limit、list_tags 缺 limit）。本脚本守住新契约：
 *
 *   1. `slim`（默认）**不得**再出现参数清单（没有任何可漂移的副本）；
 *   2. `full` 的签名索引由工具注册表实时生成 —— 每个工具名与它的每个参数名
 *      都必须出现在文本里（新增工具/参数而忘了提示词 → 立即红）；
 *   3. 三种形态都必须保留治理约定块（同步纪律 / 标签 / 链接格式）—— rewrite
 *      时不许悄悄丢掉用户依赖的规则；
 *   4. 用户文本里的 `{{…}}` 必须被转义（DSH 对未知变量直接抛错，会让整个
 *      系统提示词装配失败）；
 *   5. `describePrompt()`（草稿预览，v0.22.7）必须与 `buildPromptText()` 逐字节
 *      一致 —— 设置页「按表单当前值预览」与保存后的真实注入不能是两套拼装。
 *
 *   node scripts/verify-prompt.mjs
 *
 * @module dsh-tiddlywiki/scripts/verify-prompt
 */
import assert from 'node:assert/strict'
import {
  buildPromptText,
  describePrompt,
  escapePromptBraces,
  normalizePromptMode,
  normalizePromptPreview,
  registerTiddlywikiTools,
  scopeBanner,
  tiddlywikiToolSummary,
  withScopeBanner,
  PROMPT_GOVERNANCE_BLOCKS,
  DEFAULT_PROMPT_MODE,
  PROMPT_SECTION_NAME,
} from '../lib/index.js'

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

// Register the real toolset against a stub registry: this is the same call the
// plugin makes at startup, so the summaries are the model-facing truth. The FULL
// definitions are kept too (v0.29.0): the rules the prompt section deliberately
// delegates to the schemas must be asserted against them, so "trimmed here" can
// never quietly become "gone everywhere".
const toolDefs = []
const ctx = { tools: { register: (def) => { toolDefs.push(def); return () => {} } } }
const deps = { scope: () => ({ client: undefined, ambiguous: false, dir: '/w' }), git: {}, autoCommit: () => {} }
registerTiddlywikiTools(ctx, deps)
const tools = tiddlywikiToolSummary()
/** Everything the model receives from the tool schemas, as one searchable text. */
const schemaText = JSON.stringify(toolDefs)

const slim = buildPromptText({ mode: 'slim', tools })
const full = buildPromptText({ mode: 'full', tools })

/**
 * slim 正文字符预算（见下面「slim 有长度预算」用例的长注释）。
 *
 * 2100 → 1200（v0.29.0）：这一版把与工具 description 逐字重复的句子删掉了
 * （写入/并发 4 条 → 1 条；工作区标记与「检索先窄后宽/AND」两条交还给
 * `put`/`search` 的 schema），实测正文 939 字符。预算跟着腰斩是**故意的**：
 * 它现在守的是"别再长回工具手册"，而不是给冗余留额度。被删掉的规则由下面的
 * 「委派的规则必须在 schema 里」用例逐条反向守住 —— 从提示词里删不等于丢了。
 *
 * 1200 → 1000（v0.30.62）：同一把尺子再用一次 —— 写入约定压成一句（`expectedModified`
 * /`force` 的语义逐字在 `put` 的 schema 里）、同步那条去掉与 schema 重复的自动 commit
 * 说明、intro 去掉「本机有一个」（多库下它是错的）。实测正文 881 字符。
 *
 * 1000 → 1160 → 1470（v0.31.0，两次）：先加「### 先查再答」（工具面从 57 涨到
 * 243 之后模型想不起先检索），再加「### 时效与去重」（作者 2026-10-26：agent 爱写
 * 短命内容、同一件事写多份互相矛盾的说法、正文里堆变更流水）。**实测 1390 字符**。
 * 这两块都是「时机与纪律」，schema 表达不了，因此不属于
 * v0.29.0 要清理的那类重复；上调与「关键约定必须在场」以及下面「时效三条」的
 * 逐条断言绑定 —— 删掉任何一条，断言立刻红。
 *
 * 1470 → 1550（v0.36.1）：「先查再答」**改写**成「第 0 步：先搜 wiki 再动手」。
 * 旧措辞把触发条件写成「**问题**可能已沉淀成笔记」，于是只有"提问"式请求命中，
 * 真实任务（写代码/导数据/连服务器）不命中 —— 2026-12-01 实测：某会话 67 次工具
 * 调用里第 38 次才第一次 search，且是在写笔记那一步。新措辞把触发点从「答不出」
 * 改成「开工前」，并点名触发类。字数 1390 → 1498，因此预算 +80。
 * 注意这里的判断标准仍然是「别长回工具手册」：+80 全部落在**时机**这一类，没有一个
 * 字是参数或返回契约的复述（下面那条「slim 不含参数清单」仍然逐字节守着）。
 *
 * 1498 → 1441（v0.36.10）：只删重复，不删规则 —— `tiddlywiki_get` 的分页/offset
 * 半句（该工具 description 与 `offset` 参数说明各有一整遍）与 `tiddlywiki_git_resolve`
 * 的参数复述（`files` / `strategy` / `keep-local` / `keep-remote` 全在它自己的 schema
 * 里，5-gram 覆盖 56%）各删一遍，共 −57。预算**不下调**：它守的是"别再长回工具手册"，
 * 而不是逐字追着当前字数跑（追着跑的话，下一次正当加规则就得先改两处）。
 * "从提示词删 ≠ 丢了"照旧由下面「委派的规则必须在 schema 里」兜住：`offset` 与
 * `keep-local` 已加进那份清单（schema 里必须在，提示词里必须在不到），两处一起删立刻红。
 *
 * 1441 → 1498（v0.36.11）：**唯一一次"加回去"**，加的是元规则 ——「以上是默认约定
 * （兜底）；本段末尾若还有用户追加的约定，两者冲突时以追加的为准」。作者 2026-12-14
 * 的口径是「内置 = 兜底，自定义 = 覆盖」，而实现里这只是**顺序**（`extra` 追加在正文后），
 * 两处都写强硬祈使句时模型没有任何依据判覆盖。这 57 字符买的是**所有**后续 extra 冲突的
 * 判据，不是某一条规则 —— 因此算"别长回工具手册"以外的那类，预算不下调（余量 52）。
 */
const SLIM_BUDGET = 1550

test('默认形态是 slim 且与 section 名一致', () => {
  assert.equal(DEFAULT_PROMPT_MODE, 'slim', 'v0.21.0 起默认应为 slim')
  assert.equal(PROMPT_SECTION_NAME, 'dsh-tiddlywiki')
  assert.equal(buildPromptText({ tools }), slim, '不传 mode 时必须等同 slim')
  assert.equal(normalizePromptMode(undefined), 'slim')
  assert.equal(normalizePromptMode('nonsense'), 'slim', '未知形态回落 slim')
  assert.equal(normalizePromptMode('full'), 'full')
})

test('工具注册表被真实填充（17 个 tiddlywiki_* 工具）', () => {
  assert.equal(tools.length, 17, `工具数应为 17，实际 ${tools.length}`)
  for (const t of tools) {
    assert.ok(t.name.startsWith('tiddlywiki_'), `工具名异常：${t.name}`)
    assert.ok(t.params.length > 0, `${t.name} 未采集到参数`)
  }
})

test('slim 不含参数清单（无第二份可漂移的 schema 副本）', () => {
  const sig = slim.match(/tiddlywiki_[a-z_]+`?（/gu)
  assert.equal(sig, null, `slim 出现了工具签名：${sig && sig.join(' / ')}`)
  // 形状名称可以提及，但不能出现参数列表的形态
  assert.ok(!/`tiddlywiki_[a-z_]+`（[a-z?]/u.test(slim), 'slim 不应出现 `tool`（参数…）')
  for (const t of tools) {
    for (const p of t.params) {
      assert.ok(!new RegExp(`\`${t.name}\`（[^）]*\\b${p.name}\\b`, 'u').test(slim), `slim 疑似残留 ${t.name} 的参数 ${p.name}`)
    }
  }
})

test('slim 有长度预算（防止再次膨胀成工具手册）', () => {
  // 1800 → 2100（v0.24.0）→ 1200（v0.29.0，见 SLIM_BUDGET 的注释）。
  // 预算的作用只是「别偷偷长回工具手册」——真正的守门是上面两条
  // 「slim 不含参数清单」+ 下面「关键约定必须在场」：谁想把 16 个工具的签名
  // 抄回来，签名断言先红，光靠预算也藏不住（一份签名目录 ≫ 300 字符）。
  // 因此这里只做**窄幅**调整；下一次要动它时请先证明规则不是冗余。
  const limit = SLIM_BUDGET
  assert.ok(slim.length <= limit, `slim 已 ${slim.length} 字符，超出预算 ${limit}`)
  assert.ok(slim.length < full.length, 'full 必须比 slim 长（否则说明模式没生效）')
})

/**
 * 作者 2026-10-26 的三条（原话）：agent 爱写短命内容、同一件事写多份互相矛盾的
 * 东西、正文里堆变更流水。「关键约定必须在场」只保证**块**还在；这里逐条钉住
 * **规则本身** —— 免得有人留着标题、把内容删空。
 */
test('时效三条：写清有效期 / 一件事只留一处权威表述 / 不写流水账 / 读后判时效', () => {
  for (const [label, text] of [['slim', slim], ['full', full]]) {
    assert.match(text, /valid-until/, `${label} 必须要求写清有效期（否则下个会话不知道这条还能不能信）`)
    assert.match(text, /原地改那一节/, `${label} 必须要求同一件事原地改，而不是另起一篇（多份矛盾 = 谁都不敢用）`)
    assert.match(text, /不写流水账/, `${label} 必须禁止正文追加"某日改了什么"的变更流水`)
    assert.match(text, /读到就先判时效/, `${label} 必须要求读到之后判定时效、并处理过期/被取代的内容`)
    assert.match(text, /说不清时效的/, `${label} 必须明说"说不清时效的别写进 wiki"`)
  }
})

/**
 * v0.36.1 —— 「什么时候该来查」必须写成**开工规则**，而不是答题规则。
 *
 * 第一版（v0.31.0）写的是「**问题**可能已沉淀成笔记…先 search」，于是只在"提问"
 * 式请求上生效：真实任务（导数据/改代码/连服务器）不是"问题"，模型不认为命中。
 * 这条用例钉住三件缺一不可的东西：
 *   ① 位置语义 = 开工前（「开工前」），不是「答不上来」；
 *   ② 触发类要**点名**（连服务器/数据库/云账号、密钥密码、项目/域名/仓库）——
 *      光说"可能记过"覆盖不到运维与数据导出这类活儿；
 *   ③ 成本不对称（一次检索很便宜）—— 否则模型会自己权衡然后跳过。
 */
test('「先搜再动手」是开工规则：无条件 + 点名触发类 + 成本不对称', () => {
  for (const [label, text] of [['slim', slim], ['full', full]]) {
    assert.match(text, /第 0 步/u, `${label} 必须以「第 0 步」的形式出现在开工位置`)
    assert.match(text, /开工前先\s*`?tiddlywiki_search/u, `${label} 必须无条件要求开工前先 search（"想不起来才搜"是旧措辞）`)
    assert.ok(/服务器|数据库|云账号/u.test(text), `${label} 必须点名"要连服务器/数据库/云账号"这类触发场景`)
    assert.ok(/密钥|密码/u.test(text), `${label} 必须点名"要密钥/密码"这类触发场景`)
    assert.ok(/很便宜/u.test(text), `${label} 必须写明检索成本很低（否则模型会权衡后跳过）`)
    // 反向：旧的"答题式"限定不得回来 —— 它正是这条规则失效的原因。
    assert.ok(!/问题可能已沉淀成笔记/u.test(text), `${label} 不得退回「问题可能已沉淀成笔记」的窄触发表述`)
  }
})

/**
 * v0.29.0 — THE OTHER HALF OF THE TRIM.
 *
 * The slim prompt no longer restates what `tiddlywiki_put` / `append` /
 * `batch_put` / `attach` / `search` already document (the model gets those schemas
 * on every request anyway, and the section's own intro says they are the
 * contract). That is only safe if the rules really ARE there — so this asserts
 * each delegated rule against the LIVE schemas. Deleting it from both places (the
 * failure mode a plain "the prompt must contain X" test cannot catch once the
 * test is relaxed) turns this red.
 */
test('委派给 schema 的规则必须在工具 description 里（从提示词删 ≠ 丢了）', () => {
  const delegated = [
    ['工作区标签自动打', 'ws/<项目名>'],
    ['工作区字段', '`workspace` 字段'],
    ['检索先窄后宽', '先在该工作区内检索'],
    ['查询多词 AND', '所有词都必须命中'],
    ['tags: [] = 清空标签', '清空全部标签'],
    ['覆盖时保留原有 type/tags/字段', '原样保留'],
    ['新笔记默认 Markdown', 'text/markdown'],
    ['fields.type 是内容类型保留字段', '内容类型'],
    ['attach 同名默认拒绝覆盖', '默认拒绝写入'],
    ['增量内容优先 append', '增量写入'],
     // v0.30.62：写入约定的正文压成一句「被拒后重读」，并发令牌本身只由 schema 说明。
     ['并发令牌（写入被拒后的动作）', 'expectedModified'],
    // v0.36.10：`get` 的分页/offset 与 `git_resolve` 的冲突策略都只剩 schema 一份。
    ['get 分页与 offset 续读', 'offset'],
    ['git_resolve 的冲突策略取值', 'keep-local'],
   ]
  for (const [what, needle] of delegated) {
    assert.ok(
      schemaText.includes(needle),
      `「${what}」既不在注入提示词里、也不在工具 schema 里（期望 schema 含「${needle}」）—— 这条规则真的丢了`,
    )
  }
  // 反向：这些句子**不该**再出现在 slim 里（出现了说明去重没做完）。
  // 关键：needle 必须与上面「schema 里必须有」用的是**同一个字符串**。
  // 旧写法把反向 needle 手写成了 `先在工作区内查` —— 那个措辞在全仓都不存在
  // （schema 里是「先在该工作区内检索」），于是这条反向断言永远为真、永久变绿，
  // 「去重没做完」这条回归根本没人拦（v0.29.0 审计实测）。
  const needleOf = (what) => delegated.find(([w]) => w === what)[1]
  assert.ok(!slim.includes(needleOf('工作区标签自动打')), 'slim 不该再复述工作区标记（已在 put 的 schema 里）')
  assert.ok(!slim.includes(needleOf('检索先窄后宽')), 'slim 不该再复述先窄后宽（已在 search 的 schema 里）')
   assert.ok(!slim.includes(needleOf('并发令牌（写入被拒后的动作）')), 'slim 不该再复述并发令牌（已在 put 的 schema 里）')
   // v0.36.10 的两句：删掉的半句不得回来（回来了说明去重被撤掉，而 schema 那边也就不用看了）。
   assert.ok(!slim.includes('超长会分页'), 'slim 不该再复述 get 的分页/offset（schema 里有两遍）')
   assert.ok(!slim.includes('files=[冲突文件]'), 'slim 不该再复述 git_resolve 的参数（schema 里逐字都有）')
 })

test('full 的每个工具与每个参数都出现在文本里（自动生成、不会过期）', () => {
  for (const t of tools) {
    assert.ok(full.includes(`\`${t.name}\``), `full 缺少工具 ${t.name}`)
    // 同一行内的参数必须属于该工具：逐行比对参数出现位置
    const line = full.split('\n').find((l) => l.includes(`\`${t.name}\``))
    assert.ok(line !== undefined, `full 未给 ${t.name} 单列一行`)
    for (const p of t.params) {
      assert.ok(line.includes(p.name), `full 的 ${t.name} 行缺少参数 ${p.name}：${line}`)
    }
    assert.ok(line.includes(`（${t.params.map((p) => (p.required ? p.name : `${p.name}?`)).join(', ')}）`), `${t.name} 的签名与注册表不一致：${line}`)
  }
})

test('full 的目录行数 = 工具数（没有多余/重复条目）', () => {
  const listed = full.split('\n').filter((l) => /^- `tiddlywiki_/u.test(l))
  assert.equal(listed.length, tools.length, `目录 ${listed.length} 行，工具 ${tools.length} 个`)
})

test('两种形态都保留治理约定块', () => {
  for (const block of PROMPT_GOVERNANCE_BLOCKS) {
    assert.ok(slim.includes(block), `slim 丢了治理约定块：${block.slice(0, 24)}…`)
    assert.ok(full.includes(block), `full 丢了治理约定块：${block.slice(0, 24)}…`)
  }
  for (const needle of ['tiddlywiki_git_sync action=pull', 'tiddlywiki_git_resolve', '[标题](/dsh-tiddlywiki/tw/#标题)', 'human-edited', 'agent-written']) {
    assert.ok(slim.includes(needle), `slim 缺少关键约定：${needle}`)
  }
})

test('提示词必须留住的约定（v0.24.0 立、v0.29.0 收敛到"只有它能说"的那些）', () => {
  // v0.29.0：这份清单**只剩** schema 表达不了的东西。工作区标记 / 先窄后宽 /
  // 多词 AND 三条已随去重移出（它们逐字住在 put / search 的 description 里，
  // 由下一条用例反向守住）。
  const needles = [
    ['硬过期字段', 'valid-until'],
    ['复查字段', 'review-after'],
    ['被取代字段', 'superseded-by'],
    ['淘汰权归属（只由人决定）', '淘汰只由人决定'],
    ['同步时机（开工 pull）', 'tiddlywiki_git_sync action=pull'],
    ['人类编辑标记', 'human-edited'],
    ['并发令牌的后续动作', '重读一遍再决定'],
  ]
  for (const [what, needle] of needles) {
    assert.ok(slim.includes(needle), `slim 缺少「${what}」：${needle}`)
    assert.ok(full.includes(needle), `full 缺少「${what}」：${needle}`)
  }
  // 反向：插件自己绝不删除 — 文本里必须留下这条禁令，而不是只字未提。
  assert.ok(/不要自行删除|只由人决定/u.test(slim), 'slim 必须写明「不要自行删除 / 只由人决定」')
})

test('enabled=false → 不产生任何文本（不注册空 section）', () => {
  assert.equal(buildPromptText({ enabled: false, tools }), '')
  assert.equal(buildPromptText({ enabled: false, override: 'x', extra: 'y', tools }), '')
})

/**
 * v0.36.11 —— 「内置兜底 / 自定义覆盖」必须写成**规则**，而不只是**顺序**。
 *
 * 作者 2026-12-14 的口径：内置正文是每个安装都成立的默认，用户那份 `prompt.extra`
 * 是本机例外、**覆盖**前者。但实现里这只是「extra 追加在正文之后」——两处都写成
 * 强硬祈使句时（内置「淘汰只由人决定」vs 某库 extra「过期的 wiki 该删就删」），
 * 模型没有任何依据判断后者是覆盖，实测表现是各取一半或干脆不动。
 *
 * 三条断言各管一件事：① 声明本身在场；② 冲突判据写成"以追加的为准"（不是含糊的
 * "两者结合看"）；③ 它必须排在用户文本**之前**——排在后面就管不到自己前面的话，
 * 也就退化成一句废话。
 */
test('规则优先级（v0.36.11）：内置是兜底、追加的覆盖它，且声明必须排在追加文本之前', () => {
  for (const [label, text] of [['slim', slim], ['full', full]]) {
    assert.match(text, /规则优先级/u, `${label} 必须声明规则优先级`)
    assert.match(text, /兜底/u, `${label} 必须说明内置规则是兜底`)
    assert.match(text, /以追加的为准/u, `${label} 必须写明冲突时以用户追加的约定为准`)
  }
  // 顺序：声明在追加文本之前（否则它管不到自己后面的话）。
  const withExtra = buildPromptText({ mode: 'slim', extra: '【本机例外】过期的 wiki 该删就删。', tools })
  assert.ok(withExtra.includes('【本机例外】'), '加的样例必须真的进了文本')
  assert.ok(
    withExtra.indexOf('以追加的为准') < withExtra.indexOf('【本机例外】'),
    '优先级声明必须排在用户追加文本之前',
  )
  // 结构：它必须是**最后一个**治理块（排中间会被读成"只覆盖它之前那几条"）。
  const last = PROMPT_GOVERNANCE_BLOCKS[PROMPT_GOVERNANCE_BLOCKS.length - 1]
  assert.ok(last.includes('规则优先级'), '优先级块必须排在治理块的最后')
})

test('extra 永远追加、override 取代内置正文但保留 extra', () => {
  const withExtra = buildPromptText({ mode: 'slim', extra: '团队规范：先看 wiki。', tools })
  assert.ok(withExtra.startsWith(slim), 'extra 必须追加在正文之后')
  assert.ok(withExtra.endsWith('团队规范：先看 wiki。'))
  const overridden = buildPromptText({ mode: 'slim', override: '只注入这一句。', tools })
  assert.equal(overridden, '只注入这一句。', 'override 必须整段取代内置文本')
  const both = buildPromptText({ mode: 'full', override: '只注入这一句。', extra: '附加。', tools })
  assert.equal(both, '只注入这一句。\n\n附加。')
  assert.ok(!both.includes('tiddlywiki_search'), 'override 生效后不应再出现内置目录')
})

test('用户文本里的 {{…}} 被转义（DSH 未知变量会抛错并炸掉整个装配）', () => {
  assert.equal(escapePromptBraces('a {{cwd}} b'), 'a {\u200B{cwd}} b')
  const text = buildPromptText({ mode: 'slim', extra: '示例：{{tiddler}} 与 {{a b}}', tools })
  assert.ok(!text.includes('{{'), '注入文本不得残留 {{（会让 DSH 装配失败）')
  assert.ok(text.includes('cwd') === false && text.includes('tiddler'), '转义不得吃掉用户文本')
})

// v0.23.5 — 连续花括号：`replace(/\{\{/g)` 只替换不重叠匹配，3 个及以上的 `{`
// 会残留 `{{`（实测 `{{{name}}}` → `{<ZWSP>{{name}}}`），而 DSH 对未知变量
// **直接抛错**——正是这个函数存在的理由，等于修了单层却漏了多层。
test('连续花括号（{{{…}}}）也必须被转义干净', () => {
  for (const sample of ['{{{name}}}', '{{{{x}}}}', 'a {{{b}} c', '{{{{{{deep}}}}}}']) {
    const escaped = escapePromptBraces(sample)
    assert.ok(!escaped.includes('{{'), `「${sample}」转义后仍残留 {{：${JSON.stringify(escaped)}`)
    assert.ok(!escaped.includes('{ {'), `不得改变可读性以外的字符：${JSON.stringify(escaped)}`)
  }
  const text = buildPromptText({ mode: 'slim', extra: '三段：{{{cwd}}} 与 {{{{deep}}}}', tools })
  assert.ok(!text.includes('{{'), '整段装配后仍不得残留 {{')
  assert.ok(text.includes('cwd') && text.includes('deep'), '转义不得吃掉用户文本')
})

// v0.22.7 — 草稿预览（设置页 POST /admin/prompt）的两个纯函数。
test('normalizePromptPreview 只放行 4 个字段，未知键/错类型被丢弃', () => {
  assert.deepEqual(normalizePromptPreview({ enabled: false, mode: 'full', extra: 'e', override: 'o' }), { enabled: false, mode: 'full', extra: 'e', override: 'o' })
  assert.deepEqual(normalizePromptPreview({ enabled: false, mode: 'full', extra: 'e', override: 'o', linkBase: '/x/' }), { enabled: false, mode: 'full', extra: 'e', override: 'o' }, 'linkBase 不属于草稿（预览只描述默认作用域）')
  assert.deepEqual(normalizePromptPreview({ mode: 'nonsense', extra: 42, enabled: 'yes', nope: 'x' }), {}, '未知形态/错类型必须被丢弃（回落内置默认）')
  assert.deepEqual(normalizePromptPreview(undefined), {})
  assert.deepEqual(normalizePromptPreview('not-an-object'), {})
  assert.deepEqual(normalizePromptPreview(null), {})
})

test('describePrompt 与 buildPromptText 同一份实现（预览 = 将来保存后的注入）', () => {
  for (const mode of ['slim', 'full']) {
    const d = describePrompt({ mode }, tools)
    assert.equal(d.mode, mode)
    assert.equal(d.enabled, true)
    assert.equal(d.text, buildPromptText({ mode, tools }), 'describePrompt 必须与保存路径逐字节一致')
  }
  assert.equal(describePrompt({ mode: 'full', extra: '附加。' }, tools).text, buildPromptText({ mode: 'full', extra: '附加。', tools }))
})

test('草稿预览：形态差别可见、enabled=false 为空、未知形态回落 slim', () => {
  const draftSlim = describePrompt(normalizePromptPreview({ enabled: true, mode: 'slim' }), tools)
  const draftFull = describePrompt(normalizePromptPreview({ enabled: true, mode: 'full' }), tools)
  assert.notEqual(draftSlim.text, draftFull.text, '切换形态后草稿预览必须不同（这是被修掉的 bug）')
  assert.ok(draftFull.text.includes('tiddlywiki_search'))
  assert.equal(describePrompt(normalizePromptPreview({ enabled: false, mode: 'full' }), tools).text, '')
  assert.equal(describePrompt(normalizePromptPreview({ enabled: false, mode: 'full' }), tools).enabled, false)
  assert.equal(describePrompt(normalizePromptPreview({ mode: 'nonsense' }), tools).mode, 'slim')
  assert.equal(describePrompt(normalizePromptPreview({ mode: 'nonsense' }), tools).text, draftSlim.text)
})

test('多库作用域横幅（v0.28.0）：单库逐字节不变，多库必须点名', () => {
  const SINGLE = { ambiguous: false }
  const MULTI = { ambiguous: true, id: 'work', label: '工作' }

  // 单库：横幅为空，文本逐字节不变 —— 现有用户的注入预算一个字都不多。
  assert.equal(scopeBanner(SINGLE), '')
  assert.equal(withScopeBanner(slim, SINGLE), slim)
  assert.equal(withScopeBanner('', MULTI), '', 'prompt.enabled=false 时不许只剩横幅')

  // 多库：必须点名，且说明所有工具都只作用于它、每条回执也会标明。
  const banner = scopeBanner(MULTI)
  assert.match(banner, /本会话作用域：工作（work）/)
  assert.match(banner, /工具都只作用于这个知识库/)
  const composed = withScopeBanner(slim, MULTI)
  assert.ok(composed.startsWith(banner), '横幅必须在正文之前')
  assert.ok(composed.includes(slim), '正文必须原样保留在横幅之后')

  // 作用域指向一个没在跑的库时，原因要带进横幅（模型才知道该让用户做什么）。
  assert.match(scopeBanner({ ...MULTI, reason: '知识库「工作」当前没有运行，请先在界面上启动它再试' }), /请先在界面上启动它/)

  // 多库的文本仍必须有界——它每个会话都要注入一次。预算必须**跟着 SLIM_BUDGET 走**：
  // 旧版把这个数手写成 1800，而 v0.29.0 把 slim 从 1918 瘦到 1011 之后它就再没跟上，
  // 于是一个"永远成立"的数留在这里假装在守门。横幅实测 ~70 字符，给 200 余量。
  const multiBudget = SLIM_BUDGET + 200
  assert.ok(composed.length <= multiBudget, `多库注入文本过长：${composed.length} 字符（预算 ${multiBudget} = slim ${SLIM_BUDGET} + 横幅余量 200）`)
})

/**
 * v0.30.62 — 多库的链接必须指名库。
 *
 * 裸 `/tw/#标题` 在多库下不是「本会话那个库」：助手正文里的链接跟随**焦点库**，
 * 而写进笔记正文的同一个链接会把中央 TW 的 iframe 直接导航到**默认库**。所以
 * 作用域带 id 时，正文里的链接格式必须换成 `/tw/<id>/`，并且明说要写那个 id。
 */
test('多库链接（v0.30.62）：带库 id 的链接格式 + 明确警告，且仍在预算内', () => {
  const multi = buildPromptText({ mode: 'slim', tools, linkBase: '/dsh-tiddlywiki/tw/work/' })
  assert.ok(multi.includes('[标题](/dsh-tiddlywiki/tw/work/#标题)'), '多库正文必须给出带库 id 的链接格式')
  assert.ok(multi.includes('必须写上面横幅里那个库 id'), '多库正文必须说明为什么要带 id')
  assert.ok(!multi.includes('[标题](/dsh-tiddlywiki/tw/#标题)'), '多库正文不得再给出裸 /tw/ 的链接示例')
  assert.ok(multi.length <= SLIM_BUDGET + 200, `多库正文过长：${multi.length}`)

  // 单库保持逐字节不变（默认 linkBase）——现有安装的注入一个字都不多。
  assert.ok(slim.includes('[标题](/dsh-tiddlywiki/tw/#标题)'))
  assert.ok(!slim.includes('必须写上面横幅里那个库 id'))
})

if (failures > 0) {
  console.error(`\nverify-prompt: ${failures} 项失败`)
  process.exit(1)
}
console.log(`\nverify-prompt: 全部通过（slim ${slim.length} 字符 / full ${full.length} 字符 · ${tools.length} 个工具）`)
