// Lead with the main change. The upgrade banner shows only the first item.
const note = (title, text) => ({ title, text });

export const RELEASE_NOTES = {
  "3.0.0": {
    "zh-CN": {
      items: [
        note(
          "内置 ZoTracer MCP",
          "Agent 可检索个人文库，经你确认后添加文献和笔记。",
        ),
        note("学术技能", "可为多个 Agent 批量安装和更新「文献随记」等技能。"),
        note("连接器", "可预览、验证和撤回 Codex 与 WorkBuddy 的接入配置。"),
        note("第三方 MCP 追踪", "自动检测已安装的服务，可分别开启或暂停追踪。"),
        note("活动明细", "可分组查看连续调用，辅助记录不计入科研统计。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Built-in ZoTracer MCP",
          "Agents can search your library and add papers and notes with your approval.",
        ),
        note(
          "Academic Skills",
          "Install and update skills like Research Notes across multiple agents.",
        ),
        note(
          "Connectors",
          "Preview, verify and undo setup for Codex and WorkBuddy.",
        ),
        note(
          "Third-party MCP tracking",
          "Turn tracking on or off for each detected service.",
        ),
        note(
          "Activity Details",
          "Review consecutive calls in groups. Auxiliary calls stay out of research totals.",
        ),
      ],
    },
  },
  "2.5.0": {
    "zh-CN": {
      items: [
        note("Agent 活动", "按客户端统计调用，改进 MCP 来源识别和去重。"),
        note("连接器", "新增 MiniMax Code、WorkBuddy 和 TRAE AI。"),
        note("研究画像", "独立成页，可查看画像依据并调整雷达推荐。"),
        note("高频关注", "持续翻页可提高关注分，活动次数不变。"),
        note("隐私", "移除匿名使用统计。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Agent activity",
          "View calls by client with more accurate MCP counts.",
        ),
        note("Connectors", "Added MiniMax Code, WorkBuddy and TRAE AI."),
        note(
          "Research profile",
          "Review your profile and tune Radar picks on a dedicated page.",
        ),
        note(
          "Top Focus",
          "Page turns boost focus scores without adding activities.",
        ),
        note("Privacy", "Removed anonymous usage statistics."),
      ],
    },
  },
  "2.4.0": {
    "zh-CN": {
      items: [
        note(
          "支持 Zotero 11",
          "可在多个文库标签页中打开阅读历史，并继续使用已保存的 AI 密钥。",
        ),
        note(
          "连接器 Beta",
          "MCP 和本地 API 活动记录默认关闭。可在「工具 → 连接器」中分别开启，再到「活动明细 → AI 科研」按 Agent 筛选调用。",
        ),
        note(
          "活动概览与年报",
          "用矩形树图查看各类活动占比。年报新增「文库生长」「知识归档」和「研究年轮」。",
        ),
        note(
          "文献雷达",
          "在「研究画像」中调整研究方向和代表文献，在「推荐设置」中选择订阅源和推荐方式。",
        ),
        note(
          "回顾提醒",
          "移除了「文献回顾」和「随机漫步」独立页面。点击回顾提醒可在 Zotero 中打开文献或定位到对应批注。",
        ),
      ],
    },
    "en-US": {
      items: [
        note(
          "Zotero 11 support",
          "Open Reading History in multiple library tabs and keep using your saved AI keys.",
        ),
        note(
          "Connectors Beta",
          "MCP and local API tracking are off by default. Enable either under Tools → MCP, then filter calls by agent in Activity Details → AI research.",
        ),
        note(
          "Overview and annual recap",
          "Compare activity types in a treemap. Annual recaps now include Library growth, Curation and Research rings.",
        ),
        note(
          "Literature Radar",
          "Edit topics and representative papers in Research profile. Use Schedule to choose feeds and a screening mode.",
        ),
        note(
          "Review reminders",
          "The Review and Wander pages have been removed. Review reminders now open the paper or jump to the matching annotation in Zotero.",
        ),
      ],
    },
  },
  "2.3.0": {
    "zh-CN": {
      items: [
        note("文献雷达", "从 Zotero 的 RSS 订阅中精选论文，定时生成文献日报。"),
        note("研究画像", "编辑研究方向和代表文献，让 AI 推荐更贴近你的课题。"),
        note(
          "推荐方式",
          "AI 推荐默认逐期确认，也可授权自动推荐或仅在本机筛选。",
        ),
        note(
          "年报新篇",
          "查看最活跃的时段、跨年重读的论文和陪伴你最久的文献。",
        ),
        note(
          "MP4 分享",
          "月报和年报视频在本机压缩，年报短片也加入了三个新章节。",
        ),
      ],
    },
    "en-US": {
      items: [
        note(
          "Literature Radar",
          "Get a daily digest of selected papers from your Zotero RSS feeds.",
        ),
        note(
          "Research profile",
          "Edit topics and representative papers to fine-tune AI picks.",
        ),
        note(
          "Screening options",
          "Confirm each digest by default, allow automatic AI picks or screen locally.",
        ),
        note(
          "Year in review",
          "See your peak hour, papers reread across years and longest span with one paper.",
        ),
        note(
          "MP4 export",
          "Compress recap videos locally. Annual clips include the three new chapters.",
        ),
      ],
    },
  },
  "2.2.0": {
    "zh-CN": {
      items: [
        note(
          "回顾入口",
          "月报和年报移至「里程碑」，未读时显示星标。周报已停用。",
        ),
        note("动画年报", "查看重读文献、作者数和期刊数，点击书脊翻开月报。"),
        note(
          "年度纪念章",
          "在「年度图鉴」查看 5 款纪念章的解锁条件和获得年份。",
        ),
        note(
          "视频分享",
          "月报和年报可在本机导出为竖屏短片，播放与导出可分别开关配乐。",
        ),
        note(
          "概览与回顾",
          "可按月对比相邻两年的活动。打开推荐文献时不再误报回顾缺失。",
        ),
      ],
    },
    "en-US": {
      items: [
        note(
          "Recaps in Milestones",
          "A star marks unread monthly and annual recaps. Weekly reports have ended.",
        ),
        note(
          "Animated recap",
          "Revisit papers, authors and journals. Click a spine for a monthly recap.",
        ),
        note(
          "Annual medals",
          "Select any of five medals to see its criteria and years earned.",
        ),
        note(
          "Video sharing",
          "Save vertical clips locally. Set music separately for playback and export.",
        ),
        note(
          "Overview and Review",
          "Compare two years by month. Fixed false alerts about missing papers.",
        ),
      ],
    },
  },
  "2.1.1": {
    "zh-CN": {
      items: [
        note("批注导航", "从状态栏浏览多篇文献的批注，点击批注跳回原文。"),
        note(
          "AI 批注标题",
          "配置模型后可自动生成短标题和简评，也可为旧批注补标题。",
        ),
        note("问题修复", "修复侧栏切换异常，减少研究动态提醒。"),
        note("排除收藏夹", "选定的收藏夹不再计入研究面板和状态栏统计。"),
        note("查询与反馈", "统计加载更快，可通过邮件反馈问题。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Annotation sidebar",
          "Browse annotations across papers and jump to the original text.",
        ),
        note(
          "AI annotation titles",
          "Generate titles and comments or add titles to older annotations.",
        ),
        note(
          "Bug fixes",
          "Fixed sidebar switching issues and reduced reminders.",
        ),
        note(
          "Collection exclusions",
          "One setting excludes collections from both dashboard and status bar totals.",
        ),
        note(
          "Speed and feedback",
          "Stats load faster, and you can send feedback by email.",
        ),
      ],
    },
  },
  "2.1.0": {
    "zh-CN": {
      items: [
        note("记录小结", "状态栏可选今日、近 7 天、近 30 天或累计记录数。"),
        note("研究动态", "点击小结，集中查看徽章、回顾提醒和历期报告。"),
        note("阅读统计", "阅读按会话计次，新增附件和文献分开统计。"),
        note(
          "模型预设",
          "可选 Kimi、MiniMax、GLM 和腾讯混元，接口地址可编辑。",
        ),
        note("更新记录", "升级后可查看本版和往期说明。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Status bar counts",
          "Choose today, the past 7 or 30 days, or all time.",
        ),
        note(
          "Research updates",
          "Click the count for badges, reminders and the report archive.",
        ),
        note(
          "Reading counts",
          "Each session counts once. New attachments and papers count separately.",
        ),
        note(
          "AI presets",
          "Edit endpoints for Kimi, MiniMax, GLM and Tencent Hunyuan.",
        ),
        note(
          "Update history",
          "Read current and past release notes in ZoTracer.",
        ),
      ],
    },
  },
  "2.0.8": {
    "zh-CN": {
      items: [
        note("定期报告", "周报、月报和年报可保存为 PNG 分享卡片。"),
        note("历史补录", "补齐已有文献、批注和笔记的添加记录。"),
        note("更新与语言", "可在插件内检查更新，界面支持更多语言。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Report cards",
          "Save weekly, monthly and annual reports as PNG images.",
        ),
        note(
          "Library history",
          "Fill gaps in the history of items, annotations and notes.",
        ),
        note(
          "Updates and languages",
          "Check for updates in the app and choose from more languages.",
        ),
      ],
    },
  },
  "2.0.7": {
    "zh-CN": {
      items: [
        note("面板引导", "从「阅读历史」进入面板时显示操作提示。"),
        note("AI 设置", "调整 Qwen 配置入口，移除重复的密码显示按钮。"),
        note("分享卡片", "页脚以 ZoTracer 标识替换二维码。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Dashboard tips",
          "Get tips when opening the dashboard from Reading History.",
        ),
        note(
          "AI settings",
          "Updated Qwen setup and removed the duplicate password toggle.",
        ),
        note(
          "Share cards",
          "The ZoTracer logo replaces the QR code in the footer.",
        ),
      ],
    },
  },
  "2.0.6": {
    "zh-CN": {
      items: [
        note("探索范围", "覆盖个人文库、群组文库和订阅。"),
        note("AI 洞察", "可分批生成并回看历史结果。"),
        note("批注定位", "直接在 Zotero 阅读器中打开批注。"),
        note("设置布局", "设置项按功能分组。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Research sources",
          "Explore papers from personal libraries, group libraries and feeds.",
        ),
        note(
          "AI insights",
          "Generate insights in batches and revisit earlier results.",
        ),
        note(
          "Annotation links",
          "Open annotations directly in the Zotero reader.",
        ),
        note("Settings layout", "Related options are grouped together."),
      ],
    },
  },
  "2.0.5": {
    "zh-CN": {
      items: [
        note("成果徽章", "新增「成果印记」「多元著述」「学术同行」。"),
        note("徽章分享", "可单独分享一枚徽章。"),
        note("成果刷新", "打开「里程碑」时自动更新学术成果。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Publication badges",
          "Earn In Print, Across Forms and Co-Authors.",
        ),
        note("Badge sharing", "Share one badge at a time."),
        note("Publication counts", "Open Milestones to refresh your totals."),
      ],
    },
  },
  "2.0.4": {
    "zh-CN": {
      items: [
        note("Chartero 导入", "可导入以往的阅读记录。"),
        note("历史补录", "按 Zotero 条目的添加时间补齐记录。"),
      ],
    },
    "en-US": {
      items: [
        note("Chartero import", "Import past reading sessions."),
        note(
          "Library history",
          "Fill in past activity using the date each item was added.",
        ),
      ],
    },
  },
  "2.0.3": {
    "zh-CN": {
      items: [
        note("研究概览", "展示更多重点文献和高频关注排行。"),
        note("活动记录", "连续操作按组显示，可按标签筛选。"),
        note("文献订阅", "列表和详情同页并排显示。"),
      ],
    },
    "en-US": {
      items: [
        note(
          "Overview",
          "See more frequently read papers and Top Focus rankings.",
        ),
        note(
          "Activity records",
          "Filter by tag and view consecutive actions as a group.",
        ),
        note("Feed layout", "Browse the list and read details side by side."),
      ],
    },
  },
};

export function releaseNotesVersions() {
  return Object.keys(RELEASE_NOTES);
}

export function hasReleaseNotes(version) {
  return Boolean(
    version && Object.prototype.hasOwnProperty.call(RELEASE_NOTES, version),
  );
}

export function releaseNotesFor(version, locale = "en-US") {
  const notes = RELEASE_NOTES[version];
  if (!notes) return null;
  return notes[locale] || notes["en-US"] || null;
}
