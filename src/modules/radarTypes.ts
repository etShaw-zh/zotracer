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
export type SupplementField =
  | "date"
  | "doi"
  | "authors"
  | "journal"
  | "issn"
  | "abstract";
export interface RadarPaper {
  issn?: string;
  supplement?: {
    fields: SupplementField[];
    verifiedAt: number;
    stale: boolean;
    dateMeaning?: "issue" | "online-first";
  };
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
  // Local identities of all copies in a merged recommendation.
  feedKeys?: string[];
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
export interface RadarReference extends RadarSignal {
  title: string;
  itemId: number;
  relation?: string;
}
export type RadarFeedback = "dismiss" | "useful";
export interface RadarEntry {
  id: string;
  paper: RadarPaper;
  tier: "priority" | "watch" | "explore";
  matches: string[];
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
