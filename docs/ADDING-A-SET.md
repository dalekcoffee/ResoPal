# Adding a set (BP03, BP04, TD05, ...)

A set is wired in by **data**. No code changes and **no Worker redeploy**: the Worker reads
`pack-weights.json`, `pool-<set>.json` and `decks.json` from this site at runtime
(`docs/WORKER.md`), and the site builds its pack picker, trial-deck list and card catalogue from
one generated registry in `index.html`.

## 1. See what's new

```bash
node tools/add-set.mjs --new
```

Lists every BP/TD set Palify has that the repo has no pool for. Palify lists a set's cards as they
are announced, so a new set can first appear as a handful of preview cards; the tool warns when a
pool looks partial. Re-running it later is safe.

## 2. Add it

Locally:

```bash
node tools/add-set.mjs set=BP03        # or set=TD05
```

or without a checkout: GitHub → Actions → **Add a set** → Run workflow → `BP03`. That commits the
generated files and starts the landscape-rotation workflow for you.

It does, and prints what changed:

| Step | Booster pack | Trial deck |
|---|---|---|
| `data/pool-<set>.json` from Palify (`tools/fetch-pool.mjs`, never hand-written) | yes | yes |
| `data/pack-weights.json` entry, cloned from the newest BP set (so the Worker can roll it) | yes | |
| `data/decks.json` rebuilt from `data/<set>-*.csv` | | yes, once the CSV exists |
| SET REGISTRY block in `index.html` regenerated | yes | yes |
| `data/version.json` bumped, so the Worker refetches within ~5 minutes | yes | yes |
| `SITE_VERSION` bumped | yes | yes |

It commits nothing locally. Review `git diff`, then commit and push.

## 3. What only a person can supply

The tool prints these as "Still needs a person":

- **Booster pack art**: `assets/pack-<set>.png`, 712×1500 RGBA with a transparent punch hole, like
  `assets/pack-bp01.png`. Until it exists the pack is rollable by the Worker but **not offered in
  the ripper**. Add the file and run `node tools/add-set.mjs --refresh`.
- **Pack odds**: the weights entry is a copy of the previous set's, because Bushiroad has not
  published new rates. Edit `data/pack-weights.json` if they differ. A set can carry its own `box`
  block; without one it uses the top-level box model.
- **A trial deck's card list**: `data/<set>-<colour>-<colour>.csv` (`quantity,code,name`, see
  `data/td04-blue-purple.csv`). Quantities come from the official deck list; Palify's catalogue
  does not carry them, so they are never guessed. Then `node tools/add-set.mjs --refresh`.

## 4. After you push

- The **Rotate landscape printings** workflow (starts on any push touching `data/pool-*.json`)
  adds `assets/rot/` copies of the new landscape cards. It decides by measuring each image.
  Check it went green: a landscape card with no rotated copy is served sideways.
- A set the Worker's weights file does not list answers `no weights for set X`. That is expected
  for a trial deck, which is not rolled.

## How it stays honest

`tools/sets-lib.mjs` derives the list of sets from the files in `data/` and `assets/`, never from a
typed list. `tools/build-decks.mjs` and the registry block use the same function, so the deck
list, the pack picker and the catalogue cannot disagree. `node tools/add-set.mjs --refresh`
re-derives everything from what is already committed and is idempotent.
