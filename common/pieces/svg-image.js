// An SVG document as a data: URL, for a piece's `image`.
//
// A root with only a viewBox gets the viewBox's width and height: Firefox on
// Android draws only the last of several sizeless SVG images on a board (until
// something repaints it), while sized ones draw.
export function svgImage(svg) {
  const root = svg.match(/<svg\b[^>]*>/)[0];
  const viewBox = root.match(/\sviewBox="([^"]+)"/);
  if (viewBox && !/\swidth=/.test(root) && !/\sheight=/.test(root)) {
    const [, , w, h] = viewBox[1].trim().split(/[\s,]+/);
    svg = svg.replace("<svg", `<svg width="${w}" height="${h}"`);
  }
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
