/* global module, ZoTracerActivityLog, Zotero, Cc, Ci, IOUtils, Services, ClipboardItem, TextEncoder, Blob, atob */
// Shareable research card: pure QR encoder, summary builder, Canvas 2D poster
// renderer, and modal UI for exporting or copying a ZoTracer card.
(function (root, factory) {
  const api = factory(root);
  root.ZoTracerShare = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  // The controller is a top-level const in activityLog.js, not a window property.
  else if (typeof ZoTracerActivityLog !== "undefined")
    api.attach(ZoTracerActivityLog, Zotero, root.window);
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const REPO_URL = "https://github.com/etShaw-zh/zotracer";
  const REPO_DISPLAY = "github.com/etShaw-zh/zotracer";
  const PREF_PREFIX = "extensions.zotero.zotracer.dashboard.";
  const CARD_WIDTH = 1080;
  const CARD_HEIGHT = 1540;
  const BADGE_CARD_WIDTH = 1080;
  const BADGE_CARD_HEIGHT = 1350;

  // ISO/IEC 18004 QR Code (Byte mode, EC Level M, Versions 1-6).
  // Version 3-M holds up to 42 UTF-8 bytes in a crisp 29x29 matrix.
  const QR_VERSIONS_M = [
    null,
    {
      version: 1,
      size: 21,
      totalData: 16,
      ecPerBlock: 10,
      blocks: 1,
      align: [],
    },
    {
      version: 2,
      size: 25,
      totalData: 28,
      ecPerBlock: 16,
      blocks: 1,
      align: [6, 18],
    },
    {
      version: 3,
      size: 29,
      totalData: 44,
      ecPerBlock: 26,
      blocks: 1,
      align: [6, 22],
    },
    {
      version: 4,
      size: 33,
      totalData: 64,
      ecPerBlock: 18,
      blocks: 2,
      align: [6, 26],
    },
    {
      version: 5,
      size: 37,
      totalData: 86,
      ecPerBlock: 24,
      blocks: 2,
      align: [6, 30],
    },
    {
      version: 6,
      size: 41,
      totalData: 108,
      ecPerBlock: 16,
      blocks: 4,
      align: [6, 34],
    },
  ];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  function utf8Bytes(text) {
    const str = String(text ?? "");
    if (typeof TextEncoder !== "undefined") {
      return [...new TextEncoder().encode(str)];
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        bytes.push(
          0xe0 | (code >> 12),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      }
    }
    return bytes;
  }

  function qrFormatBits(mask) {
    // EC level M = 0b00, 3-bit mask follows.
    const data = (0b00 << 3) | (mask & 0x7);
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function maskMatches(mask, r, c) {
    switch (mask) {
      case 0:
        return (r + c) % 2 === 0;
      case 1:
        return r % 2 === 0;
      case 2:
        return c % 3 === 0;
      case 3:
        return (r + c) % 3 === 0;
      case 4:
        return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5:
        return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6:
        return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7:
        return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default:
        return false;
    }
  }

  function qrPenalty(grid) {
    const n = grid.length;
    let score = 0;

    // Rule 1: runs of 5+ same-colored modules.
    for (let r = 0; r < n; r++) {
      let rowRun = 1;
      let colRun = 1;
      for (let c = 1; c < n; c++) {
        if (grid[r][c] === grid[r][c - 1]) rowRun++;
        else {
          if (rowRun >= 5) score += rowRun - 2;
          rowRun = 1;
        }
        if (grid[c][r] === grid[c - 1][r]) colRun++;
        else {
          if (colRun >= 5) score += colRun - 2;
          colRun = 1;
        }
      }
      if (rowRun >= 5) score += rowRun - 2;
      if (colRun >= 5) score += colRun - 2;
    }

    // Rule 2: 2x2 same-color blocks.
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = grid[r][c];
        if (
          v === grid[r][c + 1] &&
          v === grid[r + 1][c] &&
          v === grid[r + 1][c + 1]
        )
          score += 3;
      }
    }

    // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules on either side.
    const matchesFinder = (line, start) => {
      const a =
        line[start] &&
        !line[start + 1] &&
        line[start + 2] &&
        line[start + 3] &&
        line[start + 4] &&
        !line[start + 5] &&
        line[start + 6] &&
        !line[start + 7] &&
        !line[start + 8] &&
        !line[start + 9] &&
        !line[start + 10];
      const b =
        !line[start] &&
        !line[start + 1] &&
        !line[start + 2] &&
        !line[start + 3] &&
        line[start + 4] &&
        !line[start + 5] &&
        line[start + 6] &&
        line[start + 7] &&
        line[start + 8] &&
        !line[start + 9] &&
        line[start + 10];
      return a || b;
    };
    for (let r = 0; r < n; r++) {
      const row = grid[r];
      const col = new Array(n);
      for (let i = 0; i < n; i++) col[i] = grid[i][r];
      for (let i = 0; i <= n - 11; i++) {
        if (matchesFinder(row, i)) score += 40;
        if (matchesFinder(col, i)) score += 40;
      }
    }

    // Rule 4: balance of dark modules vs 50%.
    let dark = 0;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) if (grid[r][c]) dark++;
    const pct = (dark * 100) / (n * n);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encodeQR(text) {
    const payload = utf8Bytes(text);
    const spec = QR_VERSIONS_M.find(
      (entry) => entry && payload.length + 2 <= entry.totalData,
    );
    if (!spec) {
      throw new Error(
        `QR payload too long (${payload.length} bytes; max 106).`,
      );
    }

    // Build bit stream: Byte mode (0100), 8-bit length, payload, terminator, pad bytes.
    const bits = [];
    const pushBits = (val, count) => {
      for (let i = count - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(payload.length, 8);
    for (const byte of payload) pushBits(byte, 8);
    const capacityBits = spec.totalData * 8;
    const term = Math.min(4, capacityBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataCodewords.push(byte);
    }
    const padBytes = [0xec, 0x11];
    for (let i = 0; dataCodewords.length < spec.totalData; i++) {
      dataCodewords.push(padBytes[i % 2]);
    }

    // Split into RS blocks (all V1-V6 EC-M blocks have equal data size) and interleave.
    const blockSize = spec.totalData / spec.blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
      const slice = dataCodewords.slice(b * blockSize, (b + 1) * blockSize);
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
    const codewords = [];
    for (let i = 0; i < blockSize; i++) {
      for (let b = 0; b < spec.blocks; b++) codewords.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (let b = 0; b < spec.blocks; b++) codewords.push(ecBlocks[b][i]);
    }

    const size = spec.size;
    const base = Array.from({ length: size }, () =>
      new Array(size).fill(false),
    );
    const reserved = Array.from({ length: size }, () =>
      new Array(size).fill(false),
    );

    const setModule = (r, c, value) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      base[r][c] = value;
      reserved[r][c] = true;
    };

    const drawFinder = (top, left) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setModule(top + dr, left + dc, inside && (border || center));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns for Version >= 2.
    for (const r of spec.align) {
      for (const c of spec.align) {
        if (reserved[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark =
              Math.max(Math.abs(dr), Math.abs(dc)) === 2 ||
              (dr === 0 && dc === 0);
            setModule(r + dr, c + dc, dark);
          }
        }
      }
    }

    // Timing patterns.
    for (let i = 8; i < size - 8; i++) {
      if (!reserved[6][i]) setModule(6, i, i % 2 === 0);
      if (!reserved[i][6]) setModule(i, 6, i % 2 === 0);
    }

    // Dark module + reserve format info areas.
    setModule(4 * spec.version + 9, 8, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        reserved[8][i] = true;
        reserved[i][8] = true;
      }
    }
    for (let i = 0; i < 8; i++) {
      reserved[8][size - 1 - i] = true;
      if (i < 7) reserved[size - 1 - i][8] = true;
    }

    // Place data bits in 2-column zigzag.
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (reserved[r][c]) continue;
          let bit = false;
          if (bitIndex < totalBits) {
            const byte = codewords[bitIndex >> 3];
            bit = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
          }
          base[r][c] = bit;
          bitIndex++;
        }
      }
      upward = !upward;
    }

    const writeFormat = (grid, mask) => {
      const fmt = qrFormatBits(mask);
      const bit = (pos) => ((fmt >> pos) & 1) === 1;
      // Top-left copy (MSB = bit 14 to LSB = bit 0)
      const colsTop = [0, 1, 2, 3, 4, 5, 7, 8];
      for (let i = 0; i < 8; i++) grid[8][colsTop[i]] = bit(14 - i);
      const rowsLeft = [7, 5, 4, 3, 2, 1, 0];
      for (let i = 0; i < 7; i++) grid[rowsLeft[i]][8] = bit(6 - i);
      // Split copy (bottom-left vertical + top-right horizontal)
      for (let i = 0; i < 7; i++) grid[size - 1 - i][8] = bit(14 - i);
      for (let i = 0; i < 8; i++) grid[8][size - 8 + i] = bit(7 - i);
    };

    // Select optimal mask minimizing ISO/IEC 18004 penalty score.
    let bestMask = 0;
    let bestScore = Infinity;
    let bestGrid = null;
    for (let mask = 0; mask < 8; mask++) {
      const candidate = base.map((row, r) =>
        row.map((val, c) =>
          reserved[r][c] ? val : maskMatches(mask, r, c) ? !val : val,
        ),
      );
      writeFormat(candidate, mask);
      const score = qrPenalty(candidate);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestGrid = candidate;
      }
    }

    return {
      version: spec.version,
      size,
      mask: bestMask,
      modules: bestGrid,
    };
  }

  // Build 26-week heatmap matrix aligned to Sunday..Saturday columns.
  function buildHeatmap(model, rows, endDate = new Date(), weeks = 26) {
    const byDay = new Map(model.daily(rows).map((d) => [d.date, d.total]));
    const end = new Date(endDate);
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - (weeks * 7 - 1));
    start.setDate(start.getDate() - start.getDay());

    const cells = [];
    const maxCount = Math.max(1, ...byDay.values());
    let cursor = new Date(start);
    let col = 0;
    const months = [];
    let lastMonth = -1;

    while (cursor <= end || cursor.getDay() !== 0) {
      if (cursor.getDay() === 0) {
        const m = cursor.getMonth();
        if (m !== lastMonth && cursor <= end) {
          months.push({ col, month: m, date: new Date(cursor) });
          lastMonth = m;
        }
      }
      const key = model.dayKey(cursor);
      const future = cursor > end;
      const count = future ? 0 : byDay.get(key) || 0;
      const level = future
        ? -1
        : count === 0
          ? 0
          : Math.min(4, Math.ceil((count / maxCount) * 4));
      cells.push({
        col,
        row: cursor.getDay(),
        date: key,
        count,
        level,
      });
      cursor.setDate(cursor.getDate() + 1);
      if (cursor.getDay() === 0) col++;
      if (col > weeks + 1) break;
    }

    return {
      columns: col,
      months,
      cells,
      maxCount,
    };
  }

  function pickHighlightQuote(stats, milestones, tr, formatNumber) {
    if (!stats.total) return tr("share-quote-empty");
    const revisited = milestones.find((m) => m.id === "return")?.metric || 0;
    if (revisited >= 10) {
      return tr("share-quote-revisited", { count: formatNumber(revisited) });
    }
    if (stats.annotations >= 25) {
      return tr("share-quote-annotations", {
        annotations: formatNumber(stats.annotations),
        articles: formatNumber(stats.articles),
      });
    }
    if (stats.activeDays >= 14) {
      return tr("share-quote-rhythm", {
        days: formatNumber(stats.activeDays),
      });
    }
    return tr("share-quote-steady", {
      count: formatNumber(stats.total),
    });
  }

  function selectShareMilestones(
    sortedMilestones,
    selectedIds = [],
    maxCount = 6,
  ) {
    const list = Array.isArray(sortedMilestones) ? sortedMilestones : [];
    const byId = new Map(list.map((m) => [m.id, m]));
    const picked = [];
    const seen = new Set();
    for (const rawId of Array.isArray(selectedIds) ? selectedIds : []) {
      const id = String(rawId || "");
      if (!byId.has(id) || seen.has(id)) continue;
      seen.add(id);
      picked.push(byId.get(id));
      if (picked.length >= maxCount) break;
    }
    for (const item of list) {
      if (picked.length >= maxCount) break;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      picked.push(item);
    }
    return picked;
  }

  function buildShareCardData({
    model,
    allRows = [],
    currentRows = [],
    relations = [],
    collections = [],
    publications = [],
    selectedBadgeIds = [],
    rangeMode = "all",
    periodLabel = "",
    displayName = "",
    includeTopCollection = false,
    theme = "editorial",
    locale = "en-US",
    tr = (id) => id,
    now = new Date(),
  }) {
    const rows = rangeMode === "current" ? currentRows : allRows;
    const stats = model.summarize(rows);
    const allMilestones = model.sortMilestones(
      model.milestones(allRows, { publications }),
    );
    const showcaseMilestones = selectShareMilestones(
      allMilestones,
      selectedBadgeIds,
      6,
    );
    const unlockedCount = allMilestones.filter((m) => m.unlocked).length;
    const tierCounts = [1, 2, 3, 4]
      .map((tier) => ({
        tier,
        name: model.tierNames[tier - 1],
        count: allMilestones.filter((m) => m.tier === tier).length,
      }))
      .filter((entry) => entry.count > 0);

    const dailyList = model.daily(rows);
    const firstDate = dailyList.length ? dailyList.at(-1).date : "";
    const lastDate = dailyList.length ? dailyList[0].date : "";

    const fmtNum = (n) => new Intl.NumberFormat(locale).format(n);
    const fmtDate = (iso) =>
      iso
        ? model.dateOf(iso).toLocaleDateString(locale, {
            year: "numeric",
            month: "short",
          })
        : "";

    let resolvedPeriod = periodLabel;
    if (rangeMode === "all") {
      resolvedPeriod = firstDate
        ? tr("share-period-all-since", { date: fmtDate(firstDate) })
        : tr("period-caption-all");
    } else if (!resolvedPeriod) {
      resolvedPeriod = tr("period-caption-custom");
    }

    let topCollection = null;
    if (includeTopCollection && collections.length && rows.length) {
      const ranked = model.collectionBreakdown(rows, relations, collections);
      const best = ranked.find(
        (entry) => entry.collectionId && entry.total > 0,
      );
      if (best) {
        topCollection = {
          name: best.name,
          total: best.total,
        };
      }
    }

    let heatmapEnd = now;
    if (lastDate) {
      const latest = model.dateOf(lastDate);
      const staleDays = (now.getTime() - latest.getTime()) / 86400000;
      if (rangeMode === "current" || staleDays > 180) heatmapEnd = latest;
    }
    const heatmap = buildHeatmap(model, rows, heatmapEnd, 26);
    const quote = pickHighlightQuote(stats, allMilestones, tr, fmtNum);

    return {
      theme: theme === "forest" ? "forest" : "editorial",
      rangeMode: rangeMode === "current" ? "current" : "all",
      locale,
      displayName: String(displayName || "")
        .trim()
        .slice(0, 32),
      periodLabel: resolvedPeriod,
      firstDate,
      lastDate,
      stats,
      milestones: allMilestones,
      showcaseMilestones,
      unlockedCount,
      tierCounts,
      heatmap,
      topCollection,
      quote,
      url: REPO_URL,
      displayUrl: REPO_DISPLAY,
      qr: encodeQR(REPO_URL),
    };
  }

  function buildShareText(data, tr) {
    const fmt = (n) => new Intl.NumberFormat(data.locale).format(n);
    const lines = [];
    if (data.stats.total > 0) {
      lines.push(
        tr("share-text-summary", {
          activities: fmt(data.stats.total),
          articles: fmt(data.stats.articles),
          days: fmt(data.stats.activeDays),
        }),
      );
      if (data.unlockedCount > 0) {
        lines.push(
          tr("share-text-milestones", {
            unlocked: data.unlockedCount,
            total: data.milestones.length,
          }),
        );
      }
    } else {
      lines.push(tr("share-text-empty"));
    }
    lines.push(tr("share-text-cta", { url: data.url }));
    return lines.join("\n");
  }

  function buildBadgeShareData({
    milestone,
    displayName = "",
    theme = "editorial",
    locale = "en-US",
    tr = (id) => id,
  }) {
    const tier = Number(milestone?.tier || 0);
    const tierName =
      milestone?.tierName ||
      (tier > 0 ? ["Bronze", "Silver", "Gold", "Diamond"][tier - 1] : "Locked");
    const levels = Array.isArray(milestone?.levels) ? milestone.levels : [];
    const reachedAt = tier > 0 ? levels[tier - 1]?.reachedAt || null : null;

    return {
      theme: theme === "forest" ? "forest" : "editorial",
      locale,
      displayName: String(displayName || "")
        .trim()
        .slice(0, 32),
      milestone: {
        id: String(milestone?.id || ""),
        tier,
        tierName,
        unlocked: Boolean(milestone?.unlocked || tier > 0),
        metric: Number(milestone?.metric || 0),
        target: Number(milestone?.target || 0),
        art: milestone?.art || "",
        icon: milestone?.icon || "award",
        levels: levels.map((lvl) => ({
          name: lvl.name,
          threshold: Number(lvl.threshold || 0),
          reachedAt: lvl.reachedAt || null,
        })),
      },
      reachedAt,
      url: REPO_URL,
      displayUrl: REPO_DISPLAY,
      qr: encodeQR(REPO_URL),
    };
  }

  function buildBadgeShareText(data, tr) {
    const fmt = (n) => new Intl.NumberFormat(data.locale).format(n);
    const m = data.milestone;
    const title = tr("milestone-" + m.id + "-title");
    const unit = tr("milestone-" + m.id + "-unit");
    const tierLabel = tr(
      "milestone-tier-" + String(m.tierName || "locked").toLowerCase(),
    );
    return [
      tr("share-badge-text", {
        tier: tierLabel,
        title,
        metric: fmt(m.metric),
        unit,
      }),
      tr("share-text-cta", { url: data.url }),
    ].join("\n");
  }

  // ---- Canvas 2D Poster Renderer ----

  const PALETTES = {
    editorial: {
      bg: "#f7f5ef",
      bgAccent: "#efeadd",
      card: "#ffffff",
      cardBorder: "#e3dfd4",
      divider: "#e5e0d4",
      ink: "#18201c",
      inkSoft: "#425048",
      muted: "#6f7b74",
      faint: "#96a09a",
      accent: "#078866",
      accentSoft: "rgba(7, 136, 102, 0.10)",
      accentBorder: "rgba(7, 136, 102, 0.24)",
      gold: "#9b7a32",
      heat: ["#eae7dd", "#c7e7d8", "#7ccaa9", "#2fa77a", "#078866"],
      qrBg: "#ffffff",
      qrBorder: "#dfd9cb",
      qrInk: "#13221b",
      tierBg: {
        0: "#eef0ec",
        1: "#f6ede4",
        2: "#eef2f4",
        3: "#f9f2dd",
        4: "#eaf4f6",
      },
      tierInk: {
        0: "#7a857e",
        1: "#8f542a",
        2: "#505d66",
        3: "#936c13",
        4: "#1e6e82",
      },
    },
    forest: {
      bg: "#0b1411",
      bgAccent: "#13241c",
      card: "rgba(255, 255, 255, 0.045)",
      cardBorder: "rgba(255, 255, 255, 0.10)",
      divider: "rgba(255, 255, 255, 0.09)",
      ink: "#eff6f1",
      inkSoft: "#c3d4ca",
      muted: "#8ea297",
      faint: "#6a7e73",
      accent: "#3dd49e",
      accentSoft: "rgba(61, 212, 158, 0.14)",
      accentBorder: "rgba(61, 212, 158, 0.30)",
      gold: "#e0be6d",
      heat: ["#182720", "#174837", "#187153", "#1ba273", "#40dfa3"],
      qrBg: "#ffffff",
      qrBorder: "rgba(255, 255, 255, 0.22)",
      qrInk: "#0e1c16",
      tierBg: {
        0: "rgba(255, 255, 255, 0.06)",
        1: "rgba(198, 128, 76, 0.20)",
        2: "rgba(184, 196, 206, 0.18)",
        3: "rgba(227, 188, 92, 0.20)",
        4: "rgba(125, 211, 232, 0.20)",
      },
      tierInk: {
        0: "#819289",
        1: "#e6a775",
        2: "#d3dde4",
        3: "#f0cc6e",
        4: "#94e1f2",
      },
    },
  };

  const TIER_RINGS = {
    0: ["#adb5b0", "#7d8781", "#c5ccc8"],
    1: ["#e3b086", "#9a5d32", "#f2ccb0", "#7e4621"],
    2: ["#e7edf1", "#8d9aa4", "#ffffff", "#6f7d87"],
    3: ["#f8e4a0", "#c2922c", "#fff3c4", "#986d16"],
    4: ["#d8f6ff", "#4ca5bd", "#ffffff", "#2c7991"],
  };

  function fontStack(locale, serif = false) {
    const isZh = String(locale || "")
      .toLowerCase()
      .startsWith("zh");
    if (serif) {
      return isZh
        ? '"Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif'
        : 'Georgia, "Iowan Old Style", "Times New Roman", serif';
    }
    return isZh
      ? '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
      : '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Arial, sans-serif';
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function truncateText(ctx, text, maxWidth) {
    const str = String(text || "");
    if (ctx.measureText(str).width <= maxWidth) return str;
    let out = str;
    while (out.length > 1 && ctx.measureText(out + "…").width > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + "…";
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 2) {
    const str = String(text || "").trim();
    if (!str) return [];
    const hasSpaces = /\s/.test(str);
    const units = hasSpaces ? str.split(/\s+/) : [...str];
    const sep = hasSpaces ? " " : "";
    const lines = [];
    let current = "";

    for (const unit of units) {
      const candidate = current ? current + sep + unit : unit;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = unit;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    const consumed = lines.join(sep);
    if (consumed.length < str.length && lines.length) {
      lines[lines.length - 1] = truncateText(
        ctx,
        lines[lines.length - 1] +
          (hasSpaces ? " " : "") +
          str.slice(consumed.length).trim(),
        maxWidth,
      );
    }
    return lines;
  }

  function drawBrandMark(ctx, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    const s = size / 64;
    ctx.scale(s, s);
    roundRectPath(ctx, 0, 0, 64, 64, 14);
    ctx.fillStyle = "#078866";
    ctx.fill();

    // Open book outline matching addon/content/icons/zotracer-mark.svg
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3.2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(12, 21);
    ctx.bezierCurveTo(19, 18, 26, 20, 32, 26);
    ctx.bezierCurveTo(38, 20, 45, 18, 52, 21);
    ctx.lineTo(52, 43);
    ctx.bezierCurveTo(45, 40, 38, 42, 32, 48);
    ctx.bezierCurveTo(26, 42, 19, 40, 12, 43);
    ctx.closePath();
    ctx.stroke();

    // Trace curve
    ctx.strokeStyle = "#c7f6e6";
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(32, 47);
    ctx.bezierCurveTo(24, 38, 28, 33, 36, 30);
    ctx.bezierCurveTo(41, 28, 45, 28, 47, 24);
    ctx.stroke();

    // Trace nodes
    ctx.fillStyle = "#ffffff";
    for (const [cx, cy] of [
      [32, 47],
      [35, 30.4],
      [47, 24],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMedallionCanvas(ctx, cx, cy, radius, milestone, image) {
    const tier = milestone.tier || 0;
    const stops = TIER_RINGS[tier] || TIER_RINGS[0];
    ctx.save();

    // Drop shadow
    ctx.save();
    ctx.shadowColor = tier > 0 ? "rgba(0, 0, 0, 0.24)" : "rgba(0, 0, 0, 0.10)";
    ctx.shadowBlur = tier > 0 ? 14 : 6;
    ctx.shadowOffsetY = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = stops[1];
    ctx.fill();
    ctx.restore();

    // Metallic rim gradient
    const rimGrad = ctx.createLinearGradient(
      cx - radius,
      cy - radius,
      cx + radius,
      cy + radius,
    );
    rimGrad.addColorStop(0, stops[0]);
    rimGrad.addColorStop(0.35, stops[2] || stops[0]);
    rimGrad.addColorStop(0.68, stops[1]);
    rimGrad.addColorStop(1, stops[3] || stops[1]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Inner bevel & artwork clip
    const innerR = radius * 0.84;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = tier > 0 ? "#121a17" : "#252c28";
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.clip();
    if (tier === 0) {
      ctx.globalAlpha = 0.42;
      if ("filter" in ctx) ctx.filter = "grayscale(100%)";
    }
    if (image) {
      ctx.drawImage(image, cx - innerR, cy - innerR, innerR * 2, innerR * 2);
    } else {
      ctx.fillStyle = tier > 0 ? "#1b2e26" : "#2c3430";
      ctx.fillRect(cx - innerR, cy - innerR, innerR * 2, innerR * 2);
    }
    ctx.restore();

    // Specular glass highlight arc on earned badges
    if (tier > 0) {
      const shine = ctx.createLinearGradient(
        cx - radius,
        cy - radius,
        cx,
        cy + radius * 0.2,
      );
      shine.addColorStop(0, "rgba(255, 255, 255, 0.26)");
      shine.addColorStop(0.5, "rgba(255, 255, 255, 0.04)");
      shine.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.fillStyle = shine;
      ctx.fill();
    }

    ctx.restore();
  }

  function drawQRCanvas(ctx, qr, x, y, boxSize, palette) {
    const quiet = 4;
    const totalModules = qr.size + quiet * 2;
    const cell = Math.floor(boxSize / totalModules);
    const drawSize = cell * totalModules;
    const padX = x + Math.floor((boxSize - drawSize) / 2);
    const padY = y + Math.floor((boxSize - drawSize) / 2);

    ctx.save();
    roundRectPath(ctx, x, y, boxSize, boxSize, 18);
    ctx.fillStyle = palette.qrBg;
    ctx.fill();
    ctx.strokeStyle = palette.qrBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.qrInk;
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (!qr.modules[r][c]) continue;
        ctx.fillRect(
          padX + (c + quiet) * cell,
          padY + (r + quiet) * cell,
          cell,
          cell,
        );
      }
    }
    ctx.restore();
  }

  function drawPosterBackdrop(ctx, width, height, theme, pal) {
    ctx.save();
    if (theme === "forest") {
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, "#0b1411");
      bgGrad.addColorStop(0.48, "#102019");
      bgGrad.addColorStop(1, "#0a1310");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const emeraldGlow = ctx.createRadialGradient(
        width * 0.82,
        170,
        20,
        width * 0.82,
        170,
        520,
      );
      emeraldGlow.addColorStop(0, "rgba(18, 185, 129, 0.16)");
      emeraldGlow.addColorStop(1, "rgba(18, 185, 129, 0)");
      ctx.fillStyle = emeraldGlow;
      ctx.fillRect(0, 0, width, 760);

      const goldGlow = ctx.createRadialGradient(
        180,
        height * 0.68,
        20,
        180,
        height * 0.68,
        460,
      );
      goldGlow.addColorStop(0, "rgba(217, 163, 73, 0.08)");
      goldGlow.addColorStop(1, "rgba(217, 163, 73, 0)");
      ctx.fillStyle = goldGlow;
      ctx.fillRect(0, Math.max(0, height - 900), width, 900);
    } else {
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, width, height);

      const paperWash = ctx.createLinearGradient(0, 0, 0, 320);
      paperWash.addColorStop(0, "rgba(7, 136, 102, 0.045)");
      paperWash.addColorStop(1, "rgba(7, 136, 102, 0)");
      ctx.fillStyle = paperWash;
      ctx.fillRect(0, 0, width, 320);
    }

    ctx.strokeStyle =
      theme === "forest"
        ? "rgba(255, 255, 255, 0.07)"
        : "rgba(24, 32, 28, 0.06)";
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, width - 36, height - 36);
    ctx.restore();
  }

  function drawPosterFooter(ctx, opts) {
    const { width, pad, pal, sans, data, qrBoxSize = 196, tr } = opts;
    let y = opts.y;

    ctx.strokeStyle = pal.divider;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();

    y += 26;
    const qrX = width - pad - qrBoxSize;
    const qrY = y - 4;
    drawQRCanvas(ctx, data.qr, qrX, qrY, qrBoxSize, pal);

    drawBrandMark(ctx, pad, y + 6, 44);
    ctx.fillStyle = pal.ink;
    ctx.font = `700 26px ${sans}`;
    ctx.fillText("ZoTracer", pad + 58, y + 8);

    ctx.fillStyle = pal.inkSoft;
    ctx.font = `500 18px ${sans}`;
    const promoLines = wrapLines(
      ctx,
      tr("share-footer-tagline"),
      qrX - pad - 36,
      2,
    );
    promoLines.forEach((line, idx) => {
      ctx.fillText(line, pad, y + 64 + idx * 27);
    });

    ctx.fillStyle = pal.accent;
    ctx.font = `600 16px ${sans}`;
    ctx.fillText(data.displayUrl, pad, y + 128);

    ctx.fillStyle = pal.faint;
    ctx.font = `500 14px ${sans}`;
    ctx.fillText(tr("share-footer-local"), pad, y + 158);

    ctx.textAlign = "center";
    ctx.fillStyle = pal.muted;
    ctx.font = `600 13px ${sans}`;
    ctx.fillText(
      tr("share-qr-caption"),
      qrX + qrBoxSize / 2,
      qrY + qrBoxSize + 10,
    );
    ctx.textAlign = "left";
  }

  function renderShareCard(canvas, data, options = {}) {
    const { badgeImages = new Map(), tr = (id) => id } = options;
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    const ctx = canvas.getContext("2d");
    const pal = PALETTES[data.theme] || PALETTES.editorial;
    const sans = fontStack(data.locale, false);
    const serif = fontStack(data.locale, true);
    const fmt = (n) => new Intl.NumberFormat(data.locale).format(n);
    const isZh = String(data.locale || "")
      .toLowerCase()
      .startsWith("zh");
    const pad = 64;
    const contentW = CARD_WIDTH - pad * 2;

    // 1. Background canvas & subtle atmosphere
    drawPosterBackdrop(ctx, CARD_WIDTH, CARD_HEIGHT, data.theme, pal);

    // 2. Masthead header
    let y = 58;
    drawBrandMark(ctx, pad, y, 52);

    ctx.fillStyle = pal.ink;
    ctx.font = `700 30px ${sans}`;
    ctx.textBaseline = "top";
    ctx.fillText("ZoTracer", pad + 68, y + 2);

    ctx.fillStyle = pal.muted;
    ctx.font = `600 ${isZh ? 14 : 12}px ${sans}`;
    const mastSub = tr("share-card-kicker");
    ctx.fillText(isZh ? mastSub : mastSub.toUpperCase(), pad + 69, y + 36);

    // Right: Period pill + optional display name
    ctx.textAlign = "right";
    ctx.font = `600 15px ${sans}`;
    const pillText = truncateText(ctx, data.periodLabel, 340);
    const pillW = ctx.measureText(pillText).width + 30;
    const pillH = 34;
    const pillX = CARD_WIDTH - pad - pillW;
    roundRectPath(ctx, pillX, y + 4, pillW, pillH, 17);
    ctx.fillStyle = pal.accentSoft;
    ctx.fill();
    ctx.strokeStyle = pal.accentBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = pal.accent;
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, CARD_WIDTH - pad - 15, y + 4 + pillH / 2 + 0.5);

    if (data.displayName) {
      ctx.textBaseline = "top";
      ctx.fillStyle = pal.inkSoft;
      ctx.font = `600 16px ${sans}`;
      ctx.fillText(
        truncateText(ctx, data.displayName, 360),
        CARD_WIDTH - pad,
        y + 44,
      );
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    y += 74;
    ctx.strokeStyle = pal.divider;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(CARD_WIDTH - pad, y);
    ctx.stroke();

    // 3. Hero Monument + Quote + 4-Stat Strip
    y += 30;
    ctx.fillStyle = pal.accent;
    ctx.font = `700 ${isZh ? 15 : 13}px ${sans}`;
    const heroEyebrow = tr("share-card-hero-label");
    ctx.fillText(isZh ? heroEyebrow : heroEyebrow.toUpperCase(), pad, y);

    y += 28;
    ctx.fillStyle = pal.ink;
    ctx.font = `700 94px ${sans}`;
    ctx.fillText(fmt(data.stats.total), pad, y - 6);

    const numWidth = ctx.measureText(fmt(data.stats.total)).width;
    const unitX = Math.min(pad + numWidth + 24, CARD_WIDTH - pad - 310);
    ctx.fillStyle = pal.inkSoft;
    ctx.font = `500 22px ${sans}`;
    ctx.fillText(
      tr("share-card-hero-sub", {
        articles: fmt(data.stats.articles),
        days: fmt(data.stats.activeDays),
      }),
      unitX,
      y + 22,
    );

    // Optional top collection pill aligned under subtitle
    if (data.topCollection) {
      const colText = truncateText(
        ctx,
        tr("share-card-top-collection", {
          name: data.topCollection.name,
          count: fmt(data.topCollection.total),
        }),
        CARD_WIDTH - pad - unitX,
      );
      ctx.font = `600 14px ${sans}`;
      const colW = ctx.measureText(colText).width + 22;
      roundRectPath(ctx, unitX, y + 56, colW, 28, 14);
      ctx.fillStyle = pal.card;
      ctx.fill();
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.textBaseline = "middle";
      ctx.fillText(colText, unitX + 11, y + 70);
      ctx.textBaseline = "top";
    }

    // Editorial quote hook
    y += 106;
    ctx.save();
    ctx.font = `${isZh ? "500" : "italic 400"} 21px ${serif}`;
    const quoteLines = wrapLines(ctx, data.quote, contentW - 24, 2);
    const barHeight = Math.max(24, quoteLines.length * 29 - 4);
    ctx.fillStyle = pal.accent;
    roundRectPath(ctx, pad, y + 1, 4, barHeight, 2);
    ctx.fill();
    ctx.fillStyle = pal.inkSoft;
    quoteLines.forEach((line, idx) => {
      ctx.fillText(line, pad + 18, y + idx * 29);
    });
    ctx.restore();

    // 4-Stat compact cards
    y += quoteLines.length > 1 ? 74 : 46;
    const statGap = 16;
    const statW = (contentW - statGap * 3) / 4;
    const statH = 90;
    const statItems = [
      {
        label: tr("share-stat-articles"),
        value: fmt(data.stats.articles),
        color: "#12b981",
      },
      {
        label: tr("share-stat-days"),
        value: fmt(data.stats.activeDays),
        color: "#078866",
      },
      {
        label: tr("share-stat-annotations"),
        value: fmt(data.stats.annotations),
        color: "#4385ee",
      },
      {
        label: tr("share-stat-notes"),
        value: fmt(data.stats.notes),
        color: "#8874dc",
      },
    ];
    statItems.forEach((item, idx) => {
      const sx = pad + idx * (statW + statGap);
      roundRectPath(ctx, sx, y, statW, statH, 16);
      ctx.fillStyle = pal.card;
      ctx.fill();
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx + 20, y + 25, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();

      ctx.fillStyle = pal.muted;
      ctx.font = `600 14px ${sans}`;
      ctx.fillText(item.label, sx + 32, y + 17);

      ctx.fillStyle = pal.ink;
      ctx.font = `700 32px ${sans}`;
      ctx.fillText(item.value, sx + 20, y + 45);
    });

    // 4. Activity Heatmap + Category Composition Card
    y += statH + 22;
    const innerPad = 28;
    const cols = Math.max(26, data.heatmap.columns || 26);
    const gridW = contentW - innerPad * 2;
    const cellGap = 6;
    const cellSize = Math.min(
      26,
      Math.floor((gridW - cellGap * (cols - 1)) / cols),
    );
    const gridHeight = 7 * cellSize + 6 * cellGap;
    const heatCardH = 74 + gridHeight + 76;
    roundRectPath(ctx, pad, y, contentW, heatCardH, 20);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = pal.ink;
    ctx.font = `700 18px ${sans}`;
    ctx.fillText(tr("heatmap-title"), pad + innerPad, y + 22);

    ctx.textAlign = "right";
    ctx.fillStyle = pal.muted;
    ctx.font = `600 13px ${sans}`;
    const weeksLabel = tr("heatmap-weeks");
    ctx.fillText(
      isZh ? weeksLabel : weeksLabel.toUpperCase(),
      pad + contentW - innerPad,
      y + 25,
    );
    ctx.textAlign = "left";

    // Month labels & 26-week grid
    const actualGridW = cols * cellSize + (cols - 1) * cellGap;
    const gridX = pad + innerPad + Math.floor((gridW - actualGridW) / 2);
    const monthY = y + 52;
    const gridY = y + 74;

    ctx.fillStyle = pal.faint;
    ctx.font = `500 12px ${sans}`;
    let lastLabelX = -999;
    for (const m of data.heatmap.months) {
      const mx = gridX + m.col * (cellSize + cellGap);
      if (mx - lastLabelX < 44) continue;
      const monthName = m.date.toLocaleDateString(data.locale, {
        month: "short",
      });
      ctx.fillText(monthName, mx, monthY);
      lastLabelX = mx;
    }

    for (const cell of data.heatmap.cells) {
      if (cell.level < 0) continue;
      const cx = gridX + cell.col * (cellSize + cellGap);
      const cy = gridY + cell.row * (cellSize + cellGap);
      roundRectPath(ctx, cx, cy, cellSize, cellSize, 4.5);
      ctx.fillStyle = pal.heat[cell.level] || pal.heat[0];
      ctx.fill();
    }

    // Category proportion bar inside heatmap card
    const barY = gridY + gridHeight + 18;
    const barH = 10;
    roundRectPath(ctx, pad + innerPad, barY, gridW, barH, 5);
    ctx.fillStyle = pal.heat[0];
    ctx.fill();

    if (data.stats.total > 0) {
      ctx.save();
      roundRectPath(ctx, pad + innerPad, barY, gridW, barH, 5);
      ctx.clip();
      let bx = pad + innerPad;
      for (const cat of data.stats.categories) {
        if (!cat.count) continue;
        const segW = Math.max(4, (cat.count / data.stats.total) * gridW);
        ctx.fillStyle = cat.color;
        ctx.fillRect(bx, barY, segW + 1, barH);
        bx += segW;
      }
      ctx.restore();
    }

    // Category legend row
    const legendY = barY + 21;
    const legendStep = gridW / 4;
    data.stats.categories.forEach((cat, idx) => {
      const lx = pad + innerPad + idx * legendStep;
      ctx.beginPath();
      ctx.arc(lx + 5, legendY + 8, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = cat.color;
      ctx.fill();

      ctx.fillStyle = pal.muted;
      ctx.font = `500 13px ${sans}`;
      const pct = Math.round(cat.percent);
      const label = truncateText(
        ctx,
        `${tr("category-" + cat.id)} ${pct}%`,
        legendStep - 22,
      );
      ctx.fillText(label, lx + 15, legendY + 1);
    });

    // 5. Milestones Showcase Card (3x2 minted medallion gallery)
    y += heatCardH + 22;
    const badgeCardH = 342;
    roundRectPath(ctx, pad, y, contentW, badgeCardH, 20);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = pal.ink;
    ctx.font = `700 18px ${sans}`;
    ctx.fillText(tr("nav-milestones"), pad + innerPad, y + 22);

    // Right milestone summary
    ctx.textAlign = "right";
    const tierSummary = data.tierCounts
      .map((t) =>
        tr("share-tier-count", {
          count: t.count,
          tier: tr("milestone-tier-" + t.name.toLowerCase()),
        }),
      )
      .join(" · ");
    const unlockedLabel = tr("share-milestones-unlocked", {
      unlocked: data.unlockedCount,
      total: data.milestones.length,
    });
    ctx.fillStyle = pal.accent;
    ctx.font = `700 14px ${sans}`;
    ctx.fillText(
      tierSummary ? `${unlockedLabel}  ·  ${tierSummary}` : unlockedLabel,
      pad + contentW - innerPad,
      y + 24,
    );
    ctx.textAlign = "left";

    // 3 columns x 2 rows medallions
    const badgeCols = 3;
    const slotW = (contentW - innerPad * 2) / badgeCols;
    const rowTops = [y + 64, y + 202];
    const medalR = 42;

    (data.showcaseMilestones || data.milestones)
      .slice(0, 6)
      .forEach((m, idx) => {
        const colIdx = idx % badgeCols;
        const rowIdx = Math.floor(idx / badgeCols);
        const sx = pad + innerPad + colIdx * slotW;
        const sy = rowTops[rowIdx];

        const medalCx = sx + medalR + 4;
        const medalCy = sy + medalR + 10;
        drawMedallionCanvas(
          ctx,
          medalCx,
          medalCy,
          medalR,
          m,
          badgeImages.get(m.id) || null,
        );

        const textX = sx + medalR * 2 + 20;
        const textMaxW = slotW - (medalR * 2 + 28);

        // Badge title
        ctx.fillStyle = m.unlocked ? pal.ink : pal.muted;
        ctx.font = `700 16px ${sans}`;
        ctx.fillText(
          truncateText(ctx, tr("milestone-" + m.id + "-title"), textMaxW),
          textX,
          sy + 12,
        );

        // Tier pill
        const tierLabel = tr(
          "milestone-tier-" + String(m.tierName).toLowerCase(),
        );
        ctx.font = `700 11px ${sans}`;
        const badgeText = isZh ? tierLabel : tierLabel.toUpperCase();
        const tW = ctx.measureText(badgeText).width + 16;
        roundRectPath(ctx, textX, sy + 40, tW, 22, 11);
        ctx.fillStyle = pal.tierBg[m.tier] || pal.tierBg[0];
        ctx.fill();
        ctx.fillStyle = pal.tierInk[m.tier] || pal.tierInk[0];
        ctx.textBaseline = "middle";
        ctx.fillText(badgeText, textX + 8, sy + 51.5);
        ctx.textBaseline = "top";

        // Metric value + unit
        ctx.fillStyle = pal.muted;
        ctx.font = `500 13px ${sans}`;
        ctx.fillText(
          truncateText(
            ctx,
            `${fmt(m.metric)} ${tr("milestone-" + m.id + "-unit")}`,
            textMaxW,
          ),
          textX,
          sy + 72,
        );
      });

    // 6. Promotional Footer with Scannable QR Code
    drawPosterFooter(ctx, {
      width: CARD_WIDTH,
      y: y + badgeCardH + 26,
      pad,
      pal,
      sans,
      data,
      qrBoxSize: 196,
      tr,
    });

    return canvas;
  }

  function renderBadgeShareCard(canvas, data, options = {}) {
    const { badgeImages = new Map(), tr = (id) => id } = options;
    canvas.width = BADGE_CARD_WIDTH;
    canvas.height = BADGE_CARD_HEIGHT;
    const ctx = canvas.getContext("2d");
    const pal = PALETTES[data.theme] || PALETTES.editorial;
    const sans = fontStack(data.locale, false);
    const fmt = (n) => new Intl.NumberFormat(data.locale).format(n);
    const fmtDate = (iso) => {
      if (!iso) return "";
      const d = new Date(iso);
      return Number.isNaN(d.getTime())
        ? String(iso).slice(0, 10)
        : d.toLocaleDateString(data.locale, {
            year: "numeric",
            month: "short",
            day: "numeric",
          });
    };
    const isZh = String(data.locale || "")
      .toLowerCase()
      .startsWith("zh");
    const pad = 64;
    const contentW = BADGE_CARD_WIDTH - pad * 2;
    const m = data.milestone;

    drawPosterBackdrop(
      ctx,
      BADGE_CARD_WIDTH,
      BADGE_CARD_HEIGHT,
      data.theme,
      pal,
    );

    // 1. Header
    let y = 54;
    drawBrandMark(ctx, pad, y, 50);
    ctx.fillStyle = pal.ink;
    ctx.font = `700 28px ${sans}`;
    ctx.textBaseline = "top";
    ctx.fillText("ZoTracer", pad + 64, y + 2);

    ctx.fillStyle = pal.muted;
    ctx.font = `600 ${isZh ? 14 : 12}px ${sans}`;
    const kicker = tr("share-badge-kicker");
    ctx.fillText(isZh ? kicker : kicker.toUpperCase(), pad + 65, y + 34);

    if (data.displayName) {
      ctx.textAlign = "right";
      ctx.fillStyle = pal.inkSoft;
      ctx.font = `600 20px ${sans}`;
      ctx.fillText(
        truncateText(ctx, data.displayName, 360),
        BADGE_CARD_WIDTH - pad,
        y + 14,
      );
      ctx.textAlign = "left";
    }

    y += 72;
    ctx.strokeStyle = pal.divider;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(BADGE_CARD_WIDTH - pad, y);
    ctx.stroke();

    // 2. Central Medallion Hero Card
    y += 24;
    const heroH = 604;
    roundRectPath(ctx, pad, y, contentW, heroH, 24);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const TIER_GLOW_RGB = {
      0: "130, 145, 138",
      1: "198, 128, 76",
      2: "136, 152, 165",
      3: "214, 167, 56",
      4: "76, 175, 204",
    };
    const medalCx = BADGE_CARD_WIDTH / 2;
    const medalCy = y + 196;
    const medalR = 148;
    const glowR = medalR + 46;
    const glowRgb = TIER_GLOW_RGB[m.tier] || TIER_GLOW_RGB[0];
    ctx.save();
    const glow = ctx.createRadialGradient(
      medalCx,
      medalCy,
      medalR * 0.45,
      medalCx,
      medalCy,
      glowR,
    );
    glow.addColorStop(
      0,
      `rgba(${glowRgb}, ${data.theme === "forest" ? 0.24 : 0.14})`,
    );
    glow.addColorStop(1, `rgba(${glowRgb}, 0)`);
    ctx.beginPath();
    ctx.arc(medalCx, medalCy, glowR, 0, Math.PI * 2);
    ctx.fillStyle = glow;
    ctx.fill();
    ctx.restore();

    drawMedallionCanvas(
      ctx,
      medalCx,
      medalCy,
      medalR,
      m,
      badgeImages.get(m.id) || null,
    );

    const tierLabel = tr(
      "milestone-tier-" + String(m.tierName || "locked").toLowerCase(),
    );
    const tierText = isZh ? tierLabel : tierLabel.toUpperCase();
    ctx.font = `700 20px ${sans}`;
    const pillW = ctx.measureText(tierText).width + 44;
    const pillH = 44;
    const pillX = Math.round((BADGE_CARD_WIDTH - pillW) / 2);
    const pillY = y + 370;
    roundRectPath(ctx, pillX, pillY, pillW, pillH, 22);
    ctx.fillStyle = pal.tierBg[m.tier] || pal.tierBg[0];
    ctx.fill();
    ctx.fillStyle = pal.tierInk[m.tier] || pal.tierInk[0];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tierText, BADGE_CARD_WIDTH / 2, pillY + pillH / 2 + 0.5);

    ctx.textBaseline = "top";
    ctx.fillStyle = pal.ink;
    ctx.font = `700 50px ${sans}`;
    const badgeTitle = truncateText(
      ctx,
      tr("milestone-" + m.id + "-title"),
      contentW - 96,
    );
    ctx.fillText(badgeTitle, BADGE_CARD_WIDTH / 2, pillY + 62);

    ctx.fillStyle = pal.inkSoft;
    ctx.font = `500 22px ${sans}`;
    const descLines = wrapLines(
      ctx,
      tr("milestone-" + m.id + "-description"),
      contentW - 128,
      2,
    );
    descLines.forEach((line, idx) => {
      ctx.fillText(line, BADGE_CARD_WIDTH / 2, pillY + 132 + idx * 32);
    });
    ctx.textAlign = "left";

    // 3. Stats & 4-Tier History Card
    y += heroH + 22;
    const statsH = 264;
    const innerPad = 32;
    roundRectPath(ctx, pad, y, contentW, statsH, 22);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const metricStr = fmt(m.metric);
    const unitStr = tr("milestone-" + m.id + "-unit");
    ctx.fillStyle = pal.ink;
    ctx.font = `700 58px ${sans}`;
    ctx.fillText(metricStr, pad + innerPad, y + 24);
    const metricW = ctx.measureText(metricStr).width;

    ctx.fillStyle = pal.muted;
    ctx.font = `500 24px ${sans}`;
    ctx.fillText(unitStr, pad + innerPad + metricW + 12, y + 50);

    if (data.reachedAt) {
      ctx.textAlign = "right";
      ctx.fillStyle = pal.accent;
      ctx.font = `600 18px ${sans}`;
      ctx.fillText(
        tr("share-badge-reached-on", { date: fmtDate(data.reachedAt) }),
        pad + contentW - innerPad,
        y + 52,
      );
      ctx.textAlign = "left";
    }

    const tierDivY = y + 108;
    ctx.strokeStyle = pal.divider;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pad + innerPad, tierDivY);
    ctx.lineTo(pad + contentW - innerPad, tierDivY);
    ctx.stroke();

    const tierColW = (contentW - innerPad * 2) / 4;
    const tierTopY = tierDivY + 22;
    m.levels.forEach((lvl, idx) => {
      const tx = pad + innerPad + idx * tierColW;
      const reached = Boolean(lvl.reachedAt);
      const lvlColors = TIER_RINGS[idx + 1] || TIER_RINGS[0];
      ctx.beginPath();
      ctx.arc(tx + 7, tierTopY + 11, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = reached ? lvlColors[1] : pal.faint;
      ctx.fill();

      ctx.fillStyle = reached ? pal.ink : pal.muted;
      ctx.font = `700 19px ${sans}`;
      ctx.fillText(
        tr("milestone-tier-" + String(lvl.name).toLowerCase()),
        tx + 22,
        tierTopY,
      );

      ctx.fillStyle = pal.muted;
      ctx.font = `500 16px ${sans}`;
      ctx.fillText(
        truncateText(ctx, `${fmt(lvl.threshold)} ${unitStr}`, tierColW - 14),
        tx,
        tierTopY + 38,
      );

      ctx.fillStyle = reached ? pal.accent : pal.faint;
      ctx.font = `600 16px ${sans}`;
      ctx.fillText(reached ? fmtDate(lvl.reachedAt) : "—", tx, tierTopY + 68);
    });

    // 4. Footer
    drawPosterFooter(ctx, {
      width: BADGE_CARD_WIDTH,
      y: y + statsH + 26,
      pad,
      pal,
      sans,
      data,
      qrBoxSize: 176,
      tr,
    });

    return canvas;
  }

  // ---- Zotero / Browser Runtime Attachment ----

  function readPref(zotero, key, fallback) {
    try {
      const value = zotero?.Prefs?.get?.(PREF_PREFIX + key, true);
      return value === undefined || value === null ? fallback : value;
    } catch {
      return fallback;
    }
  }

  function writePref(zotero, key, value) {
    try {
      zotero?.Prefs?.set?.(PREF_PREFIX + key, value, true);
    } catch {
      // Ignore outside Zotero runtime.
    }
  }

  function loadImage(src, win) {
    return new Promise((resolve) => {
      if (!src) {
        resolve(null);
        return;
      }
      const ImageCtor = win?.Image || globalThis.Image;
      if (!ImageCtor) {
        resolve(null);
        return;
      }
      const img = new ImageCtor();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Canvas export returned empty image."));
        }, "image/png");
      } else {
        try {
          const dataUrl = canvas.toDataURL("image/png");
          const binary = atob(dataUrl.split(",")[1]);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++)
            bytes[i] = binary.charCodeAt(i);
          resolve(new Blob([bytes], { type: "image/png" }));
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  async function savePng(canvas, filename, zotero, win, tr) {
    const blob = await canvasToBlob(canvas);
    const bytes = new Uint8Array(await blob.arrayBuffer());

    // 1. Zotero FilePicker + IOUtils / Zotero.File
    const ztoolkitPicker = zotero?.ZoTracer?.data?.ztoolkit?.FilePicker;
    let path = null;
    if (ztoolkitPicker) {
      path = await new ztoolkitPicker(
        tr("share-save-picker-title"),
        "save",
        [["PNG (*.png)", "*.png"]],
        filename,
        win,
      ).open();
      if (!path) return { cancelled: true };
    } else if (typeof zotero?.FilePicker === "function") {
      const picker = new zotero.FilePicker();
      picker.init(win, tr("share-save-picker-title"), picker.modeSave);
      picker.appendFilter("PNG (*.png)", "*.png");
      picker.defaultString = filename;
      const picked = await picker.pick();
      if (!picked) return { cancelled: true };
      path = typeof picked === "string" ? picked : picked.path;
    }

    if (path) {
      if (
        typeof IOUtils !== "undefined" &&
        typeof IOUtils.write === "function"
      ) {
        await IOUtils.write(path, bytes);
      } else if (typeof zotero?.File?.putContentsAsync === "function") {
        await zotero.File.putContentsAsync(path, bytes);
      } else {
        throw new Error("Binary file writer unavailable.");
      }
      return { cancelled: false, path };
    }

    // 2. Browser download fallback (used in standalone preview / browser tests)
    const doc = win.document;
    const url = win.URL.createObjectURL(blob);
    const link = doc.createElementNS("http://www.w3.org/1999/xhtml", "a");
    link.href = url;
    link.download = filename;
    doc.documentElement.append(link);
    link.click();
    link.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
    return { cancelled: false, path: filename };
  }

  async function copyPngToClipboard(canvas, win) {
    const blob = await canvasToBlob(canvas);

    // 1. Modern Clipboard API (Firefox 127+ / Zotero 8+ / Chromium)
    if (
      win?.navigator?.clipboard?.write &&
      typeof ClipboardItem !== "undefined"
    ) {
      try {
        await win.navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        return true;
      } catch {
        // Fall through to XPCOM clipboard in Zotero chrome windows.
      }
    }

    // 2. XPCOM nsITransferable image/png (Zotero 7 / Firefox 115+)
    if (
      typeof Cc !== "undefined" &&
      typeof Ci !== "undefined" &&
      typeof Services !== "undefined" &&
      Services.clipboard
    ) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i++)
        binary += String.fromCharCode(bytes[i]);
      const stream = Cc["@mozilla.org/io/string-input-stream;1"].createInstance(
        Ci.nsIStringInputStream,
      );
      stream.setData(binary, binary.length);
      const trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(
        Ci.nsITransferable,
      );
      trans.init(null);
      trans.addDataFlavor("image/png");
      trans.setTransferData("image/png", stream);
      Services.clipboard.setData(trans, null, Ci.nsIClipboard.kGlobalClipboard);
      return true;
    }

    return false;
  }

  async function copyTextToClipboard(text, zotero, win) {
    if (win?.navigator?.clipboard?.writeText) {
      try {
        await win.navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to XPCOM / ztoolkit.
      }
    }
    const ztoolkitClip = zotero?.ZoTracer?.data?.ztoolkit?.Clipboard;
    if (ztoolkitClip) {
      new ztoolkitClip().addText(text, "text/unicode").copy();
      return true;
    }
    if (typeof Cc !== "undefined" && typeof Ci !== "undefined") {
      Cc["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Ci.nsIClipboardHelper)
        .copyString(text);
      return true;
    }
    return false;
  }

  function attach(ui, zotero, win) {
    const doc = win.document;
    const L10n = root.ZoTracerL10n || null;
    const tr = (id, args) => (L10n ? L10n.t(id, args) : id);
    const make = (tag, cls, text) => ui.node(tag, cls, text);
    const badgeCache = new Map();
    let modal = null;
    let restoreFocus = null;

    async function ensureBadgeImages(milestones) {
      await Promise.all(
        milestones.map(async (m) => {
          if (badgeCache.has(m.id)) return;
          const url = ui.badgeArtUrl ? ui.badgeArtUrl(m) : m.art;
          const img = await loadImage(url, win);
          if (img) badgeCache.set(m.id, img);
        }),
      );
      return badgeCache;
    }

    function currentPeriodLabel() {
      if (ui.period === "all") return tr("period-caption-all");
      const selected = ui.byId("selected-period")?.textContent?.trim();
      if (selected && ["today", "week", "month"].includes(ui.period)) {
        return selected;
      }
      if (ui.period === "custom") {
        const from = ui.byId("date-from")?.value;
        const to = ui.byId("date-to")?.value;
        if (from && to) return `${from} — ${to}`;
      }
      return tr("period-caption-" + (ui.period || "all"));
    }

    function closeShareDialog() {
      if (!modal) return;
      modal.remove();
      modal = null;
      doc.querySelector(".app-shell")?.removeAttribute("inert");
      if (restoreFocus?.isConnected) restoreFocus.focus();
    }

    async function openShareModal({
      titleId,
      subtitleId,
      previewFrameClass = "share-preview-frame",
      cardWidth = CARD_WIDTH,
      cardHeight = CARD_HEIGHT,
      showDashboardControls = false,
      getFilename,
      renderPoster,
      getCopyText,
      getMilestonesForImages,
    }) {
      closeShareDialog();
      restoreFocus = doc.activeElement;

      const activeTheme =
        doc.documentElement.dataset.theme === "dark" ? "forest" : "editorial";
      const readSavedBadges = () => {
        try {
          const raw = readPref(zotero, "shareBadges", "[]");
          const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
          if (!Array.isArray(parsed)) return [];
          return [...new Set(parsed.map((id) => String(id || "")))]
            .filter(Boolean)
            .slice(0, 6);
        } catch {
          return [];
        }
      };

      const state = {
        theme: activeTheme,
        rangeMode: "all",
        displayName: String(readPref(zotero, "shareName", "") || ""),
        includeTopCollection: false,
        selectedBadgeIds: showDashboardControls ? readSavedBadges() : [],
      };

      modal = make("div", "dialog-backdrop share-backdrop");
      const panel = make("section", "dashboard-dialog share-dialog");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "true");
      panel.setAttribute("aria-label", tr(titleId));
      panel.tabIndex = -1;

      const header = make("div", "dialog-heading share-dialog-heading");
      const titleGroup = make("div", "share-title-group");
      titleGroup.append(
        make("h2", "", tr(titleId)),
        make("p", "share-modal-subtitle", tr(subtitleId)),
      );
      const closeBtn = make("button", "dialog-close", "×");
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", tr("dialog-close"));
      closeBtn.addEventListener("click", closeShareDialog);
      header.append(titleGroup, closeBtn);

      const layout = make("div", "share-layout");

      // Left: live preview
      const previewPane = make("div", "share-preview-pane");
      const previewFrame = make("div", previewFrameClass);
      const canvas = make("canvas", "share-canvas");
      canvas.width = cardWidth;
      canvas.height = cardHeight;
      canvas.setAttribute("aria-label", tr("share-preview-aria"));
      previewFrame.append(canvas);
      previewPane.append(previewFrame);

      // Right: controls & actions
      const controls = make("div", "share-controls");

      const fieldGroup = (labelId, content) => {
        const group = make("div", "share-field");
        group.append(make("div", "share-field-label", tr(labelId)), content);
        return group;
      };

      // Style selector
      const styleToggle = make("div", "segmented share-segmented");
      const styleButtons = [
        ["editorial", "share-style-editorial"],
        ["forest", "share-style-forest"],
      ].map(([value, labelId]) => {
        const btn = make("button", "", tr(labelId));
        btn.type = "button";
        btn.dataset.shareStyle = value;
        btn.addEventListener("click", () => {
          state.theme = value;
          syncControls();
          redraw();
        });
        styleToggle.append(btn);
        return btn;
      });

      const scopeButtons = [];
      let scopeToggle = null;
      let privacyRow = null;
      let badgeSection = null;
      let badgeChips = [];
      let badgeStatusEl = null;
      let badgeResetBtn = null;
      if (showDashboardControls) {
        scopeToggle = make("div", "segmented share-segmented");
        [
          ["all", "share-scope-all"],
          ["current", "share-scope-current"],
        ].forEach(([value, labelId]) => {
          const btn = make("button", "", tr(labelId));
          btn.type = "button";
          btn.dataset.shareScope = value;
          btn.addEventListener("click", () => {
            state.rangeMode = value;
            syncControls();
            redraw();
          });
          scopeToggle.append(btn);
          scopeButtons.push(btn);
        });

        const availableBadges = ui.model.sortMilestones(
          ui.getMilestones
            ? ui.getMilestones()
            : ui.model.milestones(ui.workspaceRows ? ui.workspaceRows() : [], {
                publications: ui.publications || [],
              }),
        );
        const validIds = new Set(availableBadges.map((m) => m.id));
        state.selectedBadgeIds = state.selectedBadgeIds.filter((id) =>
          validIds.has(id),
        );

        badgeSection = make("div", "share-field share-badge-field");
        const badgeHeader = make("div", "share-badge-header");
        badgeHeader.append(
          make("div", "share-field-label", tr("share-badges-label")),
        );
        const badgeMeta = make("div", "share-badge-meta");
        badgeStatusEl = make("span", "");
        badgeResetBtn = make(
          "button",
          "share-badge-reset",
          tr("share-badges-reset"),
        );
        badgeResetBtn.type = "button";
        badgeResetBtn.addEventListener("click", () => {
          state.selectedBadgeIds = [];
          writePref(zotero, "shareBadges", "[]");
          syncControls();
          redraw();
        });
        badgeMeta.append(badgeStatusEl, badgeResetBtn);
        badgeHeader.append(badgeMeta);

        const badgePicker = make("div", "share-badge-picker");
        badgeChips = availableBadges.map((m) => {
          const chip = make("button", "share-badge-chip");
          chip.type = "button";
          chip.dataset.badgeId = m.id;
          chip.dataset.tier = String(m.tier || 0);
          chip.append(
            make("span", "share-badge-dot"),
            make("span", "", tr("milestone-" + m.id + "-title")),
          );
          chip.addEventListener("click", () => {
            const idx = state.selectedBadgeIds.indexOf(m.id);
            if (idx >= 0) {
              state.selectedBadgeIds = state.selectedBadgeIds.filter(
                (id) => id !== m.id,
              );
            } else if (state.selectedBadgeIds.length < 6) {
              state.selectedBadgeIds = [...state.selectedBadgeIds, m.id];
            } else {
              return;
            }
            writePref(
              zotero,
              "shareBadges",
              JSON.stringify(state.selectedBadgeIds),
            );
            syncControls();
            redraw();
          });
          badgePicker.append(chip);
          return chip;
        });

        badgeSection.append(
          badgeHeader,
          badgePicker,
          make("p", "share-badge-hint", tr("share-badges-hint")),
        );

        privacyRow = make("label", "share-checkbox");
        const collectionCheck = make("input", "");
        collectionCheck.type = "checkbox";
        collectionCheck.id = "share-include-collection";
        collectionCheck.checked = state.includeTopCollection;
        collectionCheck.addEventListener("change", () => {
          state.includeTopCollection = collectionCheck.checked;
          redraw();
        });
        privacyRow.append(
          collectionCheck,
          make("span", "", tr("share-include-collection")),
        );
      }

      // Display name input
      const nameInput = make("input", "share-input");
      nameInput.type = "text";
      nameInput.id = "share-display-name";
      nameInput.maxLength = 32;
      nameInput.value = state.displayName;
      nameInput.placeholder = tr("share-name-placeholder");
      nameInput.setAttribute("aria-label", tr("share-name-label"));
      nameInput.addEventListener("input", () => {
        state.displayName = nameInput.value;
        writePref(zotero, "shareName", state.displayName.trim());
        redraw();
      });

      // Action buttons
      const actions = make("div", "share-actions");
      const saveBtn = make("button", "share-btn share-btn-primary");
      saveBtn.type = "button";
      saveBtn.id = "share-save-png";
      saveBtn.append(
        ui.icon("download"),
        make("span", "", tr("share-save-png")),
      );

      const secondaryRow = make("div", "share-actions-secondary");
      const copyImgBtn = make("button", "share-btn share-btn-secondary");
      copyImgBtn.type = "button";
      copyImgBtn.id = "share-copy-image";
      copyImgBtn.append(
        ui.icon("copy"),
        make("span", "", tr("share-copy-image")),
      );

      const copyTextBtn = make("button", "share-btn share-btn-secondary");
      copyTextBtn.type = "button";
      copyTextBtn.id = "share-copy-text";
      copyTextBtn.append(
        ui.icon("note"),
        make("span", "", tr("share-copy-text")),
      );

      secondaryRow.append(copyImgBtn, copyTextBtn);
      actions.append(saveBtn, secondaryRow);

      const feedback = make("p", "share-feedback");
      feedback.setAttribute("role", "status");
      feedback.setAttribute("aria-live", "polite");

      const qrHint = make("p", "share-qr-hint", tr("share-qr-hint"));

      controls.append(fieldGroup("share-style-label", styleToggle));
      if (scopeToggle) {
        controls.append(fieldGroup("share-scope-label", scopeToggle));
      }
      controls.append(fieldGroup("share-name-label", nameInput));
      if (badgeSection) controls.append(badgeSection);
      if (privacyRow) controls.append(privacyRow);
      controls.append(actions, feedback, qrHint);

      layout.append(previewPane, controls);
      panel.append(header, layout);
      modal.append(panel);

      let latestData = null;

      function setFeedback(text, kind = "") {
        feedback.textContent = text;
        feedback.className = "share-feedback" + (kind ? " " + kind : "");
      }

      function syncControls() {
        styleButtons.forEach((btn) => {
          const selected = btn.dataset.shareStyle === state.theme;
          btn.classList.toggle("selected", selected);
          btn.setAttribute("aria-pressed", String(selected));
        });
        scopeButtons.forEach((btn) => {
          const selected = btn.dataset.shareScope === state.rangeMode;
          btn.classList.toggle("selected", selected);
          btn.setAttribute("aria-pressed", String(selected));
        });
        if (badgeChips.length) {
          const chosen = new Set(state.selectedBadgeIds);
          const full = state.selectedBadgeIds.length >= 6;
          badgeChips.forEach((chip) => {
            const selected = chosen.has(chip.dataset.badgeId);
            chip.classList.toggle("selected", selected);
            chip.setAttribute("aria-pressed", String(selected));
            chip.disabled = !selected && full;
          });
          if (badgeStatusEl) {
            badgeStatusEl.textContent = state.selectedBadgeIds.length
              ? tr("share-badges-count", {
                  count: state.selectedBadgeIds.length,
                })
              : tr("share-badges-auto");
          }
          if (badgeResetBtn) {
            badgeResetBtn.hidden = state.selectedBadgeIds.length === 0;
          }
        }
      }

      function redraw() {
        latestData = renderPoster(canvas, state);
      }

      saveBtn.addEventListener("click", async () => {
        saveBtn.disabled = true;
        try {
          const stamp = ui.model.dayKey(new Date()) || "card";
          const result = await savePng(
            canvas,
            getFilename(stamp),
            zotero,
            win,
            tr,
          );
          if (!result.cancelled) {
            setFeedback(tr("share-feedback-saved"), "success");
          }
        } catch (error) {
          setFeedback(
            tr("share-feedback-error", { error: error.message }),
            "error",
          );
        } finally {
          saveBtn.disabled = false;
        }
      });

      copyImgBtn.addEventListener("click", async () => {
        copyImgBtn.disabled = true;
        try {
          const copied = await copyPngToClipboard(canvas, win);
          setFeedback(
            copied
              ? tr("share-feedback-image-copied")
              : tr("share-feedback-image-unsupported"),
            copied ? "success" : "error",
          );
        } catch {
          setFeedback(tr("share-feedback-image-unsupported"), "error");
        } finally {
          copyImgBtn.disabled = false;
        }
      });

      copyTextBtn.addEventListener("click", async () => {
        if (!latestData) return;
        try {
          const text = getCopyText(latestData);
          const copied = await copyTextToClipboard(text, zotero, win);
          setFeedback(
            copied
              ? tr("share-feedback-text-copied")
              : tr("share-feedback-error", { error: "Clipboard unavailable" }),
            copied ? "success" : "error",
          );
        } catch (error) {
          setFeedback(
            tr("share-feedback-error", { error: error.message }),
            "error",
          );
        }
      });

      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeShareDialog();
      });
      modal.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeShareDialog();
          return;
        }
        if (e.key !== "Tab") return;
        const focusable = [
          ...panel.querySelectorAll(
            'button,input,[tabindex="0"],a[href],select',
          ),
        ].filter((el) => !el.disabled && !el.hidden);
        if (!focusable.length) return;
        if (
          e.shiftKey &&
          (doc.activeElement === focusable[0] || doc.activeElement === panel)
        ) {
          e.preventDefault();
          focusable.at(-1).focus();
        } else if (!e.shiftKey && doc.activeElement === focusable.at(-1)) {
          e.preventDefault();
          focusable[0].focus();
        }
      });

      doc.querySelector(".app-shell")?.setAttribute("inert", "");
      doc.documentElement.append(modal);
      syncControls();
      redraw();
      panel.focus();

      await ensureBadgeImages(getMilestonesForImages());
      if (modal) redraw();
    }

    async function openShareDialog() {
      return openShareModal({
        titleId: "share-modal-title",
        subtitleId: "share-modal-subtitle",
        previewFrameClass: "share-preview-frame",
        cardWidth: CARD_WIDTH,
        cardHeight: CARD_HEIGHT,
        showDashboardControls: true,
        getFilename: (stamp) => `zotracer-card-${stamp}.png`,
        renderPoster: (canvas, state) => {
          const allRows = ui.workspaceRows
            ? ui.workspaceRows()
            : ui.activities || [];
          const currentRows = Array.isArray(ui.filtered)
            ? ui.filtered
            : allRows;
          const data = buildShareCardData({
            model: ui.model,
            allRows,
            currentRows,
            relations: ui.relations || [],
            collections: ui.collections || [],
            publications: ui.publications || [],
            selectedBadgeIds: state.selectedBadgeIds,
            rangeMode: state.rangeMode,
            periodLabel: currentPeriodLabel(),
            displayName: state.displayName,
            includeTopCollection: state.includeTopCollection,
            theme: state.theme,
            locale: L10n ? L10n.locale() : "en-US",
            tr,
          });
          renderShareCard(canvas, data, {
            badgeImages: badgeCache,
            tr,
          });
          return data;
        },
        getCopyText: (data) => buildShareText(data, tr),
        getMilestonesForImages: () =>
          ui.getMilestones
            ? ui.getMilestones()
            : ui.model.milestones(ui.workspaceRows ? ui.workspaceRows() : [], {
                publications: ui.publications || [],
              }),
      });
    }

    async function openBadgeShareDialog(milestone) {
      if (!milestone) return;
      return openShareModal({
        titleId: "share-badge-modal-title",
        subtitleId: "share-badge-modal-subtitle",
        previewFrameClass: "share-preview-frame share-preview-frame-badge",
        cardWidth: BADGE_CARD_WIDTH,
        cardHeight: BADGE_CARD_HEIGHT,
        showDashboardControls: false,
        getFilename: (stamp) => `zotracer-badge-${milestone.id}-${stamp}.png`,
        renderPoster: (canvas, state) => {
          const data = buildBadgeShareData({
            milestone,
            displayName: state.displayName,
            theme: state.theme,
            locale: L10n ? L10n.locale() : "en-US",
            tr,
          });
          renderBadgeShareCard(canvas, data, {
            badgeImages: badgeCache,
            tr,
          });
          return data;
        },
        getCopyText: (data) => buildBadgeShareText(data, tr),
        getMilestonesForImages: () => [milestone],
      });
    }

    ui.openShareDialog = openShareDialog;
    ui.openBadgeShareDialog = openBadgeShareDialog;
    ui.closeShareDialog = closeShareDialog;

    const bindShare = () => {
      const btn = ui.byId("share-dashboard");
      if (!btn || btn.dataset.shareBound) return;
      btn.dataset.shareBound = "1";
      btn.addEventListener("click", () => {
        void openShareDialog();
      });
    };
    if (doc.readyState === "loading") {
      win.addEventListener("DOMContentLoaded", bindShare);
    } else {
      bindShare();
    }
  }

  return {
    REPO_URL,
    REPO_DISPLAY,
    CARD_WIDTH,
    CARD_HEIGHT,
    BADGE_CARD_WIDTH,
    BADGE_CARD_HEIGHT,
    encodeQR,
    buildHeatmap,
    selectShareMilestones,
    buildShareCardData,
    buildShareText,
    buildBadgeShareData,
    buildBadgeShareText,
    renderShareCard,
    renderBadgeShareCard,
    attach,
  };
});
