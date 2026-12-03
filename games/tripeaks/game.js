// TriPeaks, the module the registry names: a solitaire game with its own page
// (common/cards/waste-page.js), so this is its rules spec (rules.js) plus the
// landing-page thumbnail rather than a Game (see "Solitaire games" in
// ARCHITECTURE.md).

import { SPEC } from "./rules.js";
import { wasteThumbnail } from "../../common/cards/waste-thumbnail.js";

export * from "./rules.js";
export const thumbnail = (svg) => wasteThumbnail(SPEC, svg, { deal: 3, plays: 5, maxX: 6 });
