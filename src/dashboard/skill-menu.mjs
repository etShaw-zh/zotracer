// Anchor to the viewport, outside the scrolling skill catalog. The dashboard
// uses a XUL root and doesn't always have an HTML body.
function position(panel, button, event, win) {
  const rect = button.getBoundingClientRect();
  const pointer =
    event.type === "contextmenu" && (event.clientX || event.clientY);
  const x = pointer ? event.clientX : rect.left;
  const y = pointer ? event.clientY : rect.bottom;
  const margin = 8,
    gap = 4;
  const above = (pointer ? y : rect.top) - margin - gap;
  const below = win.innerHeight - y - margin - gap;
  const { width, height } = panel.getBoundingClientRect();
  const up = below < height && above > below;
  const left = Math.min(x, win.innerWidth - width - margin);
  panel.style.left = Math.max(margin, left) + "px";
  panel.style.top =
    (up ? margin + Math.max(0, above - height) : y + gap) + "px";
  panel.style.maxHeight = Math.max(0, up ? above : below) + "px";
}

export function skillMenu(ui) {
  const doc = ui.byId("view-skills").ownerDocument;
  const win = doc?.defaultView;
  let open;

  function close(restore = false) {
    if (!open) return;
    const { button, panel } = open;
    open = null;
    button.setAttribute("aria-expanded", "false");
    button.removeAttribute("aria-controls");
    panel.remove();
    if (restore && button.isConnected !== false)
      button.focus({ preventScroll: true });
  }

  // One set of dismissal listeners per dashboard, even after a catalog redraw.
  for (const type of ["pointerdown", "click", "focusin", "scroll"]) {
    doc?.addEventListener(
      type,
      (event) => {
        if (!open || open.panel.contains(event.target)) return;
        // A platform can emit a trailing click after a context gesture. A
        // normal primary click already closed the menu at pointerdown.
        if (type === "click" && open.button.contains(event.target)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        close();
      },
      true,
    );
  }
  doc?.addEventListener(
    "keydown",
    (event) => {
      if (!open || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    },
    true,
  );
  for (const type of ["blur", "resize"])
    win?.addEventListener(type, () => close());

  function bind(button, ...items) {
    if (!items.some((item) => !item.disabled)) return;
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-keyshortcuts", "Shift+F10");
    function show(event) {
      if (
        button.disabled ||
        button.isConnected === false ||
        ui.view !== "skills"
      )
        return;
      const enabled = items.filter((item) => !item.disabled);
      if (!enabled.length) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      const panel = ui.node("div", "mcp-popover skill-menu");
      panel.id = "skill-actions-menu";
      panel.setAttribute("role", "menu");
      panel.setAttribute("aria-label", button.title);
      for (const item of items) {
        item.setAttribute("role", "menuitem");
        item.tabIndex = -1;
      }
      panel.addEventListener("keydown", (e) => {
        const i = enabled.indexOf(e.target);
        const n = enabled.length;
        const index = {
          ArrowDown: (i + 1) % n,
          ArrowUp: (i + n - 1) % n,
          Home: 0,
          End: n - 1,
        }[e.key];
        if (!Number.isInteger(index)) return;
        e.preventDefault();
        e.stopPropagation();
        enabled[index].focus();
      });
      panel.addEventListener("click", (e) => {
        if (open?.panel === panel && e.target !== panel) close(true);
      });
      panel.append(...items);
      (doc.body || doc.documentElement).append(panel);
      button.setAttribute("aria-controls", panel.id);
      button.setAttribute("aria-expanded", "true");
      open = { button, panel };
      position(panel, button, event, win);
      enabled[0].focus({ preventScroll: true });
    }
    button.addEventListener("contextmenu", show);
    button.addEventListener("keydown", (event) => {
      if (
        event.key === "ContextMenu" ||
        (event.shiftKey && event.key === "F10")
      )
        show(event);
    });
  }
  return { bind, close };
}
