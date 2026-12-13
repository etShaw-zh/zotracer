/** Temporarily lend Zotero's existing detail region to the navigation panel.
 * Native collapse, splitter and persisted dimensions remain Zotero-owned. */
export interface SharedSidebarOptions {
  getTarget: () => { host: Element; splitter?: Element | null } | undefined;
}
export function installSharedSidebar(
  panel: Element,
  fallback: Element,
  options: SharedSidebarOptions,
  onYield?: () => void,
) {
  const doc = panel.ownerDocument;
  const toggle = () => doc?.getElementById("zotero-beaver-tb-chat-toggle");
  const occupied = () =>
    toggle()?.getAttribute("aria-pressed") === "true" ||
    toggle()?.hasAttribute("selected");
  let observer: MutationObserver | undefined;
  function claim(restoring = false) {
    if (!occupied()) return true;
    if (restoring) return false;
    // Ask Beaver to release its own mount and restore its saved splitter state.
    const button = toggle() as unknown as {
      doCommand?: () => void;
      click?: () => void;
    };
    if (button.doCommand) button.doCommand();
    else button.click?.();
    return true;
  }
  let current: ReturnType<SharedSidebarOptions["getTarget"]>;
  let oldHost: string | null = null,
    oldSplitter: string | null = null,
    oldWidth = "";
  const restore = (node: Element, key: string, value: string | null) => {
    if (value === null) node.removeAttribute(key);
    else node.setAttribute(key, value);
  };
  function hide() {
    if (!current) return;
    observer?.disconnect();
    observer = undefined;
    (panel as HTMLElement).style.removeProperty("display");
    fallback.append(panel);
    restore(current.host, "data-zotracer-shared", oldHost);
    if (current.splitter)
      restore(current.splitter, "data-zotracer-replaced", oldSplitter);
    const style = (current.host as HTMLElement).style;
    if (oldWidth) style.setProperty("--zotracer-sidebar-width", oldWidth);
    else style.removeProperty("--zotracer-sidebar-width");
    current = undefined;
  }
  function resize(width: number) {
    if (current)
      (current.host as HTMLElement).style.setProperty(
        "--zotracer-sidebar-width",
        width + "px",
      );
  }
  function show(width: number) {
    const target = options.getTarget();
    if (!target) {
      hide();
      return width;
    }
    if (current?.host === target.host) return width;
    hide();
    const nativeWidth = target.host.getBoundingClientRect().width;
    current = target;
    oldHost = current.host.getAttribute("data-zotracer-shared");
    oldSplitter =
      current.splitter?.getAttribute("data-zotracer-replaced") ?? null;
    oldWidth = (current.host as HTMLElement).style.getPropertyValue(
      "--zotracer-sidebar-width",
    );
    current.host.setAttribute("data-zotracer-shared", "true");
    current.splitter?.setAttribute("data-zotracer-replaced", "true");
    current.host.append(panel);
    const Observer = doc?.defaultView?.MutationObserver;
    if (Observer && onYield) {
      const button = toggle();
      observer = new Observer((records) => {
        if (!current) return;
        const covered = (panel as HTMLElement).style.display === "none";
        if (covered || (records.some((r) => r.target === button) && occupied()))
          onYield();
      });
      if (button)
        observer.observe(button, {
          attributes: true,
          attributeFilter: ["aria-pressed", "selected"],
        });
      observer.observe(panel, { attributes: true, attributeFilter: ["style"] });
    }
    const applied =
      nativeWidth >= 180 ? Math.max(280, Math.min(480, nativeWidth)) : width;
    resize(applied);
    return applied;
  }
  return { claim, show, hide, resize, dispose: hide };
}
