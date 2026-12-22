// Split the longer side at the boundary nearest half the weight. Keep the
// original counts throughout, including categories that round to 0.0%.
export function treemap(items, width, height) {
  const sorted = items
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
  const tiles = [];
  function split(group, total, x, y, w, h) {
    if (group.length === 1) {
      tiles.push({ item: group[0], x, y, w, h });
      return;
    }
    let cut = 1;
    let weight = group[0].count;
    while (cut < group.length - 1) {
      const next = weight + group[cut].count;
      if (Math.abs(total / 2 - next) >= Math.abs(total / 2 - weight)) break;
      weight = next;
      cut++;
    }
    const horizontal = w >= h;
    const left = horizontal ? (w * weight) / total : w;
    const top = horizontal ? h : (h * weight) / total;
    split(group.slice(0, cut), weight, x, y, left, top);
    if (horizontal)
      split(group.slice(cut), total - weight, x + left, y, w - left, h);
    else split(group.slice(cut), total - weight, x, y + top, w, h - top);
  }
  if (sorted.length && width > 0 && height > 0)
    split(
      sorted,
      sorted.reduce((sum, item) => sum + item.count, 0),
      0,
      0,
      width,
      height,
    );
  return tiles;
}

// Keep one real button per category. Small tiles have an associated HTML
// label below the plot, so the larger text target activates the same button.
export function mountTreemap(cards, keys, categories, create) {
  const entries = new Map();
  let keyIds = "";
  const layout = () => {
    const width = cards.clientWidth,
      height = cards.clientHeight;
    if (!width || !height) return;
    const tiles = treemap(categories, width, height);
    for (const { item, x, y, w, h } of tiles) {
      if (!entries.has(item.id)) {
        const entry = create(item);
        entries.set(item.id, entry);
        cards.appendChild(entry.card);
      }
      const { card } = entries.get(item.id);
      Object.assign(card.style, {
        left: (x / width) * 100 + "%",
        top: (y / height) * 100 + "%",
        width: (w / width) * 100 + "%",
        height: (h / height) * 100 + "%",
      });
      card.dataset.size =
        w >= 96 && h >= 90 ? "large" : h >= 60 ? "normal" : "short";
    }
    // Measure actual text so a long translation or a larger UI font can
    // move outside the tile without changing its share or its tab stop.
    const small = [...entries.values()].filter(
      ({ card }) =>
        card.clientWidth < 44 ||
        card.clientHeight < 38 ||
        card.scrollWidth > card.clientWidth ||
        card.scrollHeight > card.clientHeight,
    );
    const signature = small.map(({ card }) => card.id).join(" ");
    if (signature !== keyIds) {
      keyIds = signature;
      for (const entry of entries.values())
        entry.card.className =
          "category-card" + (small.includes(entry) ? " keyed" : "");
      keys.replaceChildren(...small.map((entry) => entry.key));
    }
  };
  layout();

  const win = globalThis.window;
  if (!win?.ResizeObserver) return;
  // Moving captions changes the height available to the plot. Defer to
  // the next frame so we never resize it during observation delivery.
  let frame = null;
  const observer = new win.ResizeObserver(() => {
    if (frame !== null) return;
    frame = win.requestAnimationFrame(() => {
      frame = null;
      layout();
    });
  });
  observer.observe(cards);
  return () => {
    observer.disconnect();
    if (frame !== null) win.cancelAnimationFrame(frame);
  };
}
