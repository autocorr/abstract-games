# Abstract Games

Browser-playable versions of original abstract strategy board games, hosted on
GitHub Pages at <https://autocorr.github.io/abstract-games/>.

## Running locally

The site is plain static files using native ES modules, with no build step.
Browsers won't load modules from `file://` URLs, so serve the directory over
HTTP instead:

```sh
npm run serve   # or: python3 -m http.server 8000
# then open http://localhost:8000/
```

## Tests

The rules engines are pure modules with no DOM access, tested with Node's
built-in test runner (Node 20+, no dependencies):

```sh
npm test        # or: node --test test/*.test.js
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the code is organized and how
to add a new game.

## License

[MIT](LICENSE)

The chess piece images are by Colin M.L. Burnett ("Cburnett") from Wikimedia
Commons, used under the BSD license (some games recolor them); see
[common/pieces/cburnett/README.md](common/pieces/cburnett/README.md).

Chennis's two-faced pieces are the default Chennis set of
[pychess-variants](https://github.com/gbtami/pychess-variants) (GNU AGPL
v3), drawn by Daniel Lee (Couch Tomato) from the Cburnett pieces, with
the other face's indicator recolored; see
[games/chennis/pieces/README.md](games/chennis/pieces/README.md). Its board
redraws pychess-variants' Chennis court as vector graphics.

The Decktet card art is © 2008-10 P.D. Magnus, from the print-and-play
[Decktet](http://www.decktet.com/), used under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), not
the MIT license (noncommercial use only); see
[common/decktet/README.md](common/decktet/README.md).

The Inter font is by Rasmus Andersson and the Inter Project Authors, used
under the SIL Open Font License; see
[common/fonts/LICENSE.txt](common/fonts/LICENSE.txt).

Grounded Chess's color palettes are based on Okabe and Ito's color-blind-safe
palette.

Wavefunction Collapse's board colors are from Lichess.

Paco Ŝako's rules and move notation follow the library behind pacoplay.com,
[kreibaum/pacosako](https://github.com/kreibaum/pacosako) by Rolf Kreibaum
(MIT), reimplemented. Its piece drawings are © Paco Ŝako B.V., not under that
license, and are not used here.

The AI's RAVE search (`common/ai/mcts.js`) and Hex's playouts and
pre-search (`games/hex/`) adapt techniques and parameter values from MoHex,
the Hex engine of the [Benzene](https://github.com/cgao3/benzene-vanilla-cmake)
project by Broderick Arneson, Philip Henderson, Jakub Pawlewicz, Aja Huang
and the other Benzene authors, which is licensed under the GNU LGPL v3. They
are reimplemented, not copied from Benzene's code.
