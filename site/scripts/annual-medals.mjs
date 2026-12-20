export function setupAnnualMedals(tr) {
  const root = document.querySelector(".annual-medals");
  const buttons = [...root.querySelectorAll("[data-medal]")];
  const name = root.querySelector(".annual-medals__rule strong");
  const rule = root.querySelector(".annual-medals__rule span");

  function select(current) {
    for (const button of buttons) {
      button.tabIndex = button === current ? 0 : -1;
      button.setAttribute("aria-pressed", String(button === current));
    }
    name.textContent = current.title;
    rule.textContent = tr("recap-rule-" + current.dataset.medal);
  }

  buttons.forEach((button, index) => {
    button.addEventListener("click", () => select(button));
    button.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const next = {
        ArrowLeft: (index + buttons.length - 1) % buttons.length,
        ArrowRight: (index + 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      event.stopPropagation();
      select(buttons[next]);
      buttons[next].focus({ preventScroll: true });
    });
  });
  select(root.querySelector('[aria-pressed="true"]'));
}
