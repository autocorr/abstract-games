import test from "node:test";
import assert from "node:assert/strict";
import { svgImage } from "../common/pieces/svg-image.js";

const decode = (url) => decodeURIComponent(url.slice(url.indexOf(",") + 1));

test("a root with only a viewBox gets its width and height", () => {
  const svg = decode(svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 200"><rect stroke-width="3"/></svg>`));
  assert.match(svg, /^<svg width="100" height="200" /);
});

test("a sized root is left as it is", () => {
  const src = `<svg xmlns="http://www.w3.org/2000/svg" width="45" height="45" viewBox="0 0 45 45"></svg>`;
  assert.equal(decode(svgImage(src)), src);
});

test("a width on a child is not taken for the root's", () => {
  const svg = decode(svgImage(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -2 3 4"><rect width="5"/></svg>`));
  assert.match(svg, /^<svg width="3" height="4" /);
});
