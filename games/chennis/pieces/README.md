# Chennis pieces

The two-faced Chennis pieces from
[pychess-variants](https://github.com/gbtami/pychess-variants)
(`static/images/pieces/chennis/`), its default Chennis set, drawn by Daniel Lee
(Couch Tomato) from the Cburnett chess pieces (see
`common/pieces/cburnett/README.md`). Each shows the piece's other face
behind it, in red for White and blue for Black.

`<colour><face><other face>.svg`: `w` or `b`, then two of `P` Pawn, `R` Rook,
`S` Soldier, `B` Bishop, `M` Mayor, `N` Knight, `F` Ferz, `C` Cannon. The
files are unmodified. `../pieces.js` inlines them so the game can recolor
the other face's indicator for each color scheme. The Kings are the
Cburnett Kings in `common/pieces/cburnett/`.

License: pychess-variants is licensed under the GNU AGPL v3; the Cburnett
originals are available under GFDL / CC BY-SA 3.0, BSD and GPL.
