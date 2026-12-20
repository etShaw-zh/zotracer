/**
 * Short, user-facing release highlights bundled with the plugin.
 *
 * Keep this deliberately small: a handful of points per version, written for
 * the person using ZoTracer, not for the changelog. Add a new version entry
 * when the package version changes; locales may fall back to English.
 */
export const RELEASE_NOTES = {
  "2.2.0": {
    "zh-CN": {
      items: [
        "月报和年报已移到「里程碑」，有未读报告时会亮起星标。周报已停用。",
        "在动画年报中回看重读的文献，了解全年阅读涉及多少位作者、多少种期刊。点「足迹」中的书脊可翻开对应月报。",
        "新增 5 款年度纪念章。展开「年度图鉴」，点选任意一枚即可查看获得条件和历年记录。",
        "月报和年报可在本机保存为竖屏短视频。浏览报告和导出视频时可分别开关配乐。",
        "「研究概览」可按月对比相邻两年的活动趋势。修复了打开部分推荐文献时误提示「这条回顾已不在记录中」的问题。",
      ],
    },
    "en-US": {
      items: [
        "Find monthly and annual recaps in Milestones. A star marks unread recaps. Weekly reports have been retired.",
        "Your animated year in review highlights papers you revisited and counts distinct authors and journals. Select a book spine in Calendar to open that month’s recap.",
        "Explore five new annual medals. Select any medal in the Annual collection to see how to earn it and when you earned it.",
        "Save monthly and annual recaps as vertical videos on your device. Turn music on or off separately for playback and export.",
        "Compare monthly activity with the previous year in Overview. Fixed an error that marked some recommended papers as missing from your history.",
      ],
    },
  },
  "2.1.1": {
    "zh-CN": {
      items: [
        "点击 Zotero 右上角的状态栏，在侧栏浏览多篇文献的批注，点击批注即可跳回原文。",
        "配置 AI 模型后，可自动生成批注短标题和简评，也可为旧批注补齐标题。",
        "优化研究动态的提醒频率，切换 ZoTracer 和 Beaver 侧栏更顺畅。",
        "可在偏好设置中排除收藏夹，研究面板和状态栏将同步调整统计范围。",
        "加快活动统计和面板查询，新增邮件反馈入口。",
      ],
    },
    "en-US": {
      items: [
        "Click the status bar to browse annotations across open papers and jump to the original passage.",
        "Configure an AI model to generate short titles and brief notes for annotations. You can also fill in missing titles for older highlights.",
        "Research updates arrive less often, and switching between the ZoTracer and Beaver sidebars is smoother.",
        "Exclude collections from both dashboard and status bar statistics in Settings.",
        "Activity statistics and dashboard queries load faster. You can now send feedback by email.",
      ],
    },
  },
  "2.1.0": {
    "zh-CN": {
      items: [
        "状态栏可显示今日、近 7 天、近 30 天或累计记录数。点击记录小结可查看研究动态。",
        "新增研究动态收件箱，集中显示徽章、回顾提醒和周报/月报/年报，并可从报告归档回看历史报告。",
        "阅读记录按阅读会话统计，附件添加与文献添加分开显示，数字更贴近实际阅读。",
        "AI 设置新增 Kimi、MiniMax、GLM 和腾讯混元预设，可直接选择或修改接口地址。",
        "新增内置更新说明：升级后可查看本次变化和历史版本。",
      ],
    },
    "en-US": {
      items: [
        "Choose a record count for today, the last 7 or 30 days, or all time in the status bar. Open the summary to see research updates.",
        "A new research updates inbox collects badge alerts, review reminders and weekly, monthly and annual reports, with an archive for past reports.",
        "Reading records now count one reading session, and attachment additions are shown separately from article additions.",
        "AI settings add Kimi, MiniMax, GLM and Tencent Hunyuan presets, with editable endpoints.",
        "Built-in update notes show what changed in this release and in earlier versions.",
      ],
    },
  },
  "2.0.8": {
    "zh-CN": {
      items: [
        "新增周报、月报和年报，并可以生成报告 PNG 分享卡片。",
        "补录 Zotero 中已有的添加记录，并恢复批注和笔记。",
        {
          text: "新增可选的匿名使用统计（默认关闭），用于评估同步功能。",
          link: {
            href: "https://github.com/etShaw-zh/zotracer/issues/49",
            label: "Issue #49",
          },
        },
        "增加内置更新检查，并支持更多界面语言。",
      ],
    },
    "en-US": {
      items: [
        "Weekly, monthly and annual reports are available, with shareable PNG report cards.",
        "Older Zotero additions are backfilled, and annotations and notes are restored.",
        {
          text: "Optional anonymous usage statistics (off by default) help evaluate sync.",
          link: {
            href: "https://github.com/etShaw-zh/zotracer/issues/49",
            label: "Issue #49",
          },
        },
        "Built-in update checks and more interface languages.",
      ],
    },
  },
  "2.0.7": {
    "zh-CN": {
      items: [
        "从“阅读历史”进入研究面板时，会看到更明确的引导。",
        "优化 Qwen 配置入口，修复 AI 设置中的密码显示问题。",
        "分享卡片改用品牌页脚，去掉二维码。",
      ],
    },
    "en-US": {
      items: [
        "A clearer guide when opening the research dashboard from Reading History.",
        "A better Qwen setup link and a fix for the duplicate password reveal icon.",
        "Share cards use a branded footer instead of QR codes.",
      ],
    },
  },
  "2.0.6": {
    "zh-CN": {
      items: [
        "研究探索支持个人文库、群组文库和订阅来源。",
        "AI 洞察增加历史记录，并支持分批生成。",
        "可以直接在 Zotero 阅读器中打开批注。",
        "设置页改为分组布局，选项更容易查找。",
      ],
    },
    "en-US": {
      items: [
        "Research exploration now supports personal, group and subscription sources.",
        "AI insights keep a history and can be generated in batches.",
        "Annotations can be opened directly in the Zotero reader.",
        "Settings use grouped rows so options are easier to find.",
      ],
    },
  },
  "2.0.5": {
    "zh-CN": {
      items: [
        "新增“In Print”“Across Forms”“Co-Authors”等里程碑徽章。",
        "支持单枚徽章分享。",
        "打开里程碑时自动刷新学术成果。",
      ],
    },
    "en-US": {
      items: [
        "New In Print, Across Forms and Co-Authors milestones.",
        "Share a single milestone badge.",
        "Academic output refreshes when Milestones opens.",
      ],
    },
  },
  "2.0.4": {
    "zh-CN": {
      items: [
        "支持导入 Chartero 阅读记录。",
        "可以补录 Zotero 中已有条目的添加历史。",
      ],
    },
    "en-US": {
      items: [
        "Chartero reading history can be imported.",
        "Existing Zotero additions can be backfilled.",
      ],
    },
  },
  "2.0.3": {
    "zh-CN": {
      items: [
        "概览页可以查看更多重点文献和 Top Focus。",
        "活动记录支持连续操作分组和标签筛选。",
        "文献订阅改为双栏单页布局，查看更方便。",
      ],
    },
    "en-US": {
      items: [
        "Overview shows more focused articles and Top Focus.",
        "Activity records group consecutive operations and support tag filters.",
        "Subscriptions use a two-column single-page layout.",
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
