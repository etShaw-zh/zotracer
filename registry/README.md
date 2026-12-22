# ZoTracer 社区资源目录

这里维护期刊雷达、连接器和学术技能页面共用的公开数据。正式资源初始为空。

## 文件与身份

| 正式数据路径                            | 标识约定                                                                                           | 离线示例                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `journals/<publisher>/<journalId>.yaml` | 一本期刊一个文件。每个独立内容范围使用一个 `sourceId`，官方地址、适配地址和查证过的旧地址共用该 ID | [同刊多源](fixtures/journals/example-education.yaml)、[综合刊专题](fixtures/journals/example-multidisciplinary.yaml) |
| `connectors/<id>.yaml`                  | 一个 MCP 项目一项。可选 `target` 仅为公开包标识或静态 HTTPS 端点，用于本地匹配                     | [连接器](fixtures/connector.yaml)                                                                                    |
| `skills/<id>.yaml`                      | 一个技能一项。`source` 和 `resourcePath` 区分同仓技能，根目录用 `.` 表示                           | [学术技能](fixtures/skill.yaml)                                                                                      |

`fixtures/` 中的域名、验证结果和校验值均为合成数据，禁止发布或安装。`example-conflict.yaml` 故意与同刊多源样例共用一个历史地址，测试应报告冲突。

[学科与方向词表](taxonomy/disciplines.yaml)采用 CRDC-FOR 2020 v2.0。`classification.primary` 和 `secondary` 只能指向二级学科，[研究方向](taxonomy/topics.yaml)可关联多个学科。独立专题可以完整覆盖期刊分类。工具引用[任务](taxonomy/tasks.yaml)和[客户端](taxonomy/agents.yaml) ID。收录前按[产品设计](../doc/product-design-zhCN.md#45-期刊和订阅源的收录标准)人工核对来源与兼容性。

## 离线校验

在仓库根目录使用 Node.js 24 或更新版本运行以下测试。

```sh
node --test tests/registry-*.test.cjs
```

[目录读取器](../scripts/registry/catalog.mjs)只从三类正式目录及公共词表读取 YAML，先用 [JSON Schema](schemas/) 校验，再核对跨文件引用与地址。`readCatalog()` 返回待分发数据，不写文件，不请求网络。`readCatalog(root, previous)` 可与上次审核的快照对照。保留停用、撤回记录以防 ID 复用。未传入历史快照时只能校验当前版本。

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
