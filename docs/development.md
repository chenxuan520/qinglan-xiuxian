# 开发与部署

[返回项目首页](../README.md)

唯一官网是 [xiuxian.011203.xyz](https://xiuxian.011203.xyz/)，由 Cloudflare Pages 托管。README 和仓库网站栏只使用官网域名；平台域名仅供部署检查。发布新版本时须同步 Cloudflare；仅推送 GitHub 不会更新官网。

## 待办

- 多语言支持：暂缓实施。后续先统一术语与文案标识，再处理界面、Canvas 留影、帮助、剧情和 AI 对白的翻译及排版；保留现有存档和玩法数值，语言资源按需加载，不引入本地字体。验收须覆盖手机横竖屏、窄屏、离线回退和语言切换，不扩大平衡测试矩阵。

## 行前提示与街巷说明

`preparation-advice.ts` 只读当前行囊，依次比较本命炼器、可承担的较低阶根基和未生效的时效丹；费用、折扣、年岁与可服条件调用原规则。仅在普通历练失败结算页显示文字，首页和通关成功页不渲染该建议，不自动消费或增加战斗步骤；未完历练、寿尽、欠供奉、天劫等状态收起建议。建议不推断败因，也不承诺通关。`training-preview.ts` 固定当前搭配与年岁，仅增加所选根基一级，经 `spiritPower` 的真实 `Game` 入场计算对比气血、本命伤害与移速；洞府三卡与结算建议共用，不改变修习消费或平衡。

`settlement-directory-source.ts` 在人间面板的去处清单主动展开后才加载 `settlement-directory.ts`，避免把坊市报价模块并入首页。加载合并与离线资源沿用 `ModuleSource`；完成时重读当前存档，收起、离开或锁档后不写入迟到结果。冷加载失败时浏览器会缓存共享依赖的失败，单给入口加片段不能可靠恢复，因此这里只显示受保护的 `refresh-game`「重新加载」，保存未成功时留在原页。清单只解释既有事务，真实办理仍走原预检及保存流程。`human-recollection.ts` 仅提示已经相识、当前可回访的旧事或已发现的未读家书，不提前暴露陌生人物和家人结局；茶馆旧书通过 `assetUrl('novel/')` 主动新开独立阅读页，不读写游戏存档、不替代听书结算。

## 本地运行

需要 Node.js 22.18+ 和 npm。

```bash
npm ci
npm run dev -- --port 5173 --strictPort
```

打开终端显示的地址，默认是 `http://localhost:5173`。手机与电脑在同一局域网时，可使用终端显示的 Network 地址访问。

```bash
npm test           # 战斗、成长、存档与立绘映射测试
npm run build      # TypeScript 检查与生产构建
npm run preview    # 预览 dist 中的生产版本
npm run balance    # 固定种子的难度与六境连续战斗模拟
npm run balance:training # 天灵根与普通双、三灵根的连续六境及悟道终关对照
npm run balance:realms -- --roots=heaven --seeds=307,619,997 # 不强化、不复活的七境顺推对照
npm run balance:passives # 三路线、三灵根的终关功法对照
npm run balance:trial # 四档境界的终关挑战模拟
npm run balance:tribulation # 五次天劫的满配 AI 模拟
npm run balance:ci # 每次提交：840 条前六关裸开荒目标验收与日志
npm run perf:sim # 每次提交：四个固定场景，含终关仙尊末段的逐帧模拟耗时基准
npm run size:check # 每次提交：独立目录构建并校验入口 JS/CSS 体积预算
npm run perf:render # 每日与手动：无头 Chrome 实测 60 秒帧率与长任务（仅报告）
npm run balance:gate # 扩展回归；核心改变自动强制完整目标门禁
npm run balance:gate:full # 三难度、20 样本/组、用户确认的裸开荒与成长目标
npm run format:check
npm run check:npc-ai # 生成 Worker 类型并检查独立后端
```

永久修为的关卡系数、妖王奖励和固定敌人定标位于 `src/core/data.ts` 的 `STAGE_CULTIVATION_RATES`、`STAGE_BOSS_CULTIVATION`、`FIRST_STAGE_CLEAR_CULTIVATION` 与 `STAGE_REALM_STEPS`；击杀累加在 `src/battle/game.ts`，境界门槛与结算在 `src/core/progress.ts`。对局规则与存档结构共用当前版本：当前结构版本以 `src/core/progress.ts` 的 `SAVE_SCHEMA` 为准；旧版存档在 `readSave` 单点归一，保留永久进度、补齐可选默认字段，放弃旧格式的未完成对局，不维护逐版本运行时分支；更高版本只读不写。调整数值时同步 [永久修为说明](gameplay.md#永久修为与秘境推进)、游戏内指南和 [验证记录](verification.md)。

第三至六境精英节奏配置集中在 `src/core/data.ts` 的 `ELITE_PACING`，波次调度与出生气血在 `src/battle/game.ts`。精英节奏与后半程波次为固定规则，恢复时不重新放大在场敌人气血。`lateEliteWaves` 记录是否已接上后半程波次，与 `nextElite` 一起保存，恢复时不重新放大在场敌人气血。变更覆盖波次边界、精英上限、暂停恢复与快照校验时，运行 `tests/battle/elite-pacing.test.ts`；完整难度和分灵根对照见 [验证记录](verification.md)。

灵威概览仍由 `src/core/spirit-power.ts` 使用真实Game计算；履历详情在 `chronicle-content.ts` 按需加载，`chronicle-source.ts` 按当前构建清单重试，关闭后迟到回调不重开。`power-breakdown.ts` 固定实际入场本命与路线，逐项移除来源重算，不复制战斗伤害公式；`spiritPower` 的可选路线仅用于此项对照，默认行为不变。`power-details-ui.ts` 展示完整数值及正负增幅；所有行是各自与移除状态比较，不能相加。新模块随完整离线资源缓存，不新增存档字段或依赖。

根基收益在 `src/items/training.ts`：悟道用 `powerTrainingEffect(n) = n + 0.1 × max(0,n−10)^2`，淬体/身法仍用 `trainingEffect`，前十阶与修炼费用、年岁均不变。献物专长用一次固定折价覆盖最少连续阶数，差额补灵石；逐阶年岁向上取整到0.1后相加，供奉单独预留。剩余境界/满阶额度不足以用完整份抵价时零消耗拒绝，不产生可结转余额；精研每阶真实结算，保留五/十阶赐丹。办理仍经 clone→writeSave→apply，写入失败不扣物、修习或记冷却。

`balance:realms` 不会购买永久强化，不能用它代替“正常投入所得资源”的通关测试。两种策略的样本、参数、逐关境界和局限见 [天灵根逐关成长验证](verification/2026-10.md#2026-10-03--天灵根逐关成长复核)。外部辅助模拟与原始结果不随仓库分发，现有命令与外部脚本的复现范围分别说明。

`balance:ci` 每次提交只运行 840 条**前六关、初入仙途、无辅助**真实路线：七种灵根 × 正/魔/兼修 × 手机/电脑 × 20 固定种子，合法本命轮换，共覆盖十种五行本命。无广告、训练、炼器、丹药、宗门或重试，成功为 `cleared >= 6`，不能称作成仙。本轮新规则单独运行实测 Node 24 约 2.2 分钟、Node 22 约 2.6 分钟，逐局数据完全一致；GitHub 托管机器实测约 5 分钟，与完整矩阵并发的本机实测约 6.2 分钟。耗时按实际日志记录，不能保证所有机器固定两分钟完成。当前引擎只跑一遍，源依赖摘要用于记录和防止运行中源码变化，不再为快检追加旧引擎或长矩阵。

快检与完整模拟默认使用 Node.js `availableParallelism()` 返回的可用并行度，不设固定 worker 数量上限。完整模拟可用 `npm run balance:gate:full -- --jobs=N` 指定并行数，按输入的正整数执行，不再截断；正在执行的作业继续使用启动时配置。worker 完成一条后从公共队列领取下一条，减少快 worker 等待慢批次的时间；保留原样本计划、固定种子及单条模拟规则，最终按样本键排序并校验覆盖，异常与提前退出仍保留原始诊断。历史对照仍加载指定工作树的模拟器。快检分别记录引擎依赖摘要与包含 worker 的执行脚本摘要，开跑与收尾均核验；完整分片和本地报告导入也把 worker 纳入版本一致性检查。

用户最新确认的整体通过率硬门槛（绝对百分点，覆盖旧七关目标）：天灵根 70–100%、异灵根 50–100%、双灵根 20–85%、三灵根 2–60%、四灵根 0–30%、五灵根 0–25%、无灵根 **0–10%**。2026-11-12 起按新走位（76ba7df）放宽异 / 双 / 三灵根上限；快检代表熟练走位，防止改动崩坏，不代表普通玩家通过率。异常、漏样本、重复样本、错误妖王身份/死亡记录及越界通过率都非零退出。计划分母不因缺失样本减少。路线、本命和手机/电脑分别打印；分组差异单独诊断，不混入玩家未授权的额外整体目标。

每次快检在已忽略的 `artifacts/balance-ci/` 生成 JSON、逐战 CSV 和中文摘要，直接打印灵根逐关、路线、本命、场地、耗时与妖王统计，并写入 GitHub Actions Summary。成功或失败均保留 artifact 14 天。失败邮件使用 GitHub 自带 Actions 通知，仓库代码无法替用户开启个人邮件设置（GitHub Settings → Notifications → Actions → Email / 仅失败）。

每天**北京时间 12:00**（UTC cron `0 4 * * *`，可能排队延迟）运行 `balance:gate:full`；也能在 Balance gate 手动选择 full。完整矩阵共 10,080 条：七根 × 三路 × 两场地 × 四种投入 × 三难度 × 20 固定种子。裸开荒一试即停，收益养成、仅广告复活/借寿、理论上限（广告物资不计冷却、根基与炼器尽量修满，寿元不足时为出战预留年岁）分别统计，其他投入至多每关 5 次且有有限操作预算。记录七关进入率、累计连通率、成功/失败耗时、90 秒修为/境界、每只妖王实际出场、击杀或存活观测下界，不能把未进入或未击杀记成零秒击杀。另做真实重复首关，首通修为只能领一次。默认完整命令只验收当前矩阵，保留前六关通过率、首关天灵根 90 秒九成中期、跨大境界至少五倍和技术完整性硬门槛；终关按用户确认只展示实测，妖王演出和本命差异列诊断。

GitHub 全量通过本地可复用工作流 `balance-full.yml` 分为 16 片（零起算，编号 0–15），每片独立安装 Node 22 与依赖，运行 `npm run balance:gate:full -- --shard=INDEX/16 --report=artifacts/balance-shards/shard-INDEX.json`；不设置矩阵 `max-parallel` 或额外 CPU 上限，单片仍使用全部可用并行度，失败不会取消其他片。`balance-shards.ts` 按 `caseKey` 的 SHA256 排序后轮转分配原固定计划，每片 630 条，避免原种子、设备或路线排列造成慢样本集中；不改变游戏、AI、种子、10,080 样本或验收范围。每片原始 JSON 保留提交 `commit`、源码 `currentHash`、模拟控制脚本 `executionHash`、全计划 `planHash` 身份及原样结果与异常，上传为 `balance-shard-INDEX`，保留 14 天并允许同 run 重试覆盖。分片失败且未取消时，另将实际存在的 `/tmp/qinglan-balance-failed-*/samples.json` 上传为独立的 `balance-diagnostics-INDEX`，保留 14 天且支持重试覆盖；没有诊断文件时忽略，不伪造文件。诊断 artifact 不匹配正式合并输入的 `balance-shard-*`，不会把 worker 崩溃时的部分样本当作正式分片。

合并作业从本 run 下载全部 `balance-shard-*`，在各 artifact 子目录下递归收集 JSON，执行 `npm run balance:gate:full -- --merge-shards=artifacts/balance-shards --shard-count=16`，显式要求 16 片；缺片、重复片、身份混合或覆盖不符均拒绝合并。全部身份与覆盖核对通过后才执行原有全部指标、42 组重复首关收益测试及门禁，42 组仍在聚合阶段原样运行，再沿用原日报生成、上传及诊断失败链路。可复用工作流通过 `workflow_call.outputs.report-id` 返回日报 artifact ID，原发布作业继续使用 `needs.full.outputs.report-id`；日报与完整结果上传也允许同 run 重试覆盖。

push / PR 只执行原840条快检、模拟性能及构建体积门禁，不按数值文件变化追加10,080条完整矩阵或渲染采样；旧变更检测作业和脚本已移除。全量与渲染仅每天北京时间12:00定时或手动选择执行；手动full运行完整矩阵与渲染，render_only仅渲染，两者同时选中时以render_only为准。全量作业按「仓库＋分支」共用并发组，同分支新的定时或手动全量取消旧全量及排队任务；普通推送不入组、不打断日测，不同分支和仓库互不取消。GitHub以任务进入并发组的顺序选择保留者，不保证提交时间顺序。

完整作业在门禁失败后仍生成并上传 HTML、原始结果与 `diagnostics.json`，上传后由 `scripts/balance/check-balance-report.ts` 严格核对诊断：Error、未通过、缺文件 / 坏 JSON / 协议或计数无效均非零退出；Warning 仅打印、不改验收区间。被取消的全量作业跳过日报生成、上传和诊断验收，不让取消造成缺报告错误；发布作业同时排除被取消的依赖，后续游戏发布也排除已取消工作流，避免不完整矩阵覆盖原日报。正常失败仍通过 `always()` 发布本仓库 master 报告，整个 Balance gate 保持失败，沿用 GitHub 个人 Actions 失败邮件通知。后续游戏发布会保留最新完成的正式报告，不因失败而回退旧的绿色结果；恢复仍接受此前已完成的可信master数值push报告，快检性能同样保留push来源，均不重新触发全量。报告显示实际时间与源提交，不冒充当前游戏的测试版本。

历史双向研究入口 `npm run balance:gate -- --full` 仍冻结 `d10f276` 作真实旧引擎对照（所有产品源码一致才复用），比例 ±10 个百分点、耗时中位 ±20% / P90 ±25%、妖王存活 ±25% / ±30%、修为 ±20% 等旧版本差异如实记录。它不是默认两分钟 CI 或日测，不能把本轮明确授权提高的收益判成未授权差异；不自动更新基线。报告路径只允许 `artifacts/` 或 `/tmp`，不得删失败样本、截掉掉落物或伪造通过。

**每日完整报告：<https://chenxuan520.github.io/qinglan-xiuxian/balance-report/>**。`balance:report` 将完整结果生成静态网页，灵根、路线、本命法宝、手机/电脑场地、投入及难度可组合筛选；子组用实际逐局数据重新统计，计划分母保留缺失样本，空组合明确提示无测试样本。图表提供逐关累计通关率柱状图、胜局耗时中位折线图及妖王击杀存活中位条形图，汇总维度可自由勾选灵根、路线、本命法宝、场地、投入及难度，支持任意组合；全部取消时合计当前筛选。每组通关率保留该组计划分母，耗时直接汇总原始观测后求中位数。每页最多显示 8 组，可前后翻页或直接选择页码，分组不截断；长图例在手机上正常换行，可点击切换显示。点击「生成图表」才绘图；筛选、汇总规则或图表类型变化后保留旧图并标记过期，重新生成前不能保存。可保存含筛选条件、汇总规则、分组页码、测试版本和时间的 PNG，图片只包含当前图表页。胜局与已击杀妖王分别计算，空观测不当零秒。原始逐局数据另提供 JSON。测试失败仍发布失败日报，Actions 保持失败；生成时间和测试源提交明确标注。`balance-daily-report` artifact 保留 90 天，然后作为现有 GitHub Pages 下的目录上传，**生成报告从不提交仓库、不建立报告分支**。日报发布使用最近成功游戏部署的源版本构建游戏，再加入本次报告，避免报告覆盖游戏或回滚到测试开始时的游戏；普通游戏发布恢复本仓库 master 最近完成的正式定时或手动full报告，并兼容此前已完成的可信数值push报告；排除PR、分支和未完成任务产物。没有首份日报时目录尚未生成；执行或排队期间继续显示上一份。Cloudflare 主站不发布测试报告。恢复或发布已完成日报时，用当前展示代码重新生成页面和接口，保留测试源提交、生成时间与逐局数据，不伪称重跑了矩阵。

完整报告的生成时间固定按Asia/Shanghai显示并标注「北京时间」，原始JSON与版本核对保留原时间戳。完整报告标题旁提供「刷新报告」按钮，重新加载最近已发布的报告；它不触发新的平衡测试。逐局明细以`cache: no-store`读取，避免新页面混入旧JSON。手机窄屏放不下时按钮自然移至标题下一行，状态短语和诊断链接按语义整块换行。

本地跑完相同的完整命令后，也可用已登录的 GitHub CLI 导入，覆盖同一在线日报，无需再跑一遍矩阵：

```bash
npm run balance:gate:full
npm run balance:upload -- artifacts/balance-gate.json --dry-run
npm run balance:upload -- artifacts/balance-gate.json
gh run list --workflow balance-import.yml --branch master
```

上传也接受 `.json.gz`；`--dry-run` 只用本地 master 引用校验，不上传或派发。正式上传会重查远端 master；源提交必须是本仓库 master 的祖先，Git 中全部 `src/` 原始字节及模拟脚本的相对依赖须与当前 master 一致，报告 `currentHash` 必须匹配源提交。报告须保留完整协议、10,080 个互不重复的计划身份（正常结果与明确的模拟异常合计）和全部 42 组重复首关记录。两端均校验，接收端重算门禁与统计，不信任上传文件的通过标记；不完整、版本不符或损坏的输入不覆盖现有报告。完整但未通过的报告仍发布为红色，导入 Actions 同样失败，不擅自调整游戏数值或容差。

`balance:upload` 将 gzip（最多 64 MiB，解压最多 512 MiB）暂存在唯一 `balance-local-input-*` **草稿** Release 的单个 `balance-input.json.gz` 附件，并派发仅 master 可运行的 `balance-import.yml`。这是临时传输，不发布正式 Release 或 tag；输入 SHA-256、附件归属、上传者身份、源码及完整样本校验后才生成 `balance-daily-report` artifact（90 天）。原始 gzip 另存 `balance-local-input` artifact（90 天），两份产物均保存后工作流删除该临时草稿；上传或派发失败会尝试清理本次草稿，接收校验失败则保留输入供排查；派发请求超时等结果不确定时也保留草稿，避免删除已被接收的输入。删除失败或任务取消时可在 Releases 检查对应临时草稿，原始本地结果始终保留。需要 GitHub 登录拥有仓库内容写入和 Actions 派发权限，不额外配置长期密钥。页面、`results.json`、`diagnostics.json` 保留原始测试提交/时间/用时，并附本地来源、导入时间、输入摘要及导入 run ID。导入只发布报告，保留最近成功部署的游戏和其他日报；后续游戏发布也恢复这类正式手动导入产物。已有定时和手动全量任务不因此重跑或取消。

诊断区位于统计筛选之前，明细默认折叠，点击展开；Error / Warning 数量与通过状态始终可见，刷新后恢复折叠。报告页 favicon 复用主界面的 `favicon.svg`，相对路径兼容 GitHub Pages 子目录。诊断覆盖整次测试：红色 **Error** 包括执行异常、覆盖校验及硬门槛失败；黄色 **Warning** 包括历史差异、妖王演出和路线/本命/场地差异，不单独导致门禁失败。已列入硬失败的历史差异仍保留 Error。筛选不会隐藏总体错误。 妖王存活 P90 只统计初入仙途、无辅助且已击杀的记录，至少需10次有效击杀；前六境上限为120秒，终关六位旧王为240秒、最后仙尊为360秒，严格超过才提示偏长。该阈值只影响诊断，不调整实际战斗。

本地 AI 可直接请求静态 GET 接口 **<https://chenxuan520.github.io/qinglan-xiuxian/balance-report/diagnostics.json>**，无需凭证；与每日页面同时更新。`schemaVersion: 1`，包含真实 `commit/currentHash/generatedAt`、`passed`、计划/返回样本数、`counts.error/warning` 和 `items`。每项提供 `severity`（`error` / `warning`）、`category`、`source`、原始 `message`、中文 `displayMessage` 和可确定的 `scope`（灵根/路线/本命/场地/投入/难度/种子，或关卡/妖王）。关卡与妖王编号从 0 开始；未知格式保留原文、范围为空，不猜测原因。`scope: whole-run` 表示整次测试；诊断为筛查线索，不是自动证明了根因。需要逐局佐证时读取同目录 `results.json`，核对提交和时间后关联样本。

```bash
curl --fail https://chenxuan520.github.io/qinglan-xiuxian/balance-report/diagnostics.json
```

法宝日测 `weapon-benchmark.yml` 使用 16 个独立 runner，每片通过 `weapon-benchmark-shards.ts --shard INDEX/16 --out DIR` 执行原测评工具；同件法宝的自然流程、双侧配对、定向培养、新种子复验及连续六关流程都归到同片，按原计划实际记录数均衡分配，避免附加复验集中拖长尾部。每片默认使用 `availableParallelism()`，不再固定3个worker或另设64个worker上限。原47,040条实战/配对与80条连续流程共47,120条；分组只改变执行位置，不改法宝、AI、种子或模拟频率。实际CPU、worker与时间写入独立执行记录。

法宝原始分片（`weapon-raw-INDEX`，含失败时已落盘的部分记录）保留14天；合并只读取本run产物，核对提交、源码/工具摘要、run编号、完整计划、十六片身份及全部原始样本，缺片、重复、混源与未完成片均失败。全部校验后按原单机文件分组与连续流程次序统一计算原统计，不平均各片摘要。完整或失败的五份公开报告仍上传原`weapon-daily-report`并沿原路径发布，90天保留期、每日北京时间12:00与手动入口、取消不发布及新任务取消旧任务的规则不变；普通推送不启动法宝日测。

## 官网超强自动策略

设置统一使用「自动策略」标签。默认路线、本命优先、保命稳进、极致进攻、指定法宝五项普通规则只改变自动选技；官网的 `strong` 同时接管走位与自主选技，观测和 Actor 前向推理在按需模块内执行。运行循环沿用 `autoplayMoveInterval()`：通常120ms，归墟引力、诛仙一剑及冲锋预警等高危状态60ms；选技等待0.9秒，只能消耗原有合法重悟次数，不改机缘概率、伤害或成长属性。加载未就绪、失败或推理异常时临时使用普通默认规则，不改写已保存的策略。

`vite.config.ts` 定义 `__QINGLAN_STRONG_AI__ = !standalone && process.env.VITE_STRONG_AI === '1'`，由 `src/core/build-mode.ts` 导出 `STRONG_AI_ENABLED`，Node源码测试缺省为false。`build:cloudflare` 显式开启；普通构建与Pages默认关闭，单机模式强制关闭。这些关闭构建无超强选项、无权重请求或缓存探测，不因导入含 `strong` 的存档而开启。选项显示名为四字「超强策略」；仅启用构建且当前选中或预览 `strong` 时显示小圆问号，视觉尺寸与44px点击区域分开。996局固定开局模拟实战对比不代表真人胜率或每局通关保证。

`SAVE_SCHEMA = 52`，`SaveData.autoplayBuild.mode` 增加 `strong`；策略随同版本导出导入、续局及轮回保留。未解锁时选中超强仅为当前设置面板的预览，不改存档；完成本设备解锁且加载成功后，按 clone → writeSave → apply 保存并生效，保存失败可重试，关闭或切换后的迟到结果不得落档。设备资格单独存于 `qinglan-strong-ai-unlocked-v1`，不进入存档、不随导档转移，游戏内清档、轮回、普通／极限切换和清缓存均不删除；清理浏览器网站数据才会丢失。解锁成功后下载或策略保存失败不要求重复解锁；设备解锁不计入本世 `adUsage` 或道果扣分。

固定权重 metadata 位于 `src/battle/strong-ai-weights.ts`：客户端地址 `/ai/weights-v1.bin`、独立 CacheStorage `qinglan-strong-ai-v1`。加载时校验401696字节、SHA-256、`QLAI` 文件头、版本1、两个Actor长度44386／56034和有限数值；命中缓存也须校验，损坏缓存不能用于推理。校验通过后缓存，失败保持普通规则并允许设置中重试。权重不进入游戏普通离线清单；「清除所有缓存资源」包括该独立权重缓存，保留设备解锁与人物存档。

冻结输入为 `artifacts/ai-train/step1-movement-best.json` 和 `artifacts/ai-train/choice/step2-choice-best.json`。导出只读取输入，逐个验证原JSON权重是有限数、长度正确且与Float32回读完全相等，再裁去Critic；不先 `fround` 再比较。执行：

```bash
node --experimental-strip-types scripts/ai-train/export-game-weights.ts
```

输出仅位于忽略目录 `artifacts/ai-train/ai-weights-v1.bin`：`QLAI`＋小端u32版本1＋小端u32的44386／56034＋小端Float32，合计 **401696字节**，SHA-256为 **`bfe963be9d4e8a708f6df5249e6dd5379d0b79b0fe0af9821ea316688b7fc637`**。不把权重放进Git、`src`、`public` 或 `approved-binaries.json`，不改写冻结JSON。

正式附件为 [ai-weights-v1.bin](https://github.com/chenxuan520/qinglan-xiuxian/releases/download/v0.0.1/ai-weights-v1.bin)，与宣传资源沿用既有Release托管，不创建游戏版本标签。仓库Actions变量 `QINGLAN_AI_WEIGHTS_URL` 已配置为该地址，`.github/workflows/cloudflare.yml` 将其传给同名环境变量；恢复脚本缺少地址时明确失败。未配置URL时，本地测试可用 `QINGLAN_AI_WEIGHTS_FILE` 指向已导出文件；已配置URL时以URL为准。`scripts/assets/restore-ai-weights.ts [outDir]` 默认恢复到 `artifacts/cloudflare/ai/weights-v1.bin`，使用curl及发布机代理，严格要求最终HTTP 200、长度和SHA一致，再原子替换；失败保留已有目标文件并使发布失败。`deploy:cloudflare` 先完成开启超强的构建和体积门禁，再依次恢复宣传视频、权重，最后上传Wrangler。

按用户要求，新广告位首次部署沿用现有有效投放。`deploy:house-ads` 使用既有Actions `CLOUDFLARE_API_TOKEN`，先部署支持第五位的Worker，再执行 `0006_strong_ai_placement.sql`。该语句仅在D1仍为旧四位设置时给已启用且至少一端权重大于零的创意追加 `strong-ai`，保持素材、链接、双端权重、供给与原投放位置，补新位默认名并递增revision。部署日志先列旧配置、后列读回结果；重复发布不重复添加，也不重开管理员随后取消的位置。空投放和已有五位的自定义配置不覆盖；迁移失败使发布任务失败，需检查实际Cloudflare错误与D1权限后重试，不能把Worker上传成功视为已完成投放。

本机验证使用独立输出目录，不能默认构建并清空正在服务的 `dist`：

```bash
VITE_STRONG_AI=1 npm run build -- --base / --outDir artifacts/strong-ai-preview --emptyOutDir
node --experimental-strip-types scripts/build/size-check.ts --dir artifacts/strong-ai-preview
QINGLAN_AI_WEIGHTS_FILE=artifacts/ai-train/ai-weights-v1.bin node --experimental-strip-types scripts/assets/restore-ai-weights.ts artifacts/strong-ai-preview
```

随后按[本机5173安全更新](rules/release.md#本机-5173-安全更新)追加资源、固定离线清单及其他公共文件；在原子替换入口前，用恢复脚本将已校验权重原子写入 `dist/ai/weights-v1.bin`。不重启服务、不刷新用户页面、保留旧hash资源。

导出与恢复测试用合成输入覆盖无损转换、坏长度、非有限数、HTTP失败、SHA不符及原子写入失败，可由仓库测试运行。原始训练一致性测试对照仓库内的 `scripts/ai-train/model.ts`、`observation.ts`、`choice/model.ts`、`choice/obs.ts` 与本地私有 checkpoint/权重（`artifacts/ai-train/`，不提交 Git），须在具备权重输入的本机运行；纯净 CI 缺少本地权重与 checkpoint 时会跳过，不能将缺输入时的跳过当作一致性通过。三步完整训练脚本位于 `scripts/ai-train/`，训练历程与验证记录见 `docs/ai-training.md`。比较真实场景观测、原始Actor logits误差小于1e-6及最终决策一致性，不运行训练或用长平衡矩阵替代此测试。

### 官网问道参谋与仙途托管（宏观 AI）

同源 `STRONG_AI_ENABLED` 开关下，首页入口通过 `src/macro/macro-ai-client.ts` 与 `src/ui/lobby-ui.ts` 在顶栏 `.header-right` 渲染星盘圆钮 `macroHeaderButton`（`.macro-header-button`，仅在 `hosting === true` 时在 `.lobby-main` 顶部渲染极简 `.macro-host-bar` `macroHostingBar`，平时不占用首页正版面；`interface-tour-model.ts` 在 `STRONG_AI_ENABLED` 时插入 `MACRO_TOUR_STEP` 首次导览提示），核心编码（1,092 维）、179 动作掩码与执行、Actor 推理、战败建议排版（`formatMacroDefeatAdvice`）和面板 UI 全部置于按需模块 `src/macro/neural-macro.ts`；与设置中的「超强策略」共用设备解锁键 `qinglan-strong-ai-unlocked-v1`。默认构建、GitHub Pages 与单机包 JS 产物完全不含 `macroHeaderButton`、`macroHostingBar`、`MACRO_TOUR_STEP`、`neural-macro` 或 `/ai/macro-v1.bin` 请求（仅共享 CSS 保留闲置样式规则，运行时不渲染不触发），成仙破关七劫、寿命终结或待轮回后首页也不展示该入口。

普通历练失败结算时（`renderResult`），若设备已解锁且满足 `canShowMacroDefeatAdvice(save)`（未落幕、未待轮回、未成仙、无未完天劫/欠供奉/劫修/寿尽/未结人间事务），优先经 `MacroAiClient.defeatAdvice` 与按需 `renderMacroDefeatAdvice` 同步输出「问道参谋建议」（权重尚未就绪时先回退 `preparationAdviceContent` 并静默预载，就绪后通过回调校验弹窗与 `game`/`rewards`/`settled`/`saveLock`/`panel` 活性再填充 `[data-defeat-advice]`；直接调用独立推演不污染面板 `cachedRec`）。单步「问道参谋」始终先深拷贝 `save` 与周期状态再推演 Top-1 / 备选，点击「照此执行／照此出战」走与游戏一致的 `writeSave` 校验及年岁、供奉、天劫、寿尽联动（所有终局与待办阻断也会在 `prepareMacroExecution` 内复用拦截）；连续「仙途托管」以 ~850ms 节拍自主推进筹备与出战，仅在确认进入对局或场景加载中后才累计托管步数与记录，实际执行的筹备、静默交易、出战、托管供奉与渡劫经 `neural-macro.ts` 的 `recordMacroPrepJournal`、`appendMacroJournal`、`executeMacroStep` 与 `runMacroHostStep` 写入独立本世键 `qinglan-macro-journal-v1`（按 `curios.seed:recipeSeed` 隔离，近 `40` 条；参谋面板直接展示「AI 行动记录」），不再向 `save.chronicle.entries` 或 `save.mortal.events` 追加高频微操条目，成就与游戏原生大事保持原貌（不改 `SAVE_SCHEMA` 且 `macro-actions.ts` 保持纯净）。开战自动保存 `autoplay = true` 与 `{ mode: 'strong' }` 并预载战斗权重，局内阵亡（含普通与一命大乘天劫败局）均走零广告直接结算（`beginJourneyFarewell`）并停止托管（`renderTribulationForfeit` 亦兜底停止托管）、七劫破关自动停止，途中遭遇定期供奉（灵石够则缴、不够则退宗）或大乘天劫（含局内天劫胜后恢复挂起战斗并继续）均闭环处理，手动切换面板、暂停、关自动历练、刷新或遭遇劫修即刻停止托管。

宏观双模型权重元数据位于 `src/macro/macro-ai-weights.ts`（客户端地址 `/ai/macro-v1.bin`，独立 CacheStorage `qinglan-macro-ai-v1`）；「清除所有缓存资源」会清理 `qinglan-macro-ai-*` 缓存并保留解锁资格。冻结输入为 `artifacts/ai-train/step3-macro-best.json` 与 `artifacts/ai-train/step3-macro-extreme-best.json`（总参数各 86,694，均裁去 `[61645..86694)` Critic，仅导出各自前 61,645 维 Actor）。导出命令：

```bash
node --experimental-strip-types scripts/ai-train/export-macro-weights.ts
```

输出为忽略目录产物 `artifacts/ai-train/ai-macro-v1.bin`（`QLMC`＋小端 u32 版本 1＋小端 u32 的 `61645`/`61645`＋小端 Float32），合计 **493,176 字节**，SHA-256 为 **`b666022330bb8b2544ad1677475c21614cf2345581d2a56d26d1e89fd77fb650`**。正式附件由发布 Release 托管，`.github/workflows/cloudflare.yml` 传入变量 `QINGLAN_MACRO_AI_WEIGHTS_URL`，本地验证支持 `QINGLAN_MACRO_AI_WEIGHTS_FILE`；`scripts/assets/restore-ai-weights.ts` 默认同时恢复并校验战斗与宏观两份权重（可用 `--only-battle` 或 `--only-macro` 单项恢复）。本地预览构建与 5173 原子更新同样在复制静态资源前用 `restore-ai-weights.ts` 原子写入 `dist/ai/weights-v1.bin` 与 `dist/ai/macro-v1.bin`。本地 `tests/macro/macro-parity.test.ts` 对照 `scripts/ai-train/macro/{actions,obs,model}.ts` 核对 179 动作掩码完全一致、1,092 维观测与合法 logits 误差小于 `1e-5` 及 Top-1/Top-3 决策一致。

## 性能门禁与渲染实测

性能回归防护分两层，源码在 `scripts/perf/perf-sim.ts`、`scripts/build/size-check.ts` 与 `scripts/perf/perf-render.ts`，产物均写入已忽略的 `artifacts/` 不提交仓库。

- `perf:sim` 每次 push / PR 在独立 Balance gate 快检中执行，不放入 Pages 部署链路：固定种子在 Node 里驱动真实 `Game`，保留第六境后期满配 90 秒、第七境前段 0–90 秒满配对照、第六境妖王弹幕 75 秒三个原场景，再加入「第七境末段至终态 · 自然推进满配」。新增场景从 0 秒自然暖场至 300 秒，随后采样至 450 秒或真实终态，记录有效推进、敌人、弹丸、危险区、特效及仙尊在场覆盖，不跳时、手动生怪或锁血。逐帧计 `g.update` 耗时统计均值 / p50 / p95 / 最差帧；预算保持 p95 ≤ 4ms、最差帧 ≤ 60ms，只拦战斗模拟的灾难性复杂度回归；超出预算、推进不足或缺少仙尊覆盖非零退出，正常战败终态如实保留。
- `size:check` 同源链路执行：独立目录 `artifacts/size-check` 以根路径构建后按 `index.html` 引用定位入口 JS/CSS，校验原始与 gzip 字节（JS ≤ 710,000 / gzip ≤ 300,000，CSS ≤ 185,000 / gzip ≤ 38,000；2026-10 基线 451,039 / 169,642 / 125,815 / 27,266）。防止依赖或素材误打进产物。入口 JS 预算在 2026-10-14 由 550,000 调到 560,000，用来容纳主界面控制器拆分后的函数边界；入口 CSS 预算在 2026-10-28 经用户确认由 150,000 放宽到 160,000；2026-11-02按用户“发现预算不够可以调整”授权放宽到162,000，容纳新书架与不依赖排行榜模块的落幕布局，gzip和18MB整包预算不变。2026-11-03沿用用户“发现预算不够可以调整”的授权，为仙尊三招及对应续局校验将JS上限小幅调整为575,000、gzip为212,000，CSS及18MB整包上限不变。2026-11-04按用户明确要求将入口 CSS 原始字节上限由 162,000 调整为 170,000（gzip 35,000 与 18MB 整包上限不变），用于容纳法宝详情「器物来历」等新增样式，不再为此压缩文案排版。
- `perf:render` 每天与手动 full 一起跑（`perf-render` job，不卡帧率门槛）：无头 Chrome（CI 的 ubuntu-latest 自带 google-chrome，本地用 `CHROME_PATH` 指定）加载根路径独立构建，`prepareRenderFixture()` 用同一固定输入和种子从 0 秒自然推进至终关仙尊实际登场，再正常暂停并保存快照，`perfSaveFixture()` 返回这份可恢复存档。浏览器恢复后采样 60 秒 rAF 帧间隔与长任务，只统计连续 playing 帧，排除暂停、升级、加载与结算；默认 60 秒采样要求至少 30 秒有效 playing 与 HUD 时钟推进，并实际观察到可见仙尊血条，否则视为流程失败；显式短采样须至少 2 秒，共同最低推进为 `min(30, seconds - 1)` 秒，仅给首尾与整秒 HUD 量化留一秒容差。输出 `artifacts/perf-render/report.json`、`summary.md`，仅保留数值报告，不生成或保存截图。平均 FPS 为有效间隔数 × 1000 ÷ 有效间隔总毫秒，5%低分位仍取各间隔换算 FPS 的分位数；新摘要标注 `meanFpsMethod: interval-count-over-total-ms`，历史瞬时 FPS 均值不能直接与之比较。恢复后沿用正式游戏随机源，不声称固定种子复现后续全部战况。无头软渲染数据仅作同环境观测，不代表实体手机帧率；浏览器或页面流程出错才非零退出。不引入新依赖：保留 Node 22 内置 WebSocket 的现有 CDP 采样脚本，独立临时浏览器目录退出后清理，采样视口保持 1365×900。

手机战斗的画布精度由 `battle-resolution.ts` 根据实际绘制帧间隔调节：仅粗指针设备的进行中战斗采样，每个至少1.6秒的窗口低于35FPS时降低0.25倍像素密度，最低1倍（设备本身低于1倍则沿用设备值），最高沿用原来的设备密度且不超过2倍；连续四个窗口达到55FPS后才提高一级，避免频繁切换。暂停保留精度、清空采样；超过1秒的间隔或时间回退不计慢帧，首页和桌面恢复原精度。只改变主画布的物理像素，不改变CSS尺寸、视野、战斗时钟、敌人、弹丸、伤害、预警或AI；HTML信息栏不降精度。CPU降速与触屏模拟只用于同环境对比，不能换算为实体手机FPS。

`render.ts` 在原有96项有界纹理缓存中复用飞剑及两种经验光点，动态招式和位置仍逐帧绘制；屏幕渐变按尺寸复用，尺寸变化或上下文恢复时重建。 另在限制256项的立绘缓存中连同裁切尺寸与绘制比例复用命中结果，缺失图片不入缓存，上下文恢复时清空。`artifact-effects.ts` 仅缓存七宝玲珑塔和阴阳盘的固定笔画，支持时复用 `Path2D`，不支持时沿用坐标逐笔绘制；阴阳盘最多保留16种半径，描边顺序、透明度与变换保持原样。不删特效、不减少模拟更新，不改变随机调用、伤害、预警或战斗时钟。`hud-layout.ts` 用 `ResizeObserver` 观察计时栏、妖王栏和顶部信息栏，合并到下一帧先读位置、再写实际发生变化的定位变量；旧浏览器无该API时逐次合并测量。HUD重建、回到首页和导览换场/退出必须释放观察与待办帧，不能持续持有已移除节点。药效换行、妖王显隐及横竖屏切换仍要实际检查定位。 战斗年岁与计龄速度合在一行，超长显示省略号；手机药效同样只占一行，完整药名和剩余年数保留在DOM及title，桌面药效仍逐种换行。手机竖屏年岁与药效为9px、横屏8px，长年数沿用紧凑数字显示，不改变实际时长。
屏幕常亮由 `screen-awake.ts` 单独管理，不申请方向锁。普通与一命问道均按自动历练正在战斗或选择升级的状态申请，不以粗指针识别或页面焦点作为门槛；由页面可见性决定前后台，暂停/关闭/结算/锁档/后台释放。方向、全屏与恢复焦点事件重新核对常亮；系统首次收回可立即补申请一次，30秒内连续收回仍限频，拒绝请求不阻断战斗。异步返回时使用代次检查，旧显示状态的锁立即释放。实测须区分浏览器API夹具和实体手机，不能据模拟结果承诺特定设备的系统支持。

小镇与坊市的移动立绘通过 `settlement-sprite.ts` 保留脚点与前后层级，使用 transform 位移，静止时不重复写样式；屏外移动人物只隐藏视觉节点，真实坐标、身份与交互计算照常进行。装饰人流和坊市访客的视觉更新至多每秒30次，主角与镜头逐帧更新；镜头平移不重复写入缩放变量，也不取消人流节流。两场景在视口节点启用CSS containment；不改变地图、碰撞、走速、计龄、交易和存档规则。

可见移动立绘的外层设置 `will-change: transform` 合成提示，屏外隐藏时清除，返屏时恢复。地图沿用原有节点与范围，镜头平移使用等值的 `translate3d(x,y,0)`；小地图SVG使用 `translateZ(0)` 独立合成，减少移动与坐标点刷新时的重绘压力。不额外拆分静态建筑层，不改变脚点、z序、缩放、小地图位置与交互规则。

## 藏器阁试宝

藏器阁详情只提供已收藏法宝的「试演法宝」按钮，点击后通过 `treasure-trial-source.ts` 加载独立的 `treasure-trial-ui.ts` 与样式。加载完成前核对当前详情、法宝、存档身份及锁档状态，关闭后的迟到结果不打开试演。加载失败在原入口重试，始终使用当前构建清单；试演模块与样式纳入原有离线资源清单。

`treasure-trial.ts` 使用独立 `Game` 和固定试演角色，复用正式自动施法及命中逻辑。切换一重、六重、仙器或敌阵时重新开始该次演练；仙器以所属流派的配套功法五重配置。试演不接入主对局、存档写入、收益结算或遥测；主界面时钟暂停，退出后清理输入、动画与监听，并恢复原详情及焦点。未完成的正常历练保留；极限试演本身不产生未完战斗或身陨记录。页面切到后台时暂停演练，不补算离线时间。

## 隐藏物资调试

在「关于」面板的版本号上，七秒内连续点击七次，打开物资调试。设置与首页没有调试菜单。可增加灵石、玄铁、指定法宝与炼器阶数、丹药和奇物，也可增加指定整数永久修为，或直达所选境界（含各小境界，最高渡劫）；直接写入原来的 `qinglan-immortal-v1` 存档，关闭调试仍保留。法宝只进入收藏，不替换本命；丹药不自动服用；重复法宝保留较高炼器阶数。奇物每件本世仅可领取一次，已得与已售奇物不再列入可发放物品。成功发放后保留当前选中奇物，立即显示持有一件并禁用发放按钮；选择另一件未获得奇物后才恢复发放。未完成历练、已落幕、待轮回或劫修遭遇期间禁止发放。成功发放后关闭本机匿名统计，避免调试进度混入普通游玩汇总。

NPC Worker 提供 `GET /debug/access`，返回 `{ "enabled": true/false }`，沿用官网、GitHub Pages 与本机的来源校验，响应 `Cache-Control: no-store`。只有 `DEBUG_MODE_ENABLED` 明确为字符串 `true` 时开放；未配置时默认关闭。仓库不声明该变量，`deploy:npc-ai` 使用 `--keep-vars` 保留线上开关，普通发布不会再把已开启状态覆盖成关闭；仅添加该参数但仍在配置中声明同名变量不能保留线上值。测试需要时，可以显式开启：

```bash
npm run deploy:npc-ai -- --var DEBUG_MODE_ENABLED:true
```

关闭时执行：

```bash
npm run deploy:npc-ai -- --var DEBUG_MODE_ENABLED:false
```

修为调试只增加不倒退；点数必须为正整数且不能超过到渡劫的剩余额度，超额整笔拒绝。直达境界补足真实累计门槛，不改变年岁、本命或通关记录；不会直接成仙。到达渡劫后两种发放均禁用；已通终关的真仙不再发修为。突破年表与大乘天劫时钟随真实进度同步，旧存档无需增加字段。

「关卡」类别可选择解锁至第一至第七境，只提高当前关卡选择范围，不能倒退；不补修为、不发通关奖励，不改变战斗数值、年岁、收藏、资源或通关记录。目标已解锁或全部关卡已解锁时提交按钮禁用；保留当前目标名称，关闭与刷新后仍生效。沿用每次操作重新核验服务器开关、禁止未完历练及锁档、先保存后应用的事务规则，不新增存档字段，也不替玩家自动进入战斗。

开关只需发布 Worker，无需重新编译游戏；部署时应核对 `GET /debug/access` 的真实返回。进入面板和每次发放都重新核验，已打开面板不能沿用旧许可；断网、五秒超时、非成功状态或错误响应格式都拒绝。关闭面板或离开「关于」后，迟到响应不得打开面板或发放物资。发放先构造副本，存档写入成功后才应用；不添加独立调试存档或保存结构版本。此开关控制正常客户端的调试入口，不提供账号鉴权，也不改变本地存档可自行编辑的性质。

## 存档结构与恢复

本机存档由 `src/main.ts` 的 `writeSave` 统一写入浏览器 `localStorage`，键为 `qinglan-immortal-v1`。永久修为与本局已入账数额同存，结算收益与结束对局在同一次写入中完成，防止刷新重复发放。普通进行中对局每五秒保存，暂停、升级选择及离开页面也保存；普通异常中断至多退回最近检查点。恢复战况包括位置、气血、法宝、功法、敌人、弹道、掉落、时间、选项、重悟、复活、伤害统计与妖王进度，恢复后先暂停。极限续局规则见[此世模式与战斗中断](#此世模式与战斗中断)。

结构版本由 `progress.ts` 的 `SAVE_SCHEMA` 决定。`readSave` 是本机读取与文件导入共用的旧档归一入口：保留永久进度、补齐默认字段，不兼容的普通未完对局放弃；极限未完战斗恢复为暂停并等待继续，不因旧版判死。更高版本的本机档只读不写，提示刷新并允许下载原文；文件导入拒绝更高版本。旧档缺少路线字段时按兼修处理，新角色与轮回则默认正道；已开始对局保留原路线与装备。

周期天劫迁移沿用 `syncTribulationClock` 与 `restoreSavedRun`：旧大乘档若尚无天劫时钟，从读取时的当前年龄起计两万年，不追罚历史年岁。已有第七境通关记录则清除周期天劫时钟；旧档正在迎劫时，恢复被暂停的原历练，没有原历练则返回首页，不补发天劫奖励，已有劫印保留。

`save-transfer.ts` 接受本游戏导出包装及原始存档 JSON，按 UTF-8 字节校验 10 MB 上限，校验后先展示摘要，确认且保存成功才应用。离界赠物标记只在少年命盘接受前保留；与新生库存不符时拒绝文件导入，本机读取丢弃无效标记而不补造遗物。已保存的极限未完战斗导入后恢复为暂停等待继续，不判死，也不将文件导入当作撤离；无法识别的旧快照保留永久进度并放弃该局。

无法识别的本机原文先备份到 `qinglan-immortal-v1-unreadable-<时间戳>`，相同内容只备份一次；用户可下载原文，确认开始新世前不覆盖旧档。每次写入前比对当前存档与本页上次读写内容，并监听其他标签页的 `storage` 事件；跨窗口冲突后暂停且停止写入，只允许载入最新进度。保存失败、无效导入和迟到回调不得部分扣费、发奖或覆盖进度。

妖王招式名称、池与间隔集中在`boss-skills.ts`；终关旧王编号0～2保持原招式，地域招式只追加，仙尊原六招保留，追加万劫归一、天劫审判和归墟引力。队列按实际战场校验范围，终关幻影与二段连扑可暂停、导出与续局。双王无施法互锁，终关妖王地域场不受普通场数量预算截断，普通妖物与前六境预算保留。本次新增仙尊计时将SAVE_SCHEMA递增为43；旧档永久进度仍由readSave统一迁移。妖王快照保留下一招、当轮余招、出场排程、延期与首招设定；弹幕保存来源、位置、速度和盘旋阶段，恢复不会重新抽招、反复放大敌人或重播已经落地的伤害。损坏快照不恢复对局，但按存档读取规则保留有效永久进度。

## 此世模式与战斗中断

`SAVE_SCHEMA = 27`，`SaveData.lifeMode` 只允许 `normal` / `extreme`；旧档缺失字段按普通处理，非法值拒绝读取，不为老档额外弹出迁移步骤。每世在命盘接受前选择，选择和确认均先写入再应用；普通轮回和离界新世默认普通。极限最低秘境难度为下标1，周期天劫的内部难度0及强度公式保留。

极限秘境、周期天劫均先构造副本并保存初始快照，再挂载战斗；失败留在入场前。`restoreSavedRun` 只把真正战败（`lost` 快照或劫修已判负）通过 `endExtremeLife` 标记 `pendingReincarnation: extreme`；未完快照恢复为暂停并等待继续，无法识别的本机快照进入只读保护。普通旧对局迁移仍保留永久进度。胜利只通过原子结算写入，普通胜局不保存不可恢复的 `won` 快照；失败不得部分发收益。周期天劫胜利先保存劫印及原历练，再展示结果，未完原历练仍受中断保护。

界面置灰之外，动作路由和广告异步回调同时拒绝奖励；未完战斗（含天劫后的 `pendingRun`）阻断退场、放弃、重开、导入和主动轮回，文件读取前后再核对。后台暂停不等于退出；重新载入/关闭后重开以及 bfcache 恢复未完战斗时保存战况并暂停，等待玩家主动继续，不判死也不自动推进。bfcache 保留的已胜未结内存继续结算，不误判身陨。保存失败与跨窗口锁定仍优先，死亡保存失败停在可重试的原页，不能继续行动。

极限模式启动时存在有效未完秘境或天劫快照，直接按该快照的关卡加载战斗资源，再经原有 `restoreRun` 进入战斗界面，不先显示首页或加载已解锁的其他关卡；普通模式仍由首页手动续局。选技存档保留原选项，劫修沿原有持久遭遇入口恢复；只读、寿尽和已落幕状态保持各自保护流程。

「尘缘初结」为留下一段人间旧事；「逆天改命」为天劫降临难度成仙，旧年表名称只在展示时统一，不改达成标识或原文。「生死证道」只在极限七境全部胜利结算达成；删除「以物结缘」成就，保留真实交易年表。成就显式设置 `difficulty` 并由易到难排序，新增不得直接堆在末尾。留影评语、图像留痕同步识别新成就与 `extreme` 结局；监控与轮回打点把该结局展示为「极限身陨」。

## 此世道果计分

`journey-score.ts` 仅从本世状态派生分数，不写入总分或额外累计字段。沿用永久灵威、拙根逆命、通关/成就和外缘扣分；先以 `round(rawScore × clarityFactor)` 得到 `clarityTotal`，极限再以 `round(clarityTotal × 1.15)` 得最终总分，普通系数为 1。`clarityDelta` 与 `modeDelta` 分开，履历构成把后者单列为「一命问道 ×1.15」，不会把极限收益算进道心澄明。成就计分使用当前权重，战斗/成长数值独立计算。

`journeyScoreTier` 按最终总分统一判定八档，起分依次 0/100/250/450/1000/1500/2000/2500；极品以上为仙品、帝品，当前称号与规则表见玩法文档。普通与极限共用分档；履历与 `journeyCardData`/PNG 使用同一最终计算结果，图片道果行显示「分数（品第·称号）」。导入、刷新与重复生成按原事实重新计算，不叠加旧分。

留影配色只由 `journey-card.ts` 的 `SCORE_COLORS` 决定，不修改分档、计分或履历样式。道果行保持 30px 宋体，标签与品第称号为 600、数字为 700 字重；按实际字宽居中，超过 880px 时等比缩小整行以保留完整内容。八档分别为灰青、浅青、青玉、碧玉、淡金、明金、淡紫银、赤金，只有帝品道果行使用轻微暖色阴影；绘制后恢复 Canvas 状态，不能影响留痕、评语或二维码。

## 万魂幡 · 官网匿名排行榜

`workers/leaderboard/` 是独立 Cloudflare Worker，正式榜单页面位于 `/leaderboard/`，管理页位于 `/leaderboard/admin/`，官网同源数据路由 `/api/leaderboard`，使用独立 D1 `qinglan-leaderboard`。`GET` 返回 `version: 1`、`limit: 100`、`minimumScore` 和公开榜单 `entries`（姓名、道果、品第、称号、模式、结局、更新时间）；不足一百名时门槛为0。按分数降序、更新时间升序、归一姓名升序排列，公开 GET 使用30秒短缓存，不创建匿名身份。

设置和履历只提供另开榜单页的链接；游戏内署名小表单仅由落幕或离界确认页的单个全宽「留名万魂幡」按钮进入，没有「稍后」。资格只在 `pendingReincarnation` 或 `journeyEnded` 时异步核实，单纯通终关、成仙仍可游玩时不查询/邀请。要求严格超过自己的历史最高成绩并进入前百；关闭表单、读榜失败或提交失败返回原页面后恢复唯一入口，不再查询或重复提示。提交成功清除本世入口，下一世重新核实。前端开关关闭后不查询、不提示、不上传，仅官网、显式镜像站（`GAME_MIRROR_ORIGINS`）与本机同源预览可用，其他部署及单机版不请求官网服务。选择留名才加载表单并发起 `POST {version: 1, name, facts, seal: {v, h}}`；迟到响应、换世、关设置都不能重新打开界面。

万魂幡的落幕资格提示以页面可见且无战斗、锁档或其他提示为准，不额外依赖 `document.hasFocus()`。正常一世只查询一次；首次查询失败后，在仍停留于可提示页面时，等待至少1.5秒仅重试一次，持续失败后显示原因、保存此世存档按钮和手动重新核验；按需模块加载失败同样提供这三个入口，不再静默卡住本世种子。关闭、轮回或切换存档会清除待重试状态。资格规则仍要求超过自己的历史最高并进入前百，不自动提交成绩，也不阻塞落幕和轮回。带完整性异常的导入文件在覆盖前说明本世留名限制，测试开放时按服务器准入放行；确认时重核且防止关闭后的迟到写入。

`extractLeaderboardFacts(save)` 仅取道果计算所需的成长、灵根、本命、奇物、宗门加成、永久丹药、成就标识、外缘次数、通关与结局；不上传完整存档、年表、聊天、小说或图片。Worker 以正式 `journeyScore` 重新计算，不信任客户端总分，并检查输入上限和明显矛盾；这能拦直接篡改总分及不合理事实，不能证明客户端真的完成这些经历，不是服务器权威游戏或完整防作弊。服务端只持久化排名字段、匿名持有者散列、提交事实散列和时间，不保存事实原文。

### 留名事实摘要与年岁下限

摘要功能原在存档格式37新增 `factsSeal: {v, h} | null` 与 `factsTampered: boolean`。客户端和 Worker 共用 `src/core/sha256.ts` 的同步 SHA-256 与 `src/leaderboard/leaderboard-integrity.ts`：UTF-8输入，公开域常量＋事实版本＋规范化事实，输出64位小写十六进制。对象键按字典序、集合数组排序，灵根等有序数组保留顺序，数值不舍入；炼器与精研的零值空键不改变事实。清白与改动标记使用不同公开摘要域，避免只翻转布尔值洗白。盐不保密；这是减速带而非完整防作弊，公开源码仍可重算摘要，不提供真实游玩证明。原有IP与匿名持有者散列不属于留名事实摘要。

格式39另持久化 `inheritanceValue`（承接时的拍卖估值），接受命盘清除 `birthInheritance`、消耗/出售遗物均不清除；新一世归零。旧版仍有礼物信息时按该物估值恢复，只有已承缘里程碑而无物品信息时保守记100灵石。清白v2从字段读取原值，v1迁移忽略未签入的额外估值字段。道心在原外缘系数基础上按价值扣0.05/0.10/0.15/0.20/0.25（阈值0/500/5000/20000/100000），统一保留0.70下限；不额外计入外缘次数或直接扣分。礼物估值沿用市场：法宝基础180（本命起始物0）加历次炼器灵石与玄铁×12，丹药与奇物使用各自市价。前后端用同一 `journeyScore`。

`leaderboard-facts-v2.ts` 在v1之上新增承缘估值，并将成仙结局收紧为真正 `journeyEnded`。当前事实版本3（格式41）：养魂木的根基增幅改变永久灵威与道果，版本3沿用冻结的v2事实投影、只更换摘要版本域，不新增字段；`leaderboard-facts-v1.ts` 冻结第一版事实投影与成就清单，进行中的角色也投影真实成长（`ending: null`），不能把尚未落幕的所有存档签成同一个空值。`writeSave` 每次签当前快照，真实存储成功后才应用两项元数据；保存抛错仍由原事务回滚。导出同样签当前快照，不修改内存，也不复用尚未反映城镇年岁的旧摘要。`readSealedSave` 在本地启动、`importSave` 在文件导入时都先校验原数据，之后才交 `readSave` 迁移并重新签名。摘要不符不拒绝导入、不影响游玩；标记持续至下一世，关闭留名请求与前百提示，设置中显示原因。七类调试发放不再写入不可留名标记。测试期间若服务器 `/debug/access` 明确返回开启，已有带标记的测试档也临时允许核实和提交；不清除持久化标记，不用本机偏好冒充服务器准入，关闭测试后完整性限制继续生效。

本次上线前的本地旧格式（schema小于37、两项新字段均不存在）仅在启动迁移时首次补签；文件导入没有例外，任何缺签导入均标为改动。新格式删签或未知摘要版本也标记。字段检查不能证明玩家未回退整个旧格式，摘要算法公开，因此不宣称此兼容边界不可绕过。更高格式仍沿用只读锁，不覆盖原文。

**版本规则：** 普通存档增加无关字段不变更事实版本。道果算法、计分事实或成就集变化时新增事实版本，并同步递增 `SAVE_SCHEMA`，使旧缓存客户端按既有更高格式锁档规则只读；在 `FACTS_VERSIONS` 保留旧投影，必须先用旧版投影核验原档，再迁移，再按当前版本重签，不能先迁移后无条件补签。正常状态服务端只接受当前事实版本，保留旧投影不等于继续接受旧提交；缺少、未知或不匹配的seal返回 `invalid-input`。标准测试向量包含空串、`abc`、多块长串及百万a，另与Node和Web Crypto独立对照；生产事实摘要只有这一套同步实现。

服务端仍重算道果并检查矛盾，另要求年岁至少为15加各首次通关的最短必耗年岁（每境只算一次）：30／75／175／350／800／2000／5500；七境全通至少8945岁，允许1年浮点容差。普通境妖王只能在计时结束后出现；终关仙尊最早330秒登场，难度不缩短该时间。根基修习不计入下限，避免误伤天机屋免耗年岁的角色；闭关、人间办事与宗门精研也不累计。年岁下限只是宽松矛盾检查，并非游戏时钟的服务端证明。

发布先将 Worker 的 `LEGACY_SEAL_UNTIL` 设为本次发布时确定的固定UTC截止（约十分钟，不得超过一小时），部署 Worker 后再正常推送前端。该窗口只临时接受上一事实版本v2的合法摘要，并用当前规则重算；v1、缺seal及错误seal始终拒绝，不重新开放已经结束的旧过渡。自动部署使用同一个固定截止，不因重发延长；到期自动恢复严格v3，不需追加发布。正常配置为空，保留已过期的固定时间同样严格；以后普通发布不得把它改成滚动宽限。不改变任何凭据或授权。

姓名按 NFKC、首尾及连续空白、大小写归一为唯一键，显示名保留规范后的写法，限1–24个 Unicode 码点。首次有效 POST 缺少匿名 Cookie 时返回 `428 identity-required`，只设置一年期 `__Host-qinglan-rank-owner`（256位随机值、Secure、HttpOnly、SameSite=Strict、Path=/），不写 D1；客户端仅以同一正文自动重试一次，Cookie 不可用时停止。同一持有者的后续提交通过同一条原子 SQL 选择最高旧记录的首次确认姓名，只更新更高分；即使请求换名或并发提交也不插入另一行。首次占名仍受归一姓名唯一键约束。低分或重复提交不降低记录；不重算或清理已有历史成绩。`GET ?self=1` 在同一次读榜中仅为当前Cookie返回 `self`（可在前百以外），不建立Cookie，`Cache-Control: no-store`、`Vary: Cookie`且绕过Cache API；公开GET仍只有公开字段与30秒缓存，不返回身份散列。独立 `qinglan-leaderboard-profile-v1` 仅记服务端确认的姓名和最高分，不存Cookie或人物进度；确认当前匿名持有者后姓名只读，Cookie丢失时仅预填而不假定持有旧名。清除网站数据不能自动认领旧名，Cookie 值及原始 IP 不写日志或公开响应。

POST 可用来源见 `workers/leaderboard/wrangler.jsonc` 的 `ALLOWED_ORIGINS`（官网同源与 `GAME_MIRROR_ORIGINS` 镜像域名；管理页 `/leaderboard/admin/*` 仍严格限官网同源），官网走 `__Host-qinglan-rank-owner` HttpOnly Cookie，显式镜像站走无 Cookie 跨域（`credentials: 'omit'`＋本机键 `qinglan-rank-owner-v1` / 请求头 `X-Qinglan-Rank-Owner`，首次 `428` 在 JSON `ownerToken` 返回令牌后重试一次），共享同一 D1 与匿名身份散列口径；正文流上限16,384字节；原生 `SUBMIT_LIMITER` 按 Cloudflare 可信 IP 的 SHA-256 限约12次/60秒，包含身份握手，属于同机房近似频控，不承诺严格全局配额。写入在 D1 batch 事务中重新核对前百门槛；平分不挤入，不合格不占用姓名，已有姓名落榜后保留记录以防被别人重新认领。成功返回 `saved` 或 `unchanged`；错误使用 `invalid-input`、`identity-required`、`name-taken`、`not-qualified`、`rate-limited`、`blocked`（403，姓名或匿名身份被屏蔽）或 `unavailable`，排行榜故障不影响本地存档、奖励或轮回。

劫海榜复用同一 Worker 与匿名身份：`GET/POST /api/leaderboard/endless`，独立 D1 表 `endless_board`（迁移 `0003_endless.sql`）。POST 正文固定为 `{version:1, record:{round, seconds, bosses, start}}`，服务端校验 `1 ≤ round ≤ 1000`、`1 ≤ start ≤ round`、`0 ≤ seconds ≤ 360000`、`0 ≤ bosses ≤ (round−start+1)×7` 且 `seconds ≥ (round−start)×20`；无匿名身份返回 428（官网发 Cookie，显式镜像站返回 ownerToken），未在万魂幡留名返回 409 `unnamed`，被屏蔽返回 403 `blocked`。以 `owner_hash` 为主键只保留更优成绩（轮次优先、同轮坚持时间优先），读取时按 `name_key` 连接 `leaderboard` 并排除屏蔽，公开前 100 条按 `round DESC, seconds DESC, updated_at ASC` 排列；`GET ?self=1` 附带本人且 `no-store`，公开 GET 使用30秒缓存，提交与管理端删除/屏蔽后清理劫海缓存键。客户端在结算时按「排行榜开启且可用、本机有万魂幡署名、存档未篡改、本次成绩优于 `qinglan-endless-uploaded`」自动上传，不弹窗、不要求确认；上传状态只记独立本机键，不读写人物存档、不改续局。劫海榜仅在官网与显式镜像站启用，其他部署与单机版不请求该服务。

榜单与管理界面由同一 Worker 提供正式 HTML、独立 CSS/JS，不新增游戏 HTML 入口、不并入首屏、离线清单或单机包。公开页只读排行榜、不读取游戏存档、不自动上传；先读取独立本机偏好，关闭时不查询，可主动开启。支持浏览器返回缓存恢复、跨窗口开关和失败重试，不自动循环请求。所有姓名以 textContent 渲染。

管理登录 `/leaderboard/admin/login` 使用既有广告后台账号和 Turnstile 登录链路；`ADMIN_AUTH` 服务绑定调用 `qinglan-house-ads` 的只读 `/ads/admin/session` 验证当前 Cookie（不读取账号、密码、广告配置，不支持广告 Access Key 管榜）。失效或核验故障不放行。`GET /leaderboard/admin/entries?q=...` 返回最多100条成绩与100条屏蔽记录，可按姓名查询，不公开身份散列。`POST /leaderboard/admin/moderate` 限同源 JSON、正文2048字节，提交 `{name, expectedUpdatedAt, expectedScore, action}`；action为remove/block/unblock，旧界面版本冲突返回409。删除仅移除当前成绩；屏蔽以D1事务保存姓名与匿名持有者散列并移除成绩，阻止该姓名及当前身份再次提交；解除不恢复旧成绩。清除匿名身份并改名仍可绕过，并非实名封禁。二次确认明确展示目标，Esc/取消不产生写请求；401停止操作，网络失败不自动重放写入。公开短缓存跨机房可能保留旧榜最长约30秒。

部署时先配置已创建的 D1 绑定，应用 `workers/leaderboard/migrations/`，再发布 Worker，最后发布前端；不把数据库占位值当作已部署资源。使用已有 Cloudflare 授权，不扩大 Pages CI 凭据权限：

```bash
npx wrangler d1 migrations apply qinglan-leaderboard --remote --config workers/leaderboard/wrangler.jsonc
npx wrangler deploy --config workers/leaderboard/wrangler.jsonc --keep-vars
```

**自动部署**：推送 `master` 且排行榜代码、`workers/house-ads/admin.ts`（榜单管理登录页共用脚本）、`src/`、根依赖文件或根 TypeScript 配置变化时，`.github/workflows/leaderboard.yml` 执行 `npm run deploy:leaderboard`；修改该工作流本身也会触发，并保留手动运行入口。复用仓库 Secret `CLOUDFLARE_API_TOKEN`，缺少凭据或部署失败会让任务明确失败，不将跳过当作已发布。三个 Worker 均采用整个 `src/` 的保守范围，避免新增共享依赖漏部署，因此其中的界面代码改动也可能触发；仅 `docs/`、仓库根 `README.md` 或公共素材改动不触发。D1 迁移仍按原有命令单独执行，自动流程不包含数据库操作。

## 妖物志遭遇与未知形影

`bestiary-seen.ts` 保存本世已实际遭遇的普通妖物类型与妖王原境序号，使用有界、去重整数数组；新增 `SaveData.bestiary` 并将 `SAVE_SCHEMA` 递增至36。`Game.spawnEnemy` 在实际出生后追加记录，不改变随机调用、敌人数值、掉落或时间；终关旧王按原境身份记录，独立天劫的核心不冒充仙尊，木心、猎狼与假影也不因借用普通妖物模板而解锁该种妖物。法宝试演与导览使用隔离角色，不修改实际存档；读取合法续局时也识别仍在场的妖物。沿用原有保存时机，不逐只写localStorage；轮回随本世角色重置。

`readSave` 单点归一见闻数据。按用户确认，存档完全缺少 `bestiary` 字段时视为全部普通妖物和妖王都已认识，保持旧档原有图鉴信息；新档显式空记录仍从未知开始，损坏但存在的字段不按全知处理。妖王来历继续只读通关记录，不因旧档全知而提前解锁；旧档可照常导入。有效数组往返保留，不新增浏览器配置键或后端字段。更高版本存档仍只读，旧普通进行中对局按现有升级规则处理。

妖物志按记录条件渲染真实名字/气血/触碰伤害/出场时间；未知只输出 `???`，不用隐藏的真名title或可访问标签。精灵继续用原图集和同一裁切尺寸，以brightness(0)保留透明轮廓，并加极淡边缘；不会新增素材。技能与招式说明保留，切换关卡或难度不解锁。已知数值继续共用 `enemyCombatStats`，妖王来历仍按真实通关解锁，与仅遇到分开。

## 妖王来历与来信轻提醒

七段确认正文仅在 `bestiary-lore.ts` 随妖物志按需加载，`bestiaryPanel` 读取 `save.completed`；六王按各自原境序号解锁，仙尊按 `FINAL_TRIAL_STAGE` 解锁。终关劫相卡仍显示对应原境正文，不向战斗、登场或结算追加来历，不把新正文引入首屏入口。

`letter-reminder.ts` 合并与去重等待中的人间旧信、尚未发现的家书、铁匠第二章旧信和炉边旧信。家书可发现条件沿用故居实际规则：亲人都已离世且尚未展读；发现前后使用同一键。首页安全空闲时使用原 `toast()` 显示固定一句，不含姓名、身份、地点或死亡信息；战斗、暂停、面板、导览、资源加载、存档锁定及强制事项优先，结算年岁提示先显示。铁匠正文已实际展示后也记为已提示；同一稳定信件键在本机跨刷新去重，新信仍可提示。按用户更新的要求，只将最近128个已提示键保存于独立 `qinglan-letter-reminders-v1`，不改人物存档、格式版本、事实摘要、设置界面或书信已读状态；换世只取消待发提示，不删除旧键。记录保留最近128项，远超该范围的古老存档导入后可能再次提醒；不是无限历史台账。写入被浏览器拒绝时游戏继续、当页仍去重，但跨刷新持久性无法保证。既有进入人间自动打开缘簿的逻辑、信件内容和奖励不变。

## 战斗伤害数字

`damage-numbers.ts` 将显示偏好单独保存于本机 `qinglan-damage-numbers-v1`，缺省开启；先成功写入再应用，失败不改变按钮或渲染值，不修改角色存档结构。设置与暂停页使用同一控件，切换只标记画布重绘，不重建纹理缓存；法宝试演与界面导览的独立 Renderer 同样只读该本机偏好，导览设置模板保持一致。关闭后 Renderer 在 effect 循环开头跳过以数字开头的 text，省去对应 Canvas 状态、字型、描边与文字绘制；`+气血`、`+玄铁`、血条与伤害统计保持。

不可在此开关下直接删除或停止产生 Game.effects：当前伤害跳字受 effects 数量门槛影响，float 的横向偏移消耗战斗随机源，改变创建条件会改变后续随机调用。显示开关仅在绘制层生效，Game 更新、随机序列、实际伤害及结算均不变。

## 可选离线资源缓存

首页右上角音量旁的齿轮打开设置，不占用修行菜单；自动历练复用原存档状态与操作，手机首页（窄屏或触屏，含横屏）隐藏快捷开关，电脑首页保留。设置内切换后更新同一面板，保留滚动、展开状态和焦点；手机自动全屏只在明确入场操作的点击调用栈内请求，不从资源加载回调或切回 App 的事件中重试，默认不锁屏幕方向，手机可在设置中明确选择竖屏或横屏，支持时在全屏后锁定；窄屏只调整首页控制区排布，沿用按钮尺寸，不影响战斗栏。`src/ui/settings-ui.ts` 渲染独立设置面板，声音控制复用现有音频实例、存档字段与 `data-volume` 事件；离线资源小节每次打开面板默认折叠，音量调整和缓存进度刷新保留当前展开状态。`src/services/offline.ts` 管理设置面板的缓存操作；只有点击「缓存所有离线资源」才注册 `public/offline-worker.js` 并获取全部资源。完成过缓存的浏览器重新打开时只检查既有缓存，不自动缓存新版本。缓存与 `qinglan-immortal-v1` 存档独立，清除缓存不读写存档。

「清除所有缓存资源」始终显示在离线资源小节；检查、缓存或清除过程中暂不可点击。清除删除 `qinglan-offline:<当前作用域路径>:` 前缀的资源缓存及独立的 `qinglan-strong-ai-` 权重缓存，保留人物存档和本设备超强策略解锁。即使 Service Worker 已注销，也能清理残留完整缓存和未完成缓存，不删除其他作用域或网站数据。操作锁覆盖整个清除过程；状态检查按请求序号丢弃迟到响应，避免关闭重开面板、声音切换或并行检查把旧状态写回。其他页面重新完成缓存后，状态检查会撤掉旧清除提示。

Vite 的 `scripts/build/offline-build.ts` 为每次生产构建生成 `offline-manifest.json` 与带构建号的固定清单；收录整个构建输出，包括后台计时 Worker、指南与留影懒加载代码、音乐和未访问关卡素材。远程公共字体不纳入清单，离线使用系统字体。`public/` 中以点开头的本机文件或目录（如 `.DS_Store`、`.opencode/`）会从构建输出删除，不进入部署目录、离线清单与体积统计。清单包含文件长度与 SHA-256，缓存逐项校验，全部成功后才写完成标记。网络、空间不足、取消或部署中途资源变化均不能标为完整。保持根路径与 GitHub Pages 子路径的独立作用域。

导航先请求网络，失败或三秒无响应时使用最新完整离线入口；静态资源优先使用完整缓存，公共素材和 CSS 中的图片带构建号，避免两版图集混用。音乐缓存完整文件并支持 `Range` 的 206 响应。仅缓存清单内静态资源，AI 与统计 API 不入缓存，广告机制不改。成功更新后保留最近两套完整资源；更早的旧页面需刷新后使用新版。发布必须携带生成的固定清单与 `offline-worker.js`，不能只上传 JS/CSS；本机正常入口更新时也须先追加这些公共文件，再原子替换 `index.html`，保留旧 hash 文件与固定清单。

资源或按需模块加载失败时，`update-check.ts` 请求最新 `offline-manifest.json`（禁用缓存并附检查参数，5秒超时），只有确认构建号不同才显示「游戏已更新，请刷新后继续」。同版、断网与异常清单不误报，原加载重试及离线回退继续可用。尚未进入的场景只留一个「重新加载」：贴图和秘境预载原地重试；小镇与坊市模块失败则保存后刷新页面，再从正常入口重进，避免浏览器缓存失败的静态子依赖。点击刷新前必须确认当前存档与未结算状态可安全保存，保存失败/锁定/待结算时留页提示；不自动刷新，不清除资源缓存或存档。`module-source.ts` 统一并发加载与当前构建的固定清单重试；指南与妖物志共用指南模块，离线清单包含二者，加载后再次打开直接复用，迟到回调须同时核对面板、分类和存档锁定。

`npm test` 覆盖完整性、版本切换、中断、空间不足、失效检测、作用域隔离和音乐范围请求；`tests/services/offline-controls.test.ts` 另覆盖注销后的残留清理、清除时重开面板与重复操作、其他页面重新缓存、迟到及乱序状态响应，检查实际文案、按钮、缓存与存档结果。浏览器使用 Chrome DevTools MCP，在正常入口的隔离存档下验证实际缓存、断网导航、未访问地图和清除后的存档。离线功能需要 HTTPS 或 localhost 的安全上下文；普通局域网 HTTP 地址可能不支持。

## 独立小说阅读页

帮助「山河旧闻」通过新标签页链接打开 `novel/` 双书架，承接《青岚纪·不系舟》与《青岚纪·寸阴炉》，第二部以 `novel/?book=cunyin` 深链。正文唯一来源分别为 `docs/novel.md`、`docs/novel-2.md`，由阅读器按原卷章解析；作者笔记不进入网页。卷目书名下的「下载原文」链接到 Vite 从同一份正文生成的 Markdown 静态资源，点击才请求；不另维护正文副本、不依赖游戏后端，下载文件纳入完整离线缓存。启用离线缓存后，Worker按正文资源为两书补各自的附件响应头，阅读器先确认资源可用再以附件导航接收，避免原生download下载器绕开Worker而在断网时失败；15秒预检超时或资源失败会恢复可重试状态，未启用缓存仍用原同源下载。`novel/index.html` 是 Vite 正式多页入口，联网与单机均构建，专用脚本与样式只由阅读页加载，不引入游戏控制器、战斗模块或全局样式。两书阅读位置分开保存，字号与明暗偏好共用独立本机键 `qinglan-novel-reader-v1`，旧版顶层位置继续作为《不系舟》位置；顶部太阳／月亮图标切换浅色纸页与墨绿暗色，图标表示当前主题；默认及旧记录保留浅色。HTML 在样式加载前读出已选暗色，避免刷新时先亮一下；存储被拒绝仍能切换和阅读。阅读偏好与游戏存档分开，小说页不读写 `qinglan-immortal-v1`，也不访问游戏后端或远程字体。

游戏内入口使用 `assetUrl('novel/')` 保留末尾斜线；阅读页用 `../` 返回所在部署的游戏首页。主站为 `/novel/`，Pages 为 `/qinglan-xiuxian/novel/`；相对路径单机包搬入任意目录后，入口、返回及静态资源仍须在该目录内。阅读页 favicon 交由 Vite 按构建 base 重写，不能直接把单机的 `./` 当成网站根目录。

`scripts/build/offline-build.ts` 将 `novel/index.html`、`docs/novel.md` 与 `docs/novel-2.md` 纳入构建号输入，修改任一文件都会更新缓存版本；小说 HTML、正文分块及样式自动列入完整离线清单。由游戏设置完成整包缓存后，未访问过的小说也能断网打开与刷新，不由阅读页自行注册或下载整包缓存。`scripts/build/standalone-check.ts` 同时检查根入口与小说嵌套入口的资源引用，按根目录和搬入子目录两种位置核验文件存在及无外部资源。三种正式构建仍执行原入口与完整目录体积预算，不另放宽限额。

共享脚本输出为 `assets/[hash].js`，缩短入口和动态依赖表重复引用的路径；HTML 入口与动态导入入口仍保留 `index-`、`novel-`、`guide-` 等名称，其中懒入口名称用于 `retryModule` 加载失败后的重试定位，不得删去。此命名不改变模块边界或加载时机；Vite modulepreload 兼容代码完整保留，体积检查仍计入全部入口依赖。小说只共享这段预加载兼容代码，不引用游戏的共享业务模块。

## Cloudflare Pages · 主站

官网：[叩仙门：青岚纪](https://xiuxian.011203.xyz/)。

使用 `wrangler.jsonc` 与独立构建目录 `artifacts/cloudflare`，避免覆盖本机正在运行的 `dist`。Cloudflare 使用根路径 `/`，GitHub Pages 仍按仓库子路径构建。

**自动发布（默认）**：推送 `master` 后，`.github/workflows/cloudflare.yml` 自动执行 `npm run deploy:cloudflare`，与 GitHub Pages 发布并行。令牌只存放在仓库 Settings → Secrets and variables → Actions 的 `CLOUDFLARE_API_TOKEN`（Cloudflare 的 Account → Cloudflare Pages → Edit 权限，或「Edit Cloudflare Workers」模板），账号 ID 写在工作流里。未配置 Secret 时工作流跳过而不报错；令牌失效时部署步骤失败，到上述页面更新即可。需要重发时在 Actions 页手动 Run workflow，或执行 `gh workflow run cloudflare.yml --ref master`。

**本机手动发布（备用）**：

```bash
npx wrangler login   # 或设置环境变量 CLOUDFLARE_API_TOKEN
npm run deploy:cloudflare
```

首次创建项目时执行 `npx wrangler pages project create qinglan-xiuxian --production-branch master --force`。不在仓库、日志或文档中保存令牌。

帮助短片由随指南按需载入的 `guide-film.ts` 自定义元素承接，不打开新标签。未展开时 `<video>` 无 `src` 且 `preload="none"`，点击才设置官网地址并播放；原生控件支持暂停、拖动和全屏。收起及元素卸载都暂停、移除地址并释放媒体，覆盖关闭帮助、切分类和重绘；播放失败只在播放器旁提供重试。单机版不注册或显示此联网入口。

宣传视频独立托管于官网 `/media/qinglan-promo-30s.mp4`，不属于游戏运行素材，不纳入离线清单、单机包或 Git。`deploy:cloudflare` 先完成开启超强策略的游戏构建及 20 MB 体积门禁，再执行 `scripts/assets/restore-promo-video.ts`，从固定的 [Cloudflare 预览副本](https://075ca3ea.qinglan-xiuxian.pages.dev/qinglan-promo-30s.mp4) 下载 6,137,116 字节的视频，核对 HTTP 状态、大小与脚本内固定 SHA-256 后，原子写入发布目录的 `media/`。下载或校验失败会中止部署，保留已有目标文件；视频恢复后继续恢复超强策略权重，再上传发布目录。预览副本只供发布机恢复，玩家使用官网链接；视频保存在固定预览与生产部署两处，不通过 Git 二进制提交或 GitHub Release 保存。发布机需有 `curl`，下载沿用其 HTTPS 代理设置；可用 `node --experimental-strip-types scripts/assets/restore-promo-video.ts <发布目录>` 单独执行恢复，默认目录为 `artifacts/cloudflare`。视频和权重均在构建及体积检查之后恢复。

不同网址的浏览器存档独立。迁移时先在原网址的设置中导出存档，再到新网址的设置中导入。

## EdgeOne Makers · 国内镜像站

经用户确认补充腾讯云 EdgeOne Makers 纯静态国内镜像：[xiuxian.androidftp.top](https://xiuxian.androidftp.top/)（`makers-workspace` / `zone-3yllcgojtew2`，`Free` 套餐，中国大陆可用区 `chinese-mainland`）。

- 构建与恢复链路与官网同口径：`build:edgeone` 以根路径 `/` 与 `VITE_STRONG_AI=1` 构建到独立目录 `artifacts/edgeone/public` 并执行 `size:check`；`deploy:edgeone` 依次调用 `restore-promo-video.ts` 与 `restore-ai-weights.ts` 填充 `media/` 与 `ai/`（避免污染本机预览 `dist/` 或仓库根目录），再运行 `edgeone makers deploy ./public -n qinglan-xiuxian -a chinese-mainland -e production`。
- `src/core/setting.ts` 通过 `GAME_MIRROR_ORIGINS` 声明允许的官方镜像来源（`https://xiuxian.androidftp.top`），与主站共用的三组 Cloudflare Worker 后端（`workers/npc-ai`、`workers/house-ads`、`workers/leaderboard`）已在各自 `ALLOWED_ORIGINS` 中放行该来源：`guide-film.ts` 在镜像站同源读取 `/media/qinglan-promo-30s.mp4`，`leaderboard`、`npc-ai`、`house-ads` 与 `journey-appraisal-ai.ts` 从镜像站直接跨域请求既有 Cloudflare 后端，`leaderboard/admin/*` 与 `ads/admin/*` 仍严格仅限官网同源。
- **自动发布**：推送 `master` 后，`.github/workflows/edgeone.yml`（可手动 `workflow_dispatch`）与 Cloudflare / Pages 发布并行。配置仓库 Secret `EDGEONE_PAGES_API_TOKEN` 后自动构建并直传 EdgeOne；未配置 Secret 时工作流安全跳过不阻断其他部署。本地使用已登录 CLI 重发时需提供 `QINGLAN_AI_WEIGHTS_URL` / `QINGLAN_MACRO_AI_WEIGHTS_URL` 或指向本地导出权重的 `QINGLAN_AI_WEIGHTS_FILE` / `QINGLAN_MACRO_AI_WEIGHTS_FILE`。

### 广告授权文件（已停用）

Google AdSense 已停用，仓库不再提供 `ads.txt`：根域验证 Worker `qinglan-ads-verify`（`workers/ads-verify/`）与官网 `/ads.txt` 路由均已从仓库删除，house-ads 重新部署后官网与旧广告域名停止返回该文件。若 Cloudflare 控制台仍保留该 Worker 或旧路由，请手动删除；根域重定向规则里的 `/ads.txt` 排除项也可一并移除。发布商 ID 与广告位仍在广告管理后台配置。

## 自营图片广告 · 独立投放服务

游戏与后台代码保留在同一仓库，`workers/house-ads/` 独立部署，通过官网 `https://xiuxian.011203.xyz/ads/admin/` 管理，不需要新增域名；不复用 NPC Worker、游戏存档或统计凭据。后台使用账号密码与Turnstile登录，不经过 Cloudflare Access 或邮箱验证码。D1只保存随机盐与PBKDF2-HMAC-SHA256（100000次）派生的密码校验值；会话为32字节随机值，只保存SHA-256散列，使用8小时有效的Secure、HttpOnly、SameSite=Strict Cookie。退出撤销当前会话，修改密码要求当前密码且撤销全部旧会话。登录仅保留按可信来源的D1原子失败/并发限制，不设全局总额；管理写操作要求同源JSON请求，伪造邮箱标头、旧Access令牌及workers.dev地址均不能绕过。
Agent优先使用账号持有者在已登录后台「账号设置」生成的Access Key，以Authorization: Bearer直接调用配置读写与指标/诊断查询，不需要Cookie或Turnstile；Cookie会话仍可用。密钥仅一次显示、不入storage或日志，D1只存SHA-256，轮换/撤销/改密立即失效，currentId与账号version保护阻止旧会话或旧页面覆盖，慢图片校验后的写入也再次核验密钥。Key不能管理Key或修改密码。公开JSON管理API：公开[调用说明](https://xiuxian.011203.xyz/ads/api.md)和[OpenAPI 3.1](https://xiuxian.011203.xyz/ads/openapi.json)由广告Worker提供，登录页head中的`ai-agent-instructions`及`service-desc`/`service-doc`负责发现，正文不显示agent提示。说明只含静态接口契约，不读取账号或投放数据。浏览器仍用账号密码与有效人机验证结果取得8小时Cookie；agent使用Key即可读取、按revision整体替换配置、查询1/7/30天指标。Cookie写须本站Origin，机器Bearer可省Origin但存在时仍核验，均须JSON；409先重读合并。示例只读且退出会话，验证投放带`verification=1`，不伪造指标；不得打印密码或Cookie。

后台将「当前投放方式」与「Google AdSense 设置」分为独立区域；上方选择整个游戏使用的广告来源，下面的 Google 参数可先填写用于审核验证，保存参数不等于启用 Google 或通过审核。
后台支持最多20条自营广告，每条包含名称、电脑/手机图片链接、共用HTTPS点击跳转链接、启用总开关、两端各自0～1000的整数权重及五个投放位置（复活、自选灵根、物资补给、借寿、超强自动策略）。同一广告位中，两端分别在本端权重大于0且已启用的广告中按权重比例抽取；某端0即不投放该端，两端0则都不投放。某端权重大于0时必须填写本端HTTPS图片；任一端大于0时共用跳转链接也必填，两端0时链接可留空，非空链接始终须合法HTTPS。不接受HTML、脚本或奖励参数。
旧配置未提供双端权重时，两端沿用原weight，缺省为1；旧手机图未填时仍按原电脑图处理。后台载入旧广告时将原实际手机图片显式预填，保存后使用完整双端配置；新格式正手机权重不能省略手机图片。Google设置和每条广告均通过原生details标题栏与箭头展开/收起，Google非当前供给时默认收起；折叠只影响显示，不丢字段、不改变投放；隐藏字段校验失败会自动展开定位。保存前浏览器并发加载所有非空图片（总8秒），失败或无法解析阻止PUT；服务端保存还检查公开HTTPS响应、image类型、非空正文及最多3次重定向（总8秒），400 invalid-image定位id/field且不写配置，不承诺完整服务端图像解码；0端空图片跳过，填了就须有效，失败保留草稿可重试。电脑和手机可分别预览；填写后点击「保存投放」，启用、修改、停用和移除均须保存才生效。无投放时列表为空，不内置示例广告。多窗口保存使用D1 revision条件更新；旧版本返回冲突并保留编辑内容，失败不报成功。图片仍由所填地址托管，不上传游戏仓库。

`GET /api/reward-content/creative?placement=revive|reward-root|reward-supplies|lifespan|strong-ai&device=desktop|mobile` 仅在自营模式下按对应端权重返回该位置一条已启用广告的名称、图片及跳转链接，并附匿名统计凭条，或 `{ "ad": null }`。客户端在每次打开时固定手机/电脑渠道，用于本次请求与图片选择；手机横屏、电脑缩窄窗口或观看中转屏不会切到另一渠道。手机/平板按UA、移动Client Hint和触屏信号判定，桌面按电脑渠道；旧客户端未传device时服务端以UA/Client Hint识别，非法device返回400。公开imageUrl规范为本次选中渠道的有效图片，兼容原客户端。首页空闲时可预热配置、模块和图片，省流量模式跳过；明确打开面板后才播放和申请凭条，不发送存档、管理身份或登录凭据，配置接口禁用缓存。电脑和手机均以覆盖整个游戏视口的广告层展示图片，按原宽高比完整显示、不裁边；图片占主要区域，倒计时和关闭按钮在底部。有效观看未满5秒时关闭禁用，满5秒后画面仍保留，点击关闭才返回原奖励页领取；Esc/P遵守同一时限。加载失败或外部切换仍清理覆盖层并恢复原面板。图片加载成功、页面前台有焦点且至少半张图在视口内时才累计 5 秒观看；切后台、另开推广页或滚出图片暂停累计。点击图片仅另开推广页，完成观看后仍须回游戏主动领取；关闭、切换或导入后旧响应失效。加载或图片失败、无投放、断网沿用原 5 秒占位，不阻断游戏。自选灵根、物资、复活与借寿保留原奖励、限次和极限模式限制，领取均先写入存档再应用，写入失败可原位重试。`strong-ai` 在设置中完成观看后保存本设备解锁，随后加载策略；只在解锁实际保存成功后记录领取，后续加载失败不撤销解锁。

管理后台统一配置当前供给（自营图片 / Google AdSense / 占位）、Google 发布商 ID、测试模式及五个广告位名称；与投放列表一起保存，版本冲突时不覆盖。`GET /api/reward-content/config?placement=…` 可在首页空闲时预读自营供给，一次打开使用同一配置快照；实际创意仍重新核验。默认保留自营模式，迁移只把原发布商 ID 和广告位名称转入 D1，不启用 Google；`readAdPlatformSettings` 读取旧四位配置时仅为缺少的 `strong-ai` 补默认名 `qinglan-strong-ai`，保留原四位名称、供给与自营投放范围，旧投放不会自动勾选新位，完整写入仍须校验五位及所有原字段。自营及占位不加载 Google SDK。修改供给或名称后下一次打开生效；同一页面的 Google SDK 已加载后若修改发布商 ID 或测试模式，须重新打开游戏，旧页面安全回退占位。`src/core/setting.ts` 只保留服务地址。单机版编译时清空平台和自营端点、不载入投放模块或发出请求，保留本地占位规则；离线缓存不保存外部广告图片。

统计仅在已登录管理后台展示，可查看北京时间今天、近 7 天和近 30 天的各广告请求、展示、点击、看完、成功领取，以及点击率和完播率；删除广告仍保留已有统计，尚无数据的投放显示零。Google 点击和收入无法由 H5 SDK 可靠获得，点击与点击率显示「—」，收入以官方报表为准。统计查询失败保留旧数据显示失败状态，不能伪装为零。

凭条签发在写D1前使用Cloudflare原生`AD_RECEIPT_LIMITER`（`ratelimits`，命名空间`1825766703`，60次/60秒）：只取边缘`CF-Connecting-IP`的SHA-256作为服务前缀key，自营`/api/reward-content/creative`与Google`/api/reward-content/config`、五位、两端和`verification=1`共用额度，不记录原始IP，也不为限流额外写D1。超限、绑定/可信地址缺失或频控异常时仍200返回广告/设置，只不签发统计凭条；已签发凭条继续有效，观看与领奖不依赖凭条。此为按Cloudflare机房独立、近似同步的轻量限流，共享出口IP可能少记，不能阻止分布式刷量或充当全球配额/结算依据；配置读取与既有事件接口仍按原链路处理。

真实广告响应由服务端发放 24 小时有效的随机凭条，固定广告、供给、位置、请求日期和来源；`POST /api/reward-content/event` 只接收凭条和累计事件位，同一打开的同类事件最多记录一次，重复和乱序上报均不重复计数。图片成功显示才记展示，前台有效观看完成才记看完，奖励实际保存成功后才记领取；点击不发奖。统计不上传存档、玩家身份或管理 Cookie，失败不阻断游戏。D1 触发器在凭条置位时原子汇总，过期凭条清理后保留日汇总。仅配置的官网、Pages 和管理来源记录；本机预览默认不计入。上线验证在请求设置和广告时附 `verification=1`，事件仍走真实接口但不进入运营汇总。浏览器上报可能被拦截，公开接口也不是防作弊系统，指标只供投放参考、不能作结算依据。

```bash
npm run check:house-ads
npx wrangler d1 migrations apply qinglan-house-ads --remote --config workers/house-ads/wrangler.jsonc
npm run deploy:house-ads
```

**自动部署**：`.github/workflows/house-ads.yml` 在推送 `master` 且广告 Worker 代码、`src/`、根依赖或 TypeScript 配置及该工作流变化时，执行 `npm run deploy:house-ads`，也可手动运行。沿用已有 `CLOUDFLARE_API_TOKEN` 与 `--keep-vars`，不重置账号、会话、投放数据或密钥；缺少凭据及发布失败明确标红。NPC、广告与排行榜各有独立并发组，不取消进行中的部署。

首次部署先创建同名D1数据库，写入ID并应用迁移。已有平台部署前应用 `0003_ad_platform.sql`，增加集中设置、凭条和日汇总；不改既有账号、会话、广告和 revision。`0002_admin_login.sql`只创建登录所需表，不写入公开默认账号或密码；管理账号和随机初始密码由部署工具在本地安全生成并单独交付，只将盐和校验值写入D1，不能提交Git或公开展示。密码可在后台修改，遗忘时由维护者更新D1校验值并撤销旧会话。官网将`/ads/*`及匿名故障入口`/api/client-status`路由至广告Worker，不影响游戏页面、小说或其他后端；旧广告域名只保留已有客户端的公开接口和管理入口跳转。移除本广告原有Access应用，不修改其他Access应用、组织或环境授权。仓库配置仅声明管理来源及官网/Pages CORS；部署用`--keep-vars`，无管理身份或密码进入前端。先验证Worker真实密码登录，再发布游戏两站；隔离测试身份不用于线上登录。

## NPC 对话 · Cloudflare Workers AI

独立 Worker 名称为 `qinglan-npc-ai`，配置在 `workers/npc-ai/wrangler.jsonc`。默认入口为 `https://qinglan-npc-ai.011203.xyz`，`GET /health` 检查服务信息，`POST /chat` 生成对白，`POST /story-image` 生成茶馆故事配图，`POST /journey-appraisal` 生成留影评语；所有入口都必须携带受支持的 `Origin`。自定义域名已写入 routes，后续发布保留绑定；文字使用 `@cf/zai-org/glm-4.7-flash`，配图使用 `@cf/black-forest-labs/flux-1-schnell`，均通过原生 `AI` binding 调用，前端没有 API 密钥。

```bash
npm run check:npc-ai
npm run deploy:npc-ai
```

留影评语复用同一 Worker 与原生 `AI` binding，独立使用 `@cf/zai-org/glm-4.7-flash`，并关闭思考（`chat_template_kwargs: { enable_thinking: false }`），不改变 NPC 文字模型；参数集中在 `JOURNEY_APPRAISAL_SETTINGS`。`POST /journey-appraisal` 仅允许官网、显式镜像站（`GAME_MIRROR_ORIGINS`）及本机开发来源，GitHub Pages 与独立预览直接用前端兜底；其他现有 NPC 接口的来源规则不变。输入上限 4096 字节，严格校验封闭字段、成就 / 牵挂枚举和事实一致性，拒绝任意提示、整份存档及未知字段。`NPC_LIMITER` 用独立 `journey:<ip>` 键限流，和闲谈不共用同一个计数键。每次推理最多 8 秒，最多 3 次尝试，客户端最多等待 30 秒；长度、题名数组或牵挂字段不合约时，带上次草稿与实际字数重试；关闭面板取消请求。接口用 `response_format: { type: 'json_object' }` 约束 JSON 输出（模型直接返回对象时按同一套规则序列化校验），并给出由真实事实生成的本地参考。模型输出题名、结局、成果和牵挂四个字段；提示词给出一组山河意象（灯尽、霜寒、雷歇、刀光、仙关云散），题名为 2–10 个汉字的成品题名；无牵挂事实时牵挂字段必须为空字符串且正文不得写孤身、独行等词，有事实时才写对应句，不以缺项说明充当正文。成品校验拒绝「尚无记载」「缘簿留白」等资料说明或由缺项推断的孤独。正文 30–80 字，不强制三段或凑字数。Worker 兼容完整 JSON 的单层代码围栏及字段排版空白，拒绝额外说明；缺句末时补句号，尾部逗号等改为句号，不裁切语义。规范化后仍检查每段长度与汉字内容、全文长度、纯文本及明显事实矛盾，合成题名 / 正文，失败时前端自动选择组合式本地评语。输出失败的响应附固定 `outputIssue` 诊断码，不附模型正文或事实摘要。极限身陨时，结局句必须明确身陨，已过秘境仅作为此前战绩；服务端与客户端拒绝只有含糊落幕、否认死亡或圆满收官的评语，事实纠正重试同样明确这一要求。本地兜底在所有长短结局版本前保留「此世身陨。」。AI 成功结果只保存在当前页面的最多 16 项内存缓存中，按完整事实摘要区分，不改存档 schema。图片仍由 Canvas 本地生成；日志不记录摘要或生成正文，前端没有密钥。

`check:npc-ai` 先创建输出目录，再将 Wrangler 类型生成到忽略提交的 `artifacts/npc-ai-env.d.ts`，并用独立 tsconfig 检查 Worker。`.github/workflows/npc-ai.yml` 在 `master` 的 NPC Worker 代码、`src/`、根依赖或 TypeScript 配置及该工作流变化时，自动执行 `npm run deploy:npc-ai`，也可手动运行；沿用 `--keep-vars` 与现有密钥，不重置调试开关。Worker 与 Cloudflare Pages 独立发布，不等待游戏测试门禁。更换对话地址时可在构建环境配置 `VITE_NPC_AI_URL`，默认域名、模型、前后端超时、消息和历史长度、输出参数集中在 `src/core/setting.ts`，镇民换代年限及百年城景间隔也在该文件。域名绑定、CORS 和边缘限流在 Worker 的 `wrangler.jsonc`。

服务端按 `Origin` 完整匹配公网来源：`https://xiuxian.011203.xyz`、`https://chenxuan520.github.io`、`https://xiuxian.androidftp.top`。本地另允许 `localhost`、`127.0.0.1`、`[::1]` 的 HTTP / HTTPS 任意合法端口（含默认端口），不用逐个加入白名单。拒绝其他 Pages / GitHub 站点、后缀相似域名、混入路径或凭据的来源、多个来源、`null` 或缺失来源。除公开聚合监控 GET 外，所有路由（包括 `/health` 与预检）先校验来源，不通过时返回空的 403，不读取请求体、不调用 AI，也不返回 CORS 放行头。白名单配置空项不会放行无来源请求。部署新的游戏域名时同步更新 `ALLOWED_ORIGINS`；浏览器自动携带来源，手动健康检查也需带允许的 `Origin`。来源检查用于限制其他网页调用，非浏览器脚本可伪造该请求头，不能替代限流或身份认证。请求体最多 8 KB，玩家消息最多 200 字，历史最多六条；对白按来源 IP 每 60 秒允许 12 次请求，配图独立限制为 2 次，限流是边缘节点级保护，不是登录认证。普通闲谈的模型输出最多 512 tokens，关闭深度思考以保证短对白响应，只展示最终回答，Worker 推理超时 12 秒，客户端 20 秒；失败回退本地台词，不自动重试普通闲谈。关闭对话会取消请求并通知上游，返回文本用 DOM 文本节点展示，不能执行 HTML 或修改游戏存档。

茶馆首次听书优先讲述 `src/town/local-tea-stories.ts` 的陆迟《不系舟》篇，联网版、离线访问与单机版共用同一正文，不调用AI或配图；在正文成功显示且面板仍有效后，才由 `tea-story-memory.ts` 写入独立本机键 `qinglan-tea-luchi-heard-v1`。取消、关闭、脱离DOM和被新一回替代的回调不标记；轮回不清此键，储存被拒时只记当前页面。之后单机轮换另外三篇本地旧闻，联网版按原规则请求新故事。

联网新故事复用 `POST /chat`，请求带 `mode: "tea-story"`，仅接受 `npcId: "tea"` 和空历史；与闲谈共用来源检查和每 IP 限流。`TEA_STORY_SETTINGS` 单独设置 1400 tokens、900 字上限、服务端推理 50 秒 / 客户端单次 60 秒超时，给预检、连接和返回留余量，提示生成 320–500 字的完整修仙故事。网络中断、超时、可重试的 5xx／408、空内容最多自动尝试两次，间隔 600 毫秒，最坏客户端等待约 120.6 秒；400／403／429 等不自动连刷，服务端不再叠加重试。关闭会取消当前请求与重试等待，不把主动取消提示成生成失败。自动尝试仍失败时显示具体原因与「重试这一回」，只重发生成请求、不再消耗年岁或判定机缘；成功后才启用「再听一回」，沿原听书结算另耗半载并判定一次机缘。正文以 `textContent` 展示，不写入存档，不控制奖励，不用固定文本冒充新故事。

正文响应会附带与内容绑定、五分钟有效的 HMAC 配图令牌；签名密钥通过 `wrangler secret put STORY_IMAGE_SECRET --config workers/npc-ai/wrangler.jsonc` 配置，不写入仓库。正文写入页面后，前端才携带原文和令牌异步请求 `POST /story-image`，因此图片生成不会阻塞故事，接口也不能用来提交任意图片提示。Worker 固定使用 `FLUX.1-schnell` 的 4 步推理和无文字、无标志的国风修仙画风，客户端不能指定模型或提示模板；返回 Base64 图片会在 Worker 内转为 JPEG，前端限制为 5 MB，并以临时 Blob URL 淡入故事背景。图片推理预算 28 秒、客户端 40 秒，不自动重试以免放大配图额度消耗。图片限流、令牌失效、超时、生成失败或错误格式会提示「配图暂未生成，不影响阅读和朗读」，不修改正文、奖励或存档；关闭及替换弹窗会取消请求并释放临时 URL。

Worker 失败响应包含安全的 `error`、中文 `message`、`retryable`、`requestId` 与兼容字段 `fallback`。`inference-timeout` 为 504、`inference-failed`／`limiter-unavailable` 为 503、`empty-reply`／`empty-image` 为 502、主动取消为 499；429 `busy` 附 `Retry-After: 60` 并允许跨域读取。日志按请求编号记录路径、模式、阶段、耗时和经过筛选的错误类型／数字代码，不记录正文、提示词、密钥或异常原文。显式 deadline 即使 binding 忽略取消也会结束 Worker 等待，但不能保证上游计费同步停止；该预算仅覆盖推理，前端总请求超时仍作为保护。`/health.version` 为 3。

`src/town/story-speech.ts` 使用浏览器 `speechSynthesis`，优先设备本地的简体中文声音，需点击才朗读。遵循存档音量；静音或零音量时按钮明确提示开启声音，点击后才启用（零音量恢复为 60%）。不支持 API、无中文声音或播放失败时保留文字。关闭或替换面板会取消请求、停止朗读，并忽略迟到响应；故事弹窗期间沿用城镇暂停计龄规则，不再等待委托计时。没有新增音频资源或语音后端。

镇民用保存的种子与角色总年岁确定姓名及代际，换代间隔 50–70 年。直接计算当代人物，长时间闭关不逐代循环；场景仅在换代节点更新人物标签与配色，不重建地图。聊天只保留在当前页面内存中，各人物独立，换代后交谈不继承前任聊天。服务端无聊天存储，只记录不含正文的异常事件。

`src/town/town-history.ts` 管理百年城景。存档 `mortal.scenery` 保留 `lastVisitAge` 与 `revision`，新增可选的固定年岁基准 `since`。`townVisit()` 每次真正入城更新 `lastVisitAge`；新档以首次入城年岁初始化 `since`，缺少该字段时以已保存的 `lastVisitAge` 初始化，没有城景记录时才以本次入城年岁为基准。后续入城不重置 `since`，`townSceneryLayout()` 按 `floor((lastVisitAge - since) / 100)` 直接计算当前阶段，频繁回城也会累计推进；长别不逐年循环。旧 `revision` 保留作房舍分配基底，不再每百年递增或让全镇迁位。

每百年只推进一批房舍陈旧或翻修；最多三处没有功能 NPC 的街边旧址会歇用成空院，后来重新成为铺面，必需商铺不关闭、不随年岁搬家。同一镇的地标与道路在岁月变化中保持稳定；本轮 `src/town/town.ts` 将整体布局改为折转主街、错落支巷与宽窄街口，以矩形分段实现，因此保留旧 `revision` 不代表旧版本所有历史坐标完全不变。NPC、近邻交谈和小地图使用同一份布局。重绘与加载重试不更新入城记录或累计基准，所有素材复用原 WebP 图集，陈旧与翻修使用 CSS 色调，不新增图片。

`src/main.ts` 在实际入城时调用 `townReturnMemory()`，比较上次实际看过的布局与本次布局，只选最多两条可见变化；`src/town/town-scene.ts` 待入城素材就绪后显示文字提示，不强制弹窗。返乡文字沿用 `mortal.events` 最近六条人间见闻，首次入城、同阶段或没有可见差异时不生成记录；长别只描述两次布局的差异，不虚构错过的中间事件。千年仙人奇遇仍使用更新前的 `lastVisitAge` 判断距上次实际入城是否满 1000 年，不与 `since` 混用。 `town-immortal.ts` 保留50%遇仙率，奖励20%时效珍品、40%奇物、40%本世珍品；奇物从未得九件中随机，已售排除。入镇固定原目标与一枚本世丹备选，满藏、领取前已得或待结历练已获该奇物时改送固定备选，不重抽奇物。旧档仅有medicineId仍有效；新curioId为可选字段并校验对应备选须为本世丹，与小铺字段一并升级存档33。实际交谈经clone→writeSave→apply，保存失败不显示已领或入库，成功同时记录唯一标记与奇物成就。镇民 50–70 年换代、人间计龄、供奉、寿尽与天劫、资源结算和 AI 协议均不改变。新版普通聊天请求不发送旧版迁城标记 `townRevision`，沿用服务端中性街景描述。

`src/town/town-crowd.ts` 生成有上限的沿街人流与店前顾客，复用九人格 WebP 图集，不进入具名人口和 AI 对话列表，保持旧镇民姓名稳定。人流按场景时间运动，暂停与减少动态效果时停止，静止镜头常态按 30 次/秒更新，镜头移动时同步更新可视范围，屏幕外隐藏；店前顾客基于当次城景的真实建筑坐标生成。

`src/town/town-story.ts` 管理《炉火未凉》的固定三章和分支，`mortal.smithStory` 只保存相识年岁 / 代际、帮助方式、旧钟去向和完成标记。人物姓名由原人口种子派生，沿用换代节点，不生成历史人物列表。按钮事件统一校验可选动作、扣除玄铁或一次性发奖后立即存档；AI 只接收经过校验的故事状态，由 Worker 生成事实提示，不具备写入故事或发奖的能力。故事变化会重置相关闲谈上下文，避免旧对白覆盖新的选择。人间缘簿旧信仅在点击「游历人间」进入入口时检查：存在尚未展示的未读旧信就自动弹出现有卡片列表，不新增书信入口或系统，打开列表不标 `read`，点击展读才按原逻辑标读。页面 session 内的 `Set` 按信件标识记录已展示项，实际打开列表后才记录；关闭或重进不重复，新来信可再触发，刷新开启新会话，轮回清空 `Set`。寿尽、天劫与宗门欠费弹窗优先，不抢占它们，也不在战斗或镇中触发。

### 修行指南「问一问」

在线版在指南标签栏下提供折叠的答疑入口，点开后才动态加载组件、样式和请求逻辑。单机版及未配置NPC AI地址的构建不渲染入口；对话只存在页面内存中，最多四轮，关闭或切换面板取消当前请求，刷新即清空，不修改存档或localStorage。客户端10秒超时；点击「去看这一节」走原标签切换并打开所在折叠段，滚动到实际标题。

复用同一NPC Worker的 POST /guide-ask 与 NPC_AI_SETTINGS.model，不新增Worker、模型或外部API。JSON请求为 { question, history? }：问题去首尾空白后1–100字，历史仅保留最近四条合法user/assistant消息，空白或超过300字的历史项丢弃。沿用原精确Origin白名单、JSON及8KB流式请求上限；独立原生GUIDE_LIMITER按IP近似限制6次/60秒，不占NPC闲谈额度，429携带Retry-After。无需数据库迁移。

guide.ts保留浏览器门面，正文渲染移入无DOM的guide-content.ts；两端的guideCorpus()直接使用同一guideContent(tab)，按既有h3/guide-subheading切节、去HTML并保留按键文字，单段最多1500字，模块内只缓存指南资料。不能读取docs/gameplay.md：开发文档含隐藏组合和内部细节，不能当玩家答疑知识。测试禁止组合暗语进入语料。检索用中文二字切片、英文/数字词及同义词，标题权重为正文三倍，每次最多三节、正文合计4000字；没有命中时直接返回固定说明，不调用模型。

系统规则固定为仅依据摘录、简体中文、平实短答并给出小节引用；参数为400 tokens、temperature 0.3、关闭思考。Worker推理最多9秒，输出去思考块后最多300字，并以检索第一节统一「详见」末行，正文截断预留引用长度。JSON响应为 { answer, source: { tab, heading } | null }，source由检索第一名确定，不解析模型引用；前端以纯文本展示并核对来源确实存在。引用规范化不能保证模型概括完全正确，答案仍须以指南原文为准。EVENTS直接记固定索引guide_ask及doubles [问题长度, 命中0或1, 耗时毫秒]，不记录问题、历史、答案、IP或存档，统计失败不阻断答疑。

### 宗门坊市

`src/sect/sect-market-data.ts` 定义场地、修士身份/称谓和按境界选药；`SECT_MARKET_SETTINGS.realmWeights` 是炼气至大乘的基础出现权重 `[28, 22, 18, 12, 8, 6, 4, 2]`，不包含真仙。三位设摊修士与十二位街巷访客各按人口种子、访次与自身 ID 独立抽取；比入场玩家低三阶及以上的修士保留基础权重，其余乘 `nearbyRealmWeight=20` 后归一化，同阶以上的权重仍逐级下降。界面、携药及 Worker 使用同一结果，重绘、读档与交谈不重新抽取。既有 `realmIndex` 记录入场时玩家境界，用于本次抽取权重，途中突破不改当前 NPC；这次境界抽取本身不改变字段含义；`sect-market.ts` 负责批次、距离、移动与组合互换，`market-exchange.ts` 生成确定性的单药、多药、法宝及法宝加余丹报价；`sect-market-scene.ts` 使用独立的 225512 字节建筑图集，地面、景物与三类人物仍复用；`market-art.ts` 按完整屋檐取景，`market-roaming.ts` 维护访客路线与覆盖整个视口的镜头缩放。可走范围为 2000 × 1400；镜头地景四周额外铺设 400px 缓冲，共 2800 × 2200，保证边缘立绘完整、避开角落控件，外沿树木复用现有图集。出生点、拍卖门前及访客路径须避开所有实际建筑，散步只随前台场景时间推进，弹窗与失焦暂停；访客只闲谈，经济生成与每批交易额度仍只属于原三位摊主。修为为零显示凡人，首次获得修为即开放坊市；`sect-market-ui.ts` 展示交谈与库存。入口位于宗门页，青岚镇原场景与离乡逻辑保持独立。`mortal.sectMarket` 保存本批 `openedAt / visit / realmIndex / exchanged`；可选字段缺失时入场生成，正常读取丢弃损坏的坊市字段而保留其他进度，文件导入拒绝损坏记录。互换使用存档副本，经 `writeSave` 一次写入后才应用；失败或其他窗口写档时原库存和额度不变，续局仍保存。

七处门前入口与拍卖门前独立标记在 `MARKET_VENUES` / `AUCTION_SPOT`，互动取有效距离内最近的人或门，拍卖原入口优先；路线、出生点和沈怀朴炉位须避开建筑矩形。`market-venue-data.ts / market-venues.ts / market-venue-ui.ts / market-venue-flow.ts` 分管院落校验、规则、模板与写档衔接。结构版本21新增可选 `mortal.marketVenues`（托付/寻物共享十年时间戳、求助十年时间戳、最近六条回执）；原论道与主持共用 `marketSocial.lastDebateAt`。托付不发修为，寻物统一估值加15%、购买后清掉同物售出/待领取标记且不降低炼器，已有同等或更高炼器法宝不重复购买；未完历练保护、寿元、天劫与供奉共用原预检。所有执行先克隆、完整写入再应用，失败无扣款、计龄或记忆。

讲法与相助仅绑定实际来客身份，联系人可选 `aidAt / aidVisit` 成对校验；同人同批交易与帮忙合计最多一次善意，不伪造交易记录。会客馆求助由真实返回旧识与另一名当前来客构成，真假由旧识身份与十年期固定，核验前不泄露；代付不给玩家丹药、不承诺归还，馆内处理不触发劫修。Worker协议仅增加本人 `aidAt` 事实，不传争执真假、库存或回执；先部署Worker再发前端。场景类与院落UI随既有 `market-event-ui.ts` 模块按需载入并纳入离线清单；异步失败可重试，迟到回调验证实际宿主、访次、地点与存档锁，不重开已关闭或离场的界面。

玄铁货商由 `iron-market-data.ts / iron-market.ts / iron-market-ui.ts` 管理，`mortal.ironMarket` 仅保存 `period / bought`；期次从十五岁起按总年岁每十年计算，价格由本世药方种子与期次确定，初期30/12，之后买25～35、卖10～14。每期买入上限100，单次10枚起九五折、50枚起九折，卖出不返额度；跨期旧按钮拒绝，交易不消耗年岁。主路由使用clone→writeSave→apply，局部更新交易区，保留聊天；灵石不足按钮携带实际总价继续进入原广告补给，额度等硬条件仍禁用。损坏可选额度在正常读档中清理，严格导入拒绝损坏字段，刷新/导入导出不得重置有效额度。

补天丹仅提升资质，保留本命与炼器；新五行以本命属性为首、再保留原灵根，不足才随机补齐。普通规则的自动选技优选法宝为青霄剑、九霄雷符、游龙尺、离火珠、白骨髅、七宝玲珑塔、神农鼎、玄天伞、摄魂镰、裂魂镜、追魂钉、化血盏，基分15；其余法宝（含青莲灯）基分10，首次领悟与已有升重共用此分档。本命、指定目标、配套功法、危急恢复及觉醒仍遵守原规则，不改变候选出现概率。藏器阁金框只用于已收藏且永久炼器十阶的法宝，局内六重不触发金框。

修士对话复用 `/chat`，原三种摊主与 `market-visitor-0` 至 `market-visitor-11` 的封闭身份附带仅含 `visit / realmIndex` 的 `marketVisit`；Worker 校验后与客户端用同一函数派生姓名、境界及称谓，渡劫按大乘比较。对话只上传原有必要人口片段、玩家境界与对话，不提交库存、完整存档或任意模型参数。AI 不执行交易；取消弹窗中止请求，服务不可用时本地按话题回应。更新该协议时先部署 Worker，再发布前端。

拍卖结构版本26：hall记录当前会场，paidHall记录本世最高付费资格（地字场3000、天字场10000，天字场资格包含地字场），closed采用hall×8+槽位，history逐笔记录真实会场和买家姓名；curioSlot固定本批奇物占位（null表示本批普通物品位），不得在取得、过期或跨十年后补货。旧八槽结拍映射三场同位、保留历史与releasedArtifacts，文件导入与读取共用旧结构校验。beginSectMarketVisit在openedAt满一年之前保持整个批次和全部额度，满年后再进才生成新visit。竞买、竞价与回执在auction-trade.ts随市场模板异步加载，公共预检/会场规则留auction.ts；求购复用库存校验但跳过拍卖会场品级限制。人字场物品位含150～250枚玄铁整批，寄售至少150至多9999枚，仅人字场可交易；起拍按开场行情九折，急售按当前玄铁回收价九至十折另扣佣金，不能用普通丹药法宝的估值比例套利。

拍卖由 `auction-data.ts / auction.ts / auction-ui.ts` 负责状态校验、确定性拍品、NPC 竞价和界面，复用原移动与交互按钮，中央拍卖楼使用坊市建筑图集，复用移动与交互按钮。存档升级为 14，`mortal.auction` 保存访次、已结拍序号、十种免费赠品的售出标记及最近十二笔结拍记录。换批只清结拍序号，历史与标记保留；普通读取丢弃损坏可选字段，导入拒绝损坏数据。读档补赠、改道与换根统一遵守标记，仅必要本命例外补回；合法掉落和购买清标，出售清炼器与待领取记录。未完成历练及天劫原局期间禁止法宝交易，丹药只动 bag。每场半年由 advanceMortal 结算；寿尽和天劫不足半年时拒绝，期间供奉预留，未完成委托拒绝拍卖。主路由克隆后调用交易，`writeSave(next,pendingRun)` 成功才应用，保存失败、旧访次和其他窗口写档不扣物品或灵石。

坊市小铺由 `market-shop.ts` 计算调剂与拆解报价及结算，`market-shop-ui.ts` 展示，`market-shop-flow.ts` 经院落真实按钮与位置校验执行 clone → writeSave → apply。`mortal.marketVenues.shops.exchangeAt` 记录调剂完成年龄，办毕后十年再用；拆解按件半年。两换一的所有同品时效丹组合均校验投入价值大于产出；拆解只返累计玄铁四成、向下取整，不返灵石，沿用出售法宝的收藏、炼器与入门赠品释放标记，避免重新白领。保存失败及跨窗口冲突不扣钱、扣物或计龄，成交后选择仍停在原物品；拆解须先在原面板确认，取消不消耗。

游商摊仅转述本批真实求购与余丹货讯：`venueRequests()` 复用 `venuePeople()`、`marketRequest()` 及当前批次的 `fulfilled`，不生成额外委托、货物、额度或奖励；求购优先展示，成交后只显示已完成，离场或身死者不再列出。丹药铺、散修摊与法器阁同样复用该批次成交状态，不再展示完成求购的挂牌价；其换物和闲聊指路保留。`market-request-ui.ts` 为游商、三店与当事人面板共用实际库存阶数和报价说明：`forgeLevel` 是不低于最低要求的报价阶数，不能称为当前持有阶数；当前阶数直接读 `save.forge`，未持有单列，未达标或未持有仅标参考报价，不改变原估价与交货校验。余丹沿用 `sectMarketOffer()`，已互换者注明且不再给该货讯指路。记下去处复用地图 `guideTo()`，必须步行找当事人，交货沿用原求购控制器与报价、库存、本命、续局、寿元、供奉及保存保护。成丹货单的生成、展示和结算已移除，运行时亦拒绝旧购货参数；没有新增存档字段或改变既有字段语义，版本号不变，旧 `caravanAt` 和 `caravan` 收据继续原样读写，既有丹药与进度保留。

竞拍卡片的 `auctionArtifactComparison` 复用 `forgeDamageBonus`，已有法宝的提升为 `(1 + 新阶增伤) / (1 + 旧阶增伤) - 1`，不是百分比之差；仅表示同等搭配下该法宝的伤害，不代表总灵威或整套配置。未收藏显示入藏与炼器增伤，同阶或低阶维持原禁购规则，不改变竞拍或本命结算。

估值由 `auction-items.ts` 共用于拍卖、求购及互换：凡品按药铺价格（30～50），灵品240～360，限时珍品1600～2000，万年灵乳3000；本世永久丹补天/回阳/真魂/降尘为8000/5000/4000/6000。普通法宝基础 180，入门赠品基础 0，另累计各阶炼器投入（灵石及玄铁按每枚 12 折算）。购买起拍为估值，NPC 预算为估值的 90%–125%；最高总预算含 5% 手续费，玩家自动加价至超过最高对手，最低加价为起拍的 5% 向上取整且至少 1。丹药与法宝委托 NPC 报价为估值的 80%–100%，卖方佣金 10%；这两类物品的 NPC 报价都不超过 `1000×(大境界序号+1)²` 的财力。普通组合互换的交出总值为所得100%～115%；少量急需席位允许所得比交出高至多8%，但必须合真实动机，每批全场最多一席且沿用一次额度。席位由marketSocialRoll(population,state.visit,'bargain')%15的0/1/2对应当前三摊，其余十二种不让利，理论20%批次有让利资格，不保证当批物品能凑出合适报价；资格不读库存/好感/旧识生辰，不随离场或死亡换人。保留原ceil候选，只有该席追加floor候选并经8%上限和动机过滤；零投入免费赠品不能换丹，已炼器赠品的转出沿用releasedArtifacts防重赠记录（缺失拍卖字段时惰性建立）。买卖价差与炼制成本纳入套利检查。天机屋使根基三项与宗门精研零年岁、灵石减少30%向上取整，trainingCost/save与studyPlan共用持有判定；宗门专长先计算自身费用再减少30%，玄铁不变，献物按折后逐阶费用足额用完抵价，不二次折减；零年精研走resolveActivity立即完成，五/十阶赐丹与满阶门槛照常，共用十年冷却不被零年结算跳过。奇物寻访每次十年、坊市每次估值40%、宗门36%向上取整，未获不退款；首访20%，每次失败加10个百分点、封顶70%，不设保底。curioRoll以本世seed及seeking:id:attempt键固定结果，刷新、换入口、写入失败后重试不重抽；seeking记录已完成次数而非已获得，schema28读取schema27及更早档时才将旧三次完成记录补入acquired，当前档三次失败仍可寻访。与执事堂、法宝寻访共用办毕后十年冷却，预检覆盖十年寿元、天劫及供奉，只有clone写入成功后应用。奇物珍藏估值用于起拍与定向寻访，急售由代客席按估值10%–15%报价，另收10%卖方佣金；`auctionSaleRates`供真实报价、出售页默认保留价与预告范围共用，奇物不走普通修士财力限制。普通奇物净回款不超过4050，掌天瓶不超过16200灵石；高估值不按普通丹药法宝比例直接兑成现金。

`market-social-data.ts / market-social.ts / market-social-ui.ts` 维护论道、固定求购、可核验的私下真假机缘及按境界/性格展示的独立见闻。存档结构15增加 mortal.marketSocial：访次、求购/机缘/核验标记、跨访次冷却、最多十二条结果和 ongoing 伏击。损坏的可选字段正常读取丢弃，文件导入拒绝；长结果完整保留在此字段，最近人间事件截到原160字限制。论道一年、十年一次，不改修为与药效；普通交流不送物资；`market-debate.ts / market-debate-ui.ts`共用两端报价，抄录沿用80/200灵石，互授要求同品级、己知彼未知，人物知识按真实身份固定；联系人保存`taughtRecipes`，不因换摊位或重逢遗忘。只有有`aidAt/aidVisit`的旧识跨批重逢可回赠一颗凡品，`debateGiftAt`记录本人本世已赠，普通交易不触发。结构版本23，沿用统一旧档升级；全部动作仍先克隆、完整写档再应用，失败不扣费、不学方、不占赠药次数。新付费按钮携带含供奉的总价接入原广告补给返回，冷却/寿元/天劫等硬限制仍禁用。补给返回保留现有坊市场景，恢复原院落或眼前人物、滚动与展开态，不在场景异步重建期间恢复面板。名录淘汰保护本批三位实际修士、重逢映射与进行中的遭遇，避免遗失仍在场人物的已教丹方。普通求购实收估值85–95%，精明者78%，实际高于玩家的强横者70%，均低于拍卖最低买入总价，复用出售清炼器/墓碑以及本命/续局保护。

auctionReason/auctionDues 接受本次 years，论道与赴约按一年预检寿元、天劫和期间供奉，不能拿尚未收到的报酬垫付。伏击先保存预扣限额、赴约计龄、已用标记及ongoing，成功后挂独立 MarketAmbushScene；胜利退限额，败退不退，与清ongoing/结果同一次 writeSave。保存失败锁定胜负、保留场景和记录，允许重试；冷启动renderLobby克隆脱身保存，失败阻断并重试；importSave在待导入副本上脱身，经主路由一次保存后才应用。旧页写档仍锁定，不重复退款。

独立 MarketAmbushDuel 不接触 Game 的经验/存档/结算，前台时间以实际dt、物理0.05秒分步，正常低帧率不会延长十五秒时限；后台、失焦、加载、恢复首帧不推进。人物复用原三张，攻击预警从劫修附近发出，冲刺逐帧移动，有未结束历练时拒绝赴约，角色可移动、自动攻击或脱身。所有收益与骗局独立于AI；Worker只表现可复现性格并解释按钮玩法，不执行、不开奖、不保证未核验机缘。

## 匿名游玩统计 · Workers Analytics Engine

静态站不变：统计代码打包在游戏 JS 内，不引入第三方脚本，也不需要服务器或构建密钥。`src/services/telemetry.ts` 同时提供事件校验、Analytics Engine 列映射与前端上报器；`src/core/setting.ts` 的 `TELEMETRY_SETTINGS` 集中发送来源、接口路径、批次与请求上限。只有页面来源为 `https://xiuxian.011203.xyz` 或 `https://chenxuan520.github.io`（GitHub Pages 子路径不影响 Origin）时才发送；本机 5173、自建副本与离线页面既不发送，也不写匿名编号。

- 事件：`session`（打开页面）、`run-start`（开局 / 天劫）、`run-end`（通关、落败、主动结束、天劫成功，或离开页面时该局仍在进行，后者结果为 `quit`）、`town`（走进青岚镇）、`reincarnate`（寿尽、天劫、终章离界传承、主动四种原因；命盘重抽不计；协议中的 `result=epilogue` 保留）、`epilogue`（叩门）、`error`（页面运行错误）、`sharing`（留影操作与二维码来源，固定动作见下文）。前六种附当前关卡、境界阶、年岁、历练次数、灵根、路线等数值；离开页面时复用同一事件并补充该局关卡、时长、等级与击杀，不新增身份或设备信息。`error` 只带 `detail` 错误摘要（种类、错误名、信息与文件名行号，前端清洗控制字符并截断到 160 字符）。不含存档、闲聊、账号或设备信息。
- `src/services/error-report.ts` 在页面启动后监听全局 `error` 与 `unhandledrejection`：相同摘要每次加载只发一次，合计不超过 8 个不同错误，随报随 flush；同时展示独立于游戏界面的底部提示（进度已保存，可刷新重进或忽略）。提示与上报互不影响，任何一环失败都不阻断游戏。
- 匿名编号为随机 UUID，单独存于 `qinglan-telemetry-id`，不进存档、不随导出导入迁移；「关于」开关写 `qinglan-telemetry-off`，关闭即清空待发队列。存储不可用时本页使用临时编号。
- 事件先在内存排队，满 10 条、结算、轮回、叩门、留影操作、带来源进入或页面隐藏时以 `navigator.sendBeacon`（`text/plain`，无预检）一次发送，不支持时退回 `fetch keepalive`；失败静默丢弃，不重试、不阻塞游戏。
- Worker `POST /event` 沿用来源白名单，接受最多 4 KB、至多 20 条经过字段白名单校验的事件，按 IP 每 60 秒 60 次限流（`EVENT_LIMITER`），逐条写入数据集 `qinglan_events`（绑定 `EVENTS`），成功返回 204。本机来源只校验格式不写入。列映射：`blob1…7` 为事件、站点、版本、路线、灵根、结果或轮回原因、错误摘要或分享动作；`double1…10` 为关卡、难度、境界阶、历练次数、秒数、局内等级、斩妖、天劫轮次、年岁、是否新存档，缺省为 -1。数据保留三个月；Workers 免费版每天可写 10 万条、查询 1 万次，账号每日请求额度与 NPC 对话共用。

```bash
npm run stats            # 近 7 天
npm run stats -- --days=30
```

查询脚本使用本机环境变量 `CLOUDFLARE_ANALYTICS_TOKEN`（或 `CLOUDFLARE_API_TOKEN`，须有 Account Analytics Read 权限），可选 `CLOUDFLARE_ACCOUNT_ID`，未设置时读取令牌可访问的唯一账号。输出各站概览、各境开局与通关率、首局视图、玩家最远通关、轮回原因、版本分布与运行错误，均按 `_sample_interval` 加权。各境表的「中途离开」单列，不计入通关率与平均时长；首局视图只看新存档第一局（`run-start` 的 `runs=0`、结算的 `runs=1`、离开的 `runs=0` 且 `result=quit`）。上线验证写入的记录使用版本号 `verification`，查询时排除。修改事件字段需同步 Worker、查询脚本与本节；发布顺序为先 `npm run deploy:npc-ai`，再推送或部署静态站，Worker 未更新时前端上报会被拒收但不影响游戏。

## 统一公开监控

游戏「关于」的「运行监控」入口：<https://xiuxian.011203.xyz/monitor/>，GitHub Pages 对应 <https://chenxuan520.github.io/qinglan-xiuxian/monitor/>。独立静态入口不会创建匿名编号或发送游玩事件；不改变首页、战斗布局或游戏数值。线上筛选支持最近 1 / 7 / 30 / 90 天和两站 / 合并，展示访问、开局、结算、灵根、路线、最远通关、最高境界、轮回、版本、错误及天劫记录。天劫现有打点没有完整失败结算，只展示迎劫 / 完成和已记录完成时长，不计算天劫胜率。匿名编号按观测去重，不代表真实人数；事件量按采样权重估算，开局与结算不能严格配对。错误文本转义展示，版本与错误分别最多 100 组。

- 线上聚合接口：`GET https://qinglan-npc-ai.011203.xyz/monitor/stats?days=7&site=all`，`site` 仅接受 `all` / `main` / `pages`。固定 SQL 白名单，不接受任意查询；响应 `schemaVersion`、`generatedAt`、`filter`、`sections`，每项有 `rows`，读取失败有 `error`，不冒充零记录。原始编号、SQL、账号和令牌不输出。配置 `MONITOR_PUBLIC=false` 后接口立即关闭，即使存在缓存；静态页面仍可显示公开 CI 摘要，隐藏整个页面需另行调整静态发布。
- Worker 需服务端 secrets `ANALYTICS_READ_TOKEN`（推荐只授予 Account Analytics Read）、`ANALYTICS_ACCOUNT_ID`；用 `wrangler secret put <名称> --config workers/npc-ai/wrangler.jsonc` 在安全环境配置，不能使用公开 Vite 变量。公开 GET 允许无 Origin 的本地分析工具；浏览器仍仅放行官网、GitHub Pages 和本机来源。`MONITOR_LIMITER` 每 IP 每分钟 12 次，单项查询 8 秒截止、每批 4 条、成功聚合缓存 5 分钟；每次响应独立设置 CORS，防止两站混用缓存头。数据约保留三个月，时间按北京展示。
- 留影分享统计在两站监控的「留影分享与二维码」，复用上述站点与最近1/7/30/90天筛选及公开聚合JSON的`sections.sharing`。事件`sharing`的`detail`仅接受固定动作：preview、save-request、save-failed、share-request、shared、cancelled、fallback、qr-arrival；不新增Analytics列、不上传图片或存档。每项返回action/count/browsers/fresh，fresh仅统计二维码进入时为空存档的访问。次数按采样权重、浏览器数按观测编号去重，不代表真实人数。
- 新留影二维码编码官网`?from=journey-card`，入口记录后只清理该参数，保留其它参数与锚点，避免普通刷新重复计入来源。无个人分享ID，不能追溯历史无标记二维码、分享人/接收人关系，也不把新存档当作新增玩家。下载只确认发起请求，无法确认相册保存；系统分享返回完成不等于对方收到或阅读，长按图片无法统计。分享/保存结果沿用原行为，取消不下载，不支持分享时回退保存；关闭匿名统计不发送这些事件。
- CI 摘要直接读取正式日报的 `balance-report/diagnostics.json`；诊断明细默认折叠，完整筛选、自由组合汇总与图像导出仍在完整日报。主站不复制某一天的旧报告 HTML。
- 培养倾向独立小测试在每日诊断后展示六模式通过数、前六关连通率、Wilson 95%区间、相对默认多过/少过的配对和默认折叠的逐关通过数。`npm run balance:autoplay`固定40个配对开局×6，双灵根/兼修/手机/初入、无广告或养成辅助，十种入门本命各四次；指定目标固定玄冰镜＋白骨髅，第六种「超强策略」仅启用冻结的战斗走位与选技权重（不涉及宏观决策）。只比较倾向，不把模式加入840/10,080矩阵。不同决策会使后续随机进程分叉，区间与排序只适用于这40个测试开局，不代表真人胜率。
- `autoplay-balance.yml`独立于长矩阵，每天北京时间12:00及手动运行，运行前通过 `restore-ai-weights.ts --only-battle` 恢复并校验战斗权重，异常/漏样本/重复/混合源版本会失败并上传安全失败摘要；取消任务不发布。原始记录在临时目录，公开摘要在忽略目录`artifacts/autoplay-balance/`，Actions artifact `autoplay-daily-report`保留90天，全部不入Git。接口 <https://chenxuan520.github.io/qinglan-xiuxian/autoplay-report/summary.json>：schemaVersion 1，含state、generatedAt、commit/sourceHash、dirty、runId、耗时、240条计划/返回数及六模式配对/逐关计数（监控页面与恢复流程在首份240条发布前兼容展示旧200条五模式报告）；失败rows为空，不能冒充完整比较。
- 超级 AI 仙途托管每日测评独立于 `10,080` 矩阵（保持矩阵内 `maxed` 口径不变）：`npm run balance:macro`（`--plan` 预览）按官方主站纯零广告「仙途托管」口径同时启用宏观双模型权重与超强战斗权重，完整模拟炼体、炼器、宗门、丹药、坊市交易及逐战七劫破关。覆 7 灵根 × 3 路线 × 12 种子（手机与电脑各半），普通模式 252 条 + 一命极限 252 条共 504 条独立完整生涯。每日北京时间 12:00 与手动由 `macro-benchmark.yml` 分 16 片执行并在合片后核验战斗/宏观双权重 SHA-256，公开摘要与报告位于 `artifacts/macro-benchmark/`（不入 Git）、Actions artifact `macro-daily-report` 保留 90 天；公开接口 <https://chenxuan520.github.io/qinglan-xiuxian/macro-report/summary.json>：schemaVersion 1，含普通与一命极限各自六境连通率、七劫破关率、Wilson 95% 区间、均局/中位局数、均终局年岁及分灵根/分路线明细；两站 `/monitor/` 在倾向对照之后独立展示，异常、缺片或脏版本写入失败摘要并让 CI 失败。
- 七条Pages发布链（`pages.yml`、`balance.yml`、`balance-import.yml`、`weapon-benchmark.yml`、`autoplay-balance.yml`、`macro-benchmark.yml`、`observer-report.yml`）相互恢复最新正式报告；新日报只重建最近成功部署的游戏，再用当前校验工具恢复报告。恢复只接受本仓库master、对应工作流、已完成且非取消的定时/手动产物，并核对commit/runId与固定计划（倾向 240/200、宏观 504），当前包 `--check` 额外强制校验 240 条六模式及双权重 SHA-256；拒绝脏版本和坏摘要，不因最新失败悄悄回退旧成功。监控单独刷新/20秒超时，失败不阻塞其他统计，超过36小时提示陈旧。
- 性能公开接口：<https://chenxuan520.github.io/qinglan-xiuxian/monitor/performance.json>。`schemaVersion: 1`，`publishedAt` 和 `sources.render / simulation / size` 各带 `state`（ready / failed / unavailable）、源提交、Actions run ID、采样时间及精简指标。两站监控都从这个接口动态读取，不在 Cloudflare 页面冻结数值；GitHub Pages 允许跨域 GET，无需浏览器 GitHub 凭证。
- `scripts/perf/restore-monitor-performance.ts` 只读取本仓库 master 的可信 `balance.yml` artifact。Pages 发布从独立Balance工作流恢复最新已上传完成的可信模拟/体积artifact，不在部署job重跑性能门禁。若本次快检仍在运行，保留最近可用摘要并标明源提交和采样时间，不把旧数据标成本次结果；每日发布同样使用最新正式artifact。`perf-checks` 保存模拟 / 体积，`perf-render` 只保存渲染数值摘要，均保留 90 天。数值报告、JSON 只进入 Actions artifact 和 Pages 部署目录，**不提交 Git**。每次游戏发布和每日完整报告发布都恢复这些摘要；渲染失败也发布安全失败记录，页面不会显示绿色成功。
- 每日北京时间 12:00 调度保持不变。需要只更新渲染时，可手动运行 Balance gate 并选择 `render_only=true`：不重跑 10,080 矩阵，保留最近成功部署的游戏和正式平衡日报，只更新渲染及监控摘要。无头 Chrome 的平均 / 5%低分位帧率、最差帧间隔和长任务只是 CI 环境观测，不代表手机真机表现。

## 运行数据异常观察

`Runtime observer` 每天北京时间中午12:00（UTC `0 4 * * *`）读取既有完整平衡诊断、法宝测评、自动历练对照、超级 AI 托管测评、CI性能、玩家聚合统计及对应后台任务，也可手动触发。它不运行模拟、不修改游戏或门禁。正常只留一行状态；新确认异常使本次 Actions 失败，沿用仓库的 GitHub Actions 失败通知设置。相同事件不反复提醒，严重程度升级、恢复和再次发生分别记录。请在 GitHub 通知设置中启用 Actions 失败通知；目前不创建 Issue、不发送邮件或群聊消息。

统一结论在运行监控顶部「每日巡检结论」：<https://xiuxian.011203.xyz/monitor/#observer-title>。两站动态读取 <https://chenxuan520.github.io/qinglan-xiuxian/monitor/observer.json>，显示检查时间、源提交、新增／当前候选／未恢复／恢复计数、问题说明，以及默认折叠的来源与 AI 状态。未调用模型和合成连通校验分别标明，不冒充真实异常分析；超过36小时提示历史结果，读取失败可单独重试，不影响其他统计。

后台任务的 `job` 同时识别指定名称本身及可复用工作流的「指定名称 / 子任务」层级；例如 `full` 可识别 `full / shards (0)` 与 `full / aggregate`，聚合尚未开始时也能识别正在执行的分片。全部跳过、仅渲染、推送、取消和外仓任务仍按原规则排除，已完成任务仍按整个工作流结论判断失败，避免报告发布失败被隐藏。

`observer-report.yml` 在观察器完成后发布结论，包括失败运行；只重建最近已成功部署的游戏，和其他报告共用 Pages 发布队列。游戏、完整平衡、本地报告导入、法宝、倾向、超级 AI 托管及巡检发布均保留最新巡检摘要。`restore-observer-report.ts` 只接受本仓库 master 的正式观察器运行，将 `observer-state` 中的结果与状态投影为公开白名单字段；不发布历史原始快照、全部指标、凭据配置或自由异常正文。最新运行失败时展示该次异常或未完成状态；缺产物或产物损坏时显示该次未完成，不退回旧绿色。详细 Actions 链接与原有30天证据产物继续保留；生成 JSON 仅进入部署目录，不提交 Git。

配置集中在 `scripts/observer/observer.config.json`。来源可增减；`kind: json` 支持 JSON Pointer、样本数指针、变化方向与观察阈值，带认证的后台通过 `headersEnv` 引用环境变量，不能把真实密钥写入 URL 或配置。默认只读取公开聚合值，不上传存档、匿名编号或逐个玩家记录。小样本不做率值告警；混合版本的玩家分关统计不做胜率趋势推断。会话不是人数，结算与开局不能严格配对，CI性能也不代表真机帧率。模拟结果和玩家指标分开，趋势只比较同版本、同分组、足够样本及不同生成批次的数据。报告失败、来源不可用、陈旧和任务超时有各自证据，不把缺失值当零或正常；性能来源中的模拟与体积摘要随代码推送更新，安静期不做陈旧告警（失败与缺失仍照常报告），渲染与其余来源仍按各自时限检查。

仓库 Secret 默认使用标准名称 `OPENAI_API_KEY`，缺少时兼容原来的 `OBSERVER_API_KEY`；运行脚本仍只收到唯一的 `OBSERVER_API_KEY` 环境变量。自定义服务可通过仓库 Variable `OBSERVER_API_KEY_SECRET` 明确指定专用 Secret 名，指定后缺失会明确失败，不改用其他凭据。通过交互命令设置：

```bash
gh secret set OPENAI_API_KEY --repo chenxuan520/qinglan-xiuxian
gh workflow run observer.yml --repo chenxuan520/qinglan-xiuxian --ref master
```

默认 `engine: pi`、模型 `gpt-6-luna`、协议 `decisions`。Luna 是分类模型；通过 Pi 官方分类器对候选异常的证据充分性评分，中文说明来自实际聚合事实，不能凭评分删除既有失败或生成无依据的根因。Pi 1.5.0 在 Runner 临时目录隔离安装，不进入游戏依赖和构建，不加载仓库指令、扩展、会话或文件修改工具。支持 `engine: openai` 直接接入 OpenAI 格式的 `responses`、`chat-completions` 或 `decisions` 服务；`engine: none` 只做规则观察。模型、服务根地址、协议、引擎可通过仓库 Variables `OBSERVER_MODEL`、`OBSERVER_BASE_URL`、`OBSERVER_PROTOCOL`、`OBSERVER_ENGINE` 覆盖。地址填写 API 根路径（默认 `https://api.openai.com/v1`），不能夹带凭据。自建本机服务允许 loopback HTTP，其他地址须 HTTPS。不会静默切换模型。

API key 只整理复制时的首尾空白和一对匹配的外层单双引号（含中文引号），不修补内部字符；非法格式在请求前明确失败。原值及整理后的值均从证据、诊断和结果中脱敏，只将整理并预检后的凭据通过环境变量交给 Pi 子进程，不写入文件或命令参数。

观察器单独使用 Node 24（含 Pi 子进程的代理支持），游戏原有 Node 版本要求不变。`npm run observe` 本地执行同一入口，结果写到忽略目录 `artifacts/observer/`。CLI 可依次传配置路径与输出目录。请求有超时、响应大小和模型输入/输出限制；原始认证错误不进入日志。只有新的确认异常才调用模型，AI超时、认证失败或不可用时仍保留原始规则证据，并在保存后使任务失败。`observer-state` artifact 保存有限历史、已通知身份与恢复状态；下一次只恢复本仓库 master 的该工作流产物，失败运行也保留状态。状态缺失或损坏会明确失败，不能静默清空去重历史；首次运行没有历史则建立基线。Artifact 默认保留30天、最多72批历史，长期停用后重建基线须先确认历史过期原因。

AI 诊断保存在 `result.json` 的 `analysis.diagnostics` 和 Actions 摘要中：仅含阶段、耗时、脱敏后的 endpoint origin/path、HTTP 状态及白名单异常名称/原因代码，不记录原始错误 message、请求头、响应正文或凭据；重定向只报告、不跟随。排查首次连接失败时可手动重分析当前候选，无需删除历史：

```bash
gh workflow run observer.yml --repo chenxuan520/qinglan-xiuxian --ref master -f reanalyze=true
```

`reanalyze` 默认为 `false`，定时运行始终只分析新增通知；手动 `true` 通过 `OBSERVER_REANALYZE=true` 重分析当前候选，摘要明确标注。手动复查时没有候选则使用一条固定合成证据校验 API 连通，结果标记 `verificationOnly`，不写入线上信号、历史或告警；正常定时无信号及 `engine: none` 仍跳过模型。它不重置去重状态或重复通知；AI 返回 failed／unavailable 时，即使没有新增提醒也会保存状态并非零退出。结果与摘要只记录固定的凭据来源标签、两个是否配置的布尔值及五种格式错误枚举，不记录原值、长度或散列；本地同名环境变量可验证同一流程。

## GitHub Pages · 平台部署

平台部署地址：`https://chenxuan520.github.io/qinglan-xiuxian/`，不作为对外游玩入口。

`.github/workflows/pages.yml` 在推送到 `master` 时只安装构建依赖、按Pages子路径编译、校验20MB产物上限、恢复正式监控/日报并部署，不运行测试或等待测试门禁，也支持在Actions页面手动运行。仓库 Settings → Pages 的发布来源需设为 **GitHub Actions**；私有仓库需要支持 Pages 的 GitHub 套餐。

各工作流按职责独立触发，测试失败由对应Actions门禁标红和通知，不阻塞部署，也不因部署成功把测试标为成功：

| 工作流         | 职责                                                          | 触发                            |
| -------------- | ------------------------------------------------------------- | ------------------------------- |
| `pages.yml`    | 编译、产物上限、恢复报告、部署                                | master推送、手动                |
| `checks.yml`   | 独立job：单元、文档、格式与Worker类型、联网界面及单机产物契约 | 所有分支推送、v\*标签、PR、手动 |
| `binaries.yml` | 禁止未授权二进制与字体                                        | 所有分支/标签推送、PR、手动     |
| `balance.yml`  | 推送/PR跑840快检及模拟/体积；全量与渲染仅定时或手动           | 推送/PR快检、每日12:00、手动    |
| `release.yml`  | 编译、产物上限、离线包与校验和、Release                       | v\*标签                         |

Quality gates的手机/电脑回归仍用Chrome DevTools MCP及独立浏览器工具，将共享检查与desktop/phone/narrow/landscape四视口分为五个独立runner并行执行，失败不取消其他组；每组保留原断言与隔离存档。`UI_SUITE`只接受这五个名字，未知值直接失败；不设置时`npm run ui:check`仍串行执行原全部检查。报告/失败截图分别保存为`ui-regression-分组名`的7天artifact，不提交仓库。两种构建的检查彼此独立，部署流水线不等待这些测试。

界面回归的常规点击先经MCP读取目标位置，等待相邻两帧确认稳定、可见、未禁用且命中目标，再用MCP `click_at`发送真实指针事件，最后确认实际事件命中同一节点；定位后的目标替换或遮挡会阻止误点并报错，动画帧停滞仍遵守独立超时。常规点击由四次MCP调用减为三次，不再修改标签和抓取整页可访问性树；窗口捕获阶段截断事件的导览按钮、演练选技及输入框填充保留原UID定位。失败仍保存截图、可访问性树及网络/控制台证据；原有检查点、等待条件、断言与五组覆盖不减。

手机竖屏顶栏另有并行的 `Mobile HUD safe areas` 检查：`npm run ui:hud-safe` 通过独立 Chrome 的原生安全区覆盖，验证390/320px、顶部0/24/44/59px、普通/妖王战斗、窗口/全屏及暂停返回，共32种组合。CDP仅配置安全区，页面操作、DOM断言、真实全屏切换与截图均经Chrome DevTools MCP；窗口顶栏固定36px，文字、血条和按钮直接贴页面顶部，不重复计入已由浏览器避让的系统栏；仅全屏或独立窗口内部避让硬件安全区，妖王栏与提示随实际高度下移。尺寸观察统一使用border-box，与实际屏幕外框一致，内边距变化但内容高度不变时也会重新定位。独立探针读取的原生安全区值不符或浏览器不支持覆盖时直接失败，不允许全部按0px误报通过；证据保存为7天artifact。本地运行前安装 `scripts/ui/browser-tools` 依赖，并准备正常生产预览入口。

构建会使用 Pages 提供的子目录路径，地图、人物、法宝图标和后台计时 Worker 均支持仓库地址下访问。本地 `npm run dev` 与默认构建继续使用根路径。

GitHub Pages 和 localhost 是不同来源，浏览器存档各自独立，不会自动同步。

## GitHub Release · 单机版

推送 `v*` 标签会触发 `.github/workflows/release.yml`。发布流水线使用 `npm run build:standalone` 编译、校验20MB产物上限、打包并创建GitHub Release；`v*`标签同时独立触发Quality gates与二进制门禁，不在发布job内重复单测。发布流程创建GitHub Release，并附带离线包及 SHA-256 校验文件。

```bash
git tag v0.0.1
git push origin v0.0.1
```

单机包只包含静态文件，无需部署 Worker 或其他游戏服务端。解压后在该目录启动任意 HTTP 静态服务器并打开其本地地址；不要直接双击 `index.html`。默认相对路径 `./`，可放在根目录或任意子目录。页面标题和「关于」版本号标注「单机版」。

本地构建：

```bash
npm run build:standalone -- --outDir artifacts/standalone --emptyOutDir
node --experimental-strip-types scripts/build/size-check.ts --dir artifacts/standalone
node --experimental-strip-types scripts/build/standalone-check.ts artifacts/standalone
```

`--mode standalone` 将编译常量 `__QINGLAN_STANDALONE__` 设为 true，不是运行时设置。NPC 闲谈使用本地对白，茶馆轮换收录的旧闻，不请求 AI 或配图；留影和评语均本地生成。本地旧闻维护在 `src/town/local-tea-stories.ts`，陆迟《不系舟》篇据 `docs/novel.md` 第2章的御剑、修剑情节改编，以旧纸上的印记留悬念，首次优先展示后再轮换其余三篇。战斗中的自动历练是本地策略，照常可用。匿名统计、错误和分享上报、调试入口、服务端白名单和外部广告 SDK 全部停用；即使使用官网来源或设置 `VITE_NPC_AI_URL` 也不能重新启用。单机包不包含监控页面，不加载公共字体，直接使用系统字体兜底。官网、源码和留影二维码保留链接，只有玩家主动访问才会打开。

单机版与联网版沿用同一存档格式，不增删游戏资源或改变战斗数值；浏览器存档仍按来源隔离，换地址用导出/导入转移。可选资源缓存仍需玩家主动点击，构建号包含模式，完整缓存按构建号区分。独立 Quality job 编译并检查单机包的标识、清单、监控缺席及后端地址残留，发布 job 不运行测试。`npm run build`、Pages 和 Cloudflare 的常规构建保持联网版；推送新 `v*` 标签自动发布单机 zip 和校验和，不改变官网构建模式。

## 项目结构

| 文件                         | 职责                                                 |
| ---------------------------- | ---------------------------------------------------- |
| `src/core/data.ts`           | 法宝、功法、妖物、秘境、难度数据                     |
| `src/battle/game.ts`         | 独立于 DOM 的战斗模拟、选技、对局快照                |
| `src/battle/autoplay.ts`     | AI 走位与选技策略，游戏和难度模拟共用                |
| `src/battle/render.ts`       | Canvas 场景、角色、弹道与特效                        |
| `src/items/item-art.ts`      | 法宝与功法共用的生成图集映射                         |
| `src/battle/sprites.ts`      | 战斗和妖物志共享的立绘图集映射                       |
| `src/core/progress.ts`       | 永久境界、资源、炼器、修炼与结算                     |
| `src/main.ts`                | 页面、输入、音效、存档、游戏状态衔接                 |
| `src/guide/guide.ts`         | 游戏内修行指南                                       |
| `src/ads/ads.ts`             | 激励广告位的 provider 接口与可插拔供给（含占位兜底） |
| `src/ui/common-ui.ts`        | 首页、洞府与战斗共用的纯展示片段                     |
| `src/styles/style.css`       | 桌面和移动布局                                       |
| `tests/battle/game.test.ts`  | 逻辑回归测试                                         |
| `scripts/balance/balance.ts` | 可复现的自动战斗和成长模拟                           |

使用 TypeScript、Canvas 2D 与 Vite，不依赖运行时游戏框架。战斗和存档在本地运行，NPC 闲谈使用可失败回退的独立 Worker。开发模式提供 `window.__qinglan` 以验证场景，生产构建会移除该入口。中文字体优先使用 Noto Serif SC，加载失败时回退到系统宋体。中文 UI 数字统一不使用千分位逗号，数值格式化设置 `useGrouping: false`，保留原有万 / 亿缩写。

图片为本项目通过内置 imagegen 工具生成，运行素材统一压缩为 WebP，保留原尺寸和透明边缘，不携带未压缩 PNG。秘境预载当前地图、本境敌人和首领以及法宝图集，首页同时预载当前屏宽对应的仙途山河图；首页以版本化图片预载链接加载现有坊市建筑图集，和卡片、场景共用同一URL，监控页不预载；城镇地图及九职业 NPC 按进入场景加载。预加载显示进度条，全部就绪才开放场景，失败提供重试。新玩家启动时先立即显示序章，序章背景高优先级加载，随后按顺序预热离乡城镇图，最后才在后台准备第一境场景素材（首次进战斗仍按需补齐战斗图集）；后台就绪后刷新首页按钮；失败时若已在首页会显示现有加载层，若在序章或城镇中则回到首页后点击当前关卡或重新进入时重试。老玩家仍按原顺序加载。背景音乐为本项目原创编曲并离线合成，已保存于 `public/assets/`。生成方法见 [素材说明](assets.md)，测试范围与限制见 [验证记录](verification.md)，开发及部署约定见 [AGENTS.md](../AGENTS.md)。

序章素材保留山水亮暗两版：暮色 WebP 约 213 KB，晨光版约 250 KB；序章只预载暮色版，README 使用晨光版。声音效果由浏览器振荡泛音与滤波噪声即时合成，背景音乐使用现有原创音频，不在渲染循环中创建播放实例。青岚镇使用 3600 × 2500 模块地图，初见28栋民居店铺，街巷以矩形分段组成；建筑、杂物和 NPC 共用压缩图集，陈旧与翻修由 CSS 色调呈现，扩街时核对实际碰撞及镜头覆盖。坊市独立建筑图集225512字节，地面统一使用600像素平铺砖纹，人物与小镇地面复用；可走范围2000×1400，四周400px缓冲及宽屏覆盖规则见[宗门坊市](#宗门坊市)。这些素材不因文案整理重新生成。

## 激励广告位（provider 架构与 AdSense 接入指引）

五处广告位共用同一套 provider 接口（`src/ads/ads.ts`）：复活（`showReviveAd`）、自选灵根与物资补给（`showRewardAd`）、借寿（`showLifespanAd`）、超强自动策略（`strong-ai`，由设置面板调用 `watchAdPlacement`）。main.ts与设置控制器负责界面及奖励判定；「算看完的时刻」由当前 provider 决定，任何 provider 不可用（未配置、SDK 加载失败、无库存、玩家中途关闭）都自动回退 5 秒占位倒计时，线上任何状态都能玩。超强奖励只保存本设备永久解锁，不发人物资源、不计本世外缘次数；普通与极限共用该设备资格，原四位的极限限制保持。

- **provider 接口**：`RewardAdProvider` 的 `prepare({ placement, signal })` 与 `play()` 仍共用完成和失败回调。`ads-platform-source.ts` 按需加载平台模块，`ads-platform.ts` 读取后台供给快照并选择自营或 Google；取消后的迟到配置和 SDK 回调无效。新增平台需实现接口并同步平台协议、后台选项与校验。
- **占位 provider**：无投放、配置或网络失败时沿用 5 秒占位倒计时，奖励规则不变。
- **AdSense provider（`src/ads/ads-adsense.ts`）**：按后台发布商 ID 注入官方 H5 SDK，测试模式通过 `data-adbreak-test` 设置，五个 placement name 使用后台值。默认名称为 `qinglan-revive` / `qinglan-reward-root` / `qinglan-reward-supplies` / `qinglan-lifespan` / `qinglan-strong-ai`。SDK `beforeAd` 后接管观看时钟，仅 `adViewed` 算看完；无库存、脚本被拦截和未完成观看均回退占位。真实 Google 投放需本人先完成官方站点审核及 H5 游戏广告资格确认；本地受控 SDK 测试不能作为真实库存或审核通过证据。
- **奖励发放**：仍在游戏原有领取点执行（复活、灵根洗练、`adSupplies(save.unlocked)`、借寿），SDK 不改游戏数值；统计领取回调只在原保存及应用完成后执行。物资补给不按现实日期限次；`ad-reward-limits.ts` 统一判断供奉与所有资源不足入口的冷却。领取按当前大境界确定 10/25/50/100/200/500/1000 年（大乘及真仙沿用 1000），成功写档才应用 `suppliesReadyAt = age + cooldown`，突破不重算。结构版本 35 新增 `suppliesReadyAt`，缺失默认 0，非法值拒绝读取/导入，同版导出往返保留到期年岁。借寿每世最多三次，沿用 `adUsage.lifespan`，旧计数不清零，取消、加载失败或拒写不消耗；新世由 freshSave 重置两项。无界面辅助策略同样遵守冷却与三次借寿，冷却停止记 `supplies-cooldown`，借寿用尽按 `expired` 结算；不改变裸开荒样本和验收阈值。
  `src/ui/common-ui.ts` 收纳首页、洞府与战斗共用的纯展示片段，只按参数渲染 HTML，不读写全局游戏状态。新增同类片段时优先放这里，保持 `main.ts` 只做状态衔接与事件路由。

## 开发时保护正在运行的游戏

当前按用户要求直接在 master 迭代，5173 使用生产预览。有人正在游玩时，不重启或热刷新游玩服务；先构建到临时目录，发布时先补齐资源、保留旧 hash 文件，最后原子替换入口 HTML。不要直接清理正在服务的 dist。直接修改现有页面并更新正常入口，验证直接访问 5173 首页；禁止另建临时 HTML、测试页或入口副本。新增素材必须先落盘、检查所有路径可加载，再接入资源清单，并通过 Chrome DevTools MCP 验证。不同端口的 localStorage 相互隔离，测试端口不会继承游玩端口存档。

`src/content/chronicle.ts` 管理有上限的此世年表和独立成就，修为增长统一经 `gainCultivation()` 记录跨境年岁，结算通关后再记录真仙突破；载入时用未知年龄补录，不生成虚构时间。`src/content/chronicle-ui.ts` 复用弹窗并转义存档文本。`src/core/spirit-power.ts` 通过隔离的一级入场预览复用实际战斗属性，只在首页或履历打开时计算，不加入帧循环。新增 `Game.elapsedYears` 从 0 累计正常历练每次推进的 `save.age` 实际增量并随对局保存；暂停、选技、后台未模拟时间及独立天劫不计，寿尽或天劫截停只累计到实际边界。缺失该字段时保持 unknown（`undefined`），不反推，也不把后续增量当作完整本局年岁。仅首次正常历练结算后直接返回首页时，复用顶部 toast 约 3 秒显示「山中一程，人间已过 X 年。」，X 取该累计值；unknown 不补提示，直接下一局不强插首页。

`src/content/journey-card.ts` 仅在点击履历底部、寿终 / 天劫殒命页或终章顶部「留存此世」时通过动态 `import()` 加载，复用现有山水、玩家与法宝图集，在本地生成 1080 × 1740 PNG 纪念图，不新增游戏图片或存档备份格式；叩入仙门或已成真仙但未叩门时使用与终章一致的晨光山水，其余状态使用暮色山水。内容取当前境界、行年 / 寿限、五行命盘、本命法宝、路线、宗门身份及最多四项真实存档记录，以两列两行展示；已达成成就按难度由高到低排列，并排在六仙同御和渡劫次数之前，不补造缺失历史。人物周围的色彩与法阵按当前境界变化，并按状态标「仙途未尽」「此世寿终」「止于天劫」；真仙未叩门标「成仙 / 已证真仙」，叩门后标「已叩入仙门」。寿尽或天劫失败并确认放弃后，先保留原本世数据进入落幕页，由玩家自行留影后再确认轮回。`uqr` 是仅用于二维码生成的运行依赖，`jsqr` 仅作测试解码、不进生产包；卡片网址读取 `src/core/setting.ts` 的 `GAME_SITE_URL`；二维码经 `sharing.ts` 附加固定 `from=journey-card` 来源标记，不含存档、身份或个人分享ID。使用米金底与墨绿码，保留四格浅色静区并以整数像素绘制。修改官网配置后重新构建，部署域名绑定和 Worker CORS 白名单仍需独立维护。弹窗提供预览、下载及手机长按保存，关闭返回原履历、落幕页或终章，不改变此世状态；不上传图片或存档，不加奖励、账号、排行榜或新菜单。

宗门欠费以成员账期已到为待补缴状态，不依赖临时弹窗或额外墙钟。`advanceMortal()` 停在欠费节点，`settleSectDues()` 负责补缴或放弃清退；广告复用原物资奖励，未领取不发奖。与精研同刻到期的零剩余活动可存档，补缴后结算，放弃时取消。

`src/town/hometown.ts` 管理此世故乡状态，父母按 `save.age` 推导年岁与生死，不加入普通镇民换代名单。开局顺序为序章、故居告别、步行、离乡待命盘（`reveal`）、确认进入首页（`departed`）；灵根在 `freshSave()` 中固定，不在揭示或读档时重抽，刷新 `reveal` 恢复命盘。离乡前的 `root` 阶段按告别（`farewell`）处理，已经 `departed` 的档不重复开局。缺失家庭记录的本世不补造，轮回重新生成并保留 `hometownSeen` 跳过步行资格；发现家书与展读分开记录。`townDockPath()` 只在点击导航时计算路径，移动沿用当前城景碰撞，手动操作接管，到渡口后仍需确认离乡。

在世父母返乡交谈复用 `mountNpcChat()` 与现有 Worker，无新增开关；离乡三句叮嘱保持固定，AI 不可用时使用本地默认对白。除现有请求字段外仅附家庭片段 `hometown`，不上传完整存档；Worker 校验离乡与在世状态，模型提示中的家庭事实仅包含当前年龄及亲属在世情况，不传入 `diesAt` 等未来寿数。聊天不改数值、不发奖、不改任务。

`Game.loot` 记录本局实际入库的永久收藏法宝和丹药数量，随快照保存；`src/battle/run-loot-ui.ts` 只渲染最终结算常驻的「此行收获」，同药合并，不重新发奖，替代对应掉落 toast。旧快照缺少 `loot` 时以 `complete: false` 标记，只累计后续收获并说明此前未载，不从背包反推。

觉醒同轮对王衰减集中在 `Game.hitEnemy()`，只有带 `bossAttack` 的子攻击且目标为非独立天劫的妖王才生效。同次施法共享 `volley.hitBosses`，每个子攻击另存目标倍率；火球直击与爆炸共用该倍率，不修改弹丸基础伤害。快照以 `bossVolleys` 表保存共享关系，弹丸引用索引，读取时校验并重建；无长期注册表，弹丸消失后上下文随引用释放。旧弹丸缺少记录时保留原伤害。`resetLifetime()` 默认直接进入新命盘，圆满终章改为离界后由十五岁青年接续，保留故乡选择及可选完整开场；普通主动轮回仍可显式选择完整开场。青年来历使用既有 `chronicle.milestones['immortal-successor']` 和一条承缘事实记录，完整保存及导出导入，无需新增存档字段或递增 schema；无赠物也记录，接受后保留，命盘重抽从旧来历重新记一次，不复制旧履历，普通轮回清除。

序章「跳过开场」复用 `finishDeparture(true)` 的克隆与先写后应用，在不重抽灵根的前提下直接进入 `reveal`；重温和已有续局不走该分支。主动轮回确认框的完整开场选项只存在于 DOM，确认后以 `resetLifetime(undefined, 'full')` 重置两个已读标记并保留新档 `farewell`，不新增存档字段。取消或再次打开不保留勾选，命盘快捷重抽始终使用默认路径。

`src/services/image-share.ts` 使用 Web Share 文件接口：预览时准备 PNG File，点击后立即调用系统面板，避免异步转换丢失用户激活；取消不下载，不支持或失败时降级保存。生成图片不上传存档，分享仅按用户选择把图片交给系统应用，预览关闭后不触发迟到下载。

城镇与坊市的双向步行转场由按需场景模块共用 `settlement-travel.ts`；路口与安全落点在 `settlement-passage.ts`，先写入实际到访再切场，失败保留原场景。坊市 `lastVisitAge` 与本批 `openedAt` 独立：同一年重进更新到访年岁但不刷新客货，加载重试不计到访。结构版本28；旧档缺到访年岁时保留未知状态，不用换批时间伪造最近进入。故居帮助正文归按需 `guide.ts`，主面板只负责容器。

丹方由本世 recipeSeed 与固定丹药标识计算；灵品八方、限时珍品八方分别按材料及份数去重，颠倒材料顺序仍算同方。不冲突的原始配方保留，仅为后出现的重复配方分配尚未占用的组合，不抢占其他原始丹方。查询顺序、购方、刷新及存档往返不会重新抽方；材料仍只取低一品级两种成丹，灵品共三份、限时珍品共四份。购方及付费抄录不检查玩家境界或已解锁秘境，原80/200灵石价格、对方真实知识和保存预检保留；实际开炉仍检查秘境进度。品级筛选根据当前用途的实际药品显示，隐藏空品级，失效选择退回全部。

药铺每十年换三种凡品，整组抽回旧批时从本次剩余五种中替换一味，保证至少更换一种；周期、三份额度与价格不变。拍卖同批丹药及法宝分别按种类标识去重，不以委托人或炼器阶数当作不同品种；保留原槽索引、药物品级、永久丹触发与法宝会场炼器范围，已结拍卡片沿用真实成交记录。

拍卖法宝上架范围取 AUCTION_HALLS：人字场0～2阶、地字场3～6阶、天字场6～10阶；天字场起拍至少 AUCTION_PREMIUM_MIN_VALUE（1000）灵石，用实际估值验收，不改物品估值公式或玩家委托出售条件。坊市地图只保留建筑原名称牌，院落功能提示在交互面板内展示，不另放地面副牌。洞府恢复完整境界展示、灵根寿元、境界路标、根基修习顺序；现行属性公式与修习消耗保留。

妖物志专用的技能名称与说明集中在 `regional-skill-info.ts`，只随妖物志按需加载；战斗核心只使用其类型。敌方控制参数集中在 `regional-hazards.ts`：雷麻禁锢0.65秒、魂弹封宝1秒，减速、禁锢与封宝各自1秒再次触发保护。快照保存剩余时长和再次触发时间，老快照字段缺失取0，当前存档结构已递增。第二至第六境普通、精英与妖王出生伤害额外乘1.1，统一在enemyCombatStats计算，首境、终关和独立天劫排除；妖物志复用同一来源，技能与读档不重乘。自动施法冷却在封宝期间减到0后等待，解除时正常施法，不积攒多轮补发。

## 手机方向与镇坊切换

MobileDisplay在明确入场或方向选择时请求全屏，再通过按需模块orientation.ts锁定portrait/landscape；默认system不申请方向锁。选择独立保存到本机qinglan-screen-orientation，存储失败不部分应用，不修改SaveData或SAVE_SCHEMA；全屏退出、回首页和迟到锁定均释放本游戏的锁，不退出用户原有全屏。缺少Screen Orientation API时设置不申请全屏，锁定拒绝或实际方向不匹配时解除方向锁并退出本游戏申请的全屏，失败不阻断游戏；原生锁定两秒无响应即失败还原；请求代次与超时标记隔离，迟到结果只核对最新实际方向，已正确的新锁不动，转偏时仅修复当前选择；修复再失败也还原并更新当前提示。system选择立即解除并退出，不等待挂起的锁定。退出失败保留本次全屏归属，允许再次还原，不冒称成功；MCP触屏与原生接口夹具不等于实体手机锁屏测试。模块纳入原离线清单和当前版本重试。

镇坊快捷入口由SettlementPassage挂在原离开按钮左侧，随场景销毁清理，共用travelSettlement的先保存后切换及真实入场结算。button入口只跳过距离判断，保存失败保留原图；一年内换回不刷新人物或交易额度，回镇用正常故居落点，步行古道仍用安全路口落点。地图镇口复用人间图集灯笼门，坊市南口保留坊市图集的青瓦门楼，不再使用大幅说明牌；入场时统一把触发区及80像素复位区内的旧坐标移至安全落点，覆盖按钮与普通重进入口，行走中不改坐标。

### 成就圆满与概率寻访

履历成就印记由 `achievement-art.ts` 按稳定成就ID生成十五种内联SVG，随 `chronicle-content.ts` 按需载入；只读取达成状态控制印色，未知ID不渲染，名称、条件与年岁保留，SVG对辅助技术隐藏。图案不引入资源请求、字体、动画、存档字段或依赖，普通顶部文字提示与留影数据沿用原流程。

成就定义在 `chronicle-achievements.ts`，因洞府履历入口显示「成就 x/15」而随首屏入口加载；完整履历面板仍经 `chronicle-source` 按需加载。`chronicle.ts` 的 `ACHIEVEMENT_IDS` 是其余十四项的唯一集合；「万古独尊」（peerless）不参与自身条件，并排除当前birthInheritance或本世birth-inheritance里程碑；遗物用掉或售出后仍排除，只留指引的immortal-successor不排除。实际新增里程碑后即时检查，十四项齐备才记录，重复结算不重记。旧档按可证明的十四项补录后再判定，达成年岁仅在十四项年龄全知时取最晚值，否则留作年岁未载。已撤的慧眼识珍不再补录或触发，原拍卖成交与年表保留；留影优先展示圆满成就，评语事实与校验共用实际条件。

法宝及执事堂物品寻访由 `seeking-chance.ts` 统一取当前十年行情，公开机会35%～70%，宗门另加5个百分点；成功率始终低于100%。法器阁零阶法宝按180估值、执事堂按实际物品估值，酬金是估值×机会×135%向上取整；宗门弟子/执事/长老分别用115%/110%/105%，普通零阶法宝各次最低理论期望支出仍高于90%估值的最高合法出售净回款，不以某次抽中后盈利当作套利。各物行情随本世种子、物品、十年周期固定，短进出不换价；实际成败由本世种子、物品种类/id与已付费完成次数固定，换坊市/宗门/执事堂入口、刷新或保存失败重试不重抽。每次成功或失败都结清一年费用、到期供奉和办毕后十年冷却；只有成功才入库或清旧遗宝/出售标记，宗门提示不得将失败写作寻得。

存档结构31在 `mortal.marketVenues.seeking` 保存各物尝试次数，缺失为零；键仅允许实际法宝/丹药，次数为非负安全整数。按既有规则导入旧档保留永久进度，同版本导入导出完整保留次数；普通旧格式未完战斗不续，极限未完战斗恢复为暂停等待继续，无法识别时保留永久进度并放弃该局。奇物仍使用原有逐件次数、首访20%且失败递增至70%的规则，不跟随物品行情或改为必得。

成就提示由ChronicleSource在writeSave实际成功后比较基本成就与peerless新增标记，初载、导入、轮回仅建立基线，保存失败不提示。标题与排序复用按需achievement-notices中的正式成就定义；同批多项合并一次，沿用原toast的样式与3200ms时长，不新增卡片、音效、奖励或战斗输入。战斗（含劫修）、演练、后台、锁档及普通toast未消失时等待，异步模块迟到须受轮回/导入代次约束；已显示的成就提示在进入战斗时收起。通知不新增存档字段，schema保持31；跨窗口锁档不能重颁，普通进度提示仍按原规则显示。劫修遭遇模块沿用同一ModuleSource/retryModule机制，首次导入失败后按当前构建清单重试新片段URL，避免浏览器缓存失败模块导致按钮永远无法恢复。藏器阁的forgeTreasure与原界面共用按需模块，clone→writeSave→apply，保存失败不扣费、不升阶或假报成功，原按钮仍可重试。

### 广告预热与加载故障

首页空闲预热自营供给类型与当前端最多4张有效图片，成功预备保留最多两分钟且一次消费；前台联网且非省流量时每分钟续备，完整观看后立即在空闲时补下一条，并发补位合并。切后台、断网或页面退出停止并取消在途预热，返回前台/恢复联网后重新准备；不申请凭条、不计曝光、不启动观看。打开立即展示预备图片并后台核验当前投放、申请凭条；核验失效立即停止，未核验成功不解锁，未预备或过期即时抽取；配置及创意请求各次含正文6秒，网络/超时/5xx最多重试一次，整轮30秒，取消立即失效。播放页只保留广告标记、完整图片、底部倒计时和关闭；满五秒后仅启用关闭，主动关闭才收起图片并回奖励页领取；图片故障仍清层回退，奖励规则不变。

新增迁移`workers/house-ads/migrations/0004_ad_load_diagnostics.sql`，先应用再部署Worker。绑定`AD_DIAGNOSTIC_LIMITER`为原生频控30/60，与统计凭条频控独立；官网`/api/client-status`路由同一Worker。匿名加载故障每轮最多一次，封闭枚举及有限版本号、512字节，不携带Cookie、不收原始IP/完整UA/链接/异常原文/存档/账号信息；按UTC日聚合，约30天清理，最多500行只在原管理会话下通过`GET /ads/admin/diagnostics?days=1|7|30`查询。不要向正式服务注入故障测试数据；使用隔离D1及测试入口路由。`network`只说明该阶段未成功，不能据此断言Via拦截或服务缺陷。图片预热接口`/api/reward-content/preload?device=mobile|desktop`不签发凭条、不写运营指标，契约见`/ads/api.md`。

### 广告后台登录 Turnstile

广告管理登录保留原账号密码和8小时Cookie，在`/ads/admin/login`强制Cloudflare Turnstile：前端显式渲染`ad_admin_login`动作，320px窄屏用compact，其余flexible，失败/过期/超时可重试；每次提交后换新验证结果，缺结果时按钮禁用。服务端只向官方Siteverify发送验证数据，要求success严格为true、action完全一致、hostname等于当前ADMIN_ORIGIN的hostname；生产只接受xiuxian.011203.xyz，不能因组件也登记本机域名而放宽。验证最长8秒、有界4096字节响应，失败在D1及密码校验前拒绝，不把网络或缺配置当成功。登录正文最多4096字节以容纳最长2048字符验证结果，改密仍2048字节。

移除登录共享global100次/15分钟额度；按可信CF-Connecting-IP散列原子保留最多10个失败/校验中名额，成功和服务故障释放，错误账号密码保留至原15分钟窗口结束。原会话、退出撤销、改密撤销与revision保护不变。验证码仅用于新登录，普通玩家与广告投放不新增验证；广告凭条60/60及加载诊断30/60限流不改。agent新登录也必须正常验证，随后在该浏览器会话使用JSON接口，不增加API key或免验证入口；接口文档与Python调用示例同步。

现有qinglan-house-ads Worker的`TURNSTILE_SECRET`和公开组件标识`TURNSTILE_SITE_KEY`都由平台secret绑定管理，wrangler只声明必需名称，不存真实值；sitekey按设计渲染到登录页，secret永不进入HTML/日志/仓库。组件域名限定官网、localhost和127.0.0.1，生产后端仍只认可官网精确hostname。部署保留原secret绑定，不重置管理账号、不重新授权Cloudflare；先经官方Siteverify验证新组件secret有效，再写现有Worker的secret store，随后发布已审查代码。正式组件需实际浏览器登录成功及同token重放拒绝；自动化中的官方测试组件/受控Siteverify夹具均须与正式验收区分。

### 广告小JSON的手机兼容读取与诊断

广告公开小JSON保留fetch(credentials:omit)、单次含正文6秒、瞬时故障一次重试和整轮30秒，不改为会在同源自动带Cookie的XHR。响应流和TextDecoder齐全时仍逐块限制；缺能力时用原生Response.text读取，已知Content-Length先检查，完成后按UTF-8字节检查上限再解析。兼容回退的大小检查发生在原生读取后，不能声称能够逐块截断；Worker请求正文及Siteverify仍用原有严格流式上限，不采用此客户端回退。控制器取消仍覆盖正文读取，取消后迟到数据不生效。

诊断记录实际收到的HTTP状态，0仅用于尚未取得响应；有限错误类型区分body-read、empty、html、json、schema、too-large，保留旧invalid以接收旧版，仍不上传响应正文、异常原文、完整UA、链接、Cookie、存档或凭据。真实无投放继续显示“广告位招租”；读取或播放故障显示简短失败状态与“重新加载”，原位重试新建观看轮次、旧轮次失效，原奖励、占位5秒兜底和极限禁用规则保持。

### 玩家公开内容接口与异常响应定位

玩家端统一使用官网 `/api/reward-content/config`、`/api/reward-content/creative`、`/api/reward-content/preload`、`/api/reward-content/event` 四个精确公开地址，不维护旧 `/v1/` 或 `/ads/v1/` 入口；完整契约见 `/ads/api.md`。四接口共用配置、渠道权重、Origin白名单、凭条和共享频控，不开放管理入口；后台及登录继续使用 `/ads/admin/`。发布先部署广告Worker并确认官网 `/api/reward-content/*` 路由指向它，再更新两站前端；仅发布前端会错误落到静态站。保留所有已有路由、secret及投放配置。

公开响应包含并跨域暴露 `X-Qinglan-Content: reward-content-v1`，仅用于响应诊断，不承担认证或完整性校验。新入口收到非JSON且缺标记时记 `unexpected-response`，仍记录有限字段和真实HTTP状态，不上报正文、Cookie、原始IP或完整UA。有效JSON仍走原有schema验证，空库存、网络故障和取消继续区分；不改奖励、时长或保存行为。

### 保存与投放边界补充（2026-10-28）

`save-action.ts` 为路线、铁匠旧事、人间旧缘、回乡与家书共用副本事务：先计算、写入成功后应用，再切换面板或提示收获；失败保留资源、故事与原面板。启动和进入人间的未完活动收尾共用 `syncMortalSave`，先结算活动，再同步故人旧信，一次写入包含全部结果。普通和极限入境、迎劫均先写初始快照；另开一局只在新快照写入成功后替换原续局。既有资源、年岁、故事选择和失败提示原文保持。

广告空闲图片预加载、每分钟续备和观看后补位继续保留；每次主动打开重新读取当前投放方式，切换为 Google 或占位后清理自营预备素材，不再以两分钟图片有效期缓存供给类型。故障与取消沿用原有处理，不切换真实后台配置来做发布验证。

加载诊断客户端只向既有两个正式站点启用；本机、未获准预览、`verification=1`、`dev`、`-dirty` 和单机不发送。Worker 精确核对配置允许的来源，并静默排除开发及验证记录。现有 512 字节正文、封闭字段、独立约 30 次/分钟边缘频控及 30 天清理保留；单条 SQLite 写入原子限制每 UTC 日最多 16 个版本、1000 个分组，达到上限后已有分组仍能累计，新分组丢弃。公开 Origin 与版本不作为身份凭证，这些限制只控制污染和存储规模，诊断不参与奖励结算。

原有五项补充素材授权原样迁至 `scripts/assets/approved-art.json`，首次提交建立冻结补充基线；此后当前文件、运行时授权表和逐提交历史都须与该基线一致。原始 `scripts/assets/approved-binaries.json` 不变。新增素材并同时改补充文件或检查器内联授权不能自行放行；建立本基线仅整理既有授权，没有新增或替换素材。

导入含未完活动的候选档时，也在副本内收尾并同步旧信，连同当前静音状态一次写入；写入失败不改候选档或当前进度。终章、落幕及劫修遭遇中的候选档不自动收尾故事。普通渡劫成功沿用相同副本结算，劫印、旧任务与恢复原历练在同次写入成功后应用，失败保留胜局并使用原重试入口。广告曝光等行为计数继续保留既有 D1 后端，其他用户行为仍使用 Analytics Engine，本轮不迁移统计后端。

### 留影评语失败诊断补充（2026-10-28）

`/journey-appraisal` 的 `invalid-appraisal-output` 失败日志与原有响应使用同一 `outputIssue` 原因码，并关联 `requestId`、阶段、状态和耗时。原因只取现有解析器的固定类别，如 `fields`、`json`、`facts` 或 `truncated`；不记录模型正文、提示词、此世摘要、聊天或存档。其他失败日志不携带该字段，请求间不共享原因状态。模型、校验、超时、调用次数、响应及前端本地兜底不变。

Worker 现有日志为抽样保留，补充原因码不改变采样率，也不能补回历史失败响应或推理内容。HTTP 聚合中的 502／504 仅证明当时的请求失败；没有对应原因码和模式证据时，不能断言具体校验项、上游根因或普通闲谈／说书分支，也不能据此判断当前故障或战斗、存档受损。

### 首次导览与命盘重抽

设备键 `qinglan-first-tour` 沿用待导览的本世配方种子与 `seen` 两种状态，不新增游戏存档字段。命盘内重抽仅在 `writeSave` 成功后将匹配旧种子的待导览标记转交给新种子；等待中的导览队列重新核对标记、首页节点与场景状态。普通轮回、导入、已有 `seen` 或无标记的旧档不会获得新的自动导览资格。设备偏好写入失败不回滚已经保存的命盘，手动导览入口仍可使用。

旧版已误写成 `seen` 的记录与真正完成或跳过导览的记录无法可靠区分，因此不批量清除该标记或给旧档补弹；可从修行指南主动进入。暂停面板尚无有效帧率读数时不显示采样状态，已有读数仍沿用原来最近一秒的前台战斗平均值。

### 镇坊年岁显示

`townStatus()` 仅在展示层将闲逛年岁向下取整，小镇与坊市的首次绘制、周期刷新和交易后物资刷新共用此函数。实际年龄仍按前台现实一分钟一年累积；供奉、药效、换批、寿元与办事耗时不经过展示取整。寿元不足一年时保留年龄的两位小数，并单列余寿；不足0.01年的正余寿显示为不足0.01年，避免误写成零。长生仍显示原寿元标签，不显示有限余寿。离开镇坊后的人间入口保留原两位小数年岁，办事报价和结果记录沿用既有精度；不添加逐年弹出的提示，也不改变存档结构。

### 设置存档入口、洞府与仙门信息整理

完整存档操作区迁至设置顶部，保留原文件格式、大小校验、异步读取代次、锁档及导入事务；取消确认返回设置。洞府只移除重复的灵根盘和当前入场气血行，首页命盘与操作保留，突破收益按原 `spiritPower` 计算。洞府寿元后增加履历入口，与首页入口共用原面板。

`ChronicleSource.unread` 只存当前 JS 实例，在真实写档成功发现新成就后置真，履历正文成功展开后清除；初载、导入和轮回只建立基线。界面装饰在重绘及帧循环状态变更时更新，不放进保存事务，不新增存档、配置或浏览器存储字段。

丹囊零库存卡片仅添加灰度样式，炼制、药谱及入口不变；短境界题句保留原字句，八字以内禁止自然折成两列。镇坊快捷控件有空间时同行、窄屏换行，保持原可点击尺寸。极限留影印记由当前模式派生绘入 Canvas，不改变 PNG 保存或分享路径。仙门按功法、赠丹、精研收益与实际代价排列，详细账期和中断规则折叠；报价读取原 `studyPlan`，满阶不展示不存在的下一阶费用。费用、奖励与战斗数值均不变。

### 青岚码头与本世折寿（存档40）

万魂幡传闻在功能启用时与其他传闻一起抽选三条，不保底出现或固定首条。坊市周边以现有镇魂幡图集提供原生新标签页榜单链接，仅在官网、显式镜像站或本地在线版且偏好开启时显示；挂载与行走不请求排行榜，单机版不显示。入口位于装饰地图的 `aria-hidden` 之外，跳过场景行走的指针拦截，保留键盘访问；弹窗/加载时隐藏，不新增存档字段。

`dock-rumors.ts` 共用 `curioConsignmentAt` 和拍卖实际槽位算法做只读预告；`dock-ui.ts` 随城镇按需加载并在内存固定同次到访的三条传闻，不新增偏好或缓存存储。渔夫职业 `fisher` 映射活动 `fishing`，沿用主动活动的 clone→writeSave→apply 事务和边界结算；写入失败不应用候选，重试沿用既有重新抽取语义。

`night-boat.ts` 在真正入镇时独立判定遭遇，`mortal.nightBoat` 保存固定物品、折寿、出现年岁和领取状态；`night-boat-claim.ts` 仅随城镇交互模块加载。领取先校验当前寿元、唯一奇物和丹囊安全容量，再以同一存档事务写入奖励和折寿。新顶层 `lifespanSpent` 为非负安全整数，缺失默认0，寿元上限为 `base + lifespanBonus - lifespanSpent`；本世结束后新角色从0开始。它不进入留名事实；增加普通存档字段不改变事实投影与哈希输入。夜船采用 Canvas 图形，无新增素材或依赖。

2026-11-05按用户明确授权，为周天星轨旋转、逐帧命中与自动走位保留清楚的实现，将入口JS原始预算由575,000调整为600,000；gzip、CSS、18MB整包及素材门禁保持不变。

2026-11-05沿用用户明确允许合理放宽体积门禁、优先代码优雅的授权，星轨行动策略与双狼循环接入后入口JS gzip实测212,290字节，将gzip预算从212,000小幅调整为213,000；JS原始600,000、CSS170,000/gzip35,000、18MB整包及平衡样本/验收区间不变。

2026-11-06沿用上述合理放宽预算授权，妖王弹幕效果与仙尊回元接入后入口JS gzip实测213,190字节，预算从213,000调整为214,000；保留清晰的效果与快照处理，JS原始600,000、CSS170,000/gzip35,000、18MB整包和平衡样本及验收范围保持。2026-11-06按用户明确要求，为匿名统计新增的中途离开事件、首局视图与监控口径将入口JS gzip预算由214,000调整为220,000；JS原始600,000、CSS170,000/gzip35,000、18MB整包和平衡样本及验收范围保持，本次实测普通构建214,006、Pages构建214,025。2026-11-06按用户明确要求，将入口JS gzip上限由220,000调整为300,000、入口CSS原始字节由170,000调整为180,000、完整构建目录由18MB调整为20MB；CSS gzip35,000、入口JS原始600,000、平衡样本及验收区间不变，本次实测入口JS 582,961/583,073字节、gzip 214,006/214,025、CSS 161,688/161,880字节、整包约17.23MB。

2026-11-06 沿用用户允许合理放宽体积门禁、优先代码清晰的授权，手机竖屏 HUD 独立布局与设置收纳实测入口 JS 602,327、CSS gzip 35,327 字节，将入口 JS 原始预算 600,000 → 610,000、CSS gzip 35,000 → 36,000；其余预算、素材与全部平衡验收保持。2026-12-08 按用户「直接加预算」的要求，为宗门镇派绝学 HUD 让出空间，将入口 CSS gzip 预算 36,000 → 38,000，其余预算不变。

2026-11-12 沿用用户允许合理放宽体积门禁、优先代码清晰的授权，最新战斗功能接入后，上游 CI 实测入口 JS 611,325 字节；原始 JS 预算 610,000 → 615,000，其余 gzip、CSS、20MB 整包、素材与全部平衡验收不变。不压缩玩家文案或改变模块统计口径。

2026-11-12 按用户明确要求，本轮奇物彩蛋、冥主瞬移与木心十秒接入后入口 JS 611,247 字节，原始 JS 预算 615,000 → 700,000；其余 gzip、CSS、20MB 整包、素材与全部平衡验收不变。

2026-12-13 沿用上述允许合理放宽体积门禁、优先代码清晰与排版的授权，右上角星盘入口、极简托管条与窄屏顶栏规则接入后，`VITE_STRONG_AI=1` 实测入口 JS 700,471 字节、CSS 180,271 字节，原始 JS / CSS 预算由 700,000 / 180,000 调整为 710,000 / 185,000；gzip（300,000 / 38,000）、20MB 整包、素材与全部平衡验收保持不变。
