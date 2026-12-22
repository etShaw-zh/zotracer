export interface Connection {
  queryAsync(sql: string, params?: any[]): Promise<any[]>;
  executeTransaction<T>(callback: () => Promise<T>): Promise<T>;
  backupDatabase?(suffix: string, force: boolean): Promise<boolean> | boolean;
  backUpDatabase?(options: {
    suffix: string;
    force: boolean;
  }): Promise<boolean>;
  /** Absolute path of the backing SQLite file when the driver exposes one. */
  path?: string;
}
export interface TagData {
  tag: string;
  type?: number;
}
export interface CreatorData {
  firstName?: string;
  lastName?: string;
  name?: string;
  fieldMode?: number;
  creatorType?: string;
  creatorID?: number;
  orcid?: string;
}
export interface ItemData {
  libraryID?: number;
  key: string;
  localID?: number;
  itemType: string;
  parentKey?: string | null;
  title?: string;
  tags?: TagData[];
  collectionIDs?: number[];
  body?: string;
  comment?: string;
  color?: string;
  annotationType?: string;
  trashed?: boolean;
  deleted?: boolean;
  article?: {
    doi?: string;
    publicationDate?: string;
    volume?: string;
    issue?: string;
    pages?: string;
    journal?: {
      name: string;
      abbreviation?: string;
      issn?: string;
      eissn?: string;
    } | null;
    creators?: CreatorData[];
  };
}
export type ActivityActor = "human" | "ai" | "all";

export interface ActivityData {
  event: string;
  sourceType: string;
  sourceID: string;
  subject?: ItemData;
  article?: ItemData;
  attachment?: ItemData;
  timestamp?: number;
  record?: boolean;
  sourceEvent?: string;
}
export type Hash = (text: string) => string;
