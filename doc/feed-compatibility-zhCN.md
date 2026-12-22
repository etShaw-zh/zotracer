# Zotero 原生 Feed 兼容性记录

2026-12-22 在独立空文库中完成 [S0.4 原生接口验证](development-plan-zhCN.md#s0-统一-dashboard-页面与活动视图)和 [S2 订阅与日报联调](#s2-订阅与日报联调)。S0 使用本地测试源，S2 使用打包插件和两个公开期刊源。

**订阅已创建，首次刷新仍可能失败。** S0 的测试服务器首次返回 HTTP 503 和 HTML 时，`await feed.updateFeed()` 正常返回，`feed.lastCheckError` 为 `Processing failed`，订阅仍在。S2 提示“已订阅，更新失败”，仅重试刷新。

## 支持矩阵

| 运行环境                                                 | 枚举、按 URL 回读 | 创建、同址查重 | 首刷、重复刷新、失败恢复 | 移除   | S2 建议                                         |
| -------------------------------------------------------- | ----------------- | -------------- | ------------------------ | ------ | ----------------------------------------------- |
| Zotero 10.0.11，Build 20261216160235，macOS 26.6.2 arm64 | 通过              | 通过           | 通过                     | 通过   | 启动时检查接口可用性，作为原生写入首个试点      |
| Zotero 7、8、9，其他 10.x 版本，以及其他系统             | 未实测            | 未实测         | 未实测                   | 未实测 | 保留复制地址，由用户在 Zotero 通过 URL 新建订阅 |

S0 测试插件使用原生对象，拥有独立测试文库的读写权限和访问回环地址的权限。关闭本地 HTTP 服务、本地 API、自动同步及自动更新后测试仍通过，无需 Zotero 账号、API 密钥、MCP 或直接操作 SQLite。S2 补测真实出版社和跨窗口并发。地址别名冲突和权限错误由单元测试模拟，尚未在受限文件权限、代理认证或远程同步环境中实测。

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
