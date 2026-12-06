# Werkzeuge der Website (nicht Teil der Website, in `_config.yml` ausgeschlossen)

Bauen wie GitHub Pages (Jekyll 3.10 mit `github-pages`, Ruby 3.3; Ruby 4 geht mit Jekyll 3 nicht):

```sh
PATH=/opt/homebrew/opt/ruby@3.3/bin:$PATH BUNDLE_GEMFILE=<Ordner mit Gemfile: github-pages, webrick, csv> \
  bundle exec jekyll build -d _site
```

| Skript | Prüft | Aufruf |
|---|---|---|
| `store-images.sh` | WebP für die Website aus den Store-Rohbildern des App-Repos (iPhone 720 × 1565, Duo 1600 × 1126, Qualität 88) | `tools/store-images.sh ~/Developer/Kilowa fr 1 2 3 --duo 1 2 3` |
| `check-links.mjs` | Jeder Link aller Seiten: Seiten, Anker, Bilder, Skripte, App Store (echt abgefragt), mailto (Form) | `node tools/check-links.mjs _site` |
| `check-hreflang.mjs` | hreflang de, en, fr, it, x-default (= de) auf jeder Seite, gegenseitig und gleich der canonical URL | `node tools/check-hreflang.mjs _site` |
| `check-calculator.mjs` | Rechner in vier Sprachen: gleiche Ergebnisse mit Punkt und Komma, vorab ins HTML geschriebenes Ergebnis = gerechnetes | `node tools/check-calculator.mjs _site` |
| `check-render.mjs` | Chrome ohne Fenster bei 390 und 1280 px: kein waagrechter Überlauf, kein abgeschnittener Text; Bild je Seite und Breite | `node tools/check-render.mjs _site build/render --pages fr/,it/` |
| `check-language.swift` | Deutsch oder Englisch auf den fr/it-Seiten (Spracherkennung je Text, Sätze der de/en-Seiten) | `swift tools/check-language.swift _site` |

HTML-Validierung: `vnu --skip-non-html _site` (Homebrew `vnu`).
