import { UIManager } from "./ui";

const homepage = "https://zotracer.xiaojianjun.cn/";

export function registerPrefsScripts(win: Window) {
  const pane = win.document.getElementById("zotracer-preferences");
  if (!pane) return;

  // Open from the library window so closing Settings leaves the dashboard open.
  const open = (settingsTab?: string) =>
    UIManager.getInstance().openActivityLogWindow(
      Zotero.getMainWindow?.() || win,
      settingsTab ? { view: "settings", settingsTab } : {},
    );

  const buttons = Array.from(
    pane.querySelectorAll("button"),
  ) as HTMLButtonElement[];
  for (const button of buttons) {
    const { zotracerAction, zotracerTab } = button.dataset;
    if (zotracerTab) {
      button.onclick = () => void open(zotracerTab);
      continue;
    }
    switch (zotracerAction) {
      case "dashboard":
        button.onclick = () => void open();
        break;
      case "homepage":
        button.onclick = () => Zotero.launchURL(homepage);
        break;
      case "guide":
        button.onclick = () => {
          const page = /^zh(?:[-_]|$)/i.test(Zotero.locale)
            ? "guide-zh"
            : "guide";
          Zotero.launchURL(`${homepage}${page}.html#settings`);
        };
        break;
      case "repository":
        button.onclick = () =>
          Zotero.launchURL("https://github.com/etShaw-zh/zotracer");
        break;
      case "author":
        button.onclick = () => Zotero.launchURL("https://xiaojianjun.cn");
        break;
    }
  }
}
