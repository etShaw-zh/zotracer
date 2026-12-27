export interface RadarSettings {
  enabledAt: number;
  frequency: "manual" | "daily" | "weekdays";
  time: string;
  feedIds: number[] | null;
  days: number;
  limit: number;
  aiLimit: number;
  mode: "local" | "confirm" | "auto";
  approvedEndpoint: string;
  approvedModel: string;
  approvedProvider: string;
  approvalVersion: number;
  notify: boolean;
  pinned: string[];
  muted: string[];
  profileEdits: Partial<Omit<RadarProfile, "updatedAt">>;
  profileCache: { scope: string; profile: RadarProfile } | null;
}
export const radarDefaults: RadarSettings = {
  enabledAt: 0,
  frequency: "daily",
  time: "08:30",
  feedIds: null,
  days: 30,
  limit: 5,
  aiLimit: 30,
  mode: "confirm",
  approvedEndpoint: "",
  approvedModel: "",
  approvedProvider: "",
  approvalVersion: 0,
  profileEdits: {},
  profileCache: null,
  notify: true,
  pinned: [],
  muted: [],
};
export interface RadarPaper {
  libraryId: number;
  key: string;
  itemId: number;
  title: string;
  authors: string[];
  journal: string;
  doi: string;
  url: string;
  date: string;
  addedAt: number;
  abstract: string;
  tags: string[];
  collections: string[];
  sources: string[];
}
export type RadarCursors = Record<string, number>;
export interface RadarScan {
  candidates: RadarPaper[];
  library: RadarPaper[];
  cursors: RadarCursors;
  failed: number[];
  scanned: number;
}
export interface RadarSignal {
  libraryId: number;
  key: string;
  days: number;
  lastAt: number;
  notes: number;
  comments: number;
  highlights: number;
  opens: number;
}
/** Local profile inputs. Never include the supporting dates in digest snapshots. */
export interface ProfileActivity extends RadarSignal {
  activeDays: string[];
  readingDays: string[];
  /** The strongest reading session on each local day, in tenths of a point. */
  pageTurnUnitsByDay?: Record<string, number>;
  agentDays: string[];
  /** Per-day read categories for combining duplicate copies locally. */
  agentActions?: string[];
  agentDetailDays: string[];
  agentReads: number;
  agentDetails: number;
}
export interface RadarReference extends RadarSignal {
  title: string;
  itemId: number;
  relation?: string;
}
export type RadarFeedback = "dismiss" | "useful" | "more" | "less";
export type RadarVote = {
  paper: RadarPaper;
  at: number;
  value?: Exclude<RadarFeedback, "dismiss">;
};
export type RadarReason = {
  kind:
    | "pinned"
    | "recent"
    | "core"
    | "methods"
    | "emerging"
    | "representatives"
    | "feedback";
  label: string;
};
export interface RadarEntry {
  id: string;
  paper: RadarPaper;
  tier: "priority" | "watch" | "explore";
  matches: string[];
  reasons?: RadarReason[];
  /** Transient local input for hybrid selection. Never serialize in reports or prompts. */
  ranking?: { score: number; topic: string; pinned: boolean; reduced: boolean };
  references: RadarReference[];
  topic?: string;
  ai?: { summary: string; why: string; focus: string };
}
export interface RadarProfile {
  core: string[];
  recent: string[];
  emerging: string[];
  methods?: string[];
  representatives?: string[];
  updatedAt?: number;
}
export interface RadarDigest {
  overview: string;
  methods: string;
  actions: string;
}
export interface RadarRun {
  id: string;
  initialCursors?: RadarCursors;
  windowOpenedAt?: number;
  createdAt: number;
  scheduled: boolean;
  day: string;
  feedCount: number;
  total: number;
  eligible: number;
  failed: number[];
  profile: RadarProfile;
  digest?: RadarDigest;
  candidateIds?: string[];
  shortlist: RadarEntry[];
  items: RadarEntry[];
  aiStatus: "local" | "pending" | "failed" | "done" | "approval";
  model?: string;
  aiContext?: {
    provider: string;
    endpoint: string;
    language: string;
    fingerprint: string;
    limit: number;
    aiLimit: number;
  };
}
export type RadarSummary = Pick<
  RadarRun,
  "id" | "createdAt" | "day" | "total" | "aiStatus"
> & { count: number; unread: boolean };
