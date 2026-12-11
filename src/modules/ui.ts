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
  isMetric,
  type ActivitySummary,
  type MetricId,
} from "./activitySummary";
import type { ActivityDigest } from "./activityDigest";
import { ActivityLog } from "./activitiesLog";
import type { NotificationRecord } from "./db/notifications";
import { WEEKLY_REVIEW_PREF } from "./weeklyReport";
import { UPDATES_REVISION_PREF } from "./database";

const LANGUAGE_PREF = "extensions.zotero.zotracer.dashboard.language";
const ENABLED_PREF = `${config.prefsPrefix}.${STATUS_WIDGET_ENABLED_PREF}`;
const PRIMARY_PREF = `${config.prefsPrefix}.${STATUS_WIDGET_PRIMARY_PREF}`;
const SECONDARY_PREF = `${config.prefsPrefix}.${STATUS_WIDGET_SECONDARY_PREF}`;
const DEFAULT_PRIMARY: MetricId = "today";
const DEFAULT_SECONDARY: MetricId = "total";
// Mirrors addon.ftl for the collection-tree entry and its guidance. The dashboard can
// override the interface language, and this entry has to follow it; Fluent
// here always resolves through the Zotero locale.
const LANGUAGE_OVERRIDES: Record<string, Record<string, string>> = {
  "en-US": {
    "reading-history-hint-title": "Your research dashboard starts here",
    "reading-history-hint-description":
      "Open Reading History to view your reading, annotations and notes in the ZoTracer dashboard.",
    "reading-history-hint-open": "Open dashboard",
    "reading-history-hint-dismiss": "Got it",
    "reading-history-hint-never": "Don't show again",
    "reading-history-label": "Reading History",
    "reading-history-tooltip": "Open ZoTracer reading history",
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
  },
  "zh-CN": {
    "reading-history-hint-title": "从这里打开研究面板",
    "reading-history-hint-description":
      "点击「阅读历史」，即可在 ZoTracer 研究面板中查看阅读、批注与笔记记录。",
    "reading-history-hint-open": "打开研究面板",
    "reading-history-hint-dismiss": "知道了",
    "reading-history-hint-never": "不再显示",
    "reading-history-label": "阅读历史",
    "reading-history-tooltip": "打开 ZoTracer 阅读历史",
    "status-widget-label": "ZoTracer 记录小结",
    "status-widget-preparing": "正在整理你的记录…",
    "status-widget-metric-today": "今日",
    "status-widget-metric-week": "近7天",
    "status-widget-metric-streak": "连续",
    "status-widget-metric-total": "累计",
    "status-widget-metric-days": "记录天数",
    "status-widget-menu-primary": "主指标",
    "status-widget-menu-secondary": "副指标",
    "status-widget-menu-none": "不显示",
    "status-widget-menu-open": "打开研究面板",
    "status-widget-panel-month": "30天",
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
  },
  "de-DE": {
    "reading-history-hint-title": "Ihr Forschungs-Dashboard beginnt hier",
    "reading-history-hint-description":
      "Öffnen Sie die Lesehistorie, um Ihr Lesen, Ihre Markierungen und Notizen im ZoTracer-Dashboard zu sehen.",
    "reading-history-hint-open": "Dashboard öffnen",
    "reading-history-hint-dismiss": "Verstanden",
    "reading-history-hint-never": "Nicht mehr anzeigen",
    "reading-history-label": "Lesehistorie",
    "reading-history-tooltip": "ZoTracer-Lesehistorie öffnen",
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
  },
  "es-ES": {
    "reading-history-hint-title": "Tu panel de investigación empieza aquí",
    "reading-history-hint-description":
      "Abre el historial de lectura para ver tus lecturas, anotaciones y notas en el panel de ZoTracer.",
    "reading-history-hint-open": "Abrir el panel",
    "reading-history-hint-dismiss": "Entendido",
    "reading-history-hint-never": "No mostrar de nuevo",
    "reading-history-label": "Historial de lectura",
    "reading-history-tooltip": "Abrir el historial de lectura de ZoTracer",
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
  },
  "fr-FR": {
    "reading-history-hint-title":
      "Votre tableau de bord de recherche commence ici",
    "reading-history-hint-description":
      "Ouvrez l’historique de lecture pour voir vos lectures, annotations et notes dans le tableau de bord ZoTracer.",
    "reading-history-hint-open": "Ouvrir le tableau de bord",
    "reading-history-hint-dismiss": "J’ai compris",
    "reading-history-hint-never": "Ne plus afficher",
    "reading-history-label": "Historique de lecture",
    "reading-history-tooltip": "Ouvrir l’historique de lecture ZoTracer",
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
  },
  "ja-JP": {
    "reading-history-hint-title": "研究ダッシュボードはここから",
    "reading-history-hint-description":
      "読書履歴を開くと、ZoTracer のダッシュボードで読書・注釈・ノートを確認できます。",
    "reading-history-hint-open": "ダッシュボードを開く",
    "reading-history-hint-dismiss": "了解",
    "reading-history-hint-never": "今後表示しない",
    "reading-history-label": "読書履歴",
    "reading-history-tooltip": "ZoTracer の読書履歴を開く",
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
  },
  "ko-KR": {
    "reading-history-hint-title": "여기서부터 연구 대시보드가 시작됩니다",
    "reading-history-hint-description":
      "읽기 기록을 열어 ZoTracer 대시보드에서 읽기, 주석, 노트를 확인하세요.",
    "reading-history-hint-open": "대시보드 열기",
    "reading-history-hint-dismiss": "확인",
    "reading-history-hint-never": "다시 표시하지 않음",
    "reading-history-label": "읽기 기록",
    "reading-history-tooltip": "ZoTracer 읽기 기록 열기",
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
  },
  "pt-BR": {
    "reading-history-hint-title": "Seu painel de pesquisa começa aqui",
    "reading-history-hint-description":
      "Abra o Histórico de Leitura para ver suas leituras, anotações e notas no painel do ZoTracer.",
    "reading-history-hint-open": "Abrir o painel",
    "reading-history-hint-dismiss": "Entendi",
    "reading-history-hint-never": "Não mostrar novamente",
    "reading-history-label": "Histórico de leitura",
    "reading-history-tooltip": "Abrir o histórico de leitura do ZoTracer",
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
    const override = overrides?.get(id);
    if (override) return override;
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

function rediscoverWhy(payload: Record<string, unknown>): string | null {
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
  if (kind === "annotations" || kind === "notes") {
    const key =
      kind === "annotations" ? "updates-why-annotations" : "updates-why-notes";
    const fallback =
      kind === "annotations"
        ? "{ $count } highlights across { $days } days."
        : "{ $count } notes across { $days } days.";
    return localizedString(key, fallback)
      .replace(/\{\s*\$?count\s*\}/g, String(count))
      .replace(/\{\s*\$?days\s*\}/g, String(days));
  }
  return null;
}

function rediscoverLastRead(payload: Record<string, unknown>): string {
  const reason = payload.reason;
  if (!reason || typeof reason !== "object") return "";
  const days = Math.max(
    1,
    Number((reason as Record<string, unknown>).lastDays) || 0,
  );
  if (!days) return "";
  return localizedString(
    "updates-why-last-read",
    "last read { $days } days ago",
  ).replace(/\{\s*\$?days\s*\}/g, String(days));
}

function updateFromRecord(
  row: NotificationRecord,
  locale: string | undefined,
): StatusUpdate {
  const payload = row.payload as Record<string, unknown>;
  const label = (key: string, fallback: string) =>
    typeof payload[key] === "string" ? (payload[key] as string) : fallback;
  let title = "";
  let summary = "";
  switch (row.kind) {
    case "badge":
      if (payload.batch === true) {
        title = localizedString("updates-batch-title", "New milestones");
        summary = localizedString(
          "updates-batch-summary",
          "{ $count } new tiers",
        ).replace(/\{\s*\$?count\s*\}/g, String(payload.count || 0));
      } else {
        const badge = String(payload.badge || "");
        const tier = Number(payload.tier) || 0;
        const tierKey = ["bronze", "silver", "gold", "diamond"][tier - 1] || "";
        title =
          label("title", "") ||
          localizedString(`badge-name-${badge}`, badge || "Badge");
        summary =
          label("tierName", "") ||
          localizedString(`badge-tier-${tierKey}`, tierKey);
      }
      break;
    case "report": {
      const reportKind =
        payload.kind === "month"
          ? "month"
          : payload.kind === "year"
            ? "year"
            : "week";
      // The catalogs name the cadences weekly/monthly/annual, not week/month/year.
      const reportTitleKey = {
        week: "updates-report-weekly",
        month: "updates-report-monthly",
        year: "updates-report-annual",
      }[reportKind];
      title = label(
        "title",
        localizedString(
          reportTitleKey,
          reportKind === "year"
            ? "Annual review"
            : reportKind === "month"
              ? "Monthly report"
              : "Weekly report",
        ),
      );
      const period =
        row.periodStart && row.periodEnd
          ? `${row.periodStart} – ${row.periodEnd}`
          : "";
      summary =
        label("summary", "") ||
        localizedString(
          "updates-report-summary",
          "{ $period } · { $count } activities",
        )
          .replace(/\{\s*\$?period\s*\}/g, period)
          .replace(/\{\s*\$?count\s*\}/g, String(payload.count || 0));
      break;
    }
    case "rediscover":
      title = label(
        "title",
        localizedString("updates-kind-rediscover", "From your reading history"),
      );
      summary =
        [rediscoverWhy(payload), rediscoverLastRead(payload)]
          .filter(Boolean)
          .join(" · ") ||
        localizedString(
          "updates-why-fallback",
          "From your annotations and notes.",
        );
      break;
    default:
      if (payload.intro === true) {
        title = localizedString("updates-intro-title", "Research updates");
        summary = localizedString(
          "updates-intro-summary",
          "Badges, reports and reviews will appear here. Open Settings → Updates to choose what you receive.",
        );
      } else {
        title = label(
          "title",
          localizedString("updates-kind-system", "Update"),
        );
        summary = label("summary", "");
      }
  }
  let reportKind: StatusUpdate["reportKind"];
  let articleKey: string | undefined;
  let libraryID: number | undefined;
  if (row.kind === "rediscover") {
    articleKey = String(payload.articleKey || "") || undefined;
    libraryID = Number(payload.libraryID) || undefined;
  }
  if (row.kind === "report") {
    reportKind =
      payload.kind === "month"
        ? "month"
        : payload.kind === "year"
          ? "year"
          : "week";
  }
  let time = "";
  try {
    time = new Date(row.createdAt).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
    });
  } catch {
    time = "";
  }
  return {
    id: row.id,
    kind: row.kind,
    title,
    summary,
    time,
    unread: row.readAt === null,
    reportKind,
    periodStart: row.periodStart || undefined,
    articleKey,
    libraryID,
  };
}

type RecoveryStatus = { status?: string };
type StatusDatabase = {
  getActivitySummary: () => Promise<ActivitySummary>;
  getActivityDigest: () => Promise<ActivityDigest>;
  getHistoryBackfillStatus?: () => Promise<RecoveryStatus | null>;
  getCharteroImportStatus?: () => Promise<RecoveryStatus | null>;
  listNotifications: (options?: {
    limit?: number;
    unreadOnly?: boolean;
  }) => Promise<NotificationRecord[]>;
  countUnreadNotifications: () => Promise<number>;
  markNotificationRead: (id: string) => Promise<boolean>;
  markAllNotificationsRead: () => Promise<void>;
  dismissRediscover: (
    articleKey: string,
    notificationId?: string,
  ) => Promise<void>;
  ensureWeeklyReportNotification: () => Promise<boolean>;
};

type ZotracerNamespace = {
  DatabaseManager?: { getInstance: () => StatusDatabase };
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

type WindowBinding = {
  cancelled: boolean;
  ready: Promise<void>;
  cancel: () => void;
  dispose?: () => void;
  timer?: number;
  wake?: () => void;
  onUnload: () => void;
};

export class UIManager {
  private static instance: UIManager;
  private windows = new Map<Window, WindowBinding>();
  private widgets = new Map<Window, StatusWidgetState>();
  private dashboard: Window | null = null;
  private updatesObserver?: symbol;
  private hintWindow: { owner: Window | null } = { owner: null };

  private constructor() {}
  public static getInstance(): UIManager {
    return (this.instance ||= new UIManager());
  }

  public registerReadingHistory(win: Window): Promise<void> {
    const existing = this.windows.get(win);
    if (existing) return existing.ready;
    let cancel!: () => void;
    const cancelled = new Promise<void>((resolve) => {
      cancel = resolve;
    });
    const binding: WindowBinding = {
      cancelled: false,
      ready: Promise.resolve(),
      cancel,
      onUnload: () => {
        void this.unregisterUI(win);
      },
    };
    this.windows.set(win, binding);
    win.addEventListener("unload", binding.onUnload, { once: true });
    win.document.getElementById("ZoTracer-button")?.remove();
    binding.ready = (async () => {
      for (
        let attempt = 0;
        attempt < 100 && !binding.cancelled && !win.closed;
        attempt++
      ) {
        const view = (win as any).ZoteroPane?.collectionsView;
        if (view?.tree || view?.waitForLoad) {
          if (view.waitForLoad)
            await Promise.race([view.waitForLoad(), cancelled]);
          if (binding.cancelled || win.closed) return;
          const container = win.document.getElementById(
            "zotero-collections-tree",
          );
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
            styleURL: `chrome://${config.addonRef}/content/readingHistory.css`,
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
        getDigest: () => database.getActivityDigest(),
        open: () => {
          void this.openActivityLogWindow(win);
        },
        getUpdates: async () => {
          const [items, unread] = await Promise.all([
            database.listNotifications({ limit: 10 }),
            database.countUnreadNotifications(),
          ]);
          return {
            items: items.map((item) => updateFromRecord(item, widgetLocale())),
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
          const options: {
            view?: string;
            settingsTab?: string;
            reportKind?: "week" | "month" | "year";
            reportAnchor?: string;
            rediscoverArticle?: string;
            rediscoverLibrary?: number;
          } = {};
          if (update.kind === "report") {
            options.view = "reports";
            options.reportKind = update.reportKind || "week";
            options.reportAnchor = update.periodStart;
          } else if (update.kind === "badge") {
            options.view = "milestones";
          } else if (update.kind === "rediscover") {
            options.view = "rediscover";
            options.rediscoverArticle = update.articleKey;
            options.rediscoverLibrary = update.libraryID;
          } else if (update.kind === "system") {
            options.view = "settings";
            options.settingsTab = "status";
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
        subscribe: (listener) => ActivityLog.onChange(listener),
        styleURL: `chrome://${config.addonRef}/content/statusWidget.css`,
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
            title: localizedString("updates-title", "Updates"),
            hint: localizedString(
              "updates-hint",
              "Milestones, reports and reviews from your reading.",
            ),
            emptyTitle: localizedString(
              "updates-empty-title",
              "No updates yet",
            ),
            emptyBody: localizedString(
              "updates-empty",
              "Finish a week of reading, unlock a milestone, or revisit an old note. Choose what arrives under Settings → Status bar.",
            ),
            markAll: localizedString("updates-mark-all", "Mark all read"),
            unread: localizedString("updates-unread", "{count} unread updates"),
            settings: localizedString("updates-settings", "Settings"),
            dismiss: localizedString("updates-dismiss", "Not interested"),
            kinds: {
              badge: localizedString("updates-kind-badge", "Badge"),
              report: localizedString("updates-kind-report", "Report"),
              rediscover: localizedString("updates-kind-rediscover", "Review"),
              system: localizedString("updates-kind-system", "System"),
            },
          },
          panel: {
            today: localizedString("status-widget-metric-today", "Today"),
            week: localizedString("status-widget-metric-week", "7 days"),
            month: localizedString("status-widget-panel-month", "30 days"),
            heat: localizedString("status-widget-panel-heat", "Activity"),
            less: localizedString("status-widget-panel-less", "Less"),
            more: localizedString("status-widget-panel-more", "More"),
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
          title: localizedString(
            "status-widget-hint-title",
            "This is your research activity",
          ),
          description: localizedString(
            "status-widget-hint-description",
            "Click the mark to see today's activity and research updates. Right-click to choose the metrics; the panel's gear opens settings.",
          ),
          open: localizedString("status-widget-hint-open", "Open dashboard"),
          dismiss: localizedString("status-widget-hint-dismiss", "Got it"),
          never: localizedString(
            "status-widget-hint-never",
            "Don't show again",
          ),
        },
        open: () => {
          void this.openActivityLogWindow(win);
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
    options: {
      view?: string;
      settingsTab?: string;
      reportKind?: "week" | "month" | "year";
      reportAnchor?: string;
      rediscoverArticle?: string;
      rediscoverLibrary?: number;
    } = {},
  ) {
    if (this.dashboard && !this.dashboard.closed) {
      if (options.view || options.reportKind) {
        const target = this.dashboard as Window & {
          ZoTracerDashboardView?: (request: {
            view?: string;
            settingsTab?: string;
            reportKind?: string;
            reportAnchor?: string;
            rediscoverArticle?: string;
            rediscoverLibrary?: number;
          }) => void;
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
      const params: string[] = [];
      if (options.view) params.push(`view=${encodeURIComponent(options.view)}`);
      if (options.settingsTab)
        params.push(`settingsTab=${encodeURIComponent(options.settingsTab)}`);
      if (options.reportKind)
        params.push(`reportKind=${encodeURIComponent(options.reportKind)}`);
      if (options.reportAnchor)
        params.push(`reportAnchor=${encodeURIComponent(options.reportAnchor)}`);
      if (options.rediscoverArticle)
        params.push(
          `rediscoverArticle=${encodeURIComponent(options.rediscoverArticle)}`,
        );
      if (options.rediscoverLibrary)
        params.push(
          `rediscoverLibrary=${encodeURIComponent(String(options.rediscoverLibrary))}`,
        );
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
      const binding = this.windows.get(target);
      if (!binding) continue;
      binding.cancelled = true;
      binding.cancel();
      if (binding.timer !== undefined) target.clearTimeout(binding.timer);
      binding.wake?.();
      target.removeEventListener("unload", binding.onUnload);
      try {
        binding.dispose?.();
      } catch (error) {
        ztoolkit.log("[ZoTracer] Error removing Reading History entry", error);
      }
      this.windows.delete(target);
      await binding.ready;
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
