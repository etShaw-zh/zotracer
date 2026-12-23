# ZoTracer 社区资源目录

这里维护期刊雷达、连接器和学术技能页面共用的公开数据。参阅[投稿、审核与纠错指南](CONTRIBUTING.md)提交 Issue 或 PR。官网“社区资源”页面（`/resources.html`、`/resources-zh.html`）由同一构建读取 `/registry/` 目录和独立任务快照 `/community/tasks.json`，搜索在访客浏览器中完成。[首批期刊实测](pilot-2026-12-22.md)记录最初 40 个通过最低标准的官方源和 6 个待复核源。[分批验收记录](pilot-s3-14.md)列出后续样本、验证版本和开放范围。[S3.17.5 扩充实测](pilot-s3-17-5.md)记录 2026-12-23 的在线复核：正式目录从 41 本扩充到 100 本，4 个未通过或待适配的来源保持待审。工具目录可独立发布空分片。插件端自动更新见[开发计划 S1.3](../doc/development-plan-zhCN.md#s13-更新与缓存)。

## 文件与身份

| 正式数据路径                            | 标识约定                                                                                           | 离线示例                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `journals/<publisher>/<journalId>.yaml` | 一本期刊一个文件。每个独立内容范围使用一个 `sourceId`，官方地址、适配地址和查证过的旧地址共用该 ID | [同刊多源](fixtures/journals/example-education.yaml)、[综合刊专题](fixtures/journals/example-multidisciplinary.yaml) |
| `connectors/<id>.yaml`                  | 一个 MCP 项目一项。可选 `target` 仅为公开包标识或静态 HTTPS 端点，用于本地匹配                     | [连接器](fixtures/connector.yaml)                                                                                    |
| `skills/<id>.yaml`                      | 一个技能一项。`source` 和 `resourcePath` 区分同仓技能，根目录用 `.` 表示                           | [学术技能](fixtures/skill.yaml)                                                                                      |

`fixtures/` 中的示例资源仅供测试，禁止作为正式条目发布或安装。`fixtures/adapters/frontiers-codes.json` 单独保存已审核的 DOI 刊码，用于离线核对。`example-conflict.yaml` 故意与同刊多源样例共用一个历史地址，测试应报告冲突。

[学科与方向词表](taxonomy/disciplines.yaml)采用 CRDC-FOR 2020 v2.0。`classification.primary` 和 `secondary` 只能指向二级学科，[研究方向](taxonomy/topics.yaml)可关联多个学科。独立专题可以完整覆盖期刊分类。工具引用[任务](taxonomy/tasks.yaml)和[客户端](taxonomy/agents.yaml) ID。收录前按[产品设计](../doc/product-design-zhCN.md#45-期刊和订阅源的收录标准)人工核对来源与兼容性。

维护者可用 [OpenAlex 批量导入](CONTRIBUTING.md#批量发现-openalex-期刊候选)对照含待审记录的期刊清单。再按[发现模板与逐源核验](CONTRIBUTING.md#发现模板与逐源核验)核实官网和 RSS 地址。查询、断点和差异表独立于插件与目录构建。构建时将[模板声明的等价订阅地址](CONTRIBUTING.md#订阅地址等价识别)写入已核验来源的 `aliases`，随目录更新。[三平台试点](discovery-pilot.md)新增一项部分兼容的整刊来源。社区投稿仍可直接提交四项必要信息。

[字段适配模板](adapters/)在已审核的官方来源上声明日期、作者、摘要和标识的处理方式。参见[审核约定](CONTRIBUTING.md#声明式适配模板)与[本机解析试点](adapter-pilot.md)。适配模板与发现模板均不进入 v1 的四个目录分片。

## 分批开放

按[分批验收](CONTRIBUTING.md#分批验收)逐源记录结果。下列三项可以独立使用和停用，均无需部署[独立 RSS 服务](../services/feeds/README.md)。

| 功能             | 开放依据                                                                                   | 如何退回                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 官方订阅         | 逐个核实官方地址、内容范围、连续刷新、原文与条目身份。只有 `active`、`degraded` 可供新订阅 | 目录异常时可在 Zotero 中继续使用已有官方订阅。停用或撤回目录记录不会自动删除原生订阅                                |
| 文献雷达字段补充 | 需有兼容规则和精确的 `sourceId`、官方地址绑定。默认关闭，用户在期刊详情逐源选择            | 取消“仅在文献雷达中补充缺失字段”。收到规则撤回后也会停止应用。后续扫描沿用原生字段，保留历史日报                    |
| 期刊雷达推荐     | 默认在本机根据个人文库和阅读记录排序，不依赖适配规则。勾选“仅看推荐”可缩小列表             | 取消筛选可看全部来源。关闭“偏好设置 → 更新 → 社区资源目录 → 根据文库推荐期刊”会清除派生结果，保留订阅和字段补充选择 |

打开列表不会逐刊联网。主动预览、重试，或生成日报时已启用且被选中的官方来源确实缺字段，才可能请求公开源。补充请求使用本机网络，不携带登录凭据，不跟随跳转。原生刷新成功和匿名请求可用性要分别验证。出现登录页、身份跳转或拒绝访问时，请通过出版社官网核实权限。可用的旧副本只在上次核验不足 24 小时且规则仍有效时用于回退，结果会标注时间。没有可用副本时保留原生字段。

## 官网补充能力标记

官网只展示 `active` 和 `degraded` 的公开来源，核对两版规则索引、期刊分片摘要和有效绑定后显示补充能力。只有经 S3.15.6 隔离实测且正式发行的 XPI 版本才可写入 `site-capabilities.json`。将支持 v1 的版本列入 `localSupplement`，将同时支持 v1、v2 的版本列入可选的 `localSupplementV2`。仅在 v2 下发的规则使用后者判断最低可用版本。两份名单都为空时，已发布的规则仍显示等待插件发行。`minPluginVersion` 只表示目录兼容下限。规则缺失、摘要错配或模板撤回时隐藏对应标记，保留官方源。

## 离线校验

在仓库根目录使用 Node.js 24 或更新版本运行以下测试。

```sh
node --test tests/registry-*.test.cjs
npm run build:registry
```

[目录读取器](../scripts/registry/catalog.mjs)读取三类正式目录、公共词表、平台清单和发现模板的 YAML，先用 [JSON Schema](schemas/) 校验，再核对跨文件引用与地址。`readCatalog()` 返回待分发数据，不写文件，不请求网络。`readCatalog(root, previous)` 可与上次审核的快照对照。保留停用、撤回记录以防 ID 复用。未传入历史快照时只能校验当前版本。

## 构建、发布与回退

[构建脚本](../scripts/build-registry.mjs)先写入 `dist/site/registry/v1/<类别>.<SHA-256>.json`，再生成 `dist/site/registry/manifest.json`。官网访问路径为 `/registry/manifest.json`。四个类别分别为 `taxonomy`、`journals`、`connectors`、`skills`。后三者为数组，空目录输出 `[]`。分片采用 UTF-8，摘要和字节数包含结尾换行。

v1 的公开分片与 XPI 内置快照共用兼容格式。构建先严格校验仓库原始记录，再从学科词条中省略仅供维护者使用的 OpenAlex 代码、范围和依据，并将两段式核验版本号按三段格式编码（如 `11.0` 写为 `11.0.0`）。实测版本以 YAML 和原始验证报告为准。规则摘要依据最终发布的期刊分片计算。

索引包含 `schemaVersion`、`revision`、`generatedAt`、`minPluginVersion` 和 `files`。版本由格式、最低插件版本及四个文件的相对路径、字节数和摘要确定。沿用同一快照重建时，未变的目录保留原生成时间。v1 格式的最低版本暂定为 `2.3.0`。单项要求不能高于当前仓库插件版本。

1. `npm run build:site` 清空站点后调用同一构建脚本。历史快照单独保存在 `dist/registry-history.json`，不进入站点。再次构建默认复用该文件。可通过 `REGISTRY_PREVIOUS` 指定上次成功构建的快照文件，通过 `REGISTRY_BASE` 指定 PR 基线的 `registry/` 目录。两者同时存在时均须通过身份检查。
2. [Pages 工作流](../.github/workflows/pages.yml)在主分支目录或站点变动、仓库的 Release 工作流成功完成、手动选择主分支时构建。始终签出最新 `refs/heads/main`。不使用标签内的目录或发布包。建议在 GitHub 的 `github-pages` 环境中只允许主分支部署，避免旧分支保留的历史工作流绕开新规则。
3. [历史查找脚本](../scripts/registry/pages-history.mjs)按工作流运行标题 `Publish Pages and community registry v1` 识别已成功部署的版本。第一次没有匹配记录时从空历史启动。后续按完成时间找到最近一次成功部署，恢复该次的 `registry-history-<attempt>` 构建产物，核验快照、索引与分片摘要。历史查询失败、已知产物无法恢复或内容损坏时停止发布。工作流和运行标题如需改名，需同时迁移查找规则。重新部署请从主分支手动触发或重跑整个工作流，单独重跑部署步骤无法复用旧站点包。
4. 旧分片自被替换起保留 **7 天**，供持有旧索引的客户端读取，在到期后的下一次构建清理。新索引始终引用最新版本。历史产物请求保留 **90 天**，受仓库设置限制。长期不发布时请提前备份最近成功的快照。产物失效时先恢复可信备份并核对线上索引，勿用空目录替代。
5. 回退时在当前主分支上提交内容修正，保留所有已分配的 ID 和最新撤回记录。按正常审核流程生成新索引。不要直接重新部署旧站点。用 [A → B 发布测试](../tests/registry-publish.test.cjs)验证两版索引的可读性、过期清理和撤回保护。

## 适配规则的发布与回退

[发布清单](rss-release.json)按 `sourceId` 列出允许进入 Pages 规则分片的绑定。首批为五个 Frontiers 源。Springer 10639 保留官方订阅和[适配模板](adapters/)供隔离复测，暂不下发其字段补充规则。清单不改变官方目录、独立服务路由或用户开关。实际发布状态以已部署的索引和对应分片为准。

构建先校验和回放全部有效模板，再按清单筛选发布内容。有模板时缺少清单、ID 重复或没有对应绑定都会中止构建。PR 基线和历史快照分别核对完整模板与发布内容。旧 PR 基线没有清单时仍核对完整模板。过去已部署的规则始终受发布记录保护，不能因引入清单而静默移除。完整模板对照信息留在独立的历史快照中。

适配规则与目录随同一个 Pages 站点部署。旧版插件继续只读 v1。新插件通过 `/registry/rss/manifest.json` 获得兼容的规则版本、撤回 ID 和唯一的 `rss/rules.<SHA-256>.json` 分片。索引上限 64 KiB，单个分片上限 8 MiB。超出上限时构建失败，先缩小批次，扩充分片格式需单独评审。

引入规则协议 v2 后，另发布独立的 `/registry/rss/v2/manifest.json`（`schemaVersion: 2`、`minEngineVersion: 2`）及 `rss/v2/<platform>.<SHA-256>.json` 分平台分片。清单记录 `journalsSha256`、全局与各平台撤回 ID、模板版本，以及每个平台分片的路径、字节数和摘要；分片记录平台名、期刊摘要和只属于该平台的规则。v1 索引只包含 `schemaVersion: 1` 模板，v2 客户端兼容新旧模板并按平台独立校验、缓存与切换；单个平台分片缺失或校验失败时保留该平台已验证的旧副本，目录摘要不匹配、重复绑定或版本倒退不会激活。v2 撤回与 v1 共用优先合并的撤回记录，旧副本不能恢复已撤回模板。新平台模板只在支持它的 v2 索引中发布。

- 两份索引以 `files.journals.sha256` 和 `journalsSha256` 对应。只改工具不换规则，只改规则不换目录。期刊分片变化时重建规则分片。核对[模板审核步骤](CONTRIBUTING.md#声明式适配模板)和[发布回归](../tests/registry-rule-publish.test.cjs)。发现模板、刊码核验表、XML 与原始数据不随站点下发。
- 修订内容或增减已发布模板的绑定需递增模板版本。回退错误内容时，以更高版本发布已验证的旧内容。永久撤回则保留模板文件和 ID，标为 `withdrawn`，从发布清单移除对应来源。新索引只保留该撤回 ID，禁止重新激活。旧分片保留 7 天，供持有旧索引的客户端读取。
- 插件与 v1 共用检查时机。`refresh("manual")` 等到两项检查结束，页面调用 `refresh("manual", "catalog")` 可在目录完成后先返回。`onChange` 通知目录读者。`feedRule(sourceId, officialUrl)` 只查询本机已验证的精确绑定，返回独立副本或 `null`，不会请求期刊或改订阅。
- 本地 `zotracer-registry/rules.json` 保存 v1 规则，`rules-v2.json` 按平台保存 v2 规则。`rule-withdrawals.json` 累计撤回的模板和来源，`rule-versions.json` 记录跨协议核验通过的各模板最高版本。旧配置可从已验证的缓存恢复版本信息。任一协议确认移除单刊后，另一协议的低版本缓存不能恢复该绑定。已有缓存却缺失撤回记录，或安全记录损坏时，插件暂停适配，保留目录浏览和官方订阅。

## 插件读取与缓存

[目录服务](../src/modules/registry.ts)在面板恢复前挂载到 `Zotero.ZoTracer.Registry`。期刊页用 `snapshot("journals")` 读取期刊、独立订阅源及学科和方向词表。工具页用 `snapshot("skills")` 或 `snapshot("connectors")` 读取本地化视图。快照只读本地副本，工具视图省略安装包等信息。空数组表示目录可用但暂无推荐，`origin: "none"` 才表示无可用副本。

- 初始化优先采用通过校验的个人配置目录缓存，其次采用插件内的 `content/registry.json`。内置快照从正式目录生成，不依赖本机 Pages 历史。构建时预编译仓库中的 Schema，插件只接收静态数据。
- 进入发现页先显示快照，然后调用 `refresh("enter")`。自动检查默认开启，首次后台检查延迟 30 秒，进入页面可提前触发。成功后 24 小时内复用结果，失败后本次会话等待 1 小时再自动重试。偏好设置的“更新 → 社区资源目录”可关闭自动检查。手动调用 `refresh("manual")` 跳过间隔并复用进行中的请求。用 `onChange` 监听变更，离开页面时调用返回的取消函数。
- [平台适配器](../src/modules/registryPlatform.ts)仅请求官网的索引及发生变化的分片，禁止重定向，不带凭据、搜索词或本机清单。单次请求超时 20 秒，索引上限 64 KiB，每个分片上限 8 MiB。校验字节数、SHA-256、版本、结构和跨文件引用后，原子替换 Zotero 配置目录下的 `zotracer-registry/cache.json`。失败时保留上一份完整副本和成功时间，并通过 `issue` 说明原因。
- `zotracer-registry/withdrawals.json` 独立保存撤回记录。已知撤回优先于回退内容，包括离线安装的新版插件中携带的撤回。记录无法读取时暂停提供推荐，避免旧副本误恢复操作。仅更换目录不会订阅期刊、安装工具或修改本地配置。

## 期刊订阅匹配与筛选

进入期刊雷达、目录变更或用户重查订阅时，调用[期刊订阅读取器](../src/modules/journalSources.ts)。它读取当前目录快照、已启用的本机推荐统计和 Zotero 原生订阅，不请求期刊、不刷新目录、不修改订阅。离开页面时可通过传入的取消函数丢弃过期结果。

```js
const view = await Zotero.ZoTracer.JournalSources.read();
const { rows, counts } = view.filter({
  disciplines: ["education", "computer-science"],
  topics: ["learning-analytics"],
  status: "subscribed",
  search: "学习分析",
});
```

- `view.origin`、`revision`、`checkedAt` 和 `issue` 描述目录副本。没有可用副本或目录为空时跳过订阅读取。`view.incomplete` 表示本机订阅信息读取不完整，此时保留已确认的匹配，其余标为 `unknown`。即便读取完整，地址冲突或只有同名线索的来源也需核对。
- `row.source.sourceId` 对应一行。`row.status` 表示订阅状态，`row.source.status` 表示目录中的来源状态。`row.matches` 保留每个命中的原生文库 ID、命中依据和上次更新失败标记。官方版和适配版可同时命中，更新失败不改变已订阅状态。视图不返回用户的订阅名称、私人地址或原始错误。
- 当前地址优先于已核实的历史地址，其次才使用已有的本地确认关系。可通过 `createJournalSources` 的 `confirmed` 回调提供 `{ sourceId, libraryId }` 列表，仅仍存在的订阅文库有效。S1.4 不创建或保存关联。已撤回来源只在已确认匹配时显示原因，不提供地址。
- [筛选器](../src/modules/journalFilters.ts)只使用本次读取的数据。`view.options` 列出有来源的领域、学科和研究方向。领域与学科取并集，多个方向取并集，再与搜索词、订阅状态取交集。独立专题优先使用自己的分类。`counts` 统计应用状态筛选前的 `all`、`subscribed`、`unsubscribed` 和 `unknown` 行数，`official-only` 计入 `subscribed`。
- [推荐统计](../src/modules/journalRecommendations.ts)按论文去重。个人文库收录至少 2 篇或近 90 天读过其中至少 1 篇可参与推荐。按筛选范围每刊至多推荐一个符合条件的未订阅源，按近期阅读篇数、收录篇数降序排列。通过 `view.filter({ recommendedOnly: true })` 筛选，`row.recommendation` 提供收录和阅读篇数。关闭推荐或读取失败时可继续浏览普通列表。
- `view.filter()` 另返回本机推荐的未收录期刊 `unlisted`，包含刊名、可确认的 ISSN 和收录、阅读篇数。`unlistedCount` 在应用状态筛选前统计符合条件的未收录期刊数。`status: "unlisted"` 可单独查看。未收录期刊不进入 `rows`、`counts` 或订阅流程。没有可用目录副本时不推断缺刊。用户点击“推荐到社区”后，仅将所选刊名和可选 ISSN 用于预填 GitHub 表单。

## S4 本地联调

[ToolRegistry](../src/modules/registryTypes.ts) 只提供快照、刷新与变更通知，工具页不读取原始安装数据。以下示例可用于 Node 测试。

```js
import { fixtureRegistry } from "./tests/helpers/registry.cjs";
const catalog = fixtureRegistry("previous", "offline", "remote");
const before = await catalog.snapshot("skills");
await catalog.refresh("manual");
const stale = await catalog.snapshot("skills");
await catalog.refresh("manual");
const updated = await catalog.snapshot("skills");
```

三次读取依次得到旧版、附带 `issue: "offline"` 的旧版和新版。`fixtureRegistry("empty")` 返回有效空集合，`fixtureRegistry("none")` 表示没有可用快照。两个工具页共用这些[测试样例](fixtures/tools/)，扫描仍由 S4 在本地完成。
