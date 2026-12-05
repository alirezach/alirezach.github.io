# alirezach.github.io

Personal site of Alireza Chamanzar: <https://alirezach.github.io>. Built with [Quarto](https://quarto.org), served by GitHub Pages from `docs/` on the `gh-pages` branch.

## Where things live

| Path | What it is |
| --- | --- |
| `index.qmd`, `projects.qmd`, `blog.qmd`, `about.qmd`, `cv.qmd`, `404.qmd` | Pages. They hold the prose and the order of the sections. |
| `data/cv.yml` | Everything in the CV: roles, education, training, skills, contact. Feeds the web CV, the PDF and the home page. |
| `data/projects.yml` | Projects on the home page and on the Projects page, and the settings of the "Only on GitHub" list. |
| `data/writing.yml` | Pieces at Engare, and English titles for the posts on the Persian blog. |
| `data/live.json` | What changes between builds: the exchange-rate series, GitHub stars, source counts, the list of public repositories and the posts in the Persian blog's feed. Written by `scripts/refresh-data.ts`; do not edit by hand. |
| `filters/site.lua` | Turns the `x-...` placeholders in the pages into HTML (and LaTeX for the CV PDF). |
| `filters/site.js` | The chart on the home page, the focus filter on the CV and the email link. |
| `filters/pixel.lua`, `filters/pixel.js` | The pixel landscape at the top of the home page and the pixel portrait. The outline of the hill is a list at the top of `pixel.lua`; the colours of the drawing are at the top of `pixel.js`. |
| `styles/site.scss`, `styles/site-dark.scss` | Layout and components, light and dark. The colours are the tokens at the top of `site.scss`; `_brand.yml` and `site-dark.scss` repeat them for Quarto's own parts (navbar, footer, links). |
| `styles/home.scss` | The header of the home page: landscape, portrait, name and facts. |
| `styles/quarto-shell.scss` | Adjustments to the page shell that Quarto builds: spacing, title block, post listing. |
| `fonts/`, `styles/fonts.scss` | The web fonts (Vazirmatn, Roboto Mono) with their licence texts, and the rules that load them. Written by `scripts/fetch-fonts.ts`; do not edit by hand. |
| `images/profile.jpg` | The original photo. `images/portrait.jpg` (web) and `images/profile-cv.jpg` (PDF sidebar) are crops of it. |
| `_extensions/schochastics/modern2-cv` | LaTeX template of the PDF CV. |
| `blog/` | English posts. |
| `docs/` | Rendered site. Never edit by hand. |

## Common changes

- **New role, course or certificate:** add an entry to `data/cv.yml`. The web CV, the PDF and the home page pick it up.
- **New project:** add an entry to `data/projects.yml`. Give it `home: 3` (its position) to show it on the home page.
- **New public repository on GitHub:** nothing to do. It appears under "Only on GitHub" on the Projects page at the next build, with its description from GitHub. To keep a repository off the site, add its name to `github_only: skip` in `data/projects.yml`; to describe one that has no description on GitHub, add a line under `github_only: notes`.
- **New piece at Engare:** add it to `engare` in `data/writing.yml`.
- **New post on the Persian blog:** nothing to do. The Writing page reads the blog's feed at the next build. To show an English title next to the Persian one, add an entry with the post's address to `blog_fa` in `data/writing.yml`.
- **New English post:** add a folder with an `index.qmd` under `blog/`.

## Render

```sh
quarto render
```

This writes the site to `docs/`, including `docs/cv.html` and `docs/cv.pdf` from the same `cv.qmd`. The PDF needs a LaTeX installation (`quarto install tinytex`); LaTeX packages that are missing are installed during the first render.

The render starts with `scripts/refresh-data.ts`, which updates `data/live.json` from GitHub and from the Persian blog's feed when the file is more than 12 hours old. Without a network connection it keeps the existing numbers, so rendering offline works. To force a refresh:

```sh
REFRESH_DATA=1 quarto render
```

## Fonts

The pages load Vazirmatn and Roboto Mono from this site (the files in `fonts/`), so a visit makes no request to a font service. To pick up a newer version of the fonts, run this from the project folder and render again:

```sh
quarto run scripts/fetch-fonts.ts
```

Both fonts are published under the SIL Open Font License. The licence texts are in `fonts/` and are published with the site.

## Email address

The address is kept out of the pages so that programs collecting addresses for spam do not find it. `data/cv.yml` stores it in two parts. The web CV carries it in scrambled form and shows it as a normal link once a visitor moves the pointer, touches the screen, scrolls or presses a key; without JavaScript the link leads to the PDF. The PDF shows the address as normal text. Do not write the address into a page; `.github/scripts/report.py` reports any address it finds in the rendered pages.

## The CV in two formats

`cv.qmd` renders twice: as a web page with a focus filter (`cv.html#teaching`, `#analysis`, `#publishing`, `#research` link straight to a filtered view) and as a PDF with the modern2-cv template. Both read `data/cv.yml`, so they cannot drift apart. The phone number is marked `web: false` and appears only in the PDF.

## Rendering on GitHub

`.github/workflows/render.yml` renders the site on GitHub and commits `docs/` to the branch it ran on, with a short report in `.ci/status.txt`. Start it by hand from the Actions tab. It also runs on pushes to the `redesign-2026` branch, and never on pushes to `gh-pages`, so rendering locally and pushing `docs/` keeps working as before.

Before the render, `.github/scripts/prepare.py` creates the two portrait crops if they are missing, and the workflow downloads the web fonts if `fonts/` is empty.
