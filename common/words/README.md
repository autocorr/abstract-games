# Word lists

`words.dawg.gz` (every word a player may make) and `common.dawg.gz`
(familiar words, for words a game picks itself) are built from SCOWL
(Spell Checking Oriented Word Lists, by Kevin Atkinson,
http://wordlist.aspell.net/), version 2020.12.07, sizes 70 and 35, by
`.tools/scripts/build_words.mjs`, which describes the filtering and the
format. `dawg.js` reads them.

License: SCOWL's permissive license, whose notice is in
`SCOWL-COPYRIGHT.txt`.
