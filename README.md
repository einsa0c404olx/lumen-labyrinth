# Lumen Labyrinth

[![make.fun competition](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/einsa0c404olx/lumen-labyrinth/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/einsa0c404olx/lumen-labyrinth/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

*Gather the moon shards. Open the gate. Carry the light out — before the wraiths dim your lantern.*

You are the lantern-bearer of a sunken garden at dusk. Three hedge mazes stand
between you and dawn: **The Sunken Garden**, **The Hedge Cathedral**, and
**The Moonless Deep**. Each garden hides moon shards that unseal its exit
arch; wraiths hunt you through the hedges, and every touch dims your lantern.
Three touches and the light dies.

![Gameplay](screenshots/1-play.jpg)

## Features

- **A maze you can see, a way out worth finding** — procedurally grown hedge
  mazes (seeded, braided with loops), a sealed EXIT arch, and a guide arrow
  that always points at your next objective.
- **A map that fills as you go** — the panel minimap only reveals where your
  lantern light has been; explored moss, shards, exit and your pulsing
  position are marked live.
- **Timed and counted** — run timer against par, step counter, score with
  shard, time and lantern bonuses, and a full end-of-run stat sheet.
- **Wraiths that hunt** — BFS pathfinding ghosts that get faster and more
  numerous each garden; dash (Shift/Space) to slip past them.
- **Keyboard and mouse** — WASD/arrows to move, or click any reachable path
  and walk there; P pause, R restart, H help, M mute.
- **All original, all offline** — hand-drawn canvas art (hedges, fireflies,
  lantern glow, moon), synthesised WebAudio sounds, zero assets, zero network
  requests. Static files under `game/`; open `game/index.html` in desktop
  Chrome and play.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # build the dossier
```

Built for the [make.fun best maze game bounty](https://make.fun/bounty/best-maze-game-20261212-1200).
MIT licensed.
