# 贡献与维护社区目录

## 通过 Issue 推荐或反馈

选择下列表单即可，无需开发环境。Issue 对外公开，请勿附带密钥、私有订阅链接、代理信息、本机路径、Agent 配置、文库记录或未经许可的全文。

| 入口                                                                                                | 必填信息                                 | 可补充的依据                             |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------- |
| [推荐期刊订阅源](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-journal.yml)    | 刊名、期刊官网、公开 Feed 地址、内容范围 | ISSN、专题、建议学科、官方订阅入口       |
| [推荐连接器或学术技能](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-tool.yml) | 类型、公开项目链接、学术用途             | 版本、许可、依赖、权限、已验证的 Agent   |
| [反馈目录问题](https://github.com/etShaw-zh/zotracer/issues/new?template=registry-problem.yml)      | 类型、资源 ID 或名称、实际问题           | 受影响的地址或版本、脱敏样例、可复现步骤 |

一本期刊有多个独立订阅范围时分别提交。`online-first` 表示在线优先，`current-issue` 表示最新一期，`all` 表示全部文章，`topic` 表示特定专题。请优先提供出版社的公开订阅入口。投稿不会触发抓取、订阅、安装或自动发布。

## 维护者审核

### 批量发现 OpenAlex 期刊候选

[导入工具](../scripts/registry/import-openalex.mjs)在维护者本地对照已审和待审期刊，向标准输出打印 JSON 差异表。没有 Feed 地址也可以开始。此步骤可选，社区投稿可直接进入[期刊与订阅源审核](#期刊与订阅源)。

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

### 期刊与订阅源

1. 将四项投稿信息整理成[样例所示的 JSON](fixtures/candidates/journal.json)。可另外提供 `issn`。核查官网、刊名变更、出版社、语言、出版状态与办刊范围。对照现有 `journalId`、`sourceId`、官方、优化及历史地址去重。独立内容范围各用一个来源 ID，只有核对过内容等价的地址才能合并。
2. 在仓库根目录用下面的命令试跑[离线候选助手](../scripts/registry/candidates.mjs)。第二个文件可省略，也可以是维护者自行保存的 OpenAlex Sources 查询结果。脚本不联网，不写正式目录。

   ```sh
   node scripts/registry/candidates.mjs registry/fixtures/candidates/journal.json registry/fixtures/candidates/openalex.json
   ```

   有 ISSN 时先校验校验位，再匹配 ISSN 或 ISSN-L。没有时按规范化后的完整刊名匹配。示例输出 `pending` 和教育学候选 `education`。同名结果全部保留，只映射词表中已核实的 OpenAlex 子领域。没有外部数据或候选为空时直接人工核对。将分类证据写入 `classificationBasis`，综合刊和专题按[学科约定](README.md#文件与身份)处理。

3. 按[收录标准](../doc/product-design-zhCN.md#45-期刊和订阅源的收录标准)和[实机复测说明](pilot-2026-12-22.md#如何复测)在隔离的 Zotero 中逐地址订阅和连续刷新。原始 XML 在本地回放成功仍须在线复核。核实标题、原文链接、标识稳定性及去重。记录日期、环境、版本、日期含义、各字段质量和文献雷达实际结果。适配地址还需验证文章修订与增量刷新。缺项照实标注，未达最低要求保留待审。
4. 参照[期刊样例](fixtures/journals/example-education.yaml)编写 `journals/<publisher>/<journalId>.yaml`。对照[期刊 Schema](schemas/journal.schema.json)检查首选地址、验证记录和学科引用。保留原有 ID，包括迁移出版社的情况。

### 连接器与学术技能

对照[连接器](fixtures/connector.yaml)或[技能](fixtures/skill.yaml)样例，核实学术用途、维护者、公开来源、项目内相对路径、许可、版本、Agent、任务、权限与依赖。用测试配置复验具体任务，写明验证时间与结果。同仓技能按路径区分。不得提交执行命令、本地安装路径或凭据。

可分发的安装包还需提供固定版本或提交、下载来源、安装方式和 SHA-256。缺少可信安装依据时省略 `artifact`，只提交可核实的介绍。由维护者核实实际下载内容与许可，目录构建只校验声明格式。

### 变更与撤回

- `pending` 不发布。确认正常后改为 `active`，部分可用时改为 `degraded` 并说明影响。工具还需列出 `affected`。
- 巡检和人工复测与 CI 分开。一次超时先排队复测。确认停用时用 `deprecated`，写明原因、复测依据和可用替代项。
- 撤回时保留 `withdrawn` 记录。订阅源只保留 `sourceId`、`scope`、`status`、`statusReason`。工具保留 ID、来源、必需的路径或匹配标识、状态和警示。删除对外推荐、下载、订阅等字段。不得复用 ID，亦不得删除用户已有的订阅或工具。

## 提交 PR

使用 Node.js 24 或更新版本，在仓库根目录执行 `npm ci` 安装依赖，再运行以下离线检查。

```sh
node --test tests/registry-*.test.cjs
npm run build:registry
npm run build:site
```

只提交相关 YAML、脱敏样例和必要的测试。不要把 `dist/`、候选查询结果或真实用户数据加入提交。PR 说明可以直接使用下列清单。

- [ ] 关联 Issue、资源 ID、变更范围、公开来源及审核依据。
- [ ] 说明新增、修订、停用或撤回的原因，列出与旧版本的差异。
- [ ] 期刊附输入样例和预期字段。工具列出版本、许可、权限及依赖变化。
- [ ] 附离线校验结果和人工复测环境、日期、结论及仍有的限制。

[PR 校验](../.github/workflows/ci.yml)会对照目标提交中的目录，检测身份变更和撤回项恢复。合并前由维护者复核。详情见[构建、发布与回退](README.md#构建发布与回退)。
