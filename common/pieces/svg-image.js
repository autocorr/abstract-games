// An SVG document as a data: URL, for a piece's `image`.
export const svgImage = (svg) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
