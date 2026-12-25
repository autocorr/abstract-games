# Decktet cards

The basic deck of the [Decktet](http://www.decktet.com/) by P.D. Magnus: 36
cards in ten ranks (Ace, 2 to 9, Crown) and six suits. `deck.js` holds the
cards, `faces.js` draws them, and `art/` holds the pictures.

`art/<card>.webp` are the card illustrations and `art/suit-<suit>.webp` the
suit symbols, from the print-and-play Decktet (revised November 2010),
<http://www.decktet.com/download/decktet.pdf>. They are changed only by
resizing, conversion to WebP and, for the suits, a transparent
background. The faces are laid out anew, with larger ranks and suits. The
Darkness has no picture because its art is blank by design.

`emblems.js` draws simplified cards for landing-page thumbnails, as plain
shapes made for this site after the suit designs above.

License: the pictures are © 2008-10 P.D. Magnus, under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
(attribution, noncommercial, share alike), as stated on decktet.com. The
site's MIT license does not cover them, nor card faces made from them.
