# Grid Down

An AI-written survival adventure. The power in the United States has been shut off. You
are 190 miles from home, and everyone you love is on the other side of that distance.

The story is a fixed set of interconnected scenes in `story_data.json`. Each choice
leads to a named next scene. Your health, energy, supplies, morale, and items change how
each scene plays out, and which ending you reach. No AI service is needed to play.

## How it plays

- Name yourself, your home town, and who is waiting for you.
- Each scene offers three genuinely different strategies. Every choice costs something.
- Useful items have real effects. A brass key or a crowbar opens locked choices. A
  bicycle adds 8 miles each time you travel toward home. A gas can adds 15 miles once,
  on a drive or other motor-vehicle choice. Travel items do not stack. If you drive,
  you leave the bicycle behind.
- Health, energy, supplies and morale are tracked. Health at zero ends the run. So does
  running out of morale. Reaching zero miles ends it the other way.
- Online, runs are saved to Postgres, so you can close the tab and come back.
- The app is a PWA. You can install it on a phone home screen, and the whole story
  plays offline once the app has loaded one time.

## Install on a phone and play offline

- The manifest is `public/manifest.webmanifest`, the icons are in `public/icons/`,
  and the service worker is `public/sw.js`. The service worker caches the app shell,
  built files and images on the first visit. It never caches `/api`.
- Android and desktop Chrome/Edge show an **Install app** button on the start page.
  On iPhone and iPad, tap Share, then **Add to Home Screen**.
- When the server cannot be reached, the app switches to offline mode. The story engine
  runs in the browser (`src/lib/localEngine.ts`), and runs and chapters are kept in
  `localStorage`. The start page and the game show a short offline note.
- Offline runs stay on that device. They are not copied to Postgres when the server
  comes back. Online runs on the server are not shown while the app is offline.
- `src/lib/localEngine.ts` copies the rules in `item_rules.py`, `story.py` and
  `routes.py`. Keep both copies in sync when you change story rules.
- Service workers need HTTPS (or localhost). `bun run dev` does not register the
  service worker; test offline play with `bun run build && bun run preview`.

## What still needs the server

- **Read aloud.** The narrator audio comes from `POST /api/narration`.
- **Online journeys and chapters.** Runs, scenes, save points and chapter resumes are
  stored in Postgres through the API, so they follow you between devices.
- **Serving the installed app.** Phones load the PWA and its updates from a web server
  over HTTPS. After one visit, the cached app and the story need no server.

## Stack

- React + TypeScript + Tailwind + shadcn/ui (Vite)
- FastAPI backend (`routes.py`) with the story engine in `story.py`
- Neon Postgres for run and scene persistence (`db.py`)
- Pre-written story graph (`story_data.json`) with the engine in `story.py`
- Offline copy of the story engine in the browser (`src/lib/localEngine.ts`)
- PWA manifest, icons and service worker in `public/`
- Gemini is optional and used only by `scripts/generate_images.py` for hero art

## Run it

```bash
bash start.sh
```

Vite serves the frontend on `$APP_PORT`; FastAPI runs on `$APP_PORT + 100` and is proxied
under `/api`.

## Story data

`story_data.json` holds `start`, `endings` (for `home`, `dead`, and `giveup`), and
`scenes`. Each scene has a title, narrative text, and up to three choices. Each choice
sets:

- `next`: the id of the scene it leads to (or the same scene to repeat it)
- `requires`: useful items needed to pick it (`bicycle`, `gas can`, `brass key`, `crowbar`)
- `motor_vehicle`: true for a choice where the player drives or rides in a motor vehicle
- `effects`, `add_items`, `remove_items`, `flags`: the same fields as before

Narrative text may use `{home}`, `{waiting}`, and `{player}`, filled from the run.
If a choice has miles, travel item bonuses apply as before. Old save points from the
live-AI version will not find their old scenes; start new journeys.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/runs` | List saved journeys |
| `POST` | `/api/runs` | Start a new journey (generates the opening scene) |
| `GET` | `/api/runs/{id}` | Load a journey with all its scenes |
| `POST` | `/api/runs/{id}/choose` | Take a choice, apply effects, generate the next scene |
| `DELETE` | `/api/runs/{id}` | Delete a journey |

## Hero art

`scripts/generate_images.py` regenerates `public/images/hero.jpg` and `road.jpg` with
Nano Banana. Run `uv run scripts/generate_images.py`.
