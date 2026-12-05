export async function registerPrefsScripts(_window: Window) {
  // The native pane uses Zotero's declarative preference bindings.
  // Keep its current window without creating the removed template demo table.
  if (addon.data.prefs) addon.data.prefs.window = _window;
  else addon.data.prefs = { window: _window, columns: [], rows: [] };
}
