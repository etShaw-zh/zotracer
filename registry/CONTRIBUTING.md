# 贡献与维护社区目录

## 通过 Issue 推荐或反馈

选择下列表单即可，无需开发环境。Issue 对外公开，请勿附带密钥、私有订阅链接、代理信息、本机路径、Agent 配置、文库记录或未经许可的全文。

| 入口                                                                                                       | 必填信息                                 | 可补充的依据                             |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------- |
| [推荐未收录的期刊](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal-request.yml) | 期刊全称                                 | ISSN 或 eISSN                            |
| [推荐期刊订阅源](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal.yml)           | 刊名、期刊官网、公开 Feed 地址、内容范围 | ISSN、专题、建议学科、官方订阅入口       |
| [推荐连接器或学术技能](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-tool.yml)        | 类型、公开项目链接、学术用途             | 版本、许可、依赖、权限、已验证的 Agent   |
| [反馈目录问题](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-problem.yml)             | 类型、资源 ID 或名称、实际问题           | 受影响的地址或版本、脱敏样例、可复现步骤 |

没有订阅地址时，选择“推荐未收录的期刊”，核对刊名后即可提交。已有公开地址时，选择“推荐期刊订阅源”，每个独立范围分别提交。`online-first` 表示在线优先，`current-issue` 表示最新一期，`all` 表示全部文章，`topic` 表示特定专题。投稿不会触发抓取、订阅、安装或自动发布。

**最小可复制示例。** 下列工作均无需安装 Node.js、Docker 或开发环境：

- 只报刊名（推荐未收录期刊表单）：`刊名：示例教育研究`，ISSN 可不填。
- 完整订阅源投稿（表单或 PR）：填写刊名、官网、公开 Feed 地址，并二选一或分别标明范围，例如 `范围：current-issue（最新一期）`。同一本刊的“在线优先”和“最新一期”分别提交。
- 分类纠错（“分类与词表”评论，或下文仅改分类的 YAML PR）：`刊名：示例教育研究；建议主学科：教育学；关联学科：计算机与信息科学；依据：官网办刊范围链接`。
- 手测回复（直接评论到原 Issue）：`2026-12-23；macOS 26；Zotero 10.0.11；在 Zotero 从网址手动订阅，连续刷新两次，均读取 20 条，无重复；文章链接可打开；未测其他系统。`

## 任务、认领与回复

经审核、仍开放且获准公开的任务摘要在 `community/tasks/<taskId>.yaml` 维护，构建时单独生成官网的 `/community/tasks.json`。官网不抓取 Issue 正文、评论或个人资料，也不把任务变成订阅操作。维护者在初审、结论变化、改址、暂缓或关闭时同步递增 `revision` 和 `updatedAt`；草稿使用 `open: false` 与 `public: false` 且暂不填写 `issueNumber`，确认真实 Issue 并完成查重后才开放。Schema 见 `schemas/community-task.schema.json`，合成样例见 `fixtures/community/`。摘要只写刊名、学科与平台（可未知）、主状态、参与提示、双语问题摘要、操作说明与完成条件，禁止写入订阅地址、报告或个人资料。

**标签约定。** 每项任务只保留一个主状态；目录状态仍按审核流程维护，标签或关闭事件不会自动改目录、发布规则或订阅。

| 用途                         | 标签                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| 资源与工作类型               | `journal`，按需叠加 `rss-discovery`、`rss-adapter`、`taxonomy`                                            |
| 当前需要的工作（单一主状态） | `needs-triage`、`needs-source`、`needs-verification`、`needs-adaptation`、`needs-fix`、`ready-for-review` |
| 参与提示                     | `good first issue`、`help wanted`、`no-code`                                                              |

**认领、复测、交接与结案示例。**

- 认领：`认领“在 macOS 上复测该地址”。我准备使用 macOS 26 与 Zotero 10.0.11，完成两次刷新后回复结果。`
- 多人独立复测：不同网络或系统可并行回复；每条记录单独写明日期、系统、Zotero 版本、步骤、两次刷新结果、异常与未测项，不能互相替代。
- 无法继续时交接：`已核对官网订阅页并确认地址与范围，尚未在 Zotero 实测；待他人补两次刷新结果。`
- 结论冲突：保留双方环境和结果，由维护者复核；不要把其中一条改成另一条。
- 维护者结案：写明处理结论、关联 PR、已发布版本或批次，以及仍有限制和后续任务；需要交付的变更在核对发布后关闭。暂缓时说明缺口与复核条件，问题复发可重开并补充新证据。

评论、标签与关闭事件都不会自动抓取地址、改写目录或发布规则。

## 维护者审核

**只有刊名的推荐。** 将推荐记为待查线索。先用刊名、历史别名和可用的 ISSN 核对已收录、待审及撤回记录，避免重复建档或恢复已撤回的来源。遇到同名期刊时可请推荐者补充公开的识别信息。确认期刊身份后，按[发现模板与逐源核验](#发现模板与逐源核验)查找官方入口。补齐刊名、官网、公开 Feed 地址和内容范围后，再走[订阅源审核](#期刊与订阅源)。没有找到可验证的公开源时保留线索，不发布占位地址。

### 批量发现 OpenAlex 期刊候选

[导入工具](../scripts/registry/import-openalex.mjs)在维护者本地对照已审和待审期刊，向标准输出打印 JSON 差异表。没有 Feed 地址也可以开始。此步骤可选，四项信息齐全的投稿可直接进入[期刊与订阅源审核](#期刊与订阅源)。

**离线复核。** 在仓库根目录使用 Node.js 24 或以上版本。`--input` 接受单份 [Sources 响应](https://help.openalex.org/data/sources/attributes/)、按页排列的响应数组或本工具的批次目录。每页须有 `results` 数组，只纳入 `type=journal`。原始响应未记录的采集时间和查询范围留空。

```sh
node scripts/registry/import-openalex.mjs --input registry/fixtures/candidates/openalex-pages.json
```

**在线采集。** 显式传入 `--online`、批次名和查询范围。`--subfield` 接受四位子领域代码，`--publisher` 使用出版机构 ID，范围包含其下属机构。两者同用取交集。`--per-page` 默认每页 50 条，`--max-pages` 默认本次只取 1 页，两个选项均限 1–100。下面依次演示首批、续跑及离线重放。

```sh
node scripts/registry/import-openalex.mjs --online --batch education-01 --subfield 3304
node scripts/registry/import-openalex.mjs --online --batch education-01 --subfield 3304 --resume --max-pages 2
node scripts/registry/import-openalex.mjs --input logs/openalex/education-01/
```

- 首个游标可匿名尝试。继续[翻页](https://help.openalex.org/api/paging/)前，在本地环境配置 `OPENALEX_API_KEY`。工具仅通过[认证请求头](https://help.openalex.org/api/authentication/)发送密钥。勿写入脚本、命令参数、Issue 或 PR。
- 批次名限 1–64 个英文字母、数字、下划线或短横线。每页校验后独立保存到 `logs/openalex/<批次名>/000001.json`、`000002.json` 等文件。请保留原文件名和连续页序，按范围划分批次。续跑须保持原查询范围和页长，报告包含该批次全部已保存页。到达末页后再次续跑会直接重放。重新采集请换批次名。
- 每次请求超时 30 秒。HTTP 429 和 5xx 最多重试两次，要求等待超过 30 秒时停止。失败后可先离线检查断点，再用 `--resume` 从下一页继续。首个请求未保存任何页时，用原命令重试。CI 只读固定样例。原始响应、断点及报告留在本地。

**如何判读。** `inventory` 分列期刊数、已验证来源数（`active` 和 `degraded`）和待审来源数。`pages` 记录批内顺序、上游页号（如有）、查询范围、采集时间和游标。`summary` 汇总下列五类候选，另计排除和重复条数。`candidates` 保留 OpenAlex ID、页号、ISSN-L、各介质 ISSN、官网、所属机构、主题及可对照的目录记录。

| 判定              | 复核动作                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| `new` 新增        | 核实办刊信息和官网，下一步查找官方 Feed。                                                                           |
| `matched` 命中    | 复核 `current` 中的稳定 ID 与来源状态。命中待审期刊时，继续原有审核。                                               |
| `changed` 变更    | 按 `changes` 核实改名、官网迁移或 ISSN 集合变化。核查转刊时对照所属机构和原出版方。                                 |
| `conflict` 冲突   | 查看 `conflicts` 和全部匹配对象。核对同名异刊、标识复用、同一来源的不同版本以及刊名与 ISSN 分别命中不同期刊的情况。 |
| `incomplete` 待补 | 按 `missing` 补证。缺少可靠 ISSN 时，唯一全名或历史别名只提供关联线索，可继续走人工投稿。                           |

核对优先使用通过校验的 ISSN / ISSN-L 和规范化全名。跨页内容一致的记录只列一次。学科建议只使用已核实的子领域映射，研究方向建议只使用现有词表中与主题全名相符的名称。主题命中也可能来自跨学科期刊，务必人工核对。导入不会访问期刊网站、更新正式 YAML、撤回缺席期刊或发布订阅源。补齐刊名、官网、Feed 地址和范围后，再按下节审核。

### 本地候选库与批次

[`candidate-store.mjs`](../scripts/registry/candidate-store.mjs) 在已忽略的 `logs/candidates/` 保存候选批次、人工裁决与核验历史。该目录仅在本机使用，不进入正式目录、官网快照或 XPI。导入时加 `--store-batch <批次名>` 可保留上游来源、查询范围、游标、采集时间与模板版本；不加时仍只输出原差异表。

```sh
node scripts/registry/import-openalex.mjs --input registry/fixtures/candidates/openalex-pages.json --store-batch education-01
node scripts/registry/candidate-store.mjs --root . --list
```

- 候选按 OpenAlex ID、ISSN-L、各介质 ISSN、规范化刊名和历史别名查重。同名异刊、ISSN 冲突和带未决冲突的上游记录不会按标题合并，保留独立候选并记录 `conflicts` 供复核。已有 `review` 裁决与关联贡献不会因重复导入改变。
- 导入判定 `comparison.decision`（`new`、`matched`、`changed`、`conflict`、`incomplete`）与每个地址的 `verification.status`（`pending`、`passed`、`failed`、`blocked`、`deferred`、`withdrawn`）分开保存。每次核验记录时间、模板版本、证据和说明。
- 贡献记录区分 `openalex`、`title-lead`、`full-submission`、`classification` 与 `retest`，可关联主 Issue、关联 Issue、任务编号与修订号、公开证据、缺项和结论。一个候选可关联多个任务及范围，`history` 保留合并与复核过程。
- 同名未完成批次可续跑；已完成批次同名重放幂等，换名重放不重复建档。损坏的批次或候选文件会被拒绝，不会覆盖已有记录。与正式目录中已撤回来源对应的候选保留警示且不会据此恢复来源。
- 仅当刊名、官网、公开 Feed 地址和内容范围齐全时，`toJournalSubmission()` 才返回可交给 [`candidates.mjs`](../scripts/registry/candidates.mjs) 的投稿对象。本地候选编号不是正式 `journalId`；审核后仍需按下方流程提交期刊 YAML 与核验记录。

离线验证：`node --test tests/registry-candidate-store.test.cjs`。

### 学科覆盖与分类修订

[覆盖报告](../scripts/registry/coverage-report.mjs)按主学科、平台、语言和来源状态汇总本地正式目录，并列出清单中的待审及退役记录。运行下面的命令可在标准输出得到 JSON；它不访问网络，也不写入站点或插件快照。

```sh
node scripts/registry/coverage-report.mjs
```

- `listed` 只计入至少有一个 `active` 或 `degraded` 来源的期刊和来源；`pending` 单列。首次快照可复算 41 本正式期刊（教育学 30、计算机与信息科学 10、心理学 1）和 6 本待审期刊。综合刊计入 `multidisciplinary`，不会重复计入各主学科。
- 平台只依据已审核的[`publishers/`](publishers/)和[`discovery/`](discovery/)模板，对未命中主页保留 `unknown`。语言按期刊声明的每种语言分别计数，并另计多语种期刊。同一 `journalId` 的多个来源只计一本期刊、来源数分别统计。
- OpenAlex 子领域按[`disciplines.yaml`](taxonomy/disciplines.yaml)中人工核实的 `openalex` 代码映射。教育学对应 `3304`，心理学对应 `3200/3202–3207`，计算机与信息科学对应 `1702–1712`。每个映射同时写明 `openalexScope` 和 `openalexBasis`。同一学科内的代码必须唯一。一个代码可映射到多个学科，歧义与未映射的代码进入 `manualReview`，由维护者确认主学科。
- 分类修订通过“分类与词表”Issue 表单提供刊名、建议分类和办刊范围链接。[`classification.mjs`](../scripts/registry/classification.mjs) 可用中英文名称、别名、旧 ID 核对词表，并拒绝未知或歧义标签。不同贡献者的冲突建议保留待复核，不自动采用。

只改分类的单刊 PR 示例（除以下两字段外不改动文件其他内容）：

```yaml
classification:
  primary: education
  secondary: [computer-science, psychology]
  topics: [educational-technology, learning-analytics]
classificationBasis: 官网办刊范围说明同时覆盖教育技术、学习科学与心理学议题。
```

分类修订不得改动 `journalId`、`sourceId`、官方地址、来源状态或核验记录；修改来源身份或地址须重新按审核和实机复测流程处理。仅分类与分类依据变化时无需重做订阅实测，但应通过 `node --test tests/registry-coverage.test.cjs`、`node --test tests/registry-build.test.cjs` 和 `npm run build:registry`，确认词表、依据与差异合法。

### 发现模板与逐源核验

[发现工具](../scripts/registry/discover-feeds.mjs)离线读取上一节生成的差异表。它只解析本地输入，不请求投稿地址或打开原文。首轮可直接运行下面的命令，`--input -` 表示从标准输入读取。缺少官网或身份冲突的候选留待核对。

```sh
node scripts/registry/import-openalex.mjs --input registry/fixtures/candidates/openalex-pages.json |
  node scripts/registry/discover-feeds.mjs --input -
```

**第一步，核对身份与官网。** 对照刊名、ISSN、出版方和办刊范围。OpenAlex 的主页可能已经迁移，在本地 `logs/reviews.json` 按完整 OpenAlex ID 填入人工确认的 HTTPS 主页。保留原始差异表。下例演示[公开试点](discovery-pilot.md)中的一条，实际使用时须与本批候选对应。

```json
[
  {
    "id": "https://openalex.org/S9692511",
    "homepage": "https://www.frontiersin.org/journals/psychology",
    "sources": [
      {
        "feedUrl": "https://www.frontiersin.org/journals/psychology/rss",
        "sourceId": "frontiers-in-psychology-all",
        "scope": "all",
        "scopeEvidence": "官网标注整刊近期文章，频道名称与期刊一致。",
        "articleVerified": false
      }
    ]
  }
]
```

**第二步，确认入口和范围。** 先只填 `id`、`homepage` 运行发现。Springer 用期刊编号限定检索，Frontiers 用刊名路径生成整刊地址。OJS 需在同一对象的 `html` 字段提供已核实主页的 HTML 或保留原始语义的脱敏片段。只读 `head` 内明确的 `link rel="alternate"`，接受指定同域同刊的 WebFeedGatewayPlugin RSS2 和 Atom。忽略公告、跨站入口、带 `base` 的文档、脚本、未知地址及超出 2,000,000 字节的 HTML。

```sh
node scripts/registry/discover-feeds.mjs --input logs/candidates.json --reviews logs/reviews.json
```

逐条核实发现结果，再补 `sources`。只有发现工具生成或从官网识别的地址能进入审核。`scopeEvidence` 写明可复核的栏目、期次目录或频道依据。缺少范围证据时停在 `needs-scope`。信息齐全后 `submission` 可交给下节的四项投稿助手，`suggestion` 保持 `pending`。请为新来源分配稳定 `sourceId`，已有来源沿用原 ID 和范围。已审等价地址只算一个来源，优先保留已发现的官方地址。未经确认的 RSS2、Atom 和专题逐一核对。新旧 ID、地址或归属矛盾时先处理 `conflict`。

除既有的 Frontiers 路径、Springer 检索和 OJS 声明模板外，[`discovery-rules.mjs`](../scripts/registry/discovery-rules.mjs) 还支持五类受审操作，均须在模板 `example` 中提供通过校验的脱敏主页、HTML（如适用）和预期地址，否则加载失败：

- `path-template`、`query-template`：从主页路径捕获 `{slug}` 或 `{journalId}` 后替换到已审核的路径或静态查询参数模板；拒绝其他占位符、重复参数、敏感参数、查询串中的未知地址和非同域输出。
- `issn-template`：只接受校验位合法的 `{issn}`，统一为带连字符形式生成 Feed 地址。
- `html-alternate`：只读主页 `head` 中明确的 `link rel="alternate"`，要求同域 HTTPS、不含查询参数和片段，且路径为受审的 Feed 类地址；忽略公告、脚本、注释、模板、`base`、跨站和超出 2,000,000 字节的 HTML。
- `rss-directory`：在本地目录页 HTML 中读取同域的 `link` 和 `a` 订阅入口，套用相同的安全过滤。跨站入口、公告、个人令牌参数和无法确认范围的地址留待人工核对，不自动成为候选。

新增平台主机和操作须先修改并经代码审查 [`discovery-rules.mjs`](../scripts/registry/discovery-rules.mjs) 中的平台白名单，再补充发布方模板与正反样例；未核实的出版社页面不加入正式模板。

**找到入口但暂无地址时的回复。** 面向 `needs-source` 任务的志愿者可只提供一个官方入口，按下列四项回复即可，无需填写订阅地址：

```text
官方入口：https://journal.example/
公开订阅地址：尚未找到（或填官网标注的公开地址）
内容范围：整刊 / 当期 / 专题（说明可见栏目或期次）
依据：官网页面或说明的公开链接、访问日期和实际看到的内容
```

**第三步，独立实测。** 在 macOS 上使用已安装的 Zotero，人工确认地址后逐一列出来源 ID 和公开 HTTPS 地址。不要自动执行投稿内容。无法访问时保留待核对状态，无需提供 Cookie 或机构登录凭据。

```sh
npm run build
node scripts/registry/pilot-zotero.mjs --discovery frontiers-in-psychology-all https://www.frontiersin.org/journals/psychology/rss
```

[启动器](../scripts/registry/pilot-zotero.mjs)打印隔离目录中的 `report.json` 路径。此模式记录公开订阅地址及一条公开文章链接，禁用后台同步，在临时文库刷新两次并核对原生条目和雷达。测试报告不会自动打开文章。命令示例中的 `/path/to/report.json` 请替换为本次路径。

```sh
node scripts/registry/discover-feeds.mjs --input logs/candidates.json --reviews logs/reviews.json --report /path/to/report.json
```

- `summary` 分列候选期刊数、命中平台的期刊数、发现的独立地址数、实机通过数和完成人工原文核对的来源数。平台命中或地址发现都不足以证明可以订阅。
- `needs-pilot` 表示缺少对应实测。只采信 `--discovery` 模式下精确匹配来源 ID 和 URL 的完整报告。刷新失败、空源、GUID 或本地 ID 不稳、重复条目、雷达标题或链接不一致、未读状态变化等情况标为 `failed`。匿名预览单列。
- `needs-article` 时查看 `pilot.sampleUrl`，人工打开并核对刊名、标题和文章身份。核实后在该条 `sources` 中填入相同的 `sampleUrl`，把 `articleVerified` 改为 `true`，再用同一份报告重跑。原文失效或样例更换时须重新复核。`verified` 只表明这一轮实测与人工记录相符。
- 最后检查字段质量和分类，按下节单独提交期刊 YAML。工具不会写入正式目录。保留兼容性限制及审核依据，未通过的地址不发布。不要提交原始网页、报告、文库或批次。

**模板修订与撤回。** [平台清单](publishers/)和[发现模板](discovery/)仅供维护者使用。修改时保持稳定 ID，递增模板版本，更新责任人、公开证据、脱敏输入和预期输出。[Schema](schemas/discovery.schema.json)与[加载器](../scripts/registry/discovery-rules.mjs)限制主机、路径占位符、查询参数、格式与引擎版本。新增主机或操作需要代码审查。可以参考 Translators 的静态元数据和测试样例，不执行外部脚本。单独停用某条规则时将其 `status` 改为 `withdrawn`，整个平台停用时改对应平台文件。复跑 `node --test tests/registry-discovery*.test.cjs` 并检查受影响样例。停用后暂停相应发现和等价地址生成，已审订阅源按下文变更流程独立处理。

#### 订阅地址等价识别

同一本期刊的两个地址可能返回相同的文章标识。Zotero 在其他订阅中已保存这些条目时会跳过重复项。请先核对期刊、内容范围和连续刷新返回的 GUID 与文章链接，再提交等价规则，并附上不能合并的反例。个别来源的历史地址仍可在该来源的 `aliases` 中单独维护。

[Springer 模板](discovery/springer-journal.yaml)允许整刊检索省略两个固定参数，或调整查询参数顺序。

```yaml
equivalence:
  scope: all
  optionalQuery:
    search-within: Journal
    query: ""
```

例如 `/search.rss?search-within=Journal&facet-journal-id=11412&query=` 与 `/search.rss?facet-journal-id=11412` 对应同一整刊。构建时，期刊官网须匹配已审 HTTPS 主机，模板从官网生成的地址必须与已核验的官方源完全相同。仅对 `active`、`degraded` 的整刊生成最多 10 个明确地址。专题、关键词、重复参数、其他刊号和额外筛选条件均不自动合并。当前只有 `springer-search` 支持上面的可选参数，增加平台或参数须经代码审查。

运行 `node --test tests/registry-discovery-rules.test.cjs` 检查地址冲突、模板撤回及内置目录与线上分片的一致性。等价地址按现有 v1 格式发布到 `source.aliases`，插件刷新目录后用于识别已有订阅。移除 `equivalence` 或停用模板后，下次构建不再生成这些别名。手工维护的地址和用户的 Zotero 订阅保持不变。

### 期刊与订阅源

1. 将四项投稿信息整理成[样例所示的 JSON](fixtures/candidates/journal.json)。可另外提供 `issn`。核查官网、刊名变更、出版社、语言、出版状态与办刊范围。对照现有 `journalId`、`sourceId`、官方、优化及历史地址去重。独立内容范围各用一个来源 ID，只有核对过内容等价的地址才能合并。
2. 在仓库根目录用下面的命令试跑[离线候选助手](../scripts/registry/candidates.mjs)。第二个文件可省略，也可以是维护者自行保存的 OpenAlex Sources 查询结果。脚本不联网，不写正式目录。

   ```sh
   node scripts/registry/candidates.mjs registry/fixtures/candidates/journal.json registry/fixtures/candidates/openalex.json
   ```

   有 ISSN 时先校验校验位，再匹配 ISSN 或 ISSN-L。没有时按规范化后的完整刊名匹配。示例输出 `pending` 和教育学候选 `education`。同名结果全部保留，只映射词表中已核实的 OpenAlex 子领域。没有外部数据或候选为空时直接人工核对。将分类证据写入 `classificationBasis`，综合刊和专题按[学科约定](README.md#文件与身份)处理。

3. 按[收录标准](../doc/product-design-zhCN.md#45-期刊和订阅源的收录标准)和[实机复测说明](pilot-2026-12-22.md#如何复测)在隔离的 Zotero 中逐地址订阅和连续刷新。原始 XML 在本地回放成功仍须在线复核。核实标题、原文链接、标识稳定性及去重。记录日期、环境、版本、日期含义、各字段质量和文献雷达实际结果。适配地址还需验证文章修订与增量刷新。缺项照实标注，未达最低要求保留待审。
4. 参照[期刊样例](fixtures/journals/example-education.yaml)编写 `journals/<publisher>/<journalId>.yaml`。对照[期刊 Schema](schemas/journal.schema.json)检查首选地址、验证记录和学科引用。保留原有 ID，包括迁移出版社的情况。

### 声明式适配模板

[适配模板](adapters/)只处理已取得的 RSS。适用范围和实测记录见[本机解析试点](adapter-pilot.md)。发现入口、来源审核和字段适配分开维护。模板变更不会添加网络路由、自动改订阅地址或改变期刊的兼容状态。

1. **选择平台。** 先核对已审期刊的 `sourceId`、官方 HTTPS 地址、主页、刊名和电子 ISSN。以 [Frontiers](adapters/frontiers-rss.json) 或 [Springer](adapters/springer-rss.json) 为例，多个来源复用一份模板。在 `bindings` 添加精确 ID 和经核实的 `journalCode` 或 `journalId`。每个来源只绑定一次。对于 Frontiers，按实测文章 DOI 核对刊码，并在[独立核验表](fixtures/adapters/frontiers-codes.json)登记 `sourceId` 和刊码。禁止将用户地址、请求头、凭据或脚本写入模板。
2. **限定字段。** [Schema](schemas/adapter.schema.json)和[本机校验](../src/modules/feeds/rules.ts)共同限制字段及操作。日期只取文章元素，注明在线发表日 `online-first` 或卷期日期 `issue`。不能确认发表日时保留官方结果。DOI 必须通过文章链接、GUID 和刊码核对。作者按元素顺序保留，摘要提取可见文本，刊名和电子 ISSN 来自目录。缺失值保持为空。
3. **记录证据。** 保留模板 `id`，修订时递增 `version`，登记维护者和 `evidence` 对应的 `registry/<evidence>.md`。`schemaVersion` 和 `minEngineVersion` 目前均为 1。`example` 指向[平台合成样例](../services/feeds/fixtures/)。新增操作须随引擎代码审核。模板只允许选择已有转换。
4. **仅为有证据的差异增加例外。** v1 允许单一绑定的 `exception.date` 指定日期字段大小写和日期含义。必须提供独立的 `registry/fixtures/adapters/<example>.xml` 并用该来源实际回放。参见[合成样例](fixtures/adapters/frontiers-issue.xml)和[例外测试](../tests/feed-rules.test.cjs)。示例不能作为修改正式刊物的依据。
5. **核验。** 运行下面的离线检查。核对新旧条目、作者顺序、修订与新增、原始 GUID、独立服务输出。按[试点记录](adapter-pilot.md#验证与限制)在隔离 Zotero 中复测。通过[分批验收](#分批验收)后才进入下一步。
6. **选择发布范围。** 将本批获准补充字段的精确 `sourceId` 加到 [rss-release.json](rss-release.json) 数组，逐项对应已审核的模板绑定。模板中的其他来源仍可隔离复测。增减已发布模板的来源时即使只改清单，也要递增该模板的 `version`。构建后按[发布与回退说明](README.md#适配规则的发布与回退)检查两份索引，再打开规则分片核对实际下发的 ID。
7. **修正或撤回。** 单刊适配异常时，可从清单移除该来源并递增版本，保留同一模板的其他可用绑定。回退错误内容须以更高版本发布已验证的内容。禁止清空已发布模板的全部绑定来代替撤回。永久撤回模板时将其 `status` 改为 `withdrawn`，从清单移除所有对应来源，保留模板文件、ID 和审核依据。撤回单个官方来源时也要同步处理发布清单和模板绑定，避免继续提供适配。

```sh
node --test tests/feed-*.test.cjs tests/registry-adapters.test.cjs tests/registry-zotero.test.cjs
node --test tests/registry-rule-publish.test.cjs tests/registry-feed-rules.test.cjs tests/registry-platform.test.cjs tests/registry-pages.test.cjs tests/registry-pilot.test.cjs
npm run build:registry
npm run build:feeds
```

### 分批验收

[本轮记录](pilot-s3-14.md)对照[首批官方源](pilot-2026-12-22.md)、[发现试点](discovery-pilot.md)和[独立服务回放](../services/feeds/pilot-2026-12-22.md)。新增批次按平台和内容范围列出以下数据，注明日期、操作系统、Zotero 和插件版本、目录版本、模板版本及验证方式。

1. **本批发现。** 从同一批次的 `discover-feeds.mjs` 输出按平台列出候选期刊、发现地址、实机通过和完成人工原文核验的来源。平台未命中单列。已核等价地址只算一个来源，同刊不同范围分别核验。把已收录来源复测与本批新增分开。缺少批次数据时注明未采集。仓库内的 OpenAlex 示例只用于测试。
2. **正式目录。** 按 `sourceId` 核对在册和待审数量。仅 `active`、`degraded` 计入当前可用量，单列未通过的原因。下方命令只对照仓库中的官网和官方地址，统计模板能直接复原的 URL。它不访问网络。OJS 的发现依赖官网 HTML，未提供该页时即使平台匹配也不会生成地址。
3. **实机验收。** 在独立配置中逐源连续刷新两次，分开记录 Zotero 原生条目、匿名预览、文献雷达补充前后的字段数和分母。用同一份合成输入复验改题、补摘要、新增、已读状态、跨日报去重及启停。另用合成文库验证推荐，关闭后检查订阅和逐源补充设置。不要将回放、服务端转换或预览结果计入插件真实补充数。

在仓库根目录用 Node.js 24 运行。每行统计一个平台或订阅格式，`matched` 为主页匹配发现模板的源数，`generated` 为生成地址与官方 URL 完全相同的源数。此处的 `sources` 含待审项，不含已停用或撤回项。若一本期刊有多个范围，期刊数与来源数可能不同。

```sh
node --input-type=module <<'NODE'
import { readJournalInventory } from "./scripts/registry/catalog.mjs";
import { discoverPage, readDiscoveryRules } from "./scripts/registry/discovery-rules.mjs";
const rules = readDiscoveryRules();
const totals = Object.create(null);
for (const journal of readJournalInventory().journals) {
  const hit = discoverPage(journal.homepage, undefined, rules);
  for (const { status, officialUrl } of journal.sources) {
    if (!["pending", "active", "degraded"].includes(status)) continue;
    const url = new URL(officialUrl);
    const format = /\/WebFeedGatewayPlugin\/(rss2|atom)$/.exec(url.pathname);
    const group = format ? "OJS " + format[1] : url.hostname;
    const row = totals[group] ??= {
      sources: 0, matched: 0, generated: 0, active: 0, degraded: 0, pending: 0,
    };
    row.sources++;
    row[status]++;
    if (hit.platform) row.matched++;
    if (hit.links.some(link => link.feedUrl === officialUrl)) row.generated++;
  }
}
console.table(totals);
NODE
```

**判定和退出。** 分别给出官方源、规则绑定和本机推荐的结论。仅为证据充分的来源开放对应能力。遇到身份漂移、写入异常、许可不明或访问受限时，暂停受影响的能力并记录复测条件。仅使用公开或获授权的测试输入，不转交 Cookie、登录令牌或机构代理配置。缺少登录权限时保留原生结果。修订或撤回按[模板审核步骤](#声明式适配模板)操作。核对新索引后，在客户端刷新目录并复测断网重启。尚未收到撤回的离线客户端可先手动[退回官方字段](README.md#分批开放)。

### 连接器与学术技能

对照[连接器](fixtures/connector.yaml)或[技能](fixtures/skill.yaml)样例，核实学术用途、维护者、公开来源、项目内相对路径、许可、版本、Agent、任务、权限与依赖。用测试配置复验具体任务，写明验证时间与结果。同仓技能按路径区分。不得提交执行命令、本地安装路径或凭据。

可分发的安装包还需提供固定版本或提交、下载来源、安装方式和 SHA-256。缺少可信安装依据时省略 `artifact`，只提交可核实的介绍。由维护者核实实际下载内容与许可，目录构建只校验声明格式。

### 变更与撤回

- `pending` 不发布。确认正常后改为 `active`，部分可用时改为 `degraded` 并说明影响。工具还需列出 `affected`。
- 巡检和人工复测与 CI 分开。一次超时先排队复测。确认停用时用 `deprecated`，写明原因、复测依据和可用替代项。
- 撤回时保留 `withdrawn` 记录。订阅源只保留 `sourceId`、`scope`、`status`、`statusReason`。工具保留 ID、来源、必需的路径或匹配标识、状态和警示。删除对外推荐、下载、订阅等字段。不得复用 ID，亦不得删除用户已有的订阅或工具。

## 验证报告与批量复核

社区结构化报告使用 [verification-report.schema.json](schemas/verification-report.schema.json) 首版格式，共享合成输入见 [fixtures/verification](fixtures/verification/)。插件生成的报告在 `pluginVersion` 另记版本；匿名检查成功解析时记录 `sampleSize`、`truncated` 和各字段 `valid` / `denominator`，访问失败只记录错误类别；原生手测记录两次刷新、重复情况和未测项。报告禁止夹带地址、Cookie、令牌、机构、文库、原文或路径。

插件预览和复制的是同一份 JSON，保留 Zotero 实际报告的版本号（如 `11.0` 或 `10.0.11`）。贡献者检查后自行回复原 Issue。维护者可将单份 JSON 保存到 `logs/report.json`，通过 `--reply-ref` 另附原回复链接。请将下例的编号换成实际 Issue 和评论编号。已有批次文件继续在每个条目中附 `replyRef`。普通文字回复可用 `excerpt` 摘录，缺项保留为待补线索。

```sh
node scripts/registry/verification-reports.mjs --input logs/report.json --reply-ref 'https://github.com/etShaw-zh/zotracer/issues/42#issuecomment-1001'
node scripts/registry/verification-reports.mjs --input logs/reports.json
```

导入时按任务、审核目标（`community/verification/<taskId>.yaml`）的修订号、范围和有效期核对；格式版本不支持、未知任务、非法计数、敏感字段、未知目标与未获批检查方式会被拒绝并给出原因；旧修订、改址、过期或目标已失效的报告列为历史证据，不计入当前结论。同一回复引用或相同内容重复导入只保留一次。不同贡献者的独立复测分别保留；同一方法结论相反时列出差异交维护者复查。导入结果不会改变地址、发起联网或替代隔离实测。

`review-batch.mjs` 默认选取 `pending` 和发现工具输出的 `needs-pilot`。只复测后者可用 `--status needs-pilot`。在发现工具的人工复核记录里填写已核实的公开样文链接 `sampleUrl` 和 `articleVerified: true`。样文变动须重新核实并生成新计划。旧批次缺少必要证据时要复测，不能手动补写成功标记。

```sh
node scripts/registry/review-batch.mjs plan --input logs/discovery.json --platform frontiers --status pending --out logs/plan.json
node scripts/registry/review-batch.mjs confirm --plan logs/plan.json --digest <sha256> [--sources id1,id2]
node scripts/registry/review-batch.mjs run --plan logs/plan.json --digest <sha256> --state logs/review-batch.json --limit 5 --rate-ms 1000 [--recheck id] --execute
node scripts/registry/review-batch.mjs report --plan logs/plan.json --state logs/review-batch.json
```

计划列出待确认的来源 ID、精确 URL、范围与证据；只有维护者核对摘要后才可执行一小批，按站点限速，状态文件支持中断续跑和单项复测。默认只预览确认结果，加 `--execute` 才依次运行现有隔离探针。汇总分开记录两次原生刷新、样文核对、匿名预览和雷达读取结果，保留样文变动需重核、访问受限、标题无效、标识不稳、重复及字段缺失等结论；输出逐刊 YAML 草稿、待审差异和单独的适配建议，不写入正式目录或发布清单。缺少完整期刊元数据的合格来源只保留待审差异，不自动编造身份。

`radar-adapter-probe.mjs` 默认仍只测试固定六刊回归样例。新增来源必须显式指定，同时满足：开放公开任务与审核验证目标修订号、有效期匹配；`sourceId` 与 `officialUrl` 与正式目录及目标地址完全一致；存在有效且未撤回的声明式适配绑定。未列入发布清单的绑定只允许在隔离实测中验证，只有进入 `rss-release.json` 后才下发。

### 协助验证目标

`community/verification/<taskId>.yaml` 与 [verification-target schema](schemas/verification-target.schema.json) 为插件“协助验证”单独批准检查目标：每个任务一个经初审的公开 HTTPS 地址、内容范围、允许的检查方式和有效期。已收录来源必须同时填写 `sourceId` 与 `officialUrl`，并与正式目录的可用来源及目标地址完全一致。修改地址、范围或说明须递增任务与目标修订号并复审。构建时生成独立 `/community/verification.json`，按任务编号与修订号匹配仍开放且获准公开的任务；失配、过期、关闭或撤回即移除资格。验证清单不修改正式目录、规则分片或 XPI 内置来源，插件不为其建立订阅。

### 本地维护界面

在项目根目录运行以下命令。维护界面从 `registry/` 读取审核数据，从同级 `logs/` 读取候选库和导入历史。传入 `--root registry` 也会使用项目根目录下的日志。

```sh
node scripts/registry/maintenance-ui.mjs --root . --port 43117
```

在“待核验 → 导入验证报告”填写原回复链接，粘贴单份报告或选择 JSON 文件。已有批次可直接导入。界面会与最近 50 批导入记录比对，按回复链接和报告内容去重。需要长期保留的原始报告请单独保存。

界面只监听 `127.0.0.1`，默认打开地址由命令打印。五个视图为候选期刊、待核验、已收录、适配管理、异常来源，支持搜索、学科、平台与状态筛选、批量选择候选并导出任务草稿、导入结构化验证报告、生成审核批次摘要和查看候选详情（关联 Issue、缺项、地址核验与匹配的社区报告）。审核标记（采纳、待补、冲突、暂缓）通过 `candidate-store.mjs` 写入本地 `logs/candidates/`，导入记录写入 `logs/maintenance-ui/reports.json`；其他操作只显示草稿或摘要。界面不请求任何外部地址，不修改正式目录、发布清单、Issue 或订阅。关闭界面后可按上文命令行继续处理同一批数据。界面不进入官网或 XPI。

## 发现与适配模板最小 PR 示例

**从官网找到 RSS。** 关联任务后只修改平台发现模板及脱敏样例，不改期刊目录：

1. 在对应 `publishers/<platform>.yaml` 确认已审主机；若无，先提交代码审查或选用已支持平台。
2. 在 `discovery/<ruleId>.yaml` 填写 `platform`、`operation`、受限路径/查询参数、`version`、`maintainer`、公开 `evidence` 和脱敏 `example`（`homepage`、必要 `html`、`expected`）。
3. 运行 `node --test tests/registry-discovery*.test.cjs` 与 `node scripts/registry/discover-feeds.mjs --input <本地发现结果>`，确认命中地址但**不会**自动进入正式目录或订阅。
4. PR 说明关联任务、官方入口、范围依据、正反样例与未确认项。目标期刊仍需按下文“发现模板与逐源核验”完成人工范围确认和隔离实测。

**修复一个缺失字段。** 只修改已审适配模板的字段映射与测试样例：

1. 先在 `registry/adapters/<id>.json` 对应平台模板中确认 `sourceId` 绑定和 `version`；内容或参数变化须递增 `version`。
2. 在 `services/feeds/fixtures/` 或 `registry/fixtures/adapters/` 增加脱敏输入与预期结果，记录修复前的缺失字段和无法核实的字段（无法核实保持原样）。
3. 运行 `node --test tests/feed-rules.test.cjs tests/feed-adapters.test.cjs tests/registry-adapters.test.cjs`，按隔离复测步骤验证原生 GUID、日期含义、作者顺序和增量；回放不等于实机通过。
4. 模板 PR 不自动扩大发布范围：只有另按“分批验收”和发布清单更新后，指定 `sourceId` 才会进入已发布规则。

## 提交 PR

使用 Node.js 24 或更新版本，在仓库根目录执行 `npm ci` 安装依赖，再运行以下离线检查。

```sh
node --test tests/registry-*.test.cjs
npm run build:registry
npm run build:site
```

只提交相关目录记录、模板、发布清单、脱敏证据和必要的测试。不要把 `dist/`、候选查询结果或真实用户数据加入提交。PR 说明可以直接使用下列清单。

- [ ] 关联 Issue、资源 ID、变更范围、公开来源及审核依据。
- [ ] 说明新增、修订、停用或撤回的原因，列出与旧版本的差异。
- [ ] 期刊附输入样例和预期字段。工具列出版本、许可、权限及依赖变化。
- [ ] 附离线校验结果和人工复测环境、日期、结论及仍有的限制。

[PR 校验](../.github/workflows/ci.yml)会对照目标提交中的目录，检测身份变更和撤回项恢复。合并前由维护者复核。详情见[构建、发布与回退](README.md#构建发布与回退)。
