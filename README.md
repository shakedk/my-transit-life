# Transit Life

Make a poster of your transit line, in the browser: pick a network, choose routes and stops,
style the map, add stickers, and export a print-ready PNG or PDF from A4 to A0.

This is v2, a rewrite (branch `v2`). Start with [docs/v2/BRIEF.md](docs/v2/BRIEF.md) and
[docs/v2/ARCHITECTURE.md](docs/v2/ARCHITECTURE.md).

## Set up

You need Node 24 and pnpm 12 (`corepack enable pnpm`).

```sh
pnpm install                              # dependencies and the git hooks
pnpm exec playwright install chromium     # the test browser
pnpm setup:tools                          # optional: pinned gitleaks and zizmor in ~/.local/bin
pnpm dev                                  # http://localhost:3000
pnpm check                                # everything CI checks
```

Keys are optional (see `.env.example`). Without them the app uses the bundled sample networks
and the keyless backgrounds. Put them in `.env.local`, which git ignores.

## Data and fonts

Network data comes from [Transitland](https://www.transit.land) and the feeds it republishes;
the bundled samples list their licenses beside them. Map data © OpenStreetMap contributors.
Fonts are open fonts (SIL Open Font License) from [Fontsource](https://fontsource.org).
