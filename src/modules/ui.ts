import { ResearchNavigation } from "./researchNavigation";
import { NAVIGATION_STRINGS } from "./navigationStrings";
import { config, version } from "../../package.json";
import { getString } from "../utils/locale";
import { installReadingHistoryEntry } from "./readingHistoryEntry";
import { installReadingHistoryHint } from "./readingHistoryHint";
import {
  installStatusWidgetHint,
  statusWidgetHintEligible,
} from "./statusWidgetHint";
import {
  installStatusWidget,
  type StatusUpdate,
  STATUS_WIDGET_ENABLED_PREF,
  STATUS_WIDGET_PRIMARY_PREF,
  STATUS_WIDGET_SECONDARY_PREF,
  type StatusWidgetHandle,
} from "./statusWidget";
import {
  compactNumber,
  isMetric,
  type ActivitySummary,
  type MetricId,
} from "./activitySummary";
import { ActivityLog } from "./activitiesLog";
import type { McpReceiver } from "./mcpReceiver";
import type { NotificationRecord } from "./db/notifications";
import type { ReportKind } from "./periodicReport";
import { UPDATES_REVISION_PREF } from "./database";

import { COLLECTION_PREF } from "./collectionScope";
const LANGUAGE_PREF = "extensions.zotero.zotracer.dashboard.language";
// Zotero keeps chrome stylesheets cached across same-version development reloads.
const statusStyleReload =
  typeof __env__ !== "undefined" && __env__ === "development"
    ? `&reload=${Date.now()}`
    : "";
const ENABLED_PREF = `${config.prefsPrefix}.${STATUS_WIDGET_ENABLED_PREF}`;
const PRIMARY_PREF = `${config.prefsPrefix}.${STATUS_WIDGET_PRIMARY_PREF}`;
const SECONDARY_PREF = `${config.prefsPrefix}.${STATUS_WIDGET_SECONDARY_PREF}`;
const DEFAULT_PRIMARY: MetricId = "today";
const DEFAULT_SECONDARY: MetricId = "streak";
// Mirrors addon.ftl for the collection-tree entry and its guidance. The dashboard can
// override the interface language, and this entry has to follow it; Fluent
// here always resolves through the Zotero locale.
const LANGUAGE_OVERRIDES: Record<string, Record<string, string>> = {
  "en-US": {
    "updates-release": "Plugin release notes",
    "reading-history-hint-title": "Your research dashboard starts here",
    "reading-history-hint-description":
      "Open Reading History to view your reading, annotations and notes in the ZoTracer dashboard.",
    "reading-history-hint-open": "Open dashboard",
    "reading-history-hint-dismiss": "Got it",
    "reading-history-hint-never": "Don't show again",
    "reading-history-label": "Reading History",
    "reading-history-tooltip": "Open ZoTracer reading history",
    "status-widget-hint-open": "Open navigation",
    "status-widget-hint-dismiss": "Got it",
    "status-widget-hint-never": "Don't show again",
    "status-widget-label": "ZoTracer records summary",
    "status-widget-preparing": "Preparing your records…",
    "status-widget-metric-today": "Today",
    "status-widget-metric-week": "7 days",
    "status-widget-metric-streak": "Streak",
    "status-widget-metric-total": "Total",
    "status-widget-metric-days": "Days recorded",
    "status-widget-menu-primary": "Primary metric",
    "status-widget-menu-secondary": "Secondary metric",
    "status-widget-menu-none": "None",
    "status-widget-menu-open": "Open dashboard",
    "status-widget-panel-month": "30 days",
    "status-widget-panel-recent": "Recent records",
    "status-widget-panel-empty": "No activity recorded yet",
    "status-widget-panel-open": "Open dashboard",
    "status-widget-panel-heat": "Record heat",
    "status-widget-panel-trend": "Trend",
    "status-widget-panel-less": "Less",
    "status-widget-panel-more": "More",
    "status-widget-panel-collections": "Frequent collections",
    "status-widget-panel-untitled": "Untitled",
    "status-widget-category-reading": "Reading",
    "status-widget-category-annotations": "Annotations",
    "status-widget-category-notes": "Notes",
    "status-widget-category-attachments": "Attachments",
    "status-widget-category-library": "Library changes",
    "updates-title": "Updates",
    "updates-hint": "Milestones, reports and reviews from your reading.",
    "updates-empty-title": "No updates yet",
    "updates-mark-all": "Mark all read",
    "updates-unread": "{ $count } unread updates",
    "updates-settings": "Settings",
    "updates-dismiss": "Not interested",
    "updates-kind-badge": "Badge",
    "updates-kind-report": "Report",
    "updates-kind-radar": "Literature Radar",
    "updates-radar-summary": "Daily digest ready · { $count } recommended",
    "updates-kind-rediscover": "Review",
    "updates-kind-system": "System",
    "updates-batch-title": "New milestones",
    "updates-batch-summary": "{ $count } badges advanced",
    "updates-report-monthly": "Monthly report",
    "updates-report-annual": "Annual review",
    "updates-report-summary":
      "{ $period } · { $count } activities when generated",
    "updates-report-library-only": "{ $period } · Library curation recorded",
    "updates-intro-title": "Research updates",
    "updates-intro-summary":
      "Find badges, reports and reading reviews here. Choose which alerts and messages you receive in Settings → Status & alerts.",
    "updates-why-comment": "You wrote a comment here.",
    "updates-why-annotations": "{ $count } highlights across { $days } days.",
    "updates-why-notes": "{ $count } notes across { $days } days.",
    "updates-why-fallback": "From your annotations and notes.",
    "updates-why-recorded": "Excerpt recorded on { $date }",
    "badge-name-rhythm": "Research Rhythm",
    "badge-name-papers": "Paper Trail",
    "badge-name-return": "Return to Ideas",
    "badge-name-reading": "Close Reading",
    "badge-name-ink": "Thinking in Ink",
    "badge-name-practice": "Steady Practice",
    "badge-name-publications": "In Print",
    "badge-name-formats": "Across Forms",
    "badge-name-coauthors": "Co-Authors",
    "badge-tier-bronze": "Bronze",
    "badge-tier-silver": "Silver",
    "badge-tier-gold": "Gold",
    "badge-tier-diamond": "Diamond",
  },
  "zh-CN": {
    "updates-release": "插件更新说明",
    "reading-history-hint-title": "从这里打开研究面板",
    "reading-history-hint-description":
      "点击「阅读历史」，即可在 ZoTracer 研究面板中查看阅读、批注与笔记记录。",
    "reading-history-hint-open": "打开研究面板",
    "reading-history-hint-dismiss": "知道了",
    "reading-history-hint-never": "不再显示",
    "reading-history-label": "阅读历史",
    "reading-history-tooltip": "打开 ZoTracer 阅读历史",
    "status-widget-hint-open": "打开导航",
    "status-widget-hint-dismiss": "知道了",
    "status-widget-hint-never": "不再显示",
    "status-widget-label": "ZoTracer 记录小结",
    "status-widget-preparing": "正在整理你的记录…",
    "status-widget-metric-today": "今日",
    "status-widget-metric-week": "近7天",
    "status-widget-metric-streak": "连续天数",
    "status-widget-metric-total": "累计",
    "status-widget-metric-days": "记录天数",
    "status-widget-menu-primary": "第一个指标",
    "status-widget-menu-secondary": "第二个指标",
    "status-widget-menu-none": "不显示",
    "status-widget-menu-open": "打开研究面板",
    "status-widget-panel-month": "近30天",
    "status-widget-panel-recent": "最近记录",
    "status-widget-panel-empty": "还没有记录",
    "status-widget-panel-open": "打开研究面板",
    "status-widget-panel-heat": "记录热度",
    "status-widget-panel-trend": "趋势",
    "status-widget-panel-less": "少",
    "status-widget-panel-more": "多",
    "status-widget-panel-collections": "常读文集",
    "status-widget-panel-untitled": "无标题",
    "status-widget-category-reading": "阅读",
    "status-widget-category-annotations": "批注",
    "status-widget-category-notes": "笔记",
    "status-widget-category-attachments": "附件",
    "status-widget-category-library": "文库整理",
    "updates-title": "动态",
    "updates-hint": "来自你阅读的徽章、报告和研究回顾。",
    "updates-empty-title": "暂无研究动态",
    "updates-mark-all": "全部已读",
    "updates-unread": "{ $count } 条未读动态",
    "updates-settings": "偏好设置",
    "updates-dismiss": "不感兴趣",
    "updates-kind-badge": "徽章",
    "updates-kind-report": "报告",
    "updates-kind-radar": "文献雷达",
    "updates-radar-summary": "每日简报已生成，推荐 { $count } 篇文献。",
    "updates-kind-rediscover": "回顾",
    "updates-kind-system": "系统",
    "updates-batch-title": "新的里程碑",
    "updates-batch-summary": "{ $count } 枚徽章升级",
    "updates-report-monthly": "每月回顾",
    "updates-report-annual": "年度回顾",
    "updates-report-summary": "{ $period } · 生成时记录了 { $count } 条活动",
    "updates-report-library-only": "{ $period } · 本期有文库整理记录",
    "updates-intro-title": "研究动态",
    "updates-intro-summary":
      "在这里查看徽章、报告和文献回顾。前往「偏好设置 → 状态栏与提醒」选择要接收的提醒和消息。",
    "updates-why-comment": "你在这里写过评论。",
    "updates-why-annotations": "{ $count } 处标记，分布在 { $days } 天里。",
    "updates-why-notes": "{ $count } 条笔记，分布在 { $days } 天里。",
    "updates-why-fallback": "来自你的批注和笔记。",
    "updates-why-recorded": "片段记录于 { $date }",
    "badge-name-rhythm": "研究节律",
    "badge-name-papers": "文献足迹",
    "badge-name-return": "重回想法",
    "badge-name-reading": "细读",
    "badge-name-ink": "落笔成思",
    "badge-name-practice": "稳定实践",
    "badge-name-publications": "成果印记",
    "badge-name-formats": "多元著述",
    "badge-name-coauthors": "学术同行",
    "badge-tier-bronze": "铜",
    "badge-tier-silver": "银",
    "badge-tier-gold": "金",
    "badge-tier-diamond": "钻石",
  },
  "de-DE": {
    "updates-release": "Versionshinweise",
    "reading-history-hint-title": "Ihr Forschungs-Dashboard beginnt hier",
    "reading-history-hint-description":
      "Öffnen Sie die Lesehistorie, um Ihr Lesen, Ihre Markierungen und Notizen im ZoTracer-Dashboard zu sehen.",
    "reading-history-hint-open": "Dashboard öffnen",
    "reading-history-hint-dismiss": "Verstanden",
    "reading-history-hint-never": "Nicht mehr anzeigen",
    "reading-history-label": "Lesehistorie",
    "reading-history-tooltip": "ZoTracer-Lesehistorie öffnen",
    "status-widget-hint-open": "Navigation öffnen",
    "status-widget-hint-dismiss": "Verstanden",
    "status-widget-hint-never": "Nicht mehr anzeigen",
    "status-widget-label": "ZoTracer-Forschungsaktivität",
    "status-widget-preparing": "Bibliotheksverlauf wird vorbereitet…",
    "status-widget-metric-today": "Heute",
    "status-widget-metric-week": "7 Tage",
    "status-widget-metric-streak": "Serie",
    "status-widget-metric-total": "Gesamt",
    "status-widget-metric-days": "Aktive Tage",
    "status-widget-menu-primary": "Hauptkennzahl",
    "status-widget-menu-secondary": "Nebenkennzahl",
    "status-widget-menu-none": "Keine",
    "status-widget-menu-open": "Dashboard öffnen",
    "status-widget-panel-month": "30 Tage",
    "status-widget-panel-recent": "Zuletzt gelesen",
    "status-widget-panel-empty": "Noch keine Aktivität",
    "status-widget-panel-open": "Dashboard öffnen",
    "status-widget-panel-heat": "Aktivität",
    "status-widget-panel-trend": "Verlauf",
    "status-widget-panel-less": "Weniger",
    "status-widget-panel-more": "Mehr",
    "status-widget-panel-collections": "Sammlungen",
    "status-widget-panel-untitled": "Ohne Titel",
    "status-widget-category-reading": "Lesen",
    "status-widget-category-annotations": "Anmerkungen",
    "status-widget-category-notes": "Notizen",
    "status-widget-category-attachments": "Anhänge",
    "status-widget-category-library": "Bibliothek",
    "updates-title": "Neuigkeiten",
    "updates-empty-title": "Noch keine Neuigkeiten",
    "updates-hint": "Meilensteine, Berichte und Rückblicke aus deiner Lektüre.",
    "updates-mark-all": "Alle als gelesen markieren",
    "updates-unread": "{ $count } ungelesene Neuigkeiten",
    "updates-kind-badge": "Abzeichen",
    "updates-kind-report": "Bericht",
    "updates-kind-radar": "Literaturradar",
    "updates-radar-summary": "Tagesübersicht verfügbar · { $count } empfohlen",
    "updates-kind-rediscover": "Rückblick",
    "updates-kind-system": "System",
    "updates-batch-title": "Neue Meilensteine",
    "updates-batch-summary": "{ $count } Abzeichen sind aufgestiegen",
    "updates-report-summary":
      "{ $period } · { $count } Aktivitäten bei der Erstellung",
    "updates-report-library-only":
      "{ $period } · Bibliotheksverwaltung erfasst",
    "badge-name-rhythm": "Forschungsrhythmus",
    "badge-name-papers": "Papierspur",
    "badge-name-return": "Rückkehr zu Ideen",
    "badge-name-reading": "Nahelesen",
    "badge-name-ink": "Denken in Tinte",
    "badge-name-practice": "Stetige Praxis",
    "badge-name-publications": "Im Druck",
    "badge-name-formats": "Über Formen hinweg",
    "badge-name-coauthors": "Mitautoren",
    "badge-tier-bronze": "Bronze",
    "badge-tier-silver": "Silber",
    "badge-tier-gold": "Gold",
    "badge-tier-diamond": "Diamant",
    "updates-settings": "Einstellungen",
    "updates-report-monthly": "Monatsbericht",
    "updates-report-annual": "Jahresrückblick",
    "updates-intro-title": "Forschungs-Updates",
    "updates-intro-summary":
      "Hier findest du Abzeichen, Berichte und Rückblicke. Unter „Einstellungen → Status und Hinweise“ wählst du aus, welche Hinweise und Nachrichten du erhältst.",
    "updates-dismiss": "Nicht interessiert",
    "updates-why-comment": "Du hast hier einen Kommentar geschrieben.",
    "updates-why-annotations": "{ $count } Markierungen an { $days } Tagen.",
    "updates-why-notes": "{ $count } Notizen an { $days } Tagen.",
    "updates-why-fallback": "Aus deinen Markierungen und Notizen.",
    "updates-why-recorded": "Auszug vom { $date }",
  },
  "es-ES": {
    "updates-release": "Notas de la versión",
    "reading-history-hint-title": "Tu panel de investigación empieza aquí",
    "reading-history-hint-description":
      "Abre el historial de lectura para ver tus lecturas, anotaciones y notas en el panel de ZoTracer.",
    "reading-history-hint-open": "Abrir el panel",
    "reading-history-hint-dismiss": "Entendido",
    "reading-history-hint-never": "No mostrar de nuevo",
    "reading-history-label": "Historial de lectura",
    "reading-history-tooltip": "Abrir el historial de lectura de ZoTracer",
    "status-widget-hint-open": "Abrir navegación",
    "status-widget-hint-dismiss": "Entendido",
    "status-widget-hint-never": "No volver a mostrar",
    "status-widget-label": "Actividad de investigación de ZoTracer",
    "status-widget-preparing": "Preparando el historial de la biblioteca…",
    "status-widget-metric-today": "Hoy",
    "status-widget-metric-week": "7 días",
    "status-widget-metric-streak": "Racha",
    "status-widget-metric-total": "Total",
    "status-widget-metric-days": "Días activos",
    "status-widget-menu-primary": "Métrica principal",
    "status-widget-menu-secondary": "Métrica secundaria",
    "status-widget-menu-none": "Ninguna",
    "status-widget-menu-open": "Abrir el panel",
    "status-widget-panel-month": "30 días",
    "status-widget-panel-recent": "Lectura reciente",
    "status-widget-panel-empty": "Aún no hay actividad",
    "status-widget-panel-open": "Abrir el panel",
    "status-widget-panel-heat": "Actividad",
    "status-widget-panel-trend": "Tendencia",
    "status-widget-panel-less": "Menos",
    "status-widget-panel-more": "Más",
    "status-widget-panel-collections": "Colecciones",
    "status-widget-panel-untitled": "Sin título",
    "status-widget-category-reading": "Lectura",
    "status-widget-category-annotations": "Anotaciones",
    "status-widget-category-notes": "Notas",
    "status-widget-category-attachments": "Archivos adjuntos",
    "status-widget-category-library": "Biblioteca",
    "updates-title": "Novedades",
    "updates-empty-title": "Aún no hay novedades",
    "updates-hint": "Hitos, informes y revisiones de tu lectura.",
    "updates-mark-all": "Marcar todo como leído",
    "updates-unread": "{ $count } novedades sin leer",
    "updates-kind-badge": "Insignia",
    "updates-kind-report": "Informe",
    "updates-kind-radar": "Radar bibliográfico",
    "updates-radar-summary": "Resumen diario listo · { $count } para leer",
    "updates-kind-rediscover": "Revisión",
    "updates-kind-system": "Sistema",
    "updates-batch-title": "Nuevos hitos",
    "updates-batch-summary": "{ $count } insignias subieron de nivel",
    "updates-report-summary":
      "{ $period } · { $count } actividades al generar el informe",
    "updates-report-library-only":
      "{ $period } · Se registraron cambios de organización en la biblioteca",
    "badge-name-rhythm": "Ritmo de investigación",
    "badge-name-papers": "Rastro de artículos",
    "badge-name-return": "Volver a las ideas",
    "badge-name-reading": "Lectura detallada",
    "badge-name-ink": "Pensar con tinta",
    "badge-name-practice": "Práctica constante",
    "badge-name-publications": "En prensa",
    "badge-name-formats": "Entre formatos",
    "badge-name-coauthors": "Coautores",
    "badge-tier-bronze": "Bronce",
    "badge-tier-silver": "Plata",
    "badge-tier-gold": "Oro",
    "badge-tier-diamond": "Diamante",
    "updates-settings": "Ajustes",
    "updates-report-monthly": "Informe mensual",
    "updates-report-annual": "Revisión anual",
    "updates-intro-title": "Novedades de investigación",
    "updates-intro-summary":
      "Aquí encontrarás insignias, informes y revisiones de tus lecturas. Elige qué avisos y mensajes recibir en «Ajustes → Estado y avisos».",
    "updates-dismiss": "No me interesa",
    "updates-why-comment": "Escribiste un comentario aquí.",
    "updates-why-annotations": "{ $count } subrayados en { $days } días.",
    "updates-why-notes": "{ $count } notas en { $days } días.",
    "updates-why-fallback": "De tus subrayados y notas.",
    "updates-why-recorded": "Fragmento del { $date }",
  },
  "fr-FR": {
    "updates-release": "Notes de version",
    "reading-history-hint-title":
      "Votre tableau de bord de recherche commence ici",
    "reading-history-hint-description":
      "Ouvrez l’historique de lecture pour voir vos lectures, annotations et notes dans le tableau de bord ZoTracer.",
    "reading-history-hint-open": "Ouvrir le tableau de bord",
    "reading-history-hint-dismiss": "J’ai compris",
    "reading-history-hint-never": "Ne plus afficher",
    "reading-history-label": "Historique de lecture",
    "reading-history-tooltip": "Ouvrir l’historique de lecture ZoTracer",
    "status-widget-hint-open": "Ouvrir la navigation",
    "status-widget-hint-dismiss": "Compris",
    "status-widget-hint-never": "Ne plus afficher",
    "status-widget-label": "Activité de recherche ZoTracer",
    "status-widget-preparing":
      "Préparation de l’historique de la bibliothèque…",
    "status-widget-metric-today": "Aujourd’hui",
    "status-widget-metric-week": "7 jours",
    "status-widget-metric-streak": "Série",
    "status-widget-metric-total": "Total",
    "status-widget-metric-days": "Jours actifs",
    "status-widget-menu-primary": "Indicateur principal",
    "status-widget-menu-secondary": "Indicateur secondaire",
    "status-widget-menu-none": "Aucun",
    "status-widget-menu-open": "Ouvrir le tableau de bord",
    "status-widget-panel-month": "30 jours",
    "status-widget-panel-recent": "Lectures récentes",
    "status-widget-panel-empty": "Aucune activité enregistrée",
    "status-widget-panel-open": "Ouvrir le tableau de bord",
    "status-widget-panel-heat": "Activité",
    "status-widget-panel-trend": "Tendance",
    "status-widget-panel-less": "Moins",
    "status-widget-panel-more": "Plus",
    "status-widget-panel-collections": "Frequent collections",
    "status-widget-panel-untitled": "Sans titre",
    "status-widget-category-reading": "Lecture",
    "status-widget-category-annotations": "Annotations",
    "status-widget-category-notes": "Notes",
    "status-widget-category-attachments": "Pièces jointes",
    "status-widget-category-library": "Bibliothèque",
    "updates-title": "Nouveautés",
    "updates-empty-title": "Aucune nouveauté pour l'instant",
    "updates-hint": "Jalons, bilans et relectures issus de vos lectures.",
    "updates-mark-all": "Tout marquer comme lu",
    "updates-unread": "{ $count } nouveautés non lues",
    "updates-kind-badge": "Badge",
    "updates-kind-report": "Rapport",
    "updates-kind-radar": "Veille scientifique",
    "updates-radar-summary": "Sélection du jour disponible · { $count } à lire",
    "updates-kind-rediscover": "Relecture",
    "updates-kind-system": "Système",
    "updates-batch-title": "Nouveaux jalons",
    "updates-batch-summary": "{ $count } badges ont progressé",
    "updates-report-summary":
      "{ $period } · { $count } activités à la création du bilan",
    "updates-report-library-only":
      "{ $period } · Des modifications de la bibliothèque ont été enregistrées",
    "badge-name-rhythm": "Rythme de recherche",
    "badge-name-papers": "Traces de lecture",
    "badge-name-return": "Retour aux idées",
    "badge-name-reading": "Lecture attentive",
    "badge-name-ink": "Réflexion à l’encre",
    "badge-name-practice": "Pratique régulière",
    "badge-name-publications": "En publication",
    "badge-name-formats": "À travers les formes",
    "badge-name-coauthors": "Co-auteurs",
    "badge-tier-bronze": "Bronze",
    "badge-tier-silver": "Argent",
    "badge-tier-gold": "Or",
    "badge-tier-diamond": "Diamant",
    "updates-settings": "Paramètres",
    "updates-report-monthly": "Bilan mensuel",
    "updates-report-annual": "Bilan annuel",
    "updates-intro-title": "Nouveautés de recherche",
    "updates-intro-summary":
      "Retrouvez ici vos badges, bilans et rappels de lecture. Choisissez les alertes et messages à recevoir dans « Paramètres → État et alertes ».",
    "updates-dismiss": "Pas intéressé",
    "updates-why-comment": "Vous avez écrit un commentaire ici.",
    "updates-why-annotations": "{ $count } annotations sur { $days } jours.",
    "updates-why-notes": "{ $count } notes sur { $days } jours.",
    "updates-why-fallback": "D'après vos annotations et notes.",
    "updates-why-recorded": "Extrait du { $date }",
  },
  "ja-JP": {
    "updates-release": "プラグインの更新情報",
    "reading-history-hint-title": "研究ダッシュボードはここから",
    "reading-history-hint-description":
      "読書履歴を開くと、ZoTracer のダッシュボードで読書・注釈・ノートを確認できます。",
    "reading-history-hint-open": "ダッシュボードを開く",
    "reading-history-hint-dismiss": "了解",
    "reading-history-hint-never": "今後表示しない",
    "reading-history-label": "読書履歴",
    "reading-history-tooltip": "ZoTracer の読書履歴を開く",
    "status-widget-hint-open": "ナビゲーションを開く",
    "status-widget-hint-dismiss": "わかりました",
    "status-widget-hint-never": "今後表示しない",
    "status-widget-label": "ZoTracer の研究アクティビティ",
    "status-widget-preparing": "ライブラリの履歴を準備しています…",
    "status-widget-metric-today": "今日",
    "status-widget-metric-week": "7日間",
    "status-widget-metric-streak": "連続",
    "status-widget-metric-total": "累計",
    "status-widget-metric-days": "活動日数",
    "status-widget-menu-primary": "メイン指標",
    "status-widget-menu-secondary": "サブ指標",
    "status-widget-menu-none": "表示しない",
    "status-widget-menu-open": "ダッシュボードを開く",
    "status-widget-panel-month": "30日間",
    "status-widget-panel-recent": "最近の読書",
    "status-widget-panel-empty": "まだ記録がありません",
    "status-widget-panel-open": "ダッシュボードを開く",
    "status-widget-panel-heat": "アクティビティ",
    "status-widget-panel-trend": "推移",
    "status-widget-panel-less": "少",
    "status-widget-panel-more": "多",
    "status-widget-panel-collections": "コレクション",
    "status-widget-panel-untitled": "無題",
    "status-widget-category-reading": "読書",
    "status-widget-category-annotations": "注釈",
    "status-widget-category-notes": "ノート",
    "status-widget-category-attachments": "添付ファイル",
    "status-widget-category-library": "ライブラリ",
    "updates-title": "更新",
    "updates-empty-title": "まだ更新はありません",
    "updates-hint": "読書から生まれたバッジ、レポート、振り返りです。",
    "updates-mark-all": "すべて既読にする",
    "updates-unread": "未読の更新 { $count } 件",
    "updates-kind-badge": "バッジ",
    "updates-kind-report": "レポート",
    "updates-kind-radar": "文献レーダー",
    "updates-radar-summary":
      "日次レポートが届きました。おすすめの文献は { $count } 件です。",
    "updates-kind-rediscover": "振り返り",
    "updates-kind-system": "システム",
    "updates-batch-title": "新しいマイルストーン",
    "updates-batch-summary": "バッジ { $count } 個のレベルが上がりました",
    "updates-report-summary":
      "{ $period } · 作成時点で { $count } 件のアクティビティ",
    "updates-report-library-only":
      "{ $period } · ライブラリの整理記録があります",
    "badge-name-rhythm": "研究リズム",
    "badge-name-papers": "論文の軌跡",
    "badge-name-return": "アイデアへの回帰",
    "badge-name-reading": "精読",
    "badge-name-ink": "文字で思考する",
    "badge-name-practice": "継続した実践",
    "badge-name-publications": "出版",
    "badge-name-formats": "多彩な形式",
    "badge-name-coauthors": "共著者",
    "badge-tier-bronze": "ブロンズ",
    "badge-tier-silver": "シルバー",
    "badge-tier-gold": "ゴールド",
    "badge-tier-diamond": "ダイヤモンド",
    "updates-settings": "設定",
    "updates-report-monthly": "月次レポート",
    "updates-report-annual": "年間レビュー",
    "updates-intro-title": "研究の更新",
    "updates-intro-summary":
      "ここでバッジ、レポート、読書の振り返りを確認できます。「設定 → ステータスと通知」で受け取る通知やメッセージを選べます。",
    "updates-dismiss": "興味がない",
    "updates-why-comment": "ここにコメントを書いています。",
    "updates-why-annotations":
      "{ $days } 日間に { $count } 件のハイライトがあります。",
    "updates-why-notes": "{ $days } 日間に { $count } 件のノートがあります。",
    "updates-why-fallback": "あなたのハイライトとノートから。",
    "updates-why-recorded": "抜粋の記録日 { $date }",
  },
  "ko-KR": {
    "updates-release": "플러그인 업데이트 내역",
    "reading-history-hint-title": "여기서부터 연구 대시보드가 시작됩니다",
    "reading-history-hint-description":
      "읽기 기록을 열어 ZoTracer 대시보드에서 읽기, 주석, 노트를 확인하세요.",
    "reading-history-hint-open": "대시보드 열기",
    "reading-history-hint-dismiss": "확인",
    "reading-history-hint-never": "다시 표시하지 않음",
    "reading-history-label": "읽기 기록",
    "reading-history-tooltip": "ZoTracer 읽기 기록 열기",
    "status-widget-hint-open": "탐색 열기",
    "status-widget-hint-dismiss": "확인",
    "status-widget-hint-never": "다시 표시하지 않음",
    "status-widget-label": "ZoTracer 연구 활동",
    "status-widget-preparing": "라이브러리 기록을 준비하는 중…",
    "status-widget-metric-today": "오늘",
    "status-widget-metric-week": "7일",
    "status-widget-metric-streak": "연속",
    "status-widget-metric-total": "누적",
    "status-widget-metric-days": "활동 일수",
    "status-widget-menu-primary": "기본 지표",
    "status-widget-menu-secondary": "보조 지표",
    "status-widget-menu-none": "표시 안 함",
    "status-widget-menu-open": "대시보드 열기",
    "status-widget-panel-month": "30일",
    "status-widget-panel-recent": "최근 읽기",
    "status-widget-panel-empty": "아직 기록이 없습니다",
    "status-widget-panel-open": "대시보드 열기",
    "status-widget-panel-heat": "활동",
    "status-widget-panel-trend": "추세",
    "status-widget-panel-less": "적음",
    "status-widget-panel-more": "많음",
    "status-widget-panel-collections": "컬렉션",
    "status-widget-panel-untitled": "제목 없음",
    "status-widget-category-reading": "읽기",
    "status-widget-category-annotations": "주석",
    "status-widget-category-notes": "노트",
    "status-widget-category-attachments": "첨부 파일",
    "status-widget-category-library": "서재",
    "updates-title": "업데이트",
    "updates-empty-title": "아직 업데이트가 없습니다",
    "updates-hint": "읽기 활동에서 나온 배지, 보고서, 되돌아보기입니다.",
    "updates-mark-all": "모두 읽음으로 표시",
    "updates-unread": "읽지 않은 업데이트 { $count }개",
    "updates-kind-badge": "배지",
    "updates-kind-report": "보고서",
    "updates-kind-radar": "문헌 레이더",
    "updates-radar-summary":
      "일일 보고서가 도착했습니다. 추천 문헌 { $count }편을 확인하세요.",
    "updates-kind-rediscover": "다시 보기",
    "updates-kind-system": "시스템",
    "updates-batch-title": "새로운 마일스톤",
    "updates-batch-summary": "배지 { $count }개의 등급이 올랐습니다",
    "updates-report-summary": "{ $period } · 생성 시점의 활동 { $count }개",
    "updates-report-library-only":
      "{ $period } · 라이브러리 정리 기록이 있습니다",
    "badge-name-rhythm": "연구 리듬",
    "badge-name-papers": "논문 흔적",
    "badge-name-return": "아이디어로 되돌아가기",
    "badge-name-reading": "정독",
    "badge-name-ink": "펜으로 생각하기",
    "badge-name-practice": "꾸준한 연습",
    "badge-name-publications": "출판으로",
    "badge-name-formats": "다양한 형태",
    "badge-name-coauthors": "공동저자",
    "badge-tier-bronze": "브론즈",
    "badge-tier-silver": "실버",
    "badge-tier-gold": "골드",
    "badge-tier-diamond": "다이아몬드",
    "updates-settings": "설정",
    "updates-report-monthly": "월간 보고서",
    "updates-report-annual": "연간 리뷰",
    "updates-intro-title": "연구 업데이트",
    "updates-intro-summary":
      "여기에서 배지, 보고서, 읽기 활동 회고를 확인할 수 있습니다. ‘설정 → 상태 표시줄 및 알림’에서 받을 알림과 메시지를 선택하세요.",
    "updates-dismiss": "관심 없음",
    "updates-why-comment": "여기에 댓글을 남겼습니다.",
    "updates-why-annotations":
      "{ $days }일 동안 { $count }개의 하이라이트가 있습니다.",
    "updates-why-notes": "{ $days }일 동안 { $count }개의 노트가 있습니다.",
    "updates-why-fallback": "내 하이라이트와 노트에서.",
    "updates-why-recorded": "발췌 기록일 { $date }",
  },
  "pt-BR": {
    "updates-release": "Notas da versão",
    "reading-history-hint-title": "Seu painel de pesquisa começa aqui",
    "reading-history-hint-description":
      "Abra o Histórico de Leitura para ver suas leituras, anotações e notas no painel do ZoTracer.",
    "reading-history-hint-open": "Abrir o painel",
    "reading-history-hint-dismiss": "Entendi",
    "reading-history-hint-never": "Não mostrar novamente",
    "reading-history-label": "Histórico de leitura",
    "reading-history-tooltip": "Abrir o histórico de leitura do ZoTracer",
    "status-widget-hint-open": "Abrir navegação",
    "status-widget-hint-dismiss": "Entendi",
    "status-widget-hint-never": "Não mostrar novamente",
    "status-widget-label": "Atividade de pesquisa do ZoTracer",
    "status-widget-preparing": "Preparando o histórico da biblioteca…",
    "status-widget-metric-today": "Hoje",
    "status-widget-metric-week": "7 dias",
    "status-widget-metric-streak": "Sequência",
    "status-widget-metric-total": "Total",
    "status-widget-metric-days": "Dias ativos",
    "status-widget-menu-primary": "Métrica principal",
    "status-widget-menu-secondary": "Métrica secundária",
    "status-widget-menu-none": "Nenhuma",
    "status-widget-menu-open": "Abrir o painel",
    "status-widget-panel-month": "30 dias",
    "status-widget-panel-recent": "Leitura recente",
    "status-widget-panel-empty": "Nenhuma atividade registrada",
    "status-widget-panel-open": "Abrir o painel",
    "status-widget-panel-heat": "Atividade",
    "status-widget-panel-trend": "Tendência",
    "status-widget-panel-less": "Menos",
    "status-widget-panel-more": "Mais",
    "status-widget-panel-collections": "Coleções",
    "status-widget-panel-untitled": "Sem título",
    "status-widget-category-reading": "Leitura",
    "status-widget-category-annotations": "Anotações",
    "status-widget-category-notes": "Notas",
    "status-widget-category-attachments": "Anexos",
    "status-widget-category-library": "Biblioteca",
    "updates-title": "Novidades",
    "updates-empty-title": "Ainda não há novidades",
    "updates-hint": "Selos, relatórios e revisões da sua leitura.",
    "updates-mark-all": "Marcar tudo como lido",
    "updates-unread": "{ $count } novidades não lidas",
    "updates-kind-badge": "Selo",
    "updates-kind-report": "Relatório",
    "updates-kind-radar": "Radar bibliográfico",
    "updates-radar-summary": "Resumo diário pronto · { $count } para ler",
    "updates-kind-rediscover": "Revisão",
    "updates-kind-system": "Sistema",
    "updates-batch-title": "Novos marcos",
    "updates-batch-summary": "{ $count } selos subiram de nível",
    "updates-report-summary":
      "{ $period } · { $count } atividades ao gerar o relatório",
    "updates-report-library-only":
      "{ $period } · Há registros de organização da biblioteca",
    "badge-name-rhythm": "Ritmo de pesquisa",
    "badge-name-papers": "Trilha de artigos",
    "badge-name-return": "Retorno às ideias",
    "badge-name-reading": "Leitura atenta",
    "badge-name-ink": "Pensar em tinta",
    "badge-name-practice": "Prática constante",
    "badge-name-publications": "Em publicação",
    "badge-name-formats": "Entre formatos",
    "badge-name-coauthors": "Coautores",
    "badge-tier-bronze": "Bronze",
    "badge-tier-silver": "Prata",
    "badge-tier-gold": "Ouro",
    "badge-tier-diamond": "Diamante",
    "updates-settings": "Configurações",
    "updates-report-monthly": "Relatório mensal",
    "updates-report-annual": "Revisão anual",
    "updates-intro-title": "Novidades de pesquisa",
    "updates-intro-summary":
      "Veja aqui seus selos, relatórios e revisões de leitura. Escolha quais alertas e mensagens receber em “Configurações → Status e alertas”.",
    "updates-dismiss": "Não tenho interesse",
    "updates-why-comment": "Você escreveu um comentário aqui.",
    "updates-why-annotations": "{ $count } destaques em { $days } dias.",
    "updates-why-notes": "{ $count } notas em { $days } dias.",
    "updates-why-fallback": "Das suas anotações e notas.",
    "updates-why-recorded": "Trecho registrado em { $date }",
  },
};

const OVERRIDES = new Map(
  Object.entries(LANGUAGE_OVERRIDES).map(([language, messages]) => [
    language,
    new Map(Object.entries(messages)),
  ]),
);

/**
 * Resolve a Fluent message, falling back to English when the catalog is not
 * loaded yet or the message is missing. getString returns the prefixed id in
 * both cases, which must never reach the collection tree.
 */
function localizedString(id: string, fallback: string): string {
  try {
    const language = Zotero.Prefs.get(LANGUAGE_PREF, true);
    const overrides =
      typeof language === "string" ? OVERRIDES.get(language) : undefined;
    if (overrides) {
      const override = overrides.get(id);
      if (override) return override;
      const english = OVERRIDES.get("en-US")?.get(id);
      if (english) return english;
    }
  } catch {
    /* preferences may be unavailable */
  }
  try {
    const value = getString(id);
    return value && !value.startsWith(`${config.addonRef}-`) ? value : fallback;
  } catch {
    return fallback;
  }
}

function rediscoverWhy(
  payload: Record<string, unknown>,
  locale: string | undefined,
): string | null {
  const reason = payload.reason;
  if (!reason || typeof reason !== "object") return null;
  const value = reason as Record<string, unknown>;
  const kind = String(value.kind || "");
  const days = Math.max(1, Number(value.days) || 1);
  const count = Math.max(
    1,
    Number(kind === "notes" ? value.notes : value.annotations) || 1,
  );
  if (kind === "comment")
    return localizedString("updates-why-comment", "You wrote a comment here.");
  // Earlier snapshots combined note and annotation dates. The number of
  // days for just one type cannot be recovered from that total.
  if (
    !value.recordedDate &&
    Number(value.notes) > 0 &&
    Number(value.annotations) > 0
  )
    return null;
  if (kind === "annotations" || kind === "notes") {
    const key =
      kind === "annotations" ? "updates-why-annotations" : "updates-why-notes";
    const fallback =
      kind === "annotations"
        ? "{ $count } highlights across { $days } days."
        : "{ $count } notes across { $days } days.";
    return localizedString(key, fallback)
      .replace(/\{\s*\$?count\s*\}/g, compactNumber(count, locale))
      .replace(/\{\s*\$?days\s*\}/g, compactNumber(days, locale));
  }
  return null;
}

function rediscoverRecordedDate(payload: Record<string, unknown>): string {
  const reason = payload.reason;
  if (!reason || typeof reason !== "object") return "";
  // Older issues only store the age of the latest activity in the group.
  // It may be unrelated to the featured excerpt, so don't infer its date.
  const date = (reason as Record<string, unknown>).recordedDate;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  return localizedString(
    "updates-why-recorded",
    "Excerpt recorded on { $date }",
  ).replace(/\{\s*\$?date\s*\}/g, date);
}

function updateFromRecord(
  row: NotificationRecord,
  locale: string | undefined,
): StatusUpdate {
  const payload = row.payload as Record<string, unknown>;
  const label = (key: string, fallback: string) =>
    typeof payload[key] === "string" ? (payload[key] as string) : fallback;
  let title: string;
  let summary: string;
  let reportKind: ReportKind | undefined;
  switch (row.kind) {
    case "badge":
      if (payload.batch === true) {
        title = localizedString("updates-batch-title", "New milestones");
        summary = localizedString(
          "updates-batch-summary",
          "{ $count } badges advanced",
        ).replace(
          /\{\s*\$?count\s*\}/g,
          compactNumber(Number(payload.count) || 0, locale),
        );
      } else {
        const badge = String(payload.badge || "");
        const tier = Number(payload.tier) || 0;
        const tierKey = ["bronze", "silver", "gold", "diamond"][tier - 1] || "";
        title = localizedString(
          `badge-name-${badge}`,
          label("title", "") || badge || "Badge",
        );
        summary = localizedString(
          `badge-tier-${tierKey}`,
          label("tierName", "") || tierKey,
        );
      }
      break;
    case "report": {
      reportKind = payload.kind === "year" ? "year" : "month";
      title =
        reportKind === "year"
          ? localizedString("updates-report-annual", "Annual review")
          : localizedString("updates-report-monthly", "Monthly report");
      const period =
        row.periodStart && row.periodEnd
          ? `${row.periodStart} – ${row.periodEnd}`
          : "";
      const message =
        reportKind === "year" && payload.count === 0
          ? localizedString(
              "updates-report-library-only",
              "{ $period } · Library curation recorded",
            )
          : localizedString(
              "updates-report-summary",
              "{ $period } · { $count } activities when generated",
            );
      summary = message
        .replace(/\{\s*\$?period\s*\}/g, period)
        .replace(
          /\{\s*\$?count\s*\}/g,
          compactNumber(Number(payload.count) || 0, locale),
        );
      break;
    }
    case "radar":
      title = localizedString("updates-kind-radar", "Literature Radar");
      summary = localizedString(
        "updates-radar-summary",
        "Daily digest ready · { $count } recommended",
      ).replace(
        /\{\s*\$?count\s*\}/g,
        compactNumber(Number(payload.count) || 0, locale),
      );
      break;
    case "rediscover":
      title = label(
        "title",
        localizedString("updates-kind-rediscover", "From your reading history"),
      );
      summary =
        [rediscoverWhy(payload, locale), rediscoverRecordedDate(payload)]
          .filter(Boolean)
          .join(" · ") ||
        localizedString(
          "updates-why-fallback",
          "From your annotations and notes.",
        );
      break;
    default:
      if (typeof payload.releaseVersion === "string") {
        title = "ZoTracer v" + payload.releaseVersion;
        summary = localizedString("updates-release", "Update history");
      } else if (payload.intro === true) {
        title = localizedString("updates-intro-title", "Research updates");
        summary = localizedString(
          "updates-intro-summary",
          "Find badges, reports and reading reviews here. Choose which alerts and messages you receive in Settings → Status & alerts.",
        );
      } else {
        title = label(
          "title",
          localizedString("updates-kind-system", "Update"),
        );
        summary = label("summary", "");
      }
  }
  const date = new Date(row.createdAt);
  const valid = Number.isFinite(date.getTime());
  const day = valid
    ? date.toLocaleDateString(locale, {
        year:
          date.getFullYear() !== new Date().getFullYear()
            ? "numeric"
            : undefined,
        month: "short",
        day: "numeric",
        weekday: "short",
      })
    : "";
  const time = valid
    ? date.toLocaleTimeString(locale, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  return {
    id: row.id,
    kind: row.kind,
    title,
    summary,
    day,
    recommendationCount:
      row.kind === "radar"
        ? compactNumber(Number(payload.count) || 0, locale)
        : undefined,
    time,
    unread: row.readAt === null,
    reportKind,
    periodStart: row.periodStart || undefined,
    releaseVersion:
      row.kind === "system" && typeof payload.releaseVersion === "string"
        ? payload.releaseVersion
        : undefined,
    ...(row.kind === "rediscover" && {
      articleKey: label("articleKey", "") || undefined,
      libraryID: Number(payload.libraryID) || undefined,
      annotationKey: label("annotationKey", "") || undefined,
      // A null key means this review deliberately points to the paper.
      legacyExcerpt:
        payload.annotationKey === undefined
          ? label("summary", "") || undefined
          : undefined,
    }),
  };
}

type DashboardRequest = {
  view?: string;
  settingsTab?: string;
  releaseVersion?: string;
  reportKind?: ReportKind;
  reportAnchor?: string;
  radarRun?: string;
};

type RecoveryStatus = { status?: string };
type StatusDatabase = {
  getActivitySummary: () => Promise<ActivitySummary>;
  getHistoryBackfillStatus?: () => Promise<RecoveryStatus | null>;
  getCharteroImportStatus?: () => Promise<RecoveryStatus | null>;
  listNotifications: (options?: {
    limit?: number;
    offset?: number;
    unreadOnly?: boolean;
  }) => Promise<NotificationRecord[]>;
  countUnreadNotifications: () => Promise<number>;
  markNotificationRead: (id: string) => Promise<boolean>;
  markAllNotificationsRead: () => Promise<void>;
  findReviewAnnotation: (
    articleKey: string,
    excerpt: string,
  ) => Promise<string | null>;
  dismissRediscover: (
    articleKey: string,
    notificationId?: string,
  ) => Promise<void>;
};

type ZotracerNamespace = {
  DatabaseManager?: { getInstance: () => StatusDatabase };
  Mcp?: Pick<McpReceiver, "onReceipt">;
};

type PrefsWithObservers = typeof Zotero.Prefs & {
  registerObserver: (
    name: string,
    handler: (value: unknown) => void,
    global: boolean,
  ) => symbol;
  unregisterObserver: (symbol: symbol) => void;
};

function zotracerNamespace() {
  return (Zotero as unknown as { ZoTracer?: ZotracerNamespace }).ZoTracer;
}

function prefsWithObservers() {
  return Zotero.Prefs as unknown as PrefsWithObservers;
}

type StatusWidgetState = {
  disposed: boolean;
  handle?: StatusWidgetHandle;
  hintDispose?: () => void;
  observers: symbol[];
};

export type LibraryView = {
  loaded: boolean;
  collectionsView: any;
  getElement(id: string): HTMLElement | null;
};

type HistoryBinding = {
  cancelled: boolean;
  ready: Promise<void>;
  cancel: () => void;
  dispose?: () => void;
  timer?: number;
  wake?: () => void;
};

export class UIManager {
  private static instance: UIManager;
  private windows = new Map<
    Window,
    {
      views: Map<LibraryView | undefined, HistoryBinding>;
      onUnload: () => void;
    }
  >();
  private widgets = new Map<Window, StatusWidgetState>();
  private dashboard: Window | null = null;
  private updatesObserver?: symbol;
  private hintWindow: { owner: Window | null } = { owner: null };

  private constructor() {}
  public static getInstance(): UIManager {
    return (this.instance ||= new UIManager());
  }

  public async registerReadingHistory(
    win: Window,
    libraryView?: LibraryView,
  ): Promise<void> {
    // Zotero 11 can start without a library tab. Later tabs arrive via
    // onLibraryViewLoad. Earlier versions have one tree per window.
    const pane = (win as any).ZoteroPane;
    if (!libraryView && pane?.libraryViews) {
      const views: LibraryView[] = pane.libraryViews;
      await Promise.all(
        views.map((view) => this.registerReadingHistory(win, view)),
      );
      return;
    }
    if (win.closed || libraryView?.loaded === false) return;
    let state = this.windows.get(win);
    if (!state) {
      state = { views: new Map(), onUnload: () => void this.unregisterUI(win) };
      this.windows.set(win, state);
      win.addEventListener("unload", state.onUnload, { once: true });
      win.document.getElementById("ZoTracer-button")?.remove();
    }
    const existing = state.views.get(libraryView);
    if (existing) return existing.ready;
    let cancel!: () => void;
    const cancelled = new Promise<void>((resolve) => {
      cancel = resolve;
    });
    const binding: HistoryBinding = {
      cancelled: false,
      ready: Promise.resolve(),
      cancel,
    };
    state.views.set(libraryView, binding);
    binding.ready = (async () => {
      for (
        let attempt = 0;
        attempt < 100 && !binding.cancelled && !win.closed;
        attempt++
      ) {
        const view = (libraryView ?? (win as any).ZoteroPane)?.collectionsView;
        if (view?.tree || view?.waitForLoad) {
          if (view.waitForLoad)
            await Promise.race([view.waitForLoad(), cancelled]);
          if (binding.cancelled || win.closed || libraryView?.loaded === false)
            return;
          const container = libraryView
            ? libraryView.getElement("zotero-collections-tree")
            : win.document.getElementById("zotero-collections-tree");
          if (!container)
            throw new Error("Zotero collection tree container unavailable");
          binding.dispose = installReadingHistoryEntry({
            view,
            document: win.document,
            container,
            userLibraryID: Zotero.Libraries.userLibraryID,
            Row: (Zotero as any).CollectionTreeRow,
            label: localizedString("reading-history-label", "Reading History"),
            tooltip: localizedString(
              "reading-history-tooltip",
              "Open ZoTracer reading history",
            ),
            open: () => {
              void this.openActivityLogWindow(win);
            },
            styleURL: `chrome://${config.addonRef}/content/readingHistory.css?v=${encodeURIComponent(version)}`,
          });
          const disposeEntry = binding.dispose;
          try {
            const statusHintPending =
              statusWidgetEnabled() &&
              (() => {
                try {
                  return statusWidgetHintEligible(version, (key) =>
                    Zotero.Prefs.get(key, true),
                  );
                } catch {
                  return false;
                }
              })();
            if (!statusHintPending) {
              const disposeHint = installReadingHistoryHint({
                win,
                container,
                version,
                shared: this.hintWindow,
                getPref: (key) => Zotero.Prefs.get(key, true),
                setPref: (key, value) => Zotero.Prefs.set(key, value, true),
                strings: {
                  title: localizedString(
                    "reading-history-hint-title",
                    "Your research dashboard starts here",
                  ),
                  description: localizedString(
                    "reading-history-hint-description",
                    "Open Reading History to view your reading, annotations and notes in the ZoTracer dashboard.",
                  ),
                  open: localizedString(
                    "reading-history-hint-open",
                    "Open dashboard",
                  ),
                  dismiss: localizedString(
                    "reading-history-hint-dismiss",
                    "Got it",
                  ),
                  never: localizedString(
                    "reading-history-hint-never",
                    "Don't show again",
                  ),
                },
                open: () => {
                  void this.openActivityLogWindow(win);
                },
                onError: (error) =>
                  ztoolkit.log("[ZoTracer] Entry guidance failed", error),
              });
              binding.dispose = () => {
                disposeHint();
                disposeEntry?.();
              };
            }
          } catch (error) {
            ztoolkit.log("[ZoTracer] Unable to install entry guidance", error);
          }
          return;
        }
        await new Promise<void>((resolve) => {
          binding.wake = resolve;
          binding.timer = win.setTimeout(resolve, 100);
        });
        binding.timer = undefined;
        binding.wake = undefined;
      }
      if (!binding.cancelled && !win.closed)
        throw new Error("Zotero collection tree did not become ready");
    })().catch((error) =>
      ztoolkit.log(
        "[ZoTracer] Unable to register Reading History entry",
        error,
      ),
    );
    return binding.ready;
  }

  /**
   * Put the activity pill in the title-bar toolbar, immediately left of the
   * sync button. Independent of the collection tree so it also works before
   * the tree is ready, and disposed with the window.
   */
  public async registerStatusWidget(win: Window): Promise<void> {
    if (this.widgets.has(win)) return;
    const manager = zotracerNamespace()?.DatabaseManager;
    if (!manager?.getInstance) return;
    const state: StatusWidgetState = { disposed: false, observers: [] };
    this.widgets.set(win, state);
    const react = () => {
      if (!state.disposed) this.applyStatusWidget(win);
    };
    // Strings are captured when the widget mounts, so a language change has
    // to rebuild it rather than repaint it.
    const relabel = () => {
      if (!state.disposed) this.applyStatusWidget(win, true);
    };
    for (const key of [ENABLED_PREF, PRIMARY_PREF, SECONDARY_PREF]) {
      try {
        state.observers.push(
          prefsWithObservers().registerObserver(key, react, true),
        );
      } catch (error) {
        ztoolkit.log("[ZoTracer] Unable to observe the status pref", error);
      }
    }
    try {
      state.observers.push(
        prefsWithObservers().registerObserver(LANGUAGE_PREF, relabel, true),
        prefsWithObservers().registerObserver(
          COLLECTION_PREF,
          () => {
            if (!state.disposed) void state.handle?.refresh();
          },
          true,
        ),
      );
    } catch (error) {
      ztoolkit.log("[ZoTracer] Unable to observe the language pref", error);
    }
    this.ensureUpdatesObserver();
    this.applyStatusWidget(win);
  }

  /**
   * Every window watches the same revision preference, so a message created or
   * read in one window refreshes the pill in the others without a restart.
   */
  private ensureUpdatesObserver(): void {
    if (this.updatesObserver) return;
    try {
      this.updatesObserver = prefsWithObservers().registerObserver(
        UPDATES_REVISION_PREF,
        () => {
          for (const [win, state] of this.widgets) {
            if (state.disposed || win.closed) continue;
            try {
              void Promise.resolve(state.handle?.refresh()).catch(() => {});
            } catch (error) {
              ztoolkit.log(
                "[ZoTracer] Unable to refresh the research updates",
                error,
              );
            }
          }
        },
        true,
      );
    } catch (error) {
      ztoolkit.log("[ZoTracer] Unable to observe the updates revision", error);
    }
  }

  /** Mount, re-render, or remove the pill for the current preferences. */
  private applyStatusWidget(win: Window, rebuild = false): void {
    const state = this.widgets.get(win);
    if (!state || state.disposed || win.closed) return;
    if (!statusWidgetEnabled()) {
      state.hintDispose?.();
      state.hintDispose = undefined;
      state.handle?.dispose();
      state.handle = undefined;
      return;
    }
    if (state.handle) {
      if (!rebuild) {
        state.handle.render();
        return;
      }
      state.hintDispose?.();
      state.hintDispose = undefined;
      state.handle.dispose();
      state.handle = undefined;
    }
    const manager = zotracerNamespace()?.DatabaseManager;
    if (!manager?.getInstance) return;
    const container = win.document.getElementById("zotero-tabs-toolbar");
    if (!container) {
      ztoolkit.log("[ZoTracer] Status widget container is unavailable");
      return;
    }
    const widgetLocale = () => {
      const language = readPref(LANGUAGE_PREF);
      if (typeof language === "string" && OVERRIDES.has(language))
        return language;
      try {
        return Zotero.locale;
      } catch {
        return undefined;
      }
    };
    const readPref = (key: string) => {
      try {
        return Zotero.Prefs.get(key, true);
      } catch {
        return undefined;
      }
    };
    const writePref = (key: string, value: string) => {
      try {
        Zotero.Prefs.set(key, value, true);
      } catch (error) {
        ztoolkit.log("[ZoTracer] Unable to store the status metric", error);
      }
    };
    try {
      const database = manager.getInstance();
      state.handle = installStatusWidget({
        doc: win.document,
        sidebarHost:
          win.document.getElementById("tabs-deck")?.parentElement ?? undefined,
        sharedSidebar: {
          getTarget: () => {
            const tabs = (win as any).Zotero_Tabs;
            const library =
              tabs?.selectedIsLibrary ?? tabs?.selectedType === "library";
            const view = library && (win as any).ZoteroPane?.libraryView;
            const getElement = (id: string) =>
              view?.getElement
                ? view.getElement(id)
                : win.document.getElementById(id);
            const host = getElement(
              library ? "zotero-item-pane" : "zotero-context-pane",
            );
            return host
              ? {
                  host,
                  splitter: getElement(
                    library
                      ? "zotero-items-splitter"
                      : "zotero-context-splitter",
                  ),
                }
              : undefined;
          },
        },
        navigation: {
          pendingTitleCount: () =>
            ResearchNavigation.getInstance().pendingTitleCount(),
          generateTitles: (onProgress) =>
            ResearchNavigation.getInstance().generateNow(win, onProgress),
          getDocuments: () => ResearchNavigation.getInstance().documents(win),
          locate: (row) => ResearchNavigation.getInstance().locate(win, row),
          subscribe: (listener) =>
            ResearchNavigation.getInstance().subscribe(listener),
          strings:
            NAVIGATION_STRINGS[widgetLocale() || "en-US"] ||
            NAVIGATION_STRINGS[
              widgetLocale()?.split("-")[0] === "zh" ? "zh-CN" : "en-US"
            ],
          read: (key) => readPref(`${config.prefsPrefix}.navigation.${key}`),
          write: (key, value) =>
            writePref(`${config.prefsPrefix}.navigation.${key}`, value),
        },
        container,
        anchor: win.document.getElementById("zotero-tb-sync"),
        getSummary: () => database.getActivitySummary(),
        getRecovery: async () => {
          try {
            const [history, chartero] = await Promise.all([
              database.getHistoryBackfillStatus
                ? database.getHistoryBackfillStatus()
                : null,
              database.getCharteroImportStatus
                ? database.getCharteroImportStatus()
                : null,
            ]);
            return {
              running:
                history?.status === "running" || chartero?.status === "running",
            };
          } catch {
            return { running: false };
          }
        },
        open: () => {
          void this.openActivityLogWindow(win);
        },
        getUpdates: async ({ unreadOnly = false, limit = 25 } = {}) => {
          if (limit === 0)
            return {
              items: [],
              unread: await database.countUnreadNotifications(),
            };
          // Apply the filter before paging. One extra row tells us whether
          // there is another page without counting the entire inbox again.
          const readWindow = async () => {
            const records = await database.listNotifications({
              limit: Math.min(50, limit + 1),
              unreadOnly,
            });
            if (records.length < 50) return records;
            while (records.length <= limit) {
              const size = Math.min(50, limit + 1 - records.length);
              const page = await database.listNotifications({
                limit: size,
                offset: records.length,
                unreadOnly,
              });
              records.push(...page);
              if (page.length < size) break;
            }
            return records;
          };
          const [items, unread] = await Promise.all([
            readWindow(),
            database.countUnreadNotifications(),
          ]);
          const locale = widgetLocale();
          return {
            items: items
              .slice(0, limit)
              .map((item) => updateFromRecord(item, locale)),
            hasMore: items.length > limit,
            unread,
          };
        },
        markAllUpdatesRead: async () => {
          await database.markAllNotificationsRead();
        },
        dismissUpdate: async (update) => {
          if (update.kind !== "rediscover" || !update.articleKey) return;
          await database.dismissRediscover(update.articleKey, update.id);
        },
        openSettings: () => {
          void this.openActivityLogWindow(win, {
            view: "settings",
            settingsTab: "status",
          });
        },
        openUpdate: async (update) => {
          try {
            const changed = await database.markNotificationRead(update.id);
            if (!changed) {
              ztoolkit.log(
                "[ZoTracer] Notification was already read or missing",
                update.id,
              );
            }
          } catch (error) {
            ztoolkit.log(
              "[ZoTracer] Unable to mark notification read",
              update.id,
              error,
            );
          }
          const options: DashboardRequest = {};
          if (update.kind === "report") {
            options.view = "reports";
            options.reportKind = update.reportKind || "month";
            options.reportAnchor = update.periodStart;
          } else if (update.kind === "badge") {
            options.view = "milestones";
          } else if (update.kind === "radar") {
            options.view = "insights";
            options.radarRun = update.id.slice("radar:".length);
          } else if (update.kind === "rediscover") {
            const { libraryID, legacyExcerpt } = update;
            // The stable review ID also contains the paper key.
            const articleKey =
              update.articleKey ||
              /^rediscover:([a-z0-9]+):/i.exec(update.id)?.[1];
            if (
              !articleKey ||
              (libraryID && libraryID !== Zotero.Libraries.userLibraryID)
            )
              throw Error("Review item unavailable");
            let annotationKey = update.annotationKey;
            if (legacyExcerpt) {
              try {
                annotationKey =
                  (await database.findReviewAnnotation(
                    articleKey,
                    legacyExcerpt,
                  )) ?? undefined;
              } catch (error) {
                ztoolkit.log(
                  "[ZoTracer] Could not resolve old review excerpt",
                  error,
                );
              }
            }
            return ResearchNavigation.getInstance().openReview(
              win,
              articleKey,
              annotationKey,
            );
          } else if (update.kind === "system") {
            options.view = "settings";
            if (update.releaseVersion)
              options.releaseVersion = update.releaseVersion;
            else options.settingsTab = "status";
          }
          void this.openActivityLogWindow(win, options);
        },
        locale: widgetLocale(),
        getSlots: () => {
          const primary = readPref(PRIMARY_PREF);
          const secondary = readPref(SECONDARY_PREF);
          return {
            primary: isMetric(primary) ? primary : DEFAULT_PRIMARY,
            secondary:
              secondary === "none"
                ? null
                : isMetric(secondary)
                  ? secondary
                  : DEFAULT_SECONDARY,
          };
        },
        setSlot: (slot, metric) => {
          writePref(
            slot === "primary" ? PRIMARY_PREF : SECONDARY_PREF,
            metric ?? "none",
          );
        },
        subscribe: (listener) => {
          const offActivity = ActivityLog.onChange(listener);
          const offReceipt = zotracerNamespace()?.Mcp?.onReceipt?.(listener);
          return () => {
            offActivity();
            offReceipt?.();
          };
        },
        styleURL: `chrome://${config.addonRef}/content/statusWidget.css?v=${encodeURIComponent(version)}${statusStyleReload}`,
        strings: {
          label: localizedString(
            "status-widget-label",
            "ZoTracer research activity",
          ),
          preparing: localizedString(
            "status-widget-preparing",
            "Preparing your library history…",
          ),
          metrics: {
            today: localizedString("status-widget-metric-today", "Today"),
            week: localizedString("status-widget-metric-week", "7 days"),
            month: localizedString("status-widget-panel-month", "30 days"),
            streak: localizedString("status-widget-metric-streak", "Streak"),
            total: localizedString("status-widget-metric-total", "Total"),
            days: localizedString("status-widget-metric-days", "Days recorded"),
          },
          menuPrimary: localizedString(
            "status-widget-menu-primary",
            "Primary metric",
          ),
          menuSecondary: localizedString(
            "status-widget-menu-secondary",
            "Secondary metric",
          ),
          menuNone: localizedString("status-widget-menu-none", "None"),
          menuOpen: localizedString(
            "status-widget-menu-open",
            "Open dashboard",
          ),
          updates: {
            title: localizedString("updates-intro-title", "Research updates"),
            emptyTitle: localizedString(
              "updates-empty-title",
              "No updates yet",
            ),
            markAll: localizedString("updates-mark-all", "Mark all read"),
            unread: localizedString("updates-unread", "{count} unread updates"),
            settings: localizedString("updates-settings", "Settings"),
            dismiss: localizedString("updates-dismiss", "Not interested"),
            kinds: {
              badge: localizedString("updates-kind-badge", "Badge"),
              report: localizedString("updates-kind-report", "Report"),
              radar: localizedString("updates-kind-radar", "Literature Radar"),
              rediscover: localizedString("updates-kind-rediscover", "Review"),
              system: localizedString("updates-kind-system", "System"),
            },
          },
          panel: {
            open: localizedString("status-widget-panel-open", "Open dashboard"),
          },
        },
      });
    } catch (error) {
      state.handle = undefined;
      ztoolkit.log("[ZoTracer] Unable to install the status widget", error);
    }
    if (state.handle) this.installStatusHint(win, state);
  }

  private installStatusHint(win: Window, state: StatusWidgetState): void {
    const language = String(
      Zotero.Prefs.get(LANGUAGE_PREF, true) || Zotero.locale || "en-US",
    );
    const copy =
      NAVIGATION_STRINGS[language] ||
      NAVIGATION_STRINGS[Zotero.locale] ||
      NAVIGATION_STRINGS["en-US"];

    state.hintDispose?.();
    state.hintDispose = undefined;
    try {
      state.hintDispose = installStatusWidgetHint({
        win,
        container: win.document.getElementById(
          "zotero-tabs-toolbar",
        ) as HTMLElement,
        version,
        shared: this.hintWindow,
        getPref: (key) => Zotero.Prefs.get(key, true),
        setPref: (key, value) => Zotero.Prefs.set(key, value, true),
        strings: {
          title: copy.label,
          description: copy.hint,
          open: localizedString("status-widget-hint-open", copy.label),
          dismiss: localizedString("status-widget-hint-dismiss", "Got it"),
          never: localizedString(
            "status-widget-hint-never",
            "Don't show again",
          ),
        },
        open: () => {
          state.handle?.showNavigation?.();
        },
        onError: (error) =>
          ztoolkit.log("[ZoTracer] Status hint failed", error),
      });
    } catch (error) {
      ztoolkit.log("[ZoTracer] Unable to install the status hint", error);
    }
  }

  public async openActivityLogWindow(
    win: Window,
    options: DashboardRequest = {},
  ) {
    if (this.dashboard && !this.dashboard.closed) {
      if (options.view || options.reportKind) {
        const target = this.dashboard as Window & {
          ZoTracerDashboardView?: (request: DashboardRequest) => void;
        };
        if (typeof target.ZoTracerDashboardView === "function")
          target.ZoTracerDashboardView(options);
      }
      this.dashboard.focus();
      return;
    }
    if (win.closed || !(Zotero as any).ZoTracer?.DatabaseManager) return;
    try {
      (Zotero as any).ZoTracer?.Diagnostics?.record("dashboard.open");
      const params: string[] = [`v=${encodeURIComponent(version)}`];
      if (options.view) params.push(`view=${encodeURIComponent(options.view)}`);
      if (options.releaseVersion)
        params.push(
          `releaseVersion=${encodeURIComponent(options.releaseVersion)}`,
        );
      if (options.settingsTab)
        params.push(`settingsTab=${encodeURIComponent(options.settingsTab)}`);
      if (options.reportKind)
        params.push(`reportKind=${encodeURIComponent(options.reportKind)}`);
      if (options.reportAnchor)
        params.push(`reportAnchor=${encodeURIComponent(options.reportAnchor)}`);
      if (options.radarRun)
        params.push(`radarRun=${encodeURIComponent(options.radarRun)}`);
      const query = params.join("&");
      this.dashboard = win.open(
        `chrome://${config.addonRef}/content/activityLog.xhtml${query ? `?${query}` : ""}`,
        "ZoTracer-activity-log",
        "chrome,centerscreen,resizable",
      );
      this.dashboard?.focus();
      if (!this.dashboard)
        ztoolkit.log("[ZoTracer] Failed to open reading history window");
    } catch (error) {
      ztoolkit.log("[ZoTracer] Error opening reading history window", error);
    }
  }

  public async unregisterReadingHistory(
    win: Window,
    libraryView?: LibraryView,
  ): Promise<void> {
    const state = this.windows.get(win);
    if (!state) return;
    const pending = [];
    for (const [view, binding] of state.views) {
      if (libraryView && view !== libraryView) continue;
      state.views.delete(view);
      binding.cancelled = true;
      binding.cancel();
      if (binding.timer !== undefined) win.clearTimeout(binding.timer);
      binding.wake?.();
      try {
        binding.dispose?.();
      } catch (error) {
        ztoolkit.log("[ZoTracer] Error removing Reading History entry", error);
      }
      pending.push(binding.ready);
    }
    if (!state.views.size) {
      win.removeEventListener("unload", state.onUnload);
      this.windows.delete(win);
    }
    await Promise.all(pending);
  }

  public async unregisterUI(win?: Window) {
    const targets = win
      ? [win]
      : [...new Set([...this.windows.keys(), ...this.widgets.keys()])];
    for (const target of targets) {
      const widget = this.widgets.get(target);
      if (widget) {
        widget.disposed = true;
        try {
          widget.handle?.dispose();
        } catch (error) {
          ztoolkit.log("[ZoTracer] Error removing the status widget", error);
        }
        for (const symbol of widget.observers) {
          try {
            prefsWithObservers().unregisterObserver(symbol);
          } catch {
            /* the observer list may already be gone */
          }
        }
        this.widgets.delete(target);
      }
      await this.unregisterReadingHistory(target);
    }
    if (!win) {
      if (this.updatesObserver) {
        try {
          prefsWithObservers().unregisterObserver(this.updatesObserver);
        } catch {
          /* the observer may already be gone */
        }
        this.updatesObserver = undefined;
      }
      if (this.dashboard && !this.dashboard.closed) this.dashboard.close();
      this.dashboard = null;
    }
  }
}

/** The pill is on unless the user explicitly turned it off. */
function statusWidgetEnabled(): boolean {
  try {
    return Zotero.Prefs.get(ENABLED_PREF, true) !== false;
  } catch {
    return true;
  }
}

/** Give the preference pane real values on first run. */
export function ensureStatusWidgetDefaults() {
  const defaults: Array<[string, string | boolean]> = [
    [ENABLED_PREF, true],
    [PRIMARY_PREF, DEFAULT_PRIMARY],
    [SECONDARY_PREF, DEFAULT_SECONDARY],
  ];
  for (const [key, value] of defaults) {
    try {
      if (Zotero.Prefs.get(key, true) === undefined)
        Zotero.Prefs.set(key, value, true);
    } catch {
      /* preferences may be unavailable during shutdown */
    }
  }
}
