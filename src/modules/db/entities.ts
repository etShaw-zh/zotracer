import type { Connection, Hash, ItemData } from "./types";
import { identity, stableJSON, tagsJSON } from "./model";

function validISSN(value: string) {
  return (
    /^\d{7}[\dX]$/.test(value) &&
    [...value].reduce(
      (sum, char, index) =>
        sum + (char === "X" ? 10 : Number(char)) * (8 - index),
      0,
    ) %
      11 ===
      0
  );
}

export class EntityStore {
  constructor(
    protected db: Connection,
    protected hash: Hash = (text) => Zotero.Utilities.Internal.md5(text),
  ) {}
  /** Scopes tag and author id memoization to a single transaction. */
  private ids?: Map<string, number>;
  protected async withIdCache<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.ids;
    this.ids = new Map();
    try {
      return await fn();
    } finally {
      this.ids = previous;
    }
  }
  async one(sql: string, params: any[] = []) {
    return (await this.db.queryAsync(sql, params))[0];
  }
  async putContent(body: string, format = "json"): Promise<number> {
    const hash = this.hash(body);
    const rows = await this.db.queryAsync(
      "SELECT id,body FROM contents WHERE content_hash=? AND format=?",
      [hash, format],
    );
    const found = rows.find((r) => r.body === body);
    if (found) return found.id;
    await this.db.queryAsync(
      "INSERT INTO contents (content_hash,format,body) VALUES (?,?,?)",
      [hash, format, body],
    );
    return (await this.one("SELECT last_insert_rowid() id")).id;
  }
  async syncItem(item: ItemData, parentID?: number | null): Promise<number> {
    await this.bindLegacyIdentity(item);
    const itemKey = identity(item);
    const existingID = (
      await this.one("SELECT id FROM items WHERE identity_key=?", [itemKey])
    )?.id;
    if (parentID === undefined && item.parentKey !== undefined) {
      parentID = item.parentKey
        ? ((
            await this.one("SELECT id FROM items WHERE identity_key=?", [
              identity({ ...item, key: item.parentKey }),
            ])
          )?.id ?? null)
        : null;
    }
    await this.db.queryAsync(
      `INSERT INTO items (identity_key,library_id,zotero_key,local_item_id,item_type,parent_item_id,title,collection_ids)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(identity_key) DO UPDATE SET
      local_item_id=COALESCE(excluded.local_item_id,items.local_item_id), item_type=excluded.item_type,
      parent_item_id=CASE WHEN ? THEN excluded.parent_item_id ELSE items.parent_item_id END,
      title=CASE WHEN ? THEN excluded.title ELSE items.title END,
      collection_ids=CASE WHEN ? THEN excluded.collection_ids ELSE items.collection_ids END`,
      [
        itemKey,
        item.libraryID ?? null,
        item.key,
        item.localID ?? null,
        item.itemType,
        parentID ?? null,
        item.title ?? null,
        item.collectionIDs === undefined
          ? null
          : JSON.stringify(item.collectionIDs),
        parentID !== undefined ? 1 : 0,
        item.title !== undefined ? 1 : 0,
        item.collectionIDs !== undefined ? 1 : 0,
      ],
    );
    const id =
      existingID ??
      (await this.one("SELECT id FROM items WHERE identity_key=?", [itemKey]))
        .id;
    if (item.tags !== undefined) {
      const tags = tagsJSON(item.tags);
      const stored =
        existingID == null
          ? []
          : await this.db.queryAsync(
              "SELECT t.name AS tag,it.tag_type AS type,t.library_id AS libraryId FROM item_tags it JOIN tags t ON t.id=it.tag_id WHERE it.item_id=? ORDER BY t.name",
              [id],
            );
      if (
        tags.length !== stored.length ||
        tags.some(
          (tag, i) =>
            stored[i].libraryId !== (item.libraryID ?? null) ||
            tag.tag !== stored[i].tag ||
            tag.type !== stored[i].type,
        )
      ) {
        await this.db.queryAsync("DELETE FROM item_tags WHERE item_id=?", [id]);
        for (const tag of tags) {
          const scope =
            item.libraryID === undefined ? "legacy" : String(item.libraryID);
          const tagID = await this.tagID(
            scope,
            item.libraryID ?? null,
            tag.tag,
          );
          await this.db.queryAsync(
            "INSERT INTO item_tags (item_id,tag_id,tag_type) VALUES (?,?,?)",
            [id, tagID, tag.type],
          );
        }
      }
    }
    if (item.article !== undefined) await this.syncArticle(id, item);
    if (item.trashed !== undefined)
      await this.db.queryAsync("UPDATE items SET trashed_at=? WHERE id=?", [
        item.trashed ? Date.now() : null,
        id,
      ]);
    if (item.deleted !== undefined)
      await this.db.queryAsync("UPDATE items SET deleted_at=? WHERE id=?", [
        item.deleted ? Date.now() : null,
        id,
      ]);
    return id;
  }
  // Rebinding can change session keys and library membership anywhere in history.
  identityRevision = 0;
  private async bindLegacyIdentity(item: ItemData) {
    if (item.libraryID === undefined || item.localID === undefined) return;
    const legacy = await this.one(
      "SELECT * FROM items WHERE library_id IS NULL AND local_item_id=? AND (zotero_key=? OR zotero_key=?)",
      [item.localID, item.key, `legacy-id-${item.localID}`],
    );
    if (!legacy) return;
    this.identityRevision++;
    const target = await this.one("SELECT id FROM items WHERE identity_key=?", [
      identity(item),
    ]);
    if (!target) {
      await this.db.queryAsync(
        "UPDATE items SET identity_key=?,library_id=?,zotero_key=? WHERE id=?",
        [identity(item), item.libraryID, item.key, legacy.id],
      );
      return;
    }
    // Both forms may occur in old logs. Rebind references before retiring the alias.
    if (
      await this.one("SELECT item_id FROM articles WHERE item_id=?", [
        legacy.id,
      ])
    ) {
      await this.db.queryAsync(
        "INSERT OR IGNORE INTO articles (item_id) VALUES (?)",
        [target.id],
      );
      await this.db.queryAsync(
        "UPDATE activities SET article_id=? WHERE article_id=?",
        [target.id, legacy.id],
      );
      await this.db.queryAsync(
        "DELETE FROM article_authors WHERE article_id=?",
        [legacy.id],
      );
      await this.db.queryAsync("DELETE FROM articles WHERE item_id=?", [
        legacy.id,
      ]);
    }
    await this.db.queryAsync(
      "UPDATE activities SET subject_item_id=? WHERE subject_item_id=?",
      [target.id, legacy.id],
    );
    await this.db.queryAsync(
      "UPDATE activities SET attachment_id=? WHERE attachment_id=?",
      [target.id, legacy.id],
    );
    await this.db.queryAsync(
      "UPDATE items SET parent_item_id=? WHERE parent_item_id=?",
      [target.id, legacy.id],
    );
    await this.db.queryAsync("DELETE FROM item_tags WHERE item_id=?", [
      legacy.id,
    ]);
    await this.db.queryAsync("DELETE FROM items WHERE id=?", [legacy.id]);
  }
  async getCachedParents(
    subject: ItemData,
  ): Promise<{ article?: ItemData; attachment?: ItemData }> {
    let row = await this.one("SELECT * FROM items WHERE identity_key=?", [
      identity(subject),
    ]);
    const result: { article?: ItemData; attachment?: ItemData } = {};
    const visited = new Set<number>();
    while (row && !visited.has(row.id)) {
      visited.add(row.id);
      const snapshot: ItemData = {
        key: row.zotero_key,
        libraryID: row.library_id ?? undefined,
        localID: row.local_item_id ?? undefined,
        itemType: row.item_type,
        title: row.title ?? undefined,
      };
      if (row.item_type === "attachment" && visited.size > 1)
        result.attachment = snapshot;
      if (
        await this.one("SELECT item_id FROM articles WHERE item_id=?", [row.id])
      ) {
        snapshot.article = {};
        result.article = snapshot;
      }
      row = row.parent_item_id
        ? await this.one("SELECT * FROM items WHERE id=?", [row.parent_item_id])
        : undefined;
    }
    return result;
  }
  private async tagID(
    scope: string,
    libraryID: number | null,
    name: string,
  ): Promise<number> {
    const memoKey = `tag:${scope}:${name}`;
    const cached = this.ids?.get(memoKey);
    if (cached !== undefined) return cached;
    await this.db.queryAsync(
      "INSERT OR IGNORE INTO tags (library_identity,library_id,name) VALUES (?,?,?)",
      [scope, libraryID, name],
    );
    const id = (
      await this.one(
        "SELECT id FROM tags WHERE library_identity=? AND name=?",
        [scope, name],
      )
    ).id;
    this.ids?.set(memoKey, id);
    return id;
  }
  private async authorID(key: string): Promise<number> {
    const memoKey = `author:${key}`;
    const cached = this.ids?.get(memoKey);
    if (cached !== undefined) return cached;
    const id = (
      await this.one("SELECT id FROM authors WHERE identity_key=?", [key])
    ).id;
    this.ids?.set(memoKey, id);
    return id;
  }
  private async syncArticle(id: number, item: ItemData) {
    const data = item.article!;
    await this.db.queryAsync(
      "INSERT OR IGNORE INTO articles (item_id) VALUES (?)",
      [id],
    );
    for (const [field, column] of [
      ["doi", "doi"],
      ["publicationDate", "publication_date"],
      ["volume", "volume"],
      ["issue", "issue"],
      ["pages", "pages"],
    ] as const) {
      if (data[field] !== undefined)
        await this.db.queryAsync(
          `UPDATE articles SET ${column}=? WHERE item_id=?`,
          [data[field], id],
        );
    }
    if (data.journal !== undefined) {
      const journal = data.journal;
      const journalID = journal?.name
        ? await this.syncJournal(journal, id)
        : null;
      await this.db.queryAsync(
        "UPDATE articles SET journal_id=?,source_journal_name=?,source_issn=?,source_eissn=? WHERE item_id=?",
        [
          journalID,
          journal?.name ?? null,
          journal?.issn ?? null,
          journal?.eissn ?? null,
          id,
        ],
      );
    }
    if (data.creators !== undefined) {
      const stored = await this.db.queryAsync(
        "SELECT position,source_name_json FROM article_authors WHERE article_id=? ORDER BY position",
        [id],
      );
      if (
        stored.length === data.creators.length &&
        data.creators.every(
          (creator, i) =>
            stored[i].position === i &&
            stored[i].source_name_json === stableJSON(creator),
        )
      )
        return;
      await this.db.queryAsync(
        "DELETE FROM article_authors WHERE article_id=?",
        [id],
      );
      for (const [position, c] of data.creators.entries()) {
        const raw = stableJSON(c),
          name = c.name || [c.firstName, c.lastName].filter(Boolean).join(" ");
        // Unidentified names are scoped to this article/occurrence, not globally merged.
        const key = c.orcid
          ? `orcid:${c.orcid}`
          : c.creatorID !== undefined
            ? `library:${item.libraryID}:creator:${c.creatorID}`
            : `article:${id}:${position}:${raw}`;
        await this.db.queryAsync(
          `INSERT INTO authors (identity_key,display_name,given_name,family_name,name_type,orcid) VALUES (?,?,?,?,?,?)
          ON CONFLICT(identity_key) DO UPDATE SET display_name=excluded.display_name,given_name=excluded.given_name,family_name=excluded.family_name`,
          [
            key,
            name,
            c.firstName ?? null,
            c.lastName ?? null,
            c.fieldMode === 1 || c.name ? "organization" : "person",
            c.orcid ?? null,
          ],
        );
        const authorID = await this.authorID(key);
        await this.db.queryAsync(
          "INSERT INTO article_authors (article_id,author_id,position,creator_type,source_name_json) VALUES (?,?,?,?,?)",
          [id, authorID, position, c.creatorType || "author", raw],
        );
      }
    }
  }
  private async syncJournal(
    journal: NonNullable<NonNullable<ItemData["article"]>["journal"]>,
    articleID: number,
  ) {
    const identifiers = [
      ["issn", journal.issn],
      ["eissn", journal.eissn],
    ].filter((v): v is [string, string] => !!v[1]);
    const normalized = identifiers.flatMap(([scheme, raw]) =>
      (raw.match(/\b\d{4}-?\d{3}[\dXx]\b/g) || [])
        .map((value) => value.replace("-", "").toUpperCase())
        .filter(validISSN)
        .map((value) => [scheme, value]),
    );
    const matches = new Set<number>();
    for (const [scheme, value] of normalized) {
      const row = await this.one(
        "SELECT journal_id FROM journal_identifiers WHERE scheme=? AND value=?",
        [scheme, value],
      );
      if (row) matches.add(row.journal_id);
    }
    if (matches.size > 1) {
      // Preserve the observation without silently merging conflicting identities.
      const key = `article:${articleID}:conflict:${stableJSON(normalized)}`;
      await this.db.queryAsync(
        "INSERT OR IGNORE INTO journals (identity_key,name,abbreviation,identity_status) VALUES (?,?,?,?)",
        [key, journal.name, journal.abbreviation ?? null, "conflict"],
      );
      return (
        await this.one("SELECT id FROM journals WHERE identity_key=?", [key])
      ).id;
    }
    let id = [...matches][0];
    if (id === undefined) {
      const key = normalized.length
        ? `${normalized[0][0]}:${normalized[0][1]}`
        : `article:${articleID}:name:${journal.name}`;
      await this.db.queryAsync(
        "INSERT OR IGNORE INTO journals (identity_key,name,abbreviation,identity_status) VALUES (?,?,?,?)",
        [
          key,
          journal.name,
          journal.abbreviation ?? null,
          normalized.length ? "identified" : "unresolved",
        ],
      );
      id = (
        await this.one("SELECT id FROM journals WHERE identity_key=?", [key])
      ).id;
    }
    for (const [scheme, value] of normalized)
      await this.db.queryAsync(
        "INSERT OR IGNORE INTO journal_identifiers (journal_id,scheme,value) VALUES (?,?,?)",
        [id, scheme, value],
      );
    return id;
  }
  // A feed may put a print number in the electronic field or vice versa.
  // Link only identical validated values, leaving the source observations intact.
  private async journalDisplayIDs() {
    const numbers = await this.db.queryAsync(
      "SELECT journal_id,value FROM journal_identifiers WHERE scheme IN ('issn','eissn') ORDER BY value,journal_id",
    );
    const owners = new Map<string, number>();
    const parents = new Map<number, number>();
    const root = (id: number) => {
      while (parents.has(id)) id = parents.get(id)!;
      return id;
    };
    for (const { journal_id: id, value } of numbers) {
      if (!validISSN(value)) continue;
      const owner = owners.get(value);
      if (owner === undefined) {
        owners.set(value, id);
        continue;
      }
      const a = root(owner),
        b = root(id);
      if (a !== b) parents.set(Math.max(a, b), Math.min(a, b));
    }
    // Collect after all unions so transitive matches share one stable set.
    const identifiers = new Map<number, string[]>();
    for (const [value, owner] of owners) {
      const id = root(owner);
      if (!identifiers.has(id)) identifiers.set(id, []);
      identifiers.get(id)!.push(value);
    }
    return (journalID: number) => {
      const id = root(journalID);
      const values = identifiers.get(id);
      return values ? { id, identifiers: values } : { id };
    };
  }
  async getDashboardRelations() {
    const displayIdentity = await this.journalDisplayIDs();
    const rows = await this.db
      .queryAsync(`SELECT a.item_id,p.library_id,p.local_item_id,p.zotero_key,p.title,
      j.id journal_id,j.name journal_name,j.abbreviation journal_abbreviation,j.identity_status,a.source_journal_name,a.source_issn,a.source_eissn
      FROM articles a JOIN items p ON p.id=a.item_id LEFT JOIN journals j ON j.id=a.journal_id`);
    const result = new Map<number, any>(
      rows.map((r) => [
        r.item_id,
        {
          articleId: r.local_item_id,
          articleKey: r.zotero_key,
          libraryId: r.library_id,
          title: r.title,
          authors: [],
          tags: [],
          journal: r.journal_id
            ? {
                ...displayIdentity(r.journal_id),
                name: r.journal_name,
                identityStatus: r.identity_status,
                sourceName: r.source_journal_name,
                ...(r.journal_abbreviation?.trim()
                  ? { abbreviation: r.journal_abbreviation }
                  : {}),
                ...(r.source_issn?.trim() ? { sourceIssn: r.source_issn } : {}),
                ...(r.source_eissn?.trim()
                  ? { sourceEissn: r.source_eissn }
                  : {}),
              }
            : null,
        },
      ]),
    );
    for (const r of await this.db.queryAsync(
      `SELECT aa.article_id,aa.creator_type,a.id,a.display_name,a.given_name,a.family_name,a.orcid,a.name_type FROM article_authors aa JOIN authors a ON a.id=aa.author_id ORDER BY aa.article_id,aa.position`,
    )) {
      result.get(r.article_id)?.authors.push({
        id: r.id,
        name: r.display_name,
        givenName: r.given_name,
        familyName: r.family_name,
        orcid: r.orcid,
        nameType: r.name_type,
        role: r.creator_type,
      });
    }
    for (const r of await this.db.queryAsync(
      "SELECT it.item_id,t.name FROM item_tags it JOIN tags t ON t.id=it.tag_id JOIN articles a ON a.item_id=it.item_id",
    )) {
      result.get(r.item_id)?.tags.push(r.name);
    }
    return [...result.values()];
  }

  async findLocalItem(localID: number) {
    const r = await this.one(
      "SELECT * FROM items WHERE local_item_id=? ORDER BY id DESC LIMIT 1",
      [localID],
    );
    if (!r) return undefined;
    const parent = r.parent_item_id
      ? await this.one("SELECT zotero_key FROM items WHERE id=?", [
          r.parent_item_id,
        ])
      : null;
    return {
      key: r.zotero_key,
      libraryID: r.library_id ?? undefined,
      localID: r.local_item_id,
      itemType: r.item_type,
      title: r.title ?? undefined,
      parentKey: parent?.zotero_key ?? null,
    } as ItemData;
  }
}
