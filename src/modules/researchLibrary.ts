import type { McpActivityInput } from "./db/mcp";
import {
  ResearchError,
  type ResearchTool,
  type ResearchContext,
} from "./researchTool";
import {
  details,
  duplicates,
  itemsById,
  key,
  link,
  load,
  lookup,
  page,
  paper,
  search,
  summary,
  text,
  visible,
  visiblePage,
} from "./researchLibraryData";
import { saveNote, savePaper, serializeSave } from "./researchLibrarySave";

const readActions: Record<string, McpActivityInput["action"]> = {
  search_papers: "search",
  check_duplicates: "search",
  get_paper: "metadata",
  read_pdf: "fulltext",
  get_annotations: "annotations",
  get_notes: "notes",
  find_related_notes: "notes",
};

// Use the same mapping when recording calls and validating historical labels.
export function libraryAction(tool: ResearchTool): McpActivityInput["action"] {
  return tool.permission === "write" ? "write" : readActions[tool.name];
}

const string = (maxLength: number, description: string) => ({
  type: "string",
  minLength: 1,
  maxLength,
  description,
});
const itemKey = {
  ...string(8, "Personal library item key, not an item ID."),
  pattern: "^[A-Z0-9]{8}$",
};
const offset = { type: "integer", minimum: 0, maximum: 100_000_000 };
const paging = { offset, limit: { type: "integer", minimum: 1, maximum: 25 } };
const query = string(300, "Search terms.");
const title = string(1500, "Verified article title.");
const doi = string(550, "DOI or doi.org URL.");

function tool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  run: ResearchTool["run"],
  permission: "read" | "write" = "read",
): ResearchTool {
  return {
    name,
    description,
    permission,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    run:
      permission === "write"
        ? (args, ctx) =>
            serializeSave(async () => {
              // A queued call may outlive its profile or its permission.
              ctx.check();
              const result = await run(args, ctx);
              if ((result.data as { created: boolean }).created === false)
                ctx.check();
              return result;
            })
        : run,
  };
}

async function files(ctx: ResearchContext, item: Zotero.Item) {
  await load([item], "childItems");
  return (await itemsById(ctx, item.getAttachments())).filter(
    (file) =>
      file.parentID === item.id &&
      file.isAttachment() &&
      file.isFileAttachment(),
  );
}

async function notesParent(ctx: ResearchContext, note: Zotero.Item) {
  if (!note.parentID) return null;
  const [parent] = await itemsById(ctx, [note.parentID]);
  return parent && parent.isRegularItem() && !parent.parentID
    ? parent
    : undefined;
}

// Never return embedded images, raw HTML or hidden editor data from notes.
function noteText(note: Zotero.Item) {
  const entities: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  return note
    .getNote()
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(
      /&(amp|quot|lt|gt|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi,
      (_, entity: string) => {
        if (!entity.startsWith("#")) return entities[entity.toLowerCase()];
        const code = Number(entity.slice(1).replace(/^x/i, "0x"));
        return code <= 0x10ffff ? String.fromCodePoint(code) : "";
      },
    )
    .trim();
}

function noteData(
  item: Zotero.Item,
  parent: Zotero.Item | null,
  start: number,
) {
  const content = noteText(item);
  const end = start + 6000;
  return {
    noteKey: item.key,
    itemKey: parent?.key,
    title: item.getNoteTitle(),
    content: content.slice(start, end),
    nextTextOffset: end < content.length ? end : null,
    zoteroUrl: link(item),
  };
}

function batch<T>(items: T[], args: Record<string, unknown>) {
  const { offset, limit } = page(args);
  return {
    items: items.slice(offset, offset + limit),
    nextOffset: offset + limit < items.length ? offset + limit : null,
  };
}

const noteFields = {
  title: string(200, "Short, searchable note title."),
  content: string(
    32000,
    "Plain text only. Keep evidence and hypotheses distinct. Cite verified sources.",
  ),
  itemKey: {
    ...itemKey,
    description: "Optional parent paper. Omit to create a standalone note.",
  },
  sourceKeys: {
    type: "array",
    items: itemKey,
    maxItems: 12,
    description: "Verified papers to link in the note.",
  },
};

export const libraryTools: ResearchTool[] = [
  tool(
    "search_papers",
    "Search visible personal library metadata. Omit query for most recently added papers.",
    { query, ...paging },
    [],
    async (args, ctx) => {
      const q = text(args.query, 300);
      const ids = q ? await search(ctx, "quicksearch-fields", q) : undefined;
      const data = await visiblePage(ctx, args, ids, async (item) =>
        item.isRegularItem() && !item.parentID ? summary(item) : undefined,
      );
      return {
        data,
        itemKeys: data.items.map((item) => item.itemKey),
        resultCount: data.items.length,
      };
    },
  ),
  tool(
    "get_paper",
    "Get bibliographic details, abstract and available PDF keys.",
    { itemKey },
    ["itemKey"],
    async (args, ctx) => {
      const item = await paper(ctx, args.itemKey);
      const pdfs = (await files(ctx, item))
        .filter((file) => file.isPDFAttachment())
        .map((file) => ({
          attachmentKey: file.key,
          title: file.getField("title"),
        }));
      return {
        data: { ...(await details(item)), pdfs },
        itemKeys: [item.key],
        resultCount: 1,
      };
    },
  ),
  tool(
    "read_pdf",
    "Read a PDF's indexed or locally extracted text by character offset. Text offsets are not page numbers.",
    {
      itemKey,
      attachmentKey: {
        ...itemKey,
        description: "Optional PDF key from get_paper. Defaults to first PDF.",
      },
      offset,
      limit: { type: "integer", minimum: 1, maximum: 32000 },
    },
    ["itemKey"],
    async (args, ctx) => {
      const item = await paper(ctx, args.itemKey);
      const selected =
        args.attachmentKey === undefined ? undefined : key(args.attachmentKey);
      const file = (await files(ctx, item)).find(
        (candidate) =>
          candidate.isPDFAttachment() &&
          (!selected || candidate.key === selected),
      );
      if (!file) throw new ResearchError("No matching PDF on this paper.");
      const { offset, limit } = page(args, 32000, 12000);
      ctx.check();
      // Zotero resolves its own full-text cache or uses its local PDF worker.
      const body = await file.attachmentText.catch(() => "");
      if (!body?.trim())
        throw new ResearchError(
          "No PDF text available. Check the local file, full-text index or OCR.",
        );
      const end = offset + limit;
      return {
        data: {
          itemKey: item.key,
          attachmentKey: file.key,
          text: body.slice(offset, end),
          offset,
          totalChars: body.length,
          nextOffset: end < body.length ? end : null,
        },
        itemKeys: [item.key],
        resultCount: 1,
      };
    },
  ),
  tool(
    "get_annotations",
    "Read highlights and comments on a paper's attachments.",
    { itemKey, ...paging },
    ["itemKey"],
    async (args, ctx) => {
      const item = await paper(ctx, args.itemKey);
      const attachments = await files(ctx, item);
      await load(attachments, "childItems");
      const records = attachments.flatMap((file) =>
        file
          .getAnnotations()
          .filter(
            (a) =>
              a.parentID === file.id && a.isAnnotation() && visible(ctx, a),
          )
          .map((note) => ({ attachmentKey: file.key, note })),
      );
      const slice = batch(records, args);
      await load(
        slice.items.map((x) => x.note),
        "annotation",
      );
      const items = slice.items.map(({ attachmentKey, note }) => ({
        attachmentKey,
        annotationKey: note.key,
        type: note.annotationType,
        pageLabel: note.annotationPageLabel || "",
        text: (note.annotationText || "").slice(0, 4000),
        comment: (note.annotationComment || "").slice(0, 4000),
      }));
      return {
        data: { ...slice, items },
        itemKeys: [item.key],
        resultCount: items.length,
      };
    },
  ),
  tool(
    "get_notes",
    "Read notes by parent paper key or individual note key. Continue long notes with textOffset.",
    {
      itemKey,
      ...paging,
      textOffset: offset,
    },
    ["itemKey"],
    async (args, ctx) => {
      const target = await lookup(ctx, args.itemKey);
      const direct = target.isNote();
      const parent = direct ? await notesParent(ctx, target) : target;
      if (
        parent === undefined ||
        (parent && (!parent.isRegularItem() || parent.parentID))
      )
        throw new ResearchError("This note or paper is unavailable.");
      let notes = [target];
      if (!direct) {
        await load([target], "childItems");
        notes = (await itemsById(ctx, target.getNotes())).filter(
          (note) => note.isNote() && note.parentID === target.id,
        );
      }
      const slice = batch(notes, args);
      await load(slice.items, "note");
      const start = page({ offset: args.textOffset }).offset;
      const items = slice.items.map((note) => noteData(note, parent, start));
      return {
        data: { ...slice, items },
        itemKeys: parent ? [parent.key] : [],
        resultCount: items.length,
      };
    },
  ),
  tool(
    "find_related_notes",
    "Find personal notes by text, including standalone research questions. Use get_notes to read by note key.",
    { query, ...paging },
    ["query"],
    async (args, ctx) => {
      const ids = await search(ctx, "note", text(args.query, 300, true));
      const data = await visiblePage(ctx, args, ids, async (item) => {
        if (!item.isNote()) return;
        const parent = await notesParent(ctx, item);
        if (parent === undefined) return;
        return {
          noteKey: item.key,
          itemKey: parent?.key,
          title: item.getNoteTitle(),
          zoteroUrl: link(item),
        };
      });
      return {
        data,
        itemKeys: [
          ...new Set(
            data.items.flatMap((note) => (note.itemKey ? [note.itemKey] : [])),
          ),
        ],
        resultCount: data.items.length,
      };
    },
  ),
  tool(
    "check_duplicates",
    "Check a DOI or title before importing. Compare title-only matches manually.",
    { doi, title },
    [],
    duplicates,
  ),
  tool(
    "save_paper",
    "After approval, add a paper from verified metadata. Existing or ambiguous matches are returned without writing.",
    {
      title,
      doi,
      itemType: {
        type: "string",
        enum: ["journalArticle", "conferencePaper", "preprint"],
        description:
          "Defaults to journalArticle. Distinguish preprints and published versions.",
      },
      authors: {
        type: "array",
        items: string(300, "Family, Given or a single-field author name."),
        maxItems: 100,
      },
      date: string(80, "Publication date or year."),
      publicationTitle: string(
        500,
        "Journal, conference proceedings title or preprint repository.",
      ),
      url: string(4096, "HTTP(S) article URL."),
      abstract: string(16000, "Abstract."),
    },
    ["title"],
    savePaper,
    "write",
  ),
  ...[
    ["save_note", "Create a child or standalone note", ""],
    ["save_research_idea", "Save an idea as a research note", "ZoTracer/Idea"],
    [
      "save_research_question",
      "Save a question to revisit as a note",
      "ZoTracer/Question",
    ],
    [
      "save_literature_synthesis",
      "Save a synthesis as a single note with verified sources",
      "ZoTracer/Synthesis",
    ],
  ].map(([name, description, category]) =>
    tool(
      name,
      description + ". Only after approval. Never overwrites an existing note.",
      noteFields,
      ["title", "content"],
      (args, ctx) => saveNote(args, ctx, category),
      "write",
    ),
  ),
];
