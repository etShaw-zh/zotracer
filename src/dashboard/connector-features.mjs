// Offline reference for the built-in tools, supported third-party versions
// (including optional and legacy tools) and Zotero's local API. Opening it
// never probes an endpoint, loads a client configuration or requests access.
// The regression suite compares the badges to the actual recording rules.
function defineTier(tier) {
  return (
    id,
    label = id.replace(/^zotero_/, "").replaceAll("_", "-"),
    route,
  ) => ({ id, label, tier, route });
}

const research = defineTier("research");
const auxiliary = defineTier("auxiliary");
const unrecorded = defineTier("none");

export const features = {
  zotracer: {
    discover: [
      research("search_papers"),
      research("check_duplicates"),
      research("find_related_notes"),
    ],
    read: [
      research("get_paper"),
      research("read_pdf"),
      research("get_annotations"),
      research("get_notes"),
    ],
    manage: [
      research("save_paper"),
      research("save_note"),
      research("save_research_idea"),
      research("save_research_question"),
      research("save_literature_synthesis"),
    ],
    review: [
      auxiliary("get_research_profile"),
      auxiliary("get_recent_reading"),
      auxiliary("get_top_focus"),
      auxiliary("get_reading_history"),
      auxiliary("get_research_activity"),
      auxiliary("get_radar_recommendations"),
      auxiliary("get_research_context"),
    ],
  },
  beaver: {
    discover: [
      research("search_by_topic"),
      research("search_by_metadata"),
      research("list_items"),
    ],
    read: [
      research("get_item_details"),
      research("read_attachment"),
      research("find_annotations"),
      research("read_note"),
    ],
    manage: [
      research("create_highlight_annotations"),
      research("create_note_annotations"),
      research("create_note"),
    ],
    organize: [
      auxiliary("list_libraries"),
      auxiliary("list_collections"),
      auxiliary("list_tags"),
    ],
  },
  "54yyyu": {
    discover: [
      research("zotero_search_items", "search-papers"),
      research("zotero_advanced_search"),
      research("zotero_search_by_tag"),
      research("zotero_search_by_citation_key"),
      research("zotero_semantic_search"),
      research("zotero_get_recent"),
      research("zotero_find_duplicates"),
      research("zotero_find_related_papers"),
      auxiliary("zotero_library_coverage"),
      auxiliary("zotero_list_feeds"),
      research("zotero_get_feed_items"),
      research("search", "chat-search"),
      research("fetch", "chat-fetch"),
    ],
    read: [
      research("zotero_get_item_metadata"),
      research("zotero_get_item_children"),
      research("zotero_get_item_related"),
      research("zotero_get_item_fulltext"),
      research("zotero_read_pdf_pages"),
      research("zotero_get_pdf_outline"),
      research("zotero_get_page_layout"),
      research("zotero_get_annotations"),
      research("zotero_get_notes"),
      research("zotero_synthesize_annotations"),
      auxiliary("zotero_get_attachment_path"),
    ],
    manage: [
      research("zotero_add_item", "save-paper"),
      research("zotero_attach_file"),
      research("zotero_update_item"),
      research("zotero_batch_update"),
      research("zotero_set_item_parent"),
      research("zotero_delete_item"),
      research("zotero_manage_note"),
      research("zotero_create_annotation"),
      research("zotero_update_annotation"),
      research("zotero_delete_annotation"),
      research("zotero_add_item_relation"),
      research("zotero_remove_item_relation"),
      research("zotero_merge_duplicates"),
      research("zotero_copy_items_between_libraries", "copy-items"),
    ],
    organize: [
      research("zotero_get_collection_items"),
      research("zotero_set_item_collections"),
      auxiliary("zotero_list_libraries"),
      unrecorded("zotero_switch_library"),
      auxiliary("zotero_get_tags", "list-tags"),
      auxiliary("zotero_get_collections", "list-collections"),
      auxiliary("zotero_search_collections"),
      auxiliary("zotero_manage_collection", "manage-collections"),
      auxiliary("zotero_create_collection"),
      auxiliary("zotero_update_collection"),
      auxiliary("zotero_delete_collection"),
    ],
    cite: [
      auxiliary("zotero_export_bibliography"),
      research("scite_enrich_item"),
      research("scite_enrich_search"),
      research("scite_check_retractions"),
    ],
    system: [
      unrecorded("zotero_write_capabilities"),
      unrecorded("zotero_authorize_local_writes"),
      unrecorded("zotero_update_search_database"),
      unrecorded("zotero_get_search_database_status", "semantic-status"),
    ],
  },
  cookjohn: {
    discover: [
      research("search_library", "search-papers"),
      research("search_fulltext"),
      research("semantic_search"),
      research("find_similar"),
      research("search_annotations"),
      research("fulltext_database"),
    ],
    read: [
      research("get_item_details"),
      research("get_item_abstract"),
      research("get_content"),
      research("get_annotations"),
    ],
    manage: [
      research("write_note"),
      research("write_tag"),
      research("write_metadata"),
      research("write_item"),
      research("add_by_identifier"),
      research("trash_item", "delete-item"),
    ],
    organize: [
      research("get_collection_items"),
      research("add_items_to_collection"),
      research("remove_items_from_collection"),
      auxiliary("get_libraries", "list-libraries"),
      auxiliary("search_libraries"),
      auxiliary("get_collections", "list-collections"),
      auxiliary("search_collections"),
      auxiliary("get_collection_details"),
      auxiliary("get_subcollections"),
      auxiliary("create_collection"),
      auxiliary("update_collection"),
      auxiliary("delete_collection"),
    ],
    cite: [
      auxiliary("export_bibliography"),
      research("get_citation"),
      auxiliary("list_citation_styles"),
    ],
    system: [unrecorded("semantic_status")],
  },
  kujenga: {
    discover: [research("zotero_search_items", "search-papers")],
    read: [
      research("zotero_item_metadata", "get-item-metadata"),
      research("zotero_item_fulltext", "get-item-fulltext"),
    ],
  },
  zotseek: {
    discover: [research("search", "semantic-search"), research("find_similar")],
    system: [unrecorded("index_status")],
  },
  // Use the observer's event name for lookups and its route for display.
  // Paths are relative to a user or group library unless rooted.
  local: {
    discover: [
      research("list_items", "list-items", "GET items, items/top"),
      research(
        "list_publications",
        "list-publications",
        "GET publications/items, publications/items/top",
      ),
      research(
        "list_collection_items",
        "get-collection-items",
        "GET collections/:collectionKey/items, …/items/top",
      ),
      research(
        "list_search_results",
        "list-search-results",
        "GET searches/:searchKey/items",
      ),
      auxiliary("list_trash", "trash", "GET items/trash, items/trash/top"),
    ],
    read: [
      research("get_item", "get-item-details", "GET items/:itemKey"),
      research(
        "get_children",
        "get-item-children",
        "GET items/:itemKey/children",
      ),
      research(
        "get_fulltext",
        "get-item-fulltext",
        "GET items/:itemKey/fulltext",
      ),
      auxiliary(
        "get_file_url",
        "get-file-url",
        "GET items/:itemKey/file/view/url",
      ),
      auxiliary("list_item_tags", "item-tags", "GET items/tags, …/items/tags"),
      unrecorded(
        "files",
        "files",
        "GET, POST, PATCH items/:itemKey/file · GET …/file/view · POST /api/local/uploads/:uploadKey",
      ),
    ],
    manage: [
      research("write_items", "write-items", "POST items"),
      research("update_item", "update-item", "PUT, PATCH items/:itemKey"),
      research("delete_items", "delete-items", "DELETE items, items/:itemKey"),
      research("import_items", "import-items", "POST /connector/import"),
    ],
    organize: [
      auxiliary(
        "list_collections",
        "list-collections",
        "GET collections, collections/top",
      ),
      auxiliary("list_groups", "list-groups", "GET groups"),
      auxiliary("list_tags", "list-tags", "GET tags"),
      auxiliary("get_group", "group", "GET groups/:groupID"),
      auxiliary(
        "get_collection",
        "get-collection-details",
        "GET collections/:collectionKey",
      ),
      auxiliary(
        "list_subcollections",
        "get-subcollections",
        "GET collections/:collectionKey/collections",
      ),
      auxiliary(
        "manage_collections",
        "manage-collections",
        "POST, DELETE collections · PUT, PATCH, DELETE collections/:collectionKey",
      ),
      auxiliary(
        "manage_searches",
        "manage-searches",
        "GET, POST, DELETE searches · GET, PUT, PATCH, DELETE searches/:searchKey",
      ),
      auxiliary("manage_tags", "manage-tags", "GET tags/:tag · DELETE tags"),
    ],
    cite: [
      auxiliary(
        "export_bibliography",
        "export-bibliography",
        "GET items?format=bib, items/:itemKey?format=bib",
      ),
    ],
    system: [
      unrecorded("version", "version", "GET /api/"),
      unrecorded(
        "authorize_local_writes",
        "authorize-local-writes",
        "POST /api/local/authorize",
      ),
      unrecorded(
        "schema",
        "schema",
        "GET /api/schema, /api/itemTypes, /api/itemFields, /api/itemTypeFields, /api/itemTypeCreatorTypes, /api/creatorFields",
      ),
      unrecorded(
        "settings",
        "settings",
        "GET, POST, DELETE settings · GET, PUT, DELETE settings/:settingKey",
      ),
      unrecorded(
        "fulltext_index",
        "fulltext-index",
        "GET, POST fulltext · PUT items/:itemKey/fulltext",
      ),
    ],
  },
};

// A few legacy rows have no service ID. Use a shared label only when all
// providers agree, e.g. zotero_search_items. Bare "search" is ambiguous.
const labels = new Map();
const shared = new Map();
for (const [service, groups] of Object.entries(features)) {
  const keys = new Map();
  labels.set(service, keys);
  for (const { id, label, tier } of Object.values(groups).flat()) {
    if (tier === "none") continue;
    const key = "mcp-feature-" + label;
    keys.set(id, key);
    shared.set(id, shared.has(id) && shared.get(id) !== key ? undefined : key);
  }
}

export function featureLabelKey(service, tool) {
  if (!service) return shared.get(tool);
  return labels.get(service === "local-api" ? "local" : service)?.get(tool);
}
