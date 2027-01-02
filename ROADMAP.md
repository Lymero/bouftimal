# Roadmap

What was done, what is left to do, and ideas that could be done. Numbers refer to the improvement
list of 14 Dec 2026. Keep this file current when an item is done or a new one comes up.

## Done (Dec 2026)

### Bugs

- 1 · Phone: the help tooltips no longer widen the page (no more sideways scroll).
- 2 · Closest match: builds are ordered by missed targets, then shortfall, then score.
- 3 · Data load error: a message for visitors; the developer hint goes to the console.
- Stat weights (Jan 2027): the field reads "1 pt = N dmg" (it was "N pts = 1 dmg", so 200 meant almost
  nothing), and numbers below 1 can be typed: the "0" of "0.5" was erased. Links keep their weights.
- 4 · `npm run check` runs `svelte-kit sync` first, so it works on a fresh clone.

### Solver

- 5 · Time left when the search ends early goes to restarts from a shaken-up best build (up to
  6, fixed draws). Eniripsa without Dracorunes: 3 147 → 3 205 with a 90 s budget; nothing more
  on the other benchmarks. Restarts from other builds the search met were tried and dropped.
- 7 · The local search takes its moves in order, each from the build the ones before it left;
  moves solved ahead on other cores are solved again when the build changed. The same query
  gives the same build on 1 or 4 cores (checked on two benchmarks). A search that runs into its
  time limit (or a solve that hits its 3 s cap) still depends on the machine's speed. Fixed
  batches were tried first: slower, and worse builds.
- 8 · Item conditions are parsed once per item (single swaps about 1.7× faster).
- 9 · Status `optimal` renamed `met`: it means "targets met", not "proven best".
- 15 · Stat caps: % elemental resistances count up to 50 %.
- Set items more than 50 levels below the character are left out by default (setting under
  Avancé; imposed items and Gelano always kept). No loss on 16 varied builds, about 2.4× fewer
  candidates, best build found 2 to 3 times sooner.
- HiGHS runs without its presolve. On a query with a "Rés. partout" target and Dracorunes (3 600
  candidates instead of 900) presolve made the small models 3 to 10× slower, often past their 3 s
  cap: a Huppermage 180 s query now reaches in 69 s what took 162 s, and 3 542 in 98 s (3 359
  before, at 180 s). Same scores on the benchmarks, 20–30 % sooner; "tank" 8 155 → 8 195.
- Restarts kept the imposed items of the slot kinds they shook out of the model, so with enough
  time a restart could return a build without them (e.g. without the imposed Dofus). Fixed, with a
  test.
- The search no longer stops after the first build when set bonuses break one of its item
  conditions (the first model has no set bonuses: a third set item gives the 12th PA of a "PA < 12
  or PM < 6"), and that build no longer replaces a valid one at the end. With 2 or 3 set items and
  such an item imposed, 24 searches of 24 stopped after 1–3 s; they now gain 2 % on average, up to
  8 %. This was also the 310 / 320 gap of the "trans and exo" fixture with a PA ≥ 11 target.
- The model values % Dommages per kind of line, as the exact formula does: spell % on spells,
  weapon % on weapon hits, none on poisons and life-based lines (0 to 3.4 % better on seven such
  searches), and with the crit mode's own crit chance. Same scores on the four benchmarks.
- "Best element" spells (Tribut, Fouet, Punition…) with no other spell to set the element are
  searched in all four: a first build in each, a short local search for those within 10 % of the
  best, then the full search in the best one. The model only knew Terre there. Without
  Dracorunes at 25 s: Sonar 514 → 554, Fouet 587 → 633, three Osamodas spells 1 772 → 1 920, Main
  de Pandawa 2 225 → 2 296. Trying every element when another spell sets one was dropped: no
  gain on four such combos, and up to 2 % worse at 25 s.
- A spell's or weapon's own range is kept when the combo has a "best element" spell (it fell back
  to the general range).
- Stuff 2 and 3 get their best trans runes and % overs before they are ranked. A search that met few
  builds could show the first one, found without any rune (Pods as high as possible: 18 140 → 21 140
  for that build). With a test.
- With Dracorunes on, the search also runs without them, and ranks those builds with the others: Stuff 2
  or 3 could score less than the best build without Dracorunes, never met. With a test.
- Good builds come sooner: a quicker first build with exos, a first climb on a short list of items,
  outdated moves solved again in parallel (workers were idle 40 % of the time), and models built 2.5×
  faster. Huppermage with 90 % Critique, 30 % résistances and Dracorunes (3 cores): 9 055 in 20 s
  instead of 162 s, and 9 168 in 39 s. Same scores on the four benchmarks; Huppermage ends in 36 s
  instead of 55 s. HiGHS' other settings (heuristics, cuts, gap) were tried: 17 % at best, not taken.
- The local search keeps what each model gave and never solves the same one twice: restarts that came
  back to a build already checked did it all again. Same scores, a third less time when the search ends by
  itself (2 solves at once: Eniripsa 45 → 29 s, Huppermage 36 → 28 s). With a test.
- Given enough time, the best build is found: an exact search goes through every build, and the search ends once
  it has shown that none scores more than 0.1 % above the best one (0 % without spells). The stats-only search
  "tank" ends on 8 225 (8 195 before, whatever the time), and a Sacrieur search gains 1.3 %. With tests.
- 20 reference searches (11 classes, levels 60 to 200, varied settings) with their best score known, proven
  within 0.1 % for most: `scripts/compare.ts` shows what a change costs or gains on them against `main`.
- Dofus Ocre is preferred to the other Dofus and trophies that give PA, when nothing asked for gets
  worse (a tie-break on the builds shown: the search and its scores don't change).
- Spell damage checked against DofusDB, 13 spells corrected: critical rolls of spells cast by
  another spell (Flèche Tyrannique, Flèche Fulminante, Vertèbre, Aiguille, Harmattan, Cryothérapie),
  lines that are alternatives (Flèche Perforante, Flèche d'Abolition, Jormun, Pyrolyse, Mot
  Alchimique), and conditional damage (Flèche Persécutrice, Concentration de Chakra).
- Fixed damage counts on poisons (all but Chardons Ardents), in the model and the exact score. So do
  % Dommages aux sorts and, on a crit, Dommages critiques; % distance and % mêlée don't.
  Concentration de Chakra counts once per trap (one cast = one trap).

### Features

- 10 · The share link carries the builds found; opening it shows them at once, re-evaluated.
- Share links about 9× shorter (`#s=`, 1 979 → 225 characters for an Eniripsa search with 3
  builds), short enough to paste in Discord. The settings and builds are packed as bytes; old
  `#q=…&b=…` links still open. Deflate was tried on top and saved nothing at this size.
- 12 · Melee or ranged per spell (the model and links; in the UI only on the weapon row for now).
- 16 · Weapon hits for an imposed weapon; elemental forgemagie (neutral damage and life steals →
  Feu / Eau / Terre / Air, level 80 potions, 100 %).
- Spell picker: the grid only, with one "N sorts choisis" line under it; the hover card is
  read-only. An imposed weapon's hit has one row above the grid with its casts, Distance / Mêlée
  and forgemagie; the weapon's tooltip in a build gives its hit in the FM element.
- Effect texts: plural marks rendered ("Repousse de 2 cases", no stray "}").
- Dofus Tacheté counted as +20 Dommages (its passive), through `PASSIVE_STATS` in normalize.ts.
- Runes de transcendance: a switch in the "Forgemagie" card lets the solver add one trans per item
  (Ta/Pata/Rata with the Dofus wiki's bonuses and caps; not on exo/over items; shields allowed;
  elemental trans only on items without a Dracorune). Counted in the model like exos (one integer
  per rune kind, exact per stat, placement cuts added when a solution can't be placed), and
  dominance pruning knows which trans each item fits, so the search keeps its speed. Benchmarks
  at 60 s: Huppermage 1 442 → 1 615, Eniripsa 3 341 → 3 562, Huppermage crit 5 630 → 6 071; at
  180 s it beats the exact per-item model on all four benchmarks.
- "% Dommages" (Forgemagie card): the solver may add up to 1 to 3 %
  Dommages to any item (1 % by default) with an over, shared between sorts and distance, mêlée or armes, in place of the item's
  exo or trans. At 45 s with 3 %: Huppermage 1 442 → 1 885, Eniripsa 3 341 → 4 015.
- "% Résistances" (same card): the same with % résistances in the five elements, up to +5 % per item,
  never past the game's limit of 16 % on a line.
- Dracorunes moved to the Forgemagie card (formerly "Exos et overs"). Once on, each of the six runes can
  be unticked, and the search leaves it out. The card has two parts: "Exos et overs" (% Dommages and
  % Résistances included) and "Runes" (transcendance, Dracorunes).
- Constraints: "Rés. sans Neutre (%)" sets one target for Terre, Feu, Eau and Air in one row (Neutre is
  often worth less); "Rés. toutes" and a row per element are still there.
- Exos and overs are rows like the constraints: stat, value, number of items ("tous" when empty). A new row comes
  with a usual value. % Dommages and % Résistances are rows too, and both add to the item's own lines. One PA, one
  PM and one PO exo at most, as in the game.
- A new search starts with Dracorunes off, trans runes on, % Dommages up to 1 % and % résistances up to 3 %
  per item. Old links that leave an option out keep what was the default when they were made.
- Exos and overs, listed or not, never take a line past the game's limit (a weight of 101, weight.ts).
- "Effets d’objets au max" (Objets card): Turquoise, Pourpre, Vulbis, Ébène and the like counted at
  their maximum, through `MAX_PASSIVES` in passives.ts and a new stat, % Dommages finaux.
  Once on, each item can be unticked: it then counts for its normal stats only.
- The lists of Dracorunes and item effects stay closed while every line is ticked ("Tous ⌄" opens them), and
  show open when one is not, in a shared link too.
- "Exclure un type" (Objets card): a search without any Dofus, trophée, prysmaradite, bouclier,
  familier, montilier, monture or arme (to build around a free weapon slot). An imposed item of an excluded type is kept.
- When the comparison search without Dracorunes finds a better build, it becomes Stuff 1 (it is
  a valid answer with Dracorunes too).

### UI

- Form consistency (Jan 2027): the Distance / Mêlée setting is called "Type de dégâts" ("Portée" is only
  the stat), and a weapon hit has the same two-sided switch; every % stat ends with "(%)"; every arrow
  points down when closed and up when open; exo values that can't be changed are plain text.
- Help texts cut down (Dec 2026): a few words at most, only where the label does not say it all. Keep
  new ones as short.
- Item tooltip in a build: each line once. Exos, overs and trans come first in the item's lines, tagged; a
  diamond marks the lines the Dracorune converted; what the Dracorune is worth is next to its name.
- 20 · Footer: data date, DofusDB credit, "not affiliated with Ankama", source link.
- 23 · Ctrl+Enter optimizes, Esc stops a search.
- 24 · Spells on a touch screen: one tap picks the spell and shows its card, with buttons to
  change its casts; a second tap takes it off.
- 47 · Results on a phone: the "more time" button wraps instead of widening the page; a tapped
  item opens as a sheet along the bottom (stays while the page scrolls, × to close); Comparer
  fits every build across the screen (pictures over names).
- Renamed Bouftimal (Bouftou + optimal), with a new mark: a bouftou in a gauge ring that is
  almost full. Favicon and home-screen icon (`apple-touch-icon.png`) to match.
- 22 · Search engines and link previews: a page per language (`/fr`, `/en`, `/es`, `/pt`; `/`
  picks one) with its own title, description, canonical URL and hreflang links, Open Graph and
  Twitter cards with a picture per language, JSON-LD (WebSite, WebApplication), a text for
  crawlers until the app starts, `robots.txt`, `sitemap.xml` and a web manifest.
  Robots get the root page in French (the main community's language; Googlebot's browser is
  English), the page's `lang` and description follow the language shown, and the footer
  shows the description, so Google's snippet isn't made from the form's labels.

### Code, tests, docs

- 26 · CI builds the site.
- 27 · Playwright smoke test in CI (desktop and phone).
- 28 · Old-link fix-ups live in `sanitizeQuery` (tested); one cast limit (20).
- 29 · Stop ends the search and keeps the worker (no reload of the data and HiGHS).
- 30 · Prettier and ESLint, checked in CI (`npm run lint`).
- 31 · Dependabot for npm and GitHub Actions (weekly, grouped).
- 34 · README: four languages.
- README cut down to an overview, a screenshot, a quick start and links; the details moved to
  `docs/` (development, architecture, forgemagie, features, search, known limits).
- 35 · MIT license for the code; the game data and pictures stay Ankama's.
- 32 · `game.json` is loaded with a hash of its content in its URL, and `static/_headers` makes
  browsers check it again on every visit, so a data refresh is never served from an old cache.

## To do (known gaps)

- Dependabot npm update (PR #6) fails `npm ci`: TypeScript 7.0.2 is outside `@sveltejs/kit`'s peer
  range (`^6.0.0 || ^7.1.0`). Wait for TypeScript 7.1, or pin TypeScript to 6 in the group.
- Weapon hits: the crit chance (DofusDB `criticalHitProbability`, a percentage since 2.29, plus
  Critique) and the crit bonus (`criticalHitBonus`) come from the data and are in the model. Still
  to check in game: the bonus is added to the base of each damage line (so a 3-line weapon gets
  it 3 times), as calculators show it. Effect 3001 (on 23 weapons) is unknown and left out, as
  are the non-damage effects of a hit.
- The shipped `game.json` got its weapon hits from a one-off patch; the next `npm run fetch-data`
  reads them itself (the fields are in the fetch script).
- Melee / ranged per spell has no control in the UI since the hover card became read-only (only
  the weapon row has one). Decide where it goes, if it stays.
- 6 · Exact swaps ("À la place" and the final polish) never try a Dracorune, a trans rune or a
  % Dommages over on the new item and keep the characteristic points fixed.
- Trans runes: Neutral damage/resistance runes use the other elements' caps (the wiki has no
  Neutral line); check in game.
- % Dommages finaux: check in game that several bonuses add up (rather than multiply each other)
  and that they apply to poisons.
- Poisons: check in game that a tick takes % Dommages aux sorts and Dommages critiques but not
  % distance and % mêlée (what the solver does), and whether Chardons Ardents takes fixed damage like the others. No reliable source.
- Pandawa throws (Propulsion, Pandikulation, Eau-de-vie, Brancard, Cascade) and Moulin Rouge count one
  hit per target, as their damage would be too high otherwise; not tested in game.
- 42 · Hosting on Cloudflare: the repository is ready (`wrangler.jsonc`, `static/_headers`, build
  settings in `docs/development.md#deploy`); connect it in the Cloudflare dashboard.

## Could do

### Features

- 11 · "Improve my current build": import a DofusBook stuff or pick items, allow at most N changes.
- 13 · Heals as a goal (Eniripsa: heal lines, Soins, Intelligence).
- 14 · Check the combo against the game: AP per turn, casts per turn, cooldowns.
- 17 · Impose an item with a given Dracorune, or forbid a rune on an item owned as is.
- Let the search pick the weapon for its hit (today the weapon must be imposed), and pick the
  best forgemagie element by itself.
- 18 · Survivability goal: effective HP against a chosen element mix.
- 19 · Spell lines that need a state or a combo (Torrent Arcanique bonuses) as switchable options.
- Real short links (`bouftimal.org/s/x7Kq2`) with the link stored on a small server, if the
  packed links are ever still too long.
- 39 · Kamas budget. 40 · Multi-turn rotation. 43 · Saved builds. 44 · Build comparison.
  45 · Owned items. 46 · Image export.

### UI

- 21 · Keep the form and the last result across reloads (local storage).
- 25 · Offline and installable (PWA): the web manifest is there; a service worker is left.

### Code, data, docs

- 33 · A refresh report after `fetch-data`: items added, changed, removed; which pins moved.
- 36 · A short player guide in French, separate from the developer README.
- 37 · Split `solveQuery`, `+page.svelte` and `BuildView` into smaller pieces.
- 38 · Accuracy check against in-game damage.
- 41 · Automatic data refresh.
