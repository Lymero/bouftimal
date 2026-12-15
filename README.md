# Bouftimal

**Stuffs optimisés, exos et Dracorunes inclus.**

A Dofus build optimizer that runs entirely in your browser, at **<https://bouftimal.org>**. Give it targets ("12 PA, 6 PM,
30 % résistances partout") and/or spells to maximize, and it finds the stuff that does it best,
including which item to draconize and with which rune.

![Bouftimal: the form, and the best Huppermage build found for Onde Céleste + Surcharge Runique](docs/screenshot.webp)

## Features

- **Exact solver**: the build is an integer program solved by [HiGHS](https://highs.dev)
  (WebAssembly, in a Web Worker). Slots, sets, item conditions, two-handed weapons and
  characteristic points are all part of the model.
- **Forgemagie**: Dracorunes, the exos and overs you can make, and transcendence runes.
- **Spell combos**: several spells with their casts, crits, range or melee, against a target's
  resistances.
- **Closest match**: when the targets can't all be met, the build that misses them by the least
  (weighted), and what is missing ("PA 11 / 12").
- **Shareable**: a static site with no server; the link carries the settings and the builds found,
  which show at once when it is opened. Builds open in DofusBook in one click.
- **Four languages**: French (default), English, Spanish and Portuguese, for the app and for item,
  set and spell names.

## Quick start

Requires [Node.js](https://nodejs.org) 22.17 or newer.

```bash
git clone https://github.com/Lymero/bouftimal.git
cd bouftimal
npm install
npm run dev
```

Then open <http://localhost:5173>. The item data is committed, so nothing else needs downloading.

## Documentation

| Doc | What's in it |
| --- | --- |
| [Development](docs/development.md) | Commands, refreshing the game data, tests, deploying to Cloudflare |
| [Architecture](docs/architecture.md) | File map, data flow, the integer program |
| [Forgemagie](docs/forgemagie.md) | Dracorune, exo and transcendence rune rules, and how they are modelled |
| [Features in detail](docs/features.md) | Spell combos, target resistances, low-level set items, DofusBook export |
| [The search](docs/search.md) | How the time budget is spent, step by step, and benchmark results |
| [Known limits](docs/limits.md) | What the solver doesn't model, or only approximates |
| [Roadmap](ROADMAP.md) | Done, to do, and ideas |

## License

The code is under the [MIT license](LICENSE). Dofus, its item, set and spell data and its pictures
(`static/data/`, `static/icons/`) belong to Ankama Games; they come from [DofusDB](https://dofusdb.fr)
and are not covered by that license. This is a fan project, not affiliated with Ankama.
