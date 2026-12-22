# S3.9 期刊订阅源发现与复测

2026-12-22（UTC），macOS 26.6.2，Zotero 10.0.11，ZoTracer 2.3.0。按[逐源核验流程](CONTRIBUTING.md#发现模板与逐源核验)检查来自三个平台的三本期刊。**三本均命中平台，发现四个地址，三项完成实机与原文核验。** 单独新增 [Frontiers in Psychology](journals/frontiers/frontiers-in-psychology.yaml)，另两项沿用原记录。目录共 47 本期刊，41 个可用来源、6 个待审来源。

## 发现与范围

| 期刊和 OpenAlex ID                                                                                                                    | 核对依据                                                                                                                                                                                                                                             | 结果                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [Frontiers in Psychology](https://www.frontiersin.org/journals/psychology) · [S9692511](https://openalex.org/S9692511)                | [办刊范围](https://www.frontiersin.org/journals/psychology/about)与 eISSN 1664-1078 相符。OpenAlex 保留旧 HTTP 主页，人工核实新版路径。官网明确标注[整刊近期文章 RSS](https://www.frontiersin.org/journals/psychology/rss)。                         | `frontiers-in-psychology-all`，`all`，原生日期未识别，标记 `degraded`。                     |
| [Education and Information Technologies](https://link.springer.com/journal/10639) · [S166722454](https://openalex.org/S166722454)     | 以 1360-2357、1573-7608 和期刊编号核对 [Springer 检索源](https://link.springer.com/search.rss?facet-journal-id=10639)。沿用[首批试点](pilot-2026-12-22.md)对完整参数地址的等价性核验。                                                               | `springer-10639-all`，`all`。保留同源别名。原生可刷新，匿名预览仍未读到条目。               |
| [Journal of Open, Flexible and Distance Learning](https://jofdl.nz/index.php/JOFDL) · [S2737506891](https://openalex.org/S2737506891) | 以 1179-7665、1179-7673 核对主页。网页提供 RSS2 和 Atom 两个期刊入口，另有公告源。[RSS2](https://jofdl.nz/index.php/JOFDL/gateway/plugin/WebFeedGatewayPlugin/rss2) 的六个文章 ID 与[当期目录](https://jofdl.nz/index.php/JOFDL/issue/view/61)一致。 | `jofdl-current-issue`，`current-issue`。Atom 保留 `needs-scope`，未认定为别名。公告不纳入。 |

## 隔离核验

两轮独立配置中各执行两次原生刷新。每轮两次刷新条数一致，GUID 对应的条目 ID 稳定，无重复 GUID、ID 或链接。雷达读取的标题、链接与原生条目一致，读取前后未读数相同。表中字段覆盖数均按条目统计。

| 来源       | 两次刷新 | 雷达条目 | 作者 | 日期 | 摘要 | DOI / 刊名 | 匿名预览 |
| ---------- | -------- | -------- | ---- | ---- | ---- | ---------- | -------- |
| Frontiers  | 20 / 20  | 20       | 20   | 0    | 20   | 0 / 0      | 5        |
| Springer   | 20 / 20  | 20       | 0    | 20   | 0    | 0 / 0      | 0        |
| JOFDL RSS2 | 6 / 6    | 6        | 6    | 6    | 6    | 0 / 0      | 5        |

三个源的原生独立卷、期、页码字段均为空。Frontiers 原生读取 91 作者人次，雷达按每篇最多 8 人读取 78 人次。日期存在于上游小写 `pubdate` 字段，原生日期缺失。以上为字段覆盖结果，未启用适配修正。

- 首轮逐一核对 [Frontiers 样文](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2026.1978156/full)、[Springer 样文](https://link.springer.com/article/10.1007/s10639-026-14203-w)和 [JOFDL 样文](https://jofdl.nz/index.php/JOFDL/article/view/743)。JOFDL 该条为书评，源内仅含主标题。
- 第二轮抽样链接不同。复用首轮人工记录时，三项均回到 `needs-article`。重新核对 [Frontiers 样文](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2026.2016853/full)、[Springer 样文](https://link.springer.com/article/10.1007/s10639-026-14184-w)和 [JOFDL 样文](https://jofdl.nz/index.php/JOFDL/article/view/703)后，三项通过。Frontiers 原文跳至同域规范地址。
- 用包含新期刊的 XPI 另跑 `--catalog frontiers-in-psychology-all`，内置目录读到 41 行，订阅匹配和内存中的地址复制检查均通过。没有访问个人文库、系统剪贴板或发布公网目录。

## 复测命令

仅在维护者确认当前公开入口后执行。每次启动器运行均新建独立配置、文库及主目录。查看本次报告的样例链接，按[维护指南](CONTRIBUTING.md#发现模板与逐源核验)更新本地核验记录。

```sh
npm run build
node scripts/registry/pilot-zotero.mjs --discovery \
  frontiers-in-psychology-all https://www.frontiersin.org/journals/psychology/rss \
  springer-10639-all 'https://link.springer.com/search.rss?facet-journal-id=10639' \
  jofdl-current-issue https://jofdl.nz/index.php/JOFDL/gateway/plugin/WebFeedGatewayPlugin/rss2
node scripts/registry/pilot-zotero.mjs --catalog frontiers-in-psychology-all
```
