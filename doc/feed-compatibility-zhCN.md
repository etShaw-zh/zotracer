# Zotero 原生 Feed 兼容性记录

2026-12-22 在独立空文库中完成 [S0.4 原生接口验证](development-plan-zhCN.md#s0-统一-dashboard-页面与活动视图)和 [S2 订阅与日报联调](#s2-订阅与日报联调)。S0 使用本地测试源，S2 使用打包插件和两个公开期刊源。

**订阅已创建，首次刷新仍可能失败。** S0 的测试服务器首次返回 HTTP 503 和 HTML 时，`await feed.updateFeed()` 正常返回，`feed.lastCheckError` 为 `Processing failed`，订阅仍在。S2 提示“已订阅，更新失败”，仅重试刷新。

## 支持矩阵

| 运行环境                                                 | 枚举、按 URL 回读 | 创建、同址查重 | 首刷、重复刷新、失败恢复 | 移除   | S2 建议                                         |
| -------------------------------------------------------- | ----------------- | -------------- | ------------------------ | ------ | ----------------------------------------------- |
| Zotero 10.0.11，Build 20261216160235，macOS 26.6.2 arm64 | 通过              | 通过           | 通过                     | 通过   | 启动时检查接口可用性，作为原生写入首个试点      |
| Zotero 11.0，Build 20261221135807，macOS arm64           | 通过              | 通过           | 通过                     | 未实测 | 支持原生订阅，复用已核验的等价地址              |
| Zotero 7、8、9，其他 10.x 版本，以及其他系统             | 未实测            | 未实测         | 未实测                   | 未实测 | 保留复制地址，由用户在 Zotero 通过 URL 新建订阅 |

S0 测试插件使用原生对象，拥有独立测试文库的读写权限和访问回环地址的权限。关闭本地 HTTP 服务、本地 API、自动同步及自动更新后测试仍通过，无需 Zotero 账号、API 密钥、MCP 或直接操作 SQLite。S2 补测真实出版社和跨窗口并发。地址别名冲突和权限错误由单元测试模拟，尚未在受限文件权限、代理认证或远程同步环境中实测。

### Zotero 11 与等价地址回归

2026-12-23 在 macOS 的 Zotero 11.0 中加载打包插件和 100 本期刊的目录，按下节命令复测双窗口订阅、原生定位、首刷失败后重试和本地日报。重试保留订阅 ID。macOS 的 11.x 正式版同时检查原生接口，11.0.1 和 11.1 仅用模拟接口覆盖，预发布版本保留手动入口。

构建插件后，运行 `node scripts/registry/pilot-zotero.mjs --subscription-duplicates`。脚本在隔离空文库用回环地址提供两篇样文，刷新后将临时订阅的地址分别改为 IJCSCL 历史地址和官方地址。仅有历史地址时，一键订阅返回已有记录。主动创建第二条临时订阅时，两次原生刷新读取相同 GUID，原订阅保有 2 条，第二条检查成功但有 0 条。期刊雷达提示疑似重复，指向有条目的订阅并保留两个查看入口。此项离线复测不依赖出版社实时内容。

## S2 订阅与日报联调

在上表首行环境下，使用 ZoTracer 2.3.0 本地构建和随包目录的 40 条记录。先构建插件，再在仓库根目录运行[隔离启动脚本](../scripts/registry/pilot-zotero.mjs)。脚本需要访问两本期刊的公开源。

```sh
npm run build
node scripts/registry/pilot-zotero.mjs --subscriptions npj-science-of-learning-all springer-10639-all
```

脚本为独立 Zotero 进程新建临时主目录、配置和空文库，关闭自动同步和目录自动更新。[联调脚本](../scripts/registry/subscription-probe.mjs)在校验临时目录和随机标记后打开两个 Dashboard，使用手动、本地模式，不调用 AI。脚本只随测试进程加载。

1. 第一个窗口从文献雷达空态点击“查找期刊”，第二个从侧栏进入期刊雷达。两边同时订阅 _npj Science of Learning_，Zotero 只创建了 1 条订阅，首次刷新成功。两个窗口均显示“在 Zotero 查看”，点击后主窗口定位到对应的订阅 ID。
2. 选源为全部订阅时，创建后设置保持不变，日报历史为空。主动运行一次本地扫描，读取 1 个源的 8 条记录，8 条进入筛选，生成 1 条推荐。
3. 将选源限定为第一本期刊。订阅 _Education and Information Technologies_ 时，测试进程仅拦截该 URL 的首次更新请求，随后移除拦截。订阅总数为 2，第二个源返回 `refresh-failed` 和 `excluded`。点击“重试更新”后，两个窗口均恢复可查看状态，错误清除，订阅 ID 和总数不变。
4. 再次手动运行本地扫描，设置未变，只读取第一个源的 8 条记录。新订阅未被加入指定来源。

在命令输出的临时目录中检查 `report.json`。通过时 `complete` 和 `subscriptions.retryPreservedId` 均为 `true`，`subscriptions.stage` 为 `verified`。条目数与推荐数会随公开源变化，复测关注是否有条目进入筛选、是否生成本地推荐及两次扫描的来源范围。

## S3.7 原生刷新接入试验

**结论。** 2026-12-22，在 macOS 26.6.2 arm64、Zotero 10.0.11（Build 20261216160235）、ZoTracer 2.3.0 本地构建上，临时探针能在原生保存前修正合成 RSS，正常刷新只有一次上游请求。但同址竞争会把修正交给错误的读取器，默认本机端点也无法提供 Feed。**正式插件保留官方直订，不启用共享解析器钩子或本机订阅地址。** S3.12 已在文献雷达中验证按来源补充可核实的字段。暂不承诺修改原生条目。

### 在线对照

使用独立空文库和内置目录。只运行 Zotero 原生刷新和插件匿名预览，未在真实出版商流量上安装试验钩子。下表记录同一次运行，文章数会随时间变化。预览最多展示 5 篇。

| 官方来源                                                 | 两次原生刷新 | 匿名预览     | 原生条目和文献雷达的字段                         | 后续选择                                                                               |
| -------------------------------------------------------- | ------------ | ------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Frontiers in Computer Science                            | 20 → 20      | 5 篇均有日期 | 作者、摘要各 20 篇，日期、DOI、刊名各 0 篇       | 官方直订。可在雷达中验证链接提取 DOI、目录补刊名。日期需要取得文章级原始字段           |
| Education and Information Technologies（Springer 10639） | 20 → 20      | 0 篇         | 20 篇有日期。独立作者、摘要、DOI 和刊名均为 0 篇 | 官方直订。只补可核实字段。匿名预览失败不能推断无订阅权限，不能仅凭已丢失的摘要恢复正文 |
| npj Science of Learning                                  | 8 → 8        | 5 篇         | 作者、日期、摘要或简介、DOI、刊名各 8 篇         | 保持官方直订，不启用修正                                                               |

三源在两次刷新中均无重复，GUID 对应的原生 ID 稳定。雷达读取 48 篇，标题和链接一致，未读数不变。本轮没有测试机构登录、代理、全文授权或其他系统。

### 在同一订阅上回放

[启动器](../scripts/registry/pilot-zotero.mjs)仅在 `--local-adapters` 模式下把[试验代码](../scripts/registry/local-adapter-probe.mjs)打包到临时扩展。它校验临时主目录、配置目录、数据目录和随机标记，关闭同步与外网访问，固定使用[合成样例](../services/feeds/fixtures/pilot.mjs)。本机随机端口模拟上游，地址在两次启动间不变。预览复用匿名选项和解析逻辑，仅替换传输目标。正式 XPI 不包含试验钩子。

1. **原生基线。** 建立三个来源，每源标记一篇已读。记录 URL、订阅文库 ID、文章 GUID、原生 ID、条目键、已读状态和雷达字段。冷启动后按 Zotero 自身的调度顺序先等待 `feed.waitForDataLoad("item")`，再调用 `updateFeed()`，避免已存在条目的 `itemData` 尚未加载。
2. **修正与恢复。** 在目标订阅的 `feed/statusChanged` 开始时，临时接入内部 `FeedProcessor.prototype.parseAsync`。匹配一次后立即还原原型，只在该处理器上读取响应副本。通过[共享解析器](../services/feeds/render.mjs)校验和规范化字段，保留原始 GUID。失败时仍能交还未消费的响应。独立服务的 `urn:zotracer:` 命名空间不用于此路径。
3. **重复与增量。** 正常修正、重复刷新、卸载并重新注册探针后改题新增三轮，两个目标源各收到 3 次通知、处理 3 份响应，npj 为 0。Springer 两篇中恢复 1 条摘要、1 个 DOI 和 2 条刊名及电子 ISSN，作者保持缺失。Frontiers 一篇恢复日期、DOI、刊名和电子 ISSN。两个来源分别改题并新增一篇，三源总数从 4 变为 6。用原生条目和雷达分别核对字段，旧条目的标识与已读状态不变，新增条目未读。
4. **停用与再次启动。** 移除观察器后刷新，再将临时配置中的 XPI 副本移出扩展目录，用同一试验数据启动无 ZoTracer 的第二个无界面进程。三份订阅均可继续刷新，6 篇条目和已读标记保留。上游缺失的修正字段回到原生结果。这里验证了探针重挂与无插件恢复，未验证正式 XPI 跨版本升级。

### 阻止上线的两个反例

- **同一 URL 不能唯一指向一次刷新。** 在原生刷新通知与订阅读取器创建之间，额外创建一个读取同 URL 的 `Zotero.FeedReader`。先到的读取器得到了 DOI，真正的 Frontiers 订阅保持未修正。即使严格核对 URL、订阅正在更新并在匹配后立即还原共享方法，仍不能证明调用者身份。只有取得绑定到具体订阅与请求的可靠接入点并通过竞争回归，才能重新考虑原生修正。
- **默认本机端点拒绝读取。** 在独立随机回环端口仅注册合成 XML 的 GET 路径，交由 `Zotero.Server.handleRequest` 处理。一次 `FeedReader` 读取观察到 10 次请求及端点构造，处理函数进入 0 次，解析失败。没有开启浏览器访问豁免、添加特权请求头或修改用户的 Connector 服务。这一结果只适用于本次同进程默认处理路径。独立回环服务器可以正常回放。端点未通过首项检查，未创建此类订阅，端口迁移、跨设备同步与无插件设备恢复仍未验证。

### 复测与报告

```sh
npm run build
node --test tests/registry-zotero.test.cjs tests/feed-adapters.test.cjs tests/feed-service.test.cjs
node scripts/registry/pilot-zotero.mjs --local-adapters
```

两轮报告分别为打印的临时目录中的 `report.json` 和 `restart.json`。两份 `complete` 均为 `true` 且 `localAdapters.stage` 为 `verified` 表示复现了试验，包含上述竞争反例。`sameURL.competitorAdapted` 和 `sameURL.subscriptionStayedRaw` 应同时为真。检查 `endpoint.served` 和 `endpoint.parsed` 判断端点是否可用。每源请求数包括 1 次预览和 6 次刷新（原生、修正、重复、修订、停用、无插件）。Frontiers 另有同址对照的 2 次请求，最终累计为 9 / 7 / 7。仅使用合成数据的回放报告包含条目值。

另行运行在线对照时只使用公开来源，报告仅含统计和状态。此命令不启用本地适配探针。

```sh
node scripts/registry/pilot-zotero.mjs --catalog frontiers-in-computer-science-all springer-10639-all npj-science-of-learning-all
```

## S3.12 仅在文献雷达补充字段

2026-12-23 在 macOS、Zotero 10.0.11、ZoTracer 2.3.0 本地构建上运行[隔离探针](../scripts/registry/radar-adapter-probe.mjs)。使用临时配置和空文库，关闭自动同步和目录更新。将 S3.11 本地构建的规则写入临时配置，实际插件按内置期刊分片摘要校验规则。未访问用户文库，未部署公网规则。

在当前普通网络下，对每刊官方地址连续执行两轮 Zotero 原生刷新。每轮都对比关闭、开启、再关闭补充时的雷达扫描。下表是每轮含对应字段的文章数，两轮计数相同。

| 来源及读取方式                                                             | 篇数 | 作者 | 摘要 | 日期 | DOI | 刊名 | ISSN |
| -------------------------------------------------------------------------- | ---: | ---: | ---: | ---: | --: | ---: | ---: |
| Frontiers in Psychology · 原生和关闭补充时                                 |   20 |   20 |   20 |    0 |   0 |    0 |    0 |
| Frontiers in Psychology · 开启补充后                                       |   20 |   20 |   20 |   20 |  20 |   20 |   20 |
| Education and Information Technologies（Springer 10639）· 原生和关闭补充时 |   20 |    0 |    0 |   20 |   0 |    0 |    0 |
| Springer 10639 · 开启补充后，匿名访问受限                                  |   20 |    0 |    0 |   20 |   0 |    0 |    0 |

- 两刊的标题和原文链接均与原生条目一致，卷、期和页码均为空。原生条目 ID、键、GUID、已读状态和订阅地址保持不变。两轮无重复，关闭后雷达字段与关闭前的原生基线一致。
- Frontiers 可用本机快照补充，Springer 的匿名检测为 `access`，原生更新成功。第二轮可复用快照或退避记录，轮数不代表额外请求次数。**获授权机构网络未验证**，不能从预览结果推断订阅权限。其他来源不沿用这两刊的实测结论。
- 另用[双窗口订阅流程](#s2-订阅与日报联调)复测手动选源和首刷失败。两窗口同址只创建一个订阅。第二本首次刷新受控失败后重试成功，订阅 ID 未变。手动选源仍只扫描第一本的 8 篇。
- [独立合成回放](../scripts/registry/adapter-probe.mjs)首日 3 篇，修订后次日共有 5 篇，新增 2 篇。另用[雷达补充测试](../tests/local-feed-adaptation.test.cjs)核对同一原生条目补入 DOI、改题和关闭后的去重。实际公开源的文章未经人为修订。

```sh
npm run build
node scripts/registry/pilot-zotero.mjs --radar-adapters
node scripts/registry/pilot-zotero.mjs --adapters
```

## S3.14 分批验收

2026-12-23，在 macOS 26.6.2 arm64、Zotero 10.0.11、ZoTracer 2.3.0 本地构建完成[逐刊实测与复测记录](../registry/pilot-s3-14.md)。在独立配置中连续刷新 11 个官方源，每轮 202 条。原生订阅写入范围沿用上表。以下为本次本地验证范围，公网规则尚未部署。

| 能力             | 本轮结果                                                                                                                     | 停止或回退                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 文献雷达字段补充 | [首批五刊](../registry/rss-release.json)的 100 篇全部补齐日期、DOI、刊名和电子 ISSN。Springer 10639 受限，保留官方原生 20 条 | 取消期刊详情中的“仅在文献雷达中补充缺失字段”。规则撤回会清除受影响的详情预览，后续扫描沿用原生字段，旧日报保留 |
| 官方直订与预览   | 两个 OJS RSS2、两个 OJS Atom 和 npj 共 82 条。npj 两次预览均未读到文章，原生仍读到 8 条                                      | 保留 Zotero 原生刷新。预览失败时到期刊官网核实访问权限。无法一键订阅时复制官方地址手动添加                     |
| 期刊雷达推荐     | 合成文库按 DOI 去重后命中 2 篇。两个窗口验证推荐开关、逐源选择、重扫工具和离线规则切换                                       | 在“偏好设置 → 更新 → 社区资源目录”关闭“根据文库推荐期刊”。保留订阅、字段补充和日报选源                         |

仅复核了普通网络下的公开源。不要把机构凭据、代理配置或登录令牌交给适配器。不同版本、系统和授权网络需另行验证。目录、规则与文库推荐可分别回退，无需迁移现有订阅。

## 实测过程与判定

| 操作                             | 原生调用                                                                                              | 观察结果                                                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 枚举与查重                       | `Zotero.Feeds.getAll()`、`getByURL(url)`、`existsByURL(url)`                                          | 开始时为空，两个地址各自创建前均未命中                                                                                                                               |
| 传入无效 URL                     | `new Zotero.Feed({ name, url: "not-an-http-url" })`                                                   | 构造时抛出 `Invalid feed URL`，无新增订阅                                                                                                                            |
| 创建                             | `const feed = new Zotero.Feed({ name, url })` 后 `await feed.saveTx()`                                | 仅传名称和 URL 即可创建。按 URL 回读与 `Zotero.Feeds.get(feed.libraryID)` 一致，尚无 `lastCheck`                                                                     |
| 正常刷新两次                     | 每次 `await feed.updateFeed()`，再 `await Zotero.FeedItems.getAll(feed.libraryID, true, false, true)` | 两次均为 1 条未读，条目 ID 不变。用 `Zotero.Items.getAsync(id)` 核对标题为 `S0 fixture`、GUID 为 `s0-feed-item`。有 `lastCheck` 和 `lastUpdate`，无 `lastCheckError` |
| 同址重复创建                     | 用另一名称、完全相同的 URL 再调用 `saveTx()`                                                          | 抛出 `Feed for URL already exists`，原订阅仍为唯一一条，原文库 ID 不变                                                                                               |
| 移除第一份测试订阅               | `await feed.erase()` 后重新枚举并按原 URL 检查                                                        | 数量归零，URL 不再命中                                                                                                                                               |
| 创建第二份订阅，首次刷新返回 503 | 换用 `/recover.xml`，创建成功后调用 `updateFeed()`                                                    | 有 `lastCheck`、无 `lastUpdate`，记录错误，0 条。未抛异常，按 URL 仍能回读                                                                                           |
| 复用第二份订阅重试，再移除       | 原对象再次 `updateFeed()`，检查结果后 `erase()`                                                       | HTTP 200，文库 ID 不变，错误清除，1 条未读。移除后数量归零                                                                                                           |

**接入时的边界**

1. 先用 [readSubscriptionSources()](../src/modules/subscriptions.ts) 检查 `issues`、URL 和等价地址。元数据缺失、存在歧义或接口不可用时，显示状态未知并提供手动路径。原生的同址检查只验证了完全相同的 URL。
2. 保存成功、报错或超时后都要回读。若已存在，复用原订阅。无法确认结果时先让用户重新检查，不盲目重建。原生异常可能包含完整 URL，不在诊断中记录私人订阅地址。
3. 刷新同时处理异常和 `lastCheckError`。单凭没有新条目或没有 `lastUpdate` 无法区分失败和空源。测试中移除订阅仅用于清理明确由探针创建的对象。产品刷新失败或回退均应保留用户订阅。

## 隔离复测方法

每次在系统临时目录新建一个私有目录，下设空的 `profile`、`data` 和测试插件目录。使用临时插件的 `bootstrap.js`，仅在 `startup()` 中等待 `Zotero.initializationPromise` 后运行上表步骤。插件的 `manifest.json` 使用独立 ID。在 `profile/extensions/<插件 ID>` 文本文件写入测试插件目录的绝对路径。仅在这个临时配置里使用开发脚手架的插件加载和跳过首次安装设置。

以 `-headless -no-remote -profile <临时 profile 绝对路径> -datadir <临时 data 绝对路径>` 启动独立进程。测试时同时在临时 `user.js` 设定相同的 `extensions.zotero.dataDir` 和 `extensions.zotero.useDataDir=true`，并写入随机标记。**任何写入或退出操作前**核对 `Zotero.Profile.dir`、系统 `ProfD`、`Zotero.DataDirectory.dir`、`Zotero.forceDataDir` 与标记。任一不符立即停止。移除前再次核对本轮新建对象的文库 ID 和本机 URL。只退出这个临时进程。

以下 Python 3 样例仅提供测试源，不会启动 Zotero。使用输出的本机地址依次拼接 `/feed.xml` 与 `/recover.xml`。按表中顺序测试，移除第一份订阅后再测第二份。预期请求依次返回 200、200、503、200。每轮重启样例以重置计数。

```python
from http.server import BaseHTTPRequestHandler, HTTPServer

rss = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Local S0</title>
<link>http://127.0.0.1/</link><description>Local test</description>
<item><title>S0 fixture</title><link>http://127.0.0.1/item</link>
<guid isPermaLink="false">s0-feed-item</guid><description>One abstract</description>
<pubDate>Tue, 22 Dec 2026 01:00:00 GMT</pubDate></item></channel></rss>"""


class Fixture(BaseHTTPRequestHandler):
    recovering = False

    def do_GET(self):
        if self.path not in ("/feed.xml", "/recover.xml"):
            return self.send_error(404)
        fail = self.path == "/recover.xml" and not Fixture.recovering
        if fail:
            Fixture.recovering = True
        body = b"<html>Unavailable</html>" if fail else rss
        self.send_response(503 if fail else 200)
        self.send_header("Content-Type", "text/html" if fail else "application/rss+xml; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


with HTTPServer(("127.0.0.1", 0), Fixture) as server:
    print(f"http://127.0.0.1:{server.server_port}", flush=True)
    server.serve_forever()
```
