# S3.10 本机解析试点

**试点范围。** 2026-12-23 在 macOS 26.6.2、Zotero 10.0.11、Node.js 24.13.1 上验证。两套 [JSON 模板](adapters/)共覆盖六个已审来源。输入为已取得的官方 XML 和可信目录中的来源信息。解析器离线返回字段和原 GUID。此阶段没有向正式插件挂载刷新钩子，没有改写订阅和原生条目，也没有发布在线规则。

## 来源与字段依据

| 模板                                            | 适用来源                                                                                                                                                   | 日期、身份和字段                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [frontiers-rss](adapters/frontiers-rss.json) v1 | Frontiers in Computer Science（`fcomp`）、Artificial Intelligence（`frai`）、Robotics and AI（`frobt`）、Virtual Reality（`frvir`）、Psychology（`fpsyg`） | 取文章级小写 `pubdate`，按在线发表日解析。频道的 `pubDate` 是生成时间。要求文章链接与 GUID 一致，并核对 DOI 刊码。按原顺序保留作者。     |
| [springer-rss](adapters/springer-rss.json) v1   | Education and Information Technologies，期刊 ID `10639`                                                                                                    | 取文章级 `pubDate`，按在线发表日解析。核对检索地址、频道与文章 DOI 的期刊编号。嵌套段落转成纯文本。保留无 DOI 的不透明标识，不补造作者。 |

日期含义以已审绑定为限，保留出版社的日历日，不用本地时区、抓取时间或更新日代替。刊名和电子 ISSN 来自已审核目录。缺少的卷、期、页码继续留空。

- 前四种 Frontiers 期刊和 Springer 的原始字段表现见[独立服务试点](../services/feeds/pilot-2026-12-22.md)和[逐刊样本](pilot-2026-12-22.md#逐刊样本)。Springer 的匿名预览限制仍然存在。npj 使用官方结果，未绑定模板。
- [Frontiers in Psychology](discovery-pilot.md) 的公开 RSS 已在本地离线重放。20 篇均保留原 GUID，20 篇可解析日期、DOI、刊名、电子 ISSN、作者和摘要。此处统计解析字段覆盖，原生条目中的日期仍缺失。独立服务未新增该路由。
- [单刊例外](fixtures/adapters/frontiers-issue.xml)是合成反例。测试时只对一个绑定改用大写 `pubDate` 和卷期日期，其他绑定保持平台默认值。现有正式模板没有单刊例外。

## 验证与限制

[共享解析器](../src/modules/feeds/normalize.ts)在无网络、DOM 和 Node 内置模块的浏览器环境中通过回放。[旧版对照](../tests/feed-adapters.test.cjs)固定提交 `22b30d1` 的四份 XML 摘要。两个平台的首版和修订版输出逐字节一致。仅[独立服务](../services/feeds/normalize.mjs)为独立订阅生成 `urn:zotracer:` 标识。

[隔离探针](../scripts/registry/pilot-zotero.mjs)使用回环地址和合成样例。首日雷达收录 3 篇，次日共 5 篇，新增 2 篇。改题不改变原条目身份，已处理的论文不重复入选。本地适配试验还复现了同址竞争与本机端点限制。[S3.7 接入结论](../doc/feed-compatibility-zhCN.md#s37-原生刷新接入试验)继续适用。正式插件的规则下载和文献雷达补充由 S3.11、S3.12 分别实施。

```sh
node --test tests/feed-*.test.cjs tests/registry-adapters.test.cjs tests/registry-zotero.test.cjs
npm run build:feeds
npm run build
node scripts/registry/pilot-zotero.mjs --adapters
node scripts/registry/pilot-zotero.mjs --local-adapters
```

最后两项需在安装 Zotero 的 macOS 上单独执行。只记录汇总结果。不要提交临时配置、文库、真实 RSS 和论文摘要。
