// Offline reference for the built-in tools, supported third-party versions
// (including optional and legacy tools) and Zotero's local API. Opening it
// never probes an endpoint, loads a client configuration or requests access.
// The regression suite compares the badges to the actual recording rules.
function tool(id, label = id.replace(/^zotero_/, "").replaceAll("_", "-")) {
  return { id, label, tracked: false };
}

function tracked(id, label) {
  return { ...tool(id, label), tracked: true };
}

export const features = {
  zotracer: {
    discover: [
      tracked("search_papers"),
      tracked("check_duplicates"),
      tracked("find_related_notes"),
    ],
    read: [
      tracked("get_paper"),
      tracked("read_pdf"),
      tracked("get_annotations"),
      tracked("get_notes"),
    ],
    manage: [
      tracked("save_paper"),
      tracked("save_note"),
      tracked("save_research_idea"),
      tracked("save_research_question"),
      tracked("save_literature_synthesis"),
    ],
    review: [
      tool("get_research_profile"),
      tool("get_recent_reading"),
      tool("get_top_focus"),
      tool("get_reading_history"),
      tool("get_research_activity"),
      tool("get_radar_recommendations"),
      tool("get_research_context"),
    ],
  },
  beaver: {
    discover: [
      tracked("search_by_topic"),
      tracked("search_by_metadata"),
      tracked("list_items"),
    ],
    read: [
      tracked("get_item_details"),
      tracked("read_attachment"),
      tracked("find_annotations"),
      tracked("read_note"),
    ],
    manage: [
      tracked("create_highlight_annotations"),
      tracked("create_note_annotations"),
      tracked("create_note"),
    ],
    organize: [
      tool("list_libraries"),
      tool("list_collections"),
      tool("list_tags"),
    ],
  },
  "54yyyu": {
    discover: [
      tracked("zotero_search_items", "search-papers"),
      tracked("zotero_advanced_search"),
      tracked("zotero_search_by_tag"),
      tracked("zotero_search_by_citation_key"),
      tracked("zotero_semantic_search"),
      tracked("zotero_get_recent"),
      tool("zotero_find_duplicates"),
      tool("zotero_find_related_papers"),
      tool("zotero_library_coverage"),
      tool("zotero_list_feeds"),
      tool("zotero_get_feed_items"),
      tool("search", "chat-search"),
      tool("fetch", "chat-fetch"),
    ],
    read: [
      tracked("zotero_get_item_metadata"),
      tracked("zotero_get_item_children"),
      tracked("zotero_get_item_related"),
      tracked("zotero_get_item_fulltext"),
      tracked("zotero_read_pdf_pages"),
      tracked("zotero_get_pdf_outline"),
      tracked("zotero_get_page_layout"),
      tracked("zotero_get_annotations"),
      tracked("zotero_get_notes"),
      tracked("zotero_synthesize_annotations"),
      tool("zotero_get_attachment_path"),
    ],
    manage: [
      tracked("zotero_add_item", "save-paper"),
      tracked("zotero_attach_file"),
      tracked("zotero_update_item"),
      tracked("zotero_batch_update"),
      tracked("zotero_set_item_parent"),
      tracked("zotero_delete_item"),
      tracked("zotero_manage_note"),
      tracked("zotero_create_annotation"),
      tracked("zotero_update_annotation"),
      tracked("zotero_delete_annotation"),
      tracked("zotero_add_item_relation"),
      tracked("zotero_remove_item_relation"),
      tool("zotero_merge_duplicates"),
      tool("zotero_copy_items_between_libraries", "copy-items"),
    ],
    organize: [
      tracked("zotero_get_collection_items"),
      tracked("zotero_set_item_collections"),
      tool("zotero_list_libraries"),
      tool("zotero_switch_library"),
      tool("zotero_get_tags", "list-tags"),
      tool("zotero_get_collections", "list-collections"),
      tool("zotero_search_collections"),
      tool("zotero_manage_collection", "manage-collections"),
      tool("zotero_create_collection"),
      tool("zotero_update_collection"),
      tool("zotero_delete_collection"),
    ],
    cite: [
      tool("zotero_export_bibliography"),
      tool("scite_enrich_item"),
      tool("scite_enrich_search"),
      tool("scite_check_retractions"),
    ],
    system: [
      tool("zotero_write_capabilities"),
      tool("zotero_authorize_local_writes"),
      tool("zotero_update_search_database"),
      tool("zotero_get_search_database_status", "semantic-status"),
    ],
  },
  cookjohn: {
    discover: [
      tracked("search_library", "search-papers"),
      tracked("search_fulltext"),
      tracked("semantic_search"),
      tracked("find_similar"),
      tracked("search_annotations"),
      tracked("fulltext_database"),
    ],
    read: [
      tracked("get_item_details"),
      tracked("get_item_abstract"),
      tracked("get_content"),
      tracked("get_annotations"),
    ],
    manage: [
      tracked("write_note"),
      tracked("write_tag"),
      tracked("write_metadata"),
      tracked("write_item"),
      tracked("add_by_identifier"),
      tracked("trash_item", "delete-item"),
    ],
    organize: [
      tracked("get_collection_items"),
      tracked("add_items_to_collection"),
      tracked("remove_items_from_collection"),
      tool("get_libraries", "list-libraries"),
      tool("search_libraries"),
      tool("get_collections", "list-collections"),
      tool("search_collections"),
      tool("get_collection_details"),
      tool("get_subcollections"),
      tool("create_collection"),
      tool("update_collection"),
      tool("delete_collection"),
    ],
    cite: [
      tool("export_bibliography"),
      tool("get_citation"),
      tool("list_citation_styles"),
    ],
    system: [tool("semantic_status")],
  },
  kujenga: {
    discover: [tracked("zotero_search_items", "search-papers")],
    read: [
      tracked("zotero_item_metadata", "get-item-metadata"),
      tracked("zotero_item_fulltext", "get-item-fulltext"),
    ],
  },
  zotseek: {
    discover: [tracked("search", "semantic-search"), tracked("find_similar")],
    system: [tool("index_status")],
  },
  // Methods below are relative to a user or group library unless rooted.
  // Corresponding route aliases and CRUD operations share a single label.
  local: {
    discover: [
      tracked("GET items, items/top", "list-items"),
      tracked(
        "GET publications/items, publications/items/top",
        "list-publications",
      ),
      tracked(
        "GET collections/:collectionKey/items, …/items/top",
        "get-collection-items",
      ),
      tracked("GET searches/:searchKey/items", "list-search-results"),
      tool("GET items/trash, items/trash/top", "trash"),
    ],
    read: [
      tracked("GET items/:itemKey", "get-item-details"),
      tracked("GET items/:itemKey/children", "get-item-children"),
      tracked("GET items/:itemKey/fulltext", "get-item-fulltext"),
      tracked("GET items/:itemKey/file/view/url", "get-file-url"),
      tool("GET …/items/tags", "item-tags"),
      tool(
        "GET, POST, PATCH items/:itemKey/file · GET …/file/view · POST /api/local/uploads/:uploadKey",
        "files",
      ),
    ],
    manage: [
      tracked("POST items", "write-items"),
      tracked("PUT, PATCH items/:itemKey", "update-item"),
      tracked("DELETE items, items/:itemKey", "delete-items"),
      tracked("POST /connector/import", "import-items"),
    ],
    organize: [
      tracked("GET collections, collections/top", "list-collections"),
      tracked("GET groups", "list-groups"),
      tracked("GET tags", "list-tags"),
      tool("GET groups/:groupID", "group"),
      tool("GET collections/:collectionKey", "get-collection-details"),
      tool("GET collections/:collectionKey/collections", "get-subcollections"),
      tool(
        "POST, DELETE collections · PUT, PATCH, DELETE collections/:collectionKey",
        "manage-collections",
      ),
      tool(
        "GET, POST, DELETE searches · GET, PUT, PATCH, DELETE searches/:searchKey",
        "manage-searches",
      ),
      tool("GET tags/:tag · DELETE tags", "manage-tags"),
    ],
    system: [
      tool("GET /api/", "version"),
      tool("POST /api/local/authorize", "authorize-local-writes"),
      tool(
        "GET /api/schema, /api/itemTypes, /api/itemFields, /api/itemTypeFields, /api/itemTypeCreatorTypes, /api/creatorFields",
        "schema",
      ),
      tool(
        "GET, POST, DELETE settings · GET, PUT, DELETE settings/:settingKey",
        "settings",
      ),
      tool(
        "GET, POST fulltext · PUT items/:itemKey/fulltext",
        "fulltext-index",
      ),
    ],
  },
};
