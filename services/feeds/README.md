# 期刊 RSS 适配服务

这个独立的 Node.js 服务把登记过的出版社 RSS 转成 Zotero 能识别的 RSS 2.0。**当前仅完成本地试点。** 目录仍分发官方地址，没有发布社区适配地址。使用此服务无需 Zotero 账号、API 密钥、AI 或统计服务。

## 与插件试点的区别

[S3.14 验收记录](../../registry/pilot-s3-14.md)列出各平台的验证版本、字段变化和开放范围。服务端回放、Zotero 原生刷新和插件匿名访问分别记录。服务端转换成功只证明该输入可被解析。登录跳转、权限不足或原文身份不明的来源须单独复核，禁止代传 Cookie 或机构凭据。

- **验证插件。** 直接订阅官方源，无需启动此服务。支持的来源可以在期刊详情勾选“仅在文献雷达中补充缺失字段”。插件沿用官方条目和已读状态，额外请求来自用户本机。取消勾选或收到模板撤回后，下次扫描沿用原生字段。原有日报保留。
- **验证推荐。** 期刊雷达在本机统计个人文库和近 90 天阅读篇数。可在“偏好设置 → 更新 → 社区资源目录”关闭“根据文库推荐期刊”。切换推荐不会增删订阅或更改字段补充设置。
- **验证独立服务。** 仅在隔离配置使用下文路径。服务输出独立 GUID，添加地址会产生另一份订阅。测试结束后停止本地进程，在测试配置切回官方地址对应的订阅。不要把回环地址、临时订阅或试点缓存带入用户文库。

## 本地运行

在仓库根目录使用 Node.js 24 或以上版本。首次安装依赖后，运行测试并单独构建服务。

```sh
npm ci
node --test tests/feed-*.test.cjs tests/registry-adapters.test.cjs
npm run build:feeds
FEED_CACHE_DIR="$(mktemp -d)" node dist/feeds/server.cjs
```

临时目录适合试跑。重启测试或部署时指定同一个绝对路径，确保只有运行服务的用户能读写。服务默认监听 `127.0.0.1:8788`，可用 `FEED_PORT` 改端口。另开终端检查健康状态并拉取单个期刊。首次拉取会向出版社发起公开请求。

```sh
curl --fail --silent --show-error http://127.0.0.1:8788/healthz
curl --fail --show-error --dump-header - --output /dev/null http://127.0.0.1:8788/feeds/frontiers-in-computer-science-all.xml
```

| 已登记期刊                           | 稳定路径                                              |
| ------------------------------------ | ----------------------------------------------------- |
| Frontiers in Computer Science        | `/feeds/frontiers-in-computer-science-all.xml`        |
| Frontiers in Artificial Intelligence | `/feeds/frontiers-in-artificial-intelligence-all.xml` |
| Frontiers in Robotics and AI         | `/feeds/frontiers-in-robotics-and-ai-all.xml`         |
| Frontiers in Virtual Reality         | `/feeds/frontiers-in-virtual-reality-all.xml`         |

仅接受 GET。额外查询参数、未知 ID 和任意上游地址均不匹配。健康检查只读本机状态，不触发上游请求，也不改变目录审核结论。未使用过的源显示 `empty`。监控应检查各源的 `state`、`error`、`fetchedAt` 和 `retryAt`，仅看健康检查的 HTTP 200 无法判断来源可用性。

## 字段和标识

S3.10 将[字段转换](../../src/modules/feeds/normalize.ts)与[RSS 序列化](render.mjs)分开。独立服务和隔离试验共用[声明式模板](../../registry/adapters/)与[脱敏样例](fixtures/)。服务构建时把本地规则打包进产物，不从网络加载规则。社区维护见[模板审核](../../registry/CONTRIBUTING.md#声明式适配模板)和[本机解析试点](../../registry/adapter-pilot.md)。

[来源表](sources.mjs)独立于客户端的远程目录。登记的 sourceId、官方地址、刊名、主页和电子 ISSN 由[适配测试](../../tests/feed-adapters.test.cjs)与仓库目录核对。新增期刊须复核字段、授权范围和原文链接，并在服务端显式登记。客户端不能上传规则或指定待抓取 URL。[插件发布清单](../../registry/rss-release.json)仅控制 Pages 分发的规则绑定。例如，Frontiers in Psychology 进入首批插件清单后，独立服务仍只有上表中的四条路径。

- [Frontiers](../../registry/adapters/frontiers-rss.json) 校验频道和文章 URL 中的期刊代码，从与 GUID 一致的文章地址提取 DOI。读取每个条目的小写 `pubdate`，保留发表日，输出 GMT 当日零点的 `pubDate`。不使用频道生成时间。
- [Springer](../../registry/adapters/springer-rss.json) 解析嵌套的摘要段落，核对期刊 ID、文章链接及 GUID 中的 DOI。官方检索地址在服务端返回 303 并转到身份服务，保留本地回放，未注册请求路径。
- [共用解析器](../../src/modules/feeds/rss.ts)拒绝 DTD、过深结构、重复标识和缺少关键字段的响应。按顺序保留独立作者元素，缺失时识别 Dublin Core 的 creator。摘要优先取 description，缺失时识别 RSS content 模块的 encoded。只输出纯文本，去掉脚本、样式和跟踪图片。每份输入最多 4 MiB、200 篇，每个字段最多 65,536 个 UTF-16 代码单元，XML 最多 50,000 个元素、32 层。
- [输出规则](normalize.mjs)用 `dc:creator` 分列作者，用 `dc:identifier` 标记 DOI，用 PRISM 2.0 的 `publicationName` 和 `issn` 标记经目录核对的刊名和电子 ISSN。缺失字段保持缺失，不抓取论文全文、推测作者或生成摘要。
- 固定订阅路径只取决于 sourceId。条目 GUID 使用 `urn:zotracer:<sourceId>:<原始 GUID 的 SHA-256 十六进制值>`，避免与 Zotero 中的官方版冲突。标题、日期、摘要、顺序与适配器版本不参与。出版社更换 GUID 时需要单独复核，不能靠相似标题合并。

## 出处与使用范围

Frontiers 对列明的期刊和文章元数据采用 CC0。文章内容另有署名、原始出版者及第三方材料等要求，详见 [Frontiers 使用条款](https://www.frontiersin.org/legal/terms-and-conditions)。本试点保留原作者顺序和原文链接，逐条标出 Frontiers、原始 RSS 地址和刊名，并在频道中标明由 ZoTracer 转换。不把元数据许可推及全部摘要。公开部署前还要核对收录文章的实际许可、署名和变更说明，无法确认的内容暂不分发。Springer 和 npj 样例只做本地验证。

## 缓存和失败处理

[运行层](service.mjs)按需拉取固定 HTTPS 地址，不转发请求者的 Cookie、认证信息或任意请求头，不跟随重定向。同一源共享正在进行的更新。单进程最多 64 个入站连接、4 个并发更新。每次下载限 10 秒，解码前的声明长度、解压后输入和输出各限 4 MiB。网络失败或上游 500、502、503、504 且没有有效等待提示时，延迟 250 毫秒再尝试一次。其余错误不立即重试。按源从 1 分钟指数退避至 60 分钟，尊重更长的 Retry-After，最多 24 小时。

| 上次成功获取距今       | 响应                                                      |
| ---------------------- | --------------------------------------------------------- |
| 少于 1 小时            | 直接返回缓存，标记 `fresh`                                |
| 1 小时至不足 24 小时   | 优先更新。失败、退避或并发已满时返回 `stale` 和原时间     |
| 无有效缓存或满 24 小时 | 不能取得新内容时返回 503 和 Retry-After，避免把错误当空刊 |

成功响应的 `X-Feed-Status` 和 `X-Feed-Fetched-At` 分别标明状态和 UTC 时间。缓存按源原子替换，随成功内容持久化失败和退避状态。重启会检查来源配置、时间与校验值。损坏文件不参与响应。写盘失败时内存仍可服务，健康检查报告 `cache-write`。服务不记录完整请求 URL 或订阅者清单。

## 实机验收

[试点记录](pilot-2026-12-22.md)包含真实样本的字段对照和限制。以下命令在装有 Zotero 10.0.11 的 macOS 上用全新临时主目录、文库和本地 HTTP 样例复测。[启动器](../../scripts/registry/pilot-zotero.mjs)会核对隔离标记及实际数据目录。

```sh
npm run build
node scripts/registry/pilot-zotero.mjs --adapters
```

命令打印临时报告路径。检查 `complete`、`adapters.stage` 和 `adapters.changedWithoutDOI`。只有固定[合成样例](fixtures/pilot.mjs)会输出逐篇字段。通过 `--replay` 复核授权的实测 XML 时，使用同批原文和适配输出分别订阅，记录汇总值。不要把真实摘要、临时配置和缓存加入仓库。

## 部署、发布和回退

下列步骤仅供单独评审服务部署时参考。插件端按[社区规则流程](../../registry/README.md#适配规则的发布与回退)更新或撤回模板。已构建的独立服务不读取在线撤回记录，维护者需另行停用受影响的路由并复核构建产物。

1. 试点采用单个 Node.js 24 进程和本地持久磁盘，避免多实例重复抓取和缓存竞争。使用独立的低权限账号、私有缓存目录及进程管理器。复制构建好的 `dist/feeds/server.cjs`，设置 `FEED_CACHE_DIR` 并启动。保存每一版构建产物、许可证和对应源码。站点、统计服务和插件不加载运行时代码。
2. 通过 HTTPS 反向代理仅公开登记的订阅路径。保留 503、Retry-After 及缓存时间响应头，限制访问频率。仅在内网使用 /healthz。避免在代理日志中长期保留 IP 与源标识。部署前按出版社条款核对再分发许可及请求频率。一次预览或更新会让服务看到请求者的 IP 和源标识，插件不附加文库、笔记、订阅清单或研究画像。
3. 从部署环境验证首次取源、再次读取、重启恢复和过期报错，再用实际 HTTPS 地址完成 Zotero 的两次刷新、增量和跨日测试。服务可用后另走[目录评审](../../registry/README.md)，提交同一 sourceId 下的 adaptedUrl、字段覆盖、验证平台与时间、反馈入口。保留官方地址和已有订阅。禁止把回环地址写入公开目录。
4. 更新规则时保持域名、路径和文章标识不变。先在独立端口和独立缓存目录复核新版本，再切换代理。需回退时把流量切回上一份已验证的构建及其缓存。问题仅影响单刊时，先把目录推荐切回可用的官方源，保留适配地址用于识别既有订阅。必要时移除故障路由并重新部署。不得自动删除、迁移用户订阅或返回虚假的空列表。
