/** Generic one-time guidance anchored to a toolbar or tree target. */

type HintWindow = Window & {
  MutationObserver: typeof MutationObserver;
};
export type AnchoredHintOptions = {
  win: Window;
  container: HTMLElement;
  version: string;
  shared: { owner: Window | null };
  panelId: string;
  seenPref: string;
  disabledPref: string;
  target: () => HTMLElement | null;
  /** Optional position relative to the container; defaults to the right. */
  offset?: (
    target: HTMLElement,
    container: HTMLElement,
  ) => { x: number; y: number };
  getPref: (key: string) => unknown;
  setPref: (key: string, value: string | boolean) => void;
  strings: {
    title: string;
    description: string;
    open: string;
    dismiss: string;
    never: string;
  };
  open: () => void;
  onError?: (error: unknown) => void;
};
type HintPanel = Element & {
  openPopup: (anchor: Element, position: string, x: number, y: number) => void;
  hidePopup: () => void;
};

const SETTLE_DELAY_MS = 200;
const RECHECK_DELAY_MS = 50;
const MAX_RETRY_ATTEMPTS = 5;

export function installAnchoredHint(options: AnchoredHintOptions): () => void {
  const { win, container, shared, strings } = options;
  const doc = win.document;
  let disposed = false;
  let shown = false;
  let opening = false;
  let retries = 0;
  let timer: number | undefined;
  let panel: HintPanel | undefined;
  const handlers: (() => void)[] = [];
  const listen = (target: EventTarget, type: string, fn: EventListener) => {
    target.addEventListener(type, fn, true);
    handlers.push(() => target.removeEventListener(type, fn, true));
  };
  function eligible() {
    return (
      options.version &&
      options.getPref(options.disabledPref) !== true &&
      options.getPref(options.seenPref) !== options.version
    );
  }
  function findTarget(): HTMLElement | null {
    return options.target();
  }
  function visible(node: HTMLElement | null): node is HTMLElement {
    if (!node || !node.isConnected) return false;
    const rect = node.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > Math.max(0, bounds.top) &&
      rect.top < Math.min(win.innerHeight, bounds.bottom) &&
      rect.right > Math.max(0, bounds.left) &&
      rect.left < Math.min(win.innerWidth, bounds.right)
    );
  }
  function popupOffset(target: HTMLElement): { x: number; y: number } {
    if (options.offset) return options.offset(target, container);
    const targetRect = target.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    const rtl = win.getComputedStyle?.(container)?.direction === "rtl";
    const x = rtl
      ? Math.round(targetRect.left - bounds.left - 328)
      : Math.round(targetRect.right - bounds.left + 8);
    const y = Math.round(targetRect.top - bounds.top);
    return { x, y };
  }
  function hide() {
    panel?.hidePopup();
  }
  function createPanel() {
    const xulDoc = doc as Document & {
      createXULElement: (tag: string) => Element;
    };
    panel = xulDoc.createXULElement("panel") as HintPanel;
    panel.setAttribute("id", options.panelId);
    panel.setAttribute("noautofocus", "true");
    panel.setAttribute("noautohide", "true");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "zotracer-hint-title");
    panel.setAttribute("aria-describedby", "zotracer-hint-description");
    const make = (tag: string, className: string, text?: string) => {
      const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
      node.setAttribute("class", className);
      if (text) node.textContent = text;
      return node;
    };
    const content = make("div", "zotracer-hint-content");
    const title = make("h3", "zotracer-hint-title", strings.title);
    title.setAttribute("id", "zotracer-hint-title");
    const description = make(
      "p",
      "zotracer-hint-description",
      strings.description,
    );
    description.setAttribute("id", "zotracer-hint-description");
    const never = make("label", "zotracer-hint-never");
    const checkbox = make(
      "input",
      "zotracer-hint-never-input",
    ) as HTMLInputElement;
    checkbox.setAttribute("type", "checkbox");
    never.append(checkbox, make("span", "", strings.never));
    listen(checkbox, "change", () => {
      try {
        options.setPref(options.disabledPref, checkbox.checked);
      } catch (error) {
        options.onError?.(error);
      }
    });
    const actions = make("div", "zotracer-hint-actions");
    const dismiss = make("button", "zotracer-hint-dismiss", strings.dismiss);
    const open = make("button", "zotracer-hint-open", strings.open);
    for (const button of [dismiss, open]) button.setAttribute("type", "button");
    listen(dismiss, "click", () => hide());
    listen(open, "click", () => {
      hide();
      options.open();
    });
    listen(panel, "popupshown", () => {
      opening = false;
      if (!visible(findTarget()) || !doc.hasFocus()) {
        hide();
        return;
      }
      shown = true;
      try {
        options.setPref(options.seenPref, options.version);
      } catch (error) {
        options.onError?.(error);
      }
    });
    listen(panel, "popuphidden", () => {
      opening = false;
      if (shown) {
        dispose();
        return;
      }
      if (shared.owner === win) shared.owner = null;
      if (!disposed && retries < MAX_RETRY_ATTEMPTS) {
        retries++;
        schedule();
      }
    });
    actions.append(dismiss, open);
    content.append(title, description, never, actions);
    panel.append(content);
    doc.documentElement.append(panel);
  }
  function check() {
    timer = undefined;
    if (disposed || win.closed) return;
    if (shown || opening) {
      if (!visible(findTarget())) hide();
      return;
    }
    try {
      if (!eligible()) {
        dispose();
        return;
      }
      if ((shared.owner && shared.owner !== win) || !doc.hasFocus()) return;
      const target = findTarget();
      if (!visible(target)) return;
      shared.owner = win;
      if (!panel) createPanel();
      const { x, y } = popupOffset(target);
      opening = true;
      panel!.openPopup(container, "overlap", x, y);
    } catch (error) {
      opening = false;
      if (shared.owner === win) shared.owner = null;
      options.onError?.(error);
    }
  }
  function schedule() {
    if (disposed) return;
    if (timer !== undefined) win.clearTimeout(timer);
    timer = win.setTimeout(
      check,
      shown || opening ? RECHECK_DELAY_MS : SETTLE_DELAY_MS,
    );
  }
  const observer = new (win as HintWindow).MutationObserver(schedule);
  observer.observe(container, {
    childList: true,
    subtree: true,
    attributes: true,
  });
  listen(container, "scroll", schedule);
  listen(win, "resize", schedule);
  listen(win, "focus", schedule);
  listen(win, "keydown", (event) => {
    if ((shown || opening) && (event as KeyboardEvent).key === "Escape") hide();
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (timer !== undefined) win.clearTimeout(timer);
    observer.disconnect();
    for (const remove of handlers) remove();
    hide();
    panel?.remove();
    if (shared.owner === win) shared.owner = null;
  };
  listen(win, "unload", dispose);
  schedule();
  return dispose;
}
