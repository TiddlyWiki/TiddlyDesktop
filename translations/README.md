# Translating TiddlyDesktop X

Each folder here has the texts of TiddlyDesktop X in one language, and is named like the language in TiddlyWiki:
`de-DE`, `fr-FR`, `zh-Hans`. The English originals are in `app/plugins/tiddlydesktop/language`. Everything comes from
these files: the wiki list, the settings, the help, the menus and messages of the program, and the Android app.

TiddlyWiki's own texts are not here. They come with TiddlyWiki, which has its own way to translate them:
<https://tiddlywiki.com/#Translate%20TiddlyWiki%20into%20your%20language>.

These translations are made by machine, and only the German one has been looked at by somebody who speaks the language.
**If one of the others is yours, please read it and correct it.**

## A new language

1. Copy `app/plugins/tiddlydesktop/language` to a folder here with the name of the language. TiddlyWiki must have this language.
2. Translate what comes after the colon in `TiddlyDesktop.multids`, one text per line, and the text of the `.tid` files
   below their empty line. Keep the names before the colon, and the `title:` lines.
3. Run `npm test` in `app`. It says which texts are missing and where something in a text has got lost. `npm start` shows
   the result: choose the language in the settings under *Look*.

A language that differs from another one only here and there needs only those texts: `de-CH` has the German ones with ß or
with quotation marks, `en-US` the three with British spelling, and `de-AT` has no folder at all. TiddlyWiki says which language it builds on.

## What is what in a text

* `$1`, `$2` stand for a name or a number. They can go anywhere in the sentence, but none may be missing.
* `<<minutes>>`, `<<folder>>` and `<<settings>>` stand for a field, a button or a link.
* `~TiddlyWiki`, `''bold''`, `` `code` `` and lines that begin with `!` or `*` are wikitext. The `~` keeps TiddlyWiki from
  making a link of the word. Texts that have none of this in English are shown exactly as they are.
* `History/Time`, `History/Date` and `History/DateAndYear` are [formats for dates](https://tiddlywiki.com/#DateFormat).
* Texts that end with `/one` and `/other` are for one thing and for several. Languages with more forms can add
  `/zero`, `/two`, `/few` and `/many`. Those without a difference need only `/other`. A form that is for more than one number, as
  the Russian `/one` for 1, 21 and 31, must have the `$1` in it.
* Where a text tells the user to press a button or choose something from a menu, it has to say the same words as the button.
* `App/Menu/…` are the entries of menus. Use what other programs on the same system say.
* `App/Phone/…` appear only on Android, where there is little space for buttons.

## Without changing the program

A single text can be corrected in any TiddlyDesktop X: open the backstage wiki, look for the shadow tiddler
`$:/language/TiddlyDesktop/…` and edit it. A language that does not come with TiddlyWiki can be dragged into the backstage
wiki as a plugin. If it has tiddlers with these names in it, TiddlyDesktop X speaks it, too.
