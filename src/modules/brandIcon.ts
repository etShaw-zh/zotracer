/** Outline version of the ZoTracer mark shared by tree and toolbar surfaces. */
export function createBrandOutlineIcon(
  doc: Document,
  className = "",
): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg") as SVGSVGElement;
  // Cropped to the mark's inked bounds: the old 16-unit box left the glyph
  // visibly smaller than native 16px collection and toolbar icons.
  svg.setAttribute("viewBox", "1 2.2 14 12.8");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  const stroke = {
    stroke: "currentColor",
    "stroke-width": "1.15",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  const book = doc.createElementNS(NS, "path");
  book.setAttribute(
    "d",
    "M1.9 3.4c1.9-.8 4-.4 6.1 1.3 2.1-1.7 4.2-2.1 6.1-1.3v9.2c-1.9-.8-4-.4-6.1 1.3-2.1-1.7-4.2-2.1-6.1-1.3V3.4Z",
  );
  const swoop = doc.createElementNS(NS, "path");
  swoop.setAttribute("d", "M8 13.9c-2-2.2-1-3.8 1-4.6 1.3-.5 2.3-.5 2.8-1.6");
  for (const path of [book, swoop]) {
    for (const [key, value] of Object.entries(stroke))
      path.setAttribute(key, value);
    svg.append(path);
  }
  for (const [cx, cy] of [
    [8, 13.9],
    [8.8, 8.9],
    [11.8, 7.2],
  ]) {
    const dot = doc.createElementNS(NS, "circle");
    dot.setAttribute("cx", String(cx));
    dot.setAttribute("cy", String(cy));
    dot.setAttribute("r", "0.9");
    dot.setAttribute("fill", "currentColor");
    svg.append(dot);
  }
  return svg;
}
