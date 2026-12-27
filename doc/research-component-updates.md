# 维护 ZoTracer 研究组件

[用户操作说明](research-mcp.md)适用于 ZoTracer 3.0。「工具 → 学术技能」管理各个 Agent 的安装副本，「偏好设置 → 常规 → 版本更新 → 组件更新」管理版本和检查方式。各项 Skill、MCP 定义和 XPI 分别使用自己的版本号。XPI 仅内置「文献随记」和 MCP，其他 Skill 通过同一远端清单按需提供。

## 准备一次更新

1. 修改对应组件，递增其 `version`。使用三段数字版本号，例如 `1.1.1`，每段最多六位。当前组件接口为 `api: 1`。
   - 文献随记使用 `components/skill.json`。可更新 `skills/zotracer-research/SKILL.md` 和 `agents/openai.yaml`。只允许说明、展示信息和调用策略，不接受额外文件或依赖。
     将新版本及其双文件指纹追加到 `components/skill-fingerprints.json`，保留旧条目。指纹是按上述顺序读取两个文件的 UTF-8 原文、用 `JSON.stringify([md, yaml])` 序列化后计算的 SHA-256。测试会核对当前版本。这样即使更换 Zotero 配置，插件也能识别以前安装的版本。自动管理仍要求安装记录与当前客户端及文件内容相符。
   - MCP 使用 `components/mcp.json`。可调整服务标题、指令和已有工具的描述，可用 `enabled: false` 停用工具或用 `maxLimit` 降低已有结果上限。新增工具、授权、处理逻辑、钩子和 Python 桥接均随插件更新。
2. 使用 Node.js 24 或更新版本运行 `npm test` 和 `npm run build:components`。产物默认在 `dist/components`。可单独执行 `npm run build:components -- skill` 或 `npm run build:components -- mcp`，在组件名之后可指定输出目录。打包不会上传文件。
3. 检查 `manifest.json` 和对应的 `<kind>/<version>.json`。同版本必须逐字节相同，旧文件保留。人工复核提示中的来源偏好、隐私边界和写入确认。即使只是文本，更新也可能改变 Agent 的行为。

## 扩展技能目录

仓库初始只提供「文献随记」。以后要增加一项技能，在 `skills/<id>/` 下准备 `SKILL.md` 和 `agents/openai.yaml`，并在可选的 `components/skills.json` 里登记版本和双语文案。以下为测试示例。

```json
{
  "zotracer-example": {
    "version": "1.0.0",
    "api": 1,
    "name": { "zh": "示例技能", "en": "Example skill" },
    "description": { "zh": "用于本地测试。", "en": "For local testing." }
  }
}
```

- 标识符须以 `zotracer-` 开头，后接一组或多组以连字符分隔的小写字母或数字，总长最多 64 个字符。`zotracer-research` 留给「文献随记」。`SKILL.md` 的 `name` 必须与目录名相同。展示名、简介的每种语言分别限 96 和 512 个字符。
- `npm run build:components -- skill` 会同时处理文献随记与扩展技能。已有清单时可指定某个标识符，如 `npm run build:components -- zotracer-example`。老版 `components.skill` 和 `components.mcp` 的路径保持不变，扩展信息进入清单顶层可选的 `skills` 对象，扩展文件写入 `skills/<id>/<version>.json`。目录最多允许 32 项，整个清单仍需满足 8 KiB 的大小限制。
- 「学术技能」页手动刷新仅拉取清单并检测本机客户端。首次安装需要用户选择 Agent 并确认操作。下载成功后，同一份校验通过的包可重复用于多个客户端。单独更新选中项不会覆盖未选中的客户端。
- 在偏好设置中更新或开启自动更新后，只同步已纳入管理且内容未经修改的副本及内置配对目录。已有的手动安装即使与内置内容完全相同，也需由用户明确纳入管理后才同步。已经下载的扩展有独立的版本和检查方式，没有恢复内置版的选项。

## 独立发布

将审核过的修改合入 `main` 后，在 GitHub Actions 手动运行 [Publish research components](../.github/workflows/research-components.yml)，选择 `main` 和 `skill`、`mcp` 或 `all`。首次可选择 `all`。工作流需有权写入 `component-updates` 分支，客户端需能匿名读取该分支。流程只推送 JSON 数据，保留旧版本和未选择的组件，不触发插件发版或创建标签。

发布后在开发实例的偏好设置里手动检查，核对版本。若需撤回，内置组件可点「恢复内置版」。维护者可将上一个可用版本的内容以更高版本号再次发布，避免改写已发布的文件。

## 客户端校验

- 固定清单地址为 [component-updates/manifest.json](https://raw.githubusercontent.com/etShaw-zh/zotracer/component-updates/manifest.json)。客户端自行拼接包路径，拒绝重定向。GitHub Raw 连接失败或返回 5xx 时，改用 GitHub Contents API 读取同一仓库同一分支的文件，共用 15 秒超时。清单和包分别限制为 8 KiB 和 256 KiB。
- 可信来源依赖 HTTPS 和仓库发布权限。清单内的 SHA-256 校验下载完整性，没有独立的数字签名。应保护发布分支并审核所有提示变更。
- 缓存位于当前 Zotero 配置目录的 `zotracer-research/updates/`。启动时离线重新校验。内置组件只加载更高且兼容的版本，缓存无效时使用内置版本。恢复内置版只针对选定组件，并将它切回手动更新。扩展包独立校验，暂时无法读取远程目录时，仍可管理已下载的有效版本。
