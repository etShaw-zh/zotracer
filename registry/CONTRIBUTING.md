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
