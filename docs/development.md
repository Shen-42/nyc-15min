# Development

How to run, test, rebuild, and deploy the project.

## Stack

| Part | Tools |
| --- | --- |
| Front end | React 19, Vite, MapLibre GL (the map and everything drawn on it), Atkinson Hyperlegible font |
| Back end | Python, FastAPI, NumPy and scipy (the graph and its search), Shapely, opening-hours-py |
| Data | OpenStreetMap via OSMnx and the Overpass API; NYC Open Data for curb ramps |
| Map tiles | Stadia Maps, OSM Bright style, as vector tiles |
| Accounts | Supabase Auth (email and password) and Postgres, through the API |
| Hosting | Render: a static site, a web service for the API, and Key Value (Redis) for rate limits, usage counts, and saved walking areas |
| Automation | GitHub Actions: tests on every push and pull request, Dependabot updates, monthly data refresh, Supabase keep-alive |
| Tests | pytest (server), Vitest (site) |

## Project layout

```
client/                    React site
  src/App.jsx              state, requests, and layout
  src/api.js               API address and request helper
  src/components/          map, results panel, category rows, place and corner markers,
                           the time and "Needs" settings, the map's view switch, the grid layer
  src/data/                categories, needs presets, New York time, links, heat map colors and image,
                           the boroughs' land and the city's outline, loading the grid files
  scripts/fetch-grid.mjs   copies the grid files into public/grid/ before dev and build
  scripts/gap-counts.mjs   each borough's gap counts, for "Compare boroughs"
  scripts/pages.mjs        the pages that work without JavaScript (how it works, boroughs compared), and the
                           home page's findings, made from the grid data with each build
  scripts/make-share-image.mjs  the preview picture shown for a link to the site
  public/                  icons, the privacy page, and robots.txt and sitemap.xml for search engines
  src/hooks.js             media query hook (phone or desktop layout)
  src/account/             sign-in, account, and admin dialogs, saving places and profiles
  src/styles/              tokens, base, layout, controls, panel, and map CSS
server/                    FastAPI API
  main.py                  routes, caching, timing
  rate_limit.py            per-visitor rate limit, in Redis or memory
  graph.py                 walking graph as NumPy arrays, nearest node, Dijkstra (scipy)
  pausing_redis.py         leaves Redis alone for a few seconds after it fails
  slots.py                 how many requests may wait on Supabase at once
  shared_cache.py          walking areas saved in Redis, so they outlive the API sleeping
  walk_area.py             builds the shaded walking area
  amenities.py             which places a walk reaches
  scoring.py               the 0–100 score, with custom weights
  hours.py                 whether a place is open at a given time
  modes.py                 walking and wheelchair speeds, curb ramp penalty
  grid.py                  the scored city grid, and ranking a spot against its borough and the city
  accounts.py              sign-in checks, saved places, profiles, roles, admin routes
  auth.py, store.py        checking Supabase tokens; reading and writing the tables
  usage.py                 daily request counts for the admin page
  scripts/                 downloads (graph, water, places, curb ramps), the grid, the data check,
                           get_data.py, which fetches the data release, and time_live.py,
                           which times the live site
  geo/                     the five boroughs' land and the city's legal outline (committed)
  data/                    the map data, from a GitHub release (not in git)
  data-release.json        which release the map data comes from, with each file's fingerprint
  test_*.py                tests
chaos/                     breaks the site's dependencies on purpose, in a Docker sandbox
supabase/schema.sql        the account tables, to paste into Supabase's SQL editor
render.yaml                Render setup for all three services
.github/workflows/         tests, monthly data refresh, Supabase keep-alive
.github/dependabot.yml     weekly dependency updates
docs/                      these docs
```

## Run it locally

Requirements: Node.js 22 (22.22.2 or newer) or 24 (24.15 or newer), [Bun](https://bun.com) (the version in `.bun-version`), and Python 3.12 or newer. Bun installs the site's packages and runs its scripts; Vite and the tests run in Node. Note that `bun test`, without `run`, starts Bun's own test runner instead of the site's tests.

**1. API** (first terminal):

```bash
cd server
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python scripts/get_data.py       # the map data, about 50 MB (see "Rebuild the data")
uvicorn main:app --reload --port 8000
```

After pulling changes, run `python scripts/get_data.py` again: it downloads only the files that changed.

Check it at http://localhost:8000/api/health. The interactive API docs are at http://localhost:8000/docs (turned off on Render).

**2. Map key.** Stadia Maps rate-limits requests from localhost without a key, so the map loads in patches. Create a free key at https://client.stadiamaps.com and save it in `client/.env.local`, which git ignores:

```
VITE_STADIA_API_KEY=your-key-here
```

**3. Site** (second terminal):

```bash
cd client
bun install
bun run dev
```

Open http://localhost:5173. In development, Vite forwards requests that start with `/api` to `localhost:8000` (see `client/vite.config.js`). Before starting, `bun run dev` (and `bun run build`) copies the grid files for the score map into `client/public/grid/` (`client/scripts/fetch-grid.mjs`), from `server/data/` when they match the release, or else from the release itself.

**4. Accounts (optional).** Without these settings the site runs as before, with no sign-in.

1. Create a free project at https://supabase.com. In its **SQL Editor**, run `supabase/schema.sql`.
2. Under **Authentication > URL Configuration**, set the Site URL to the live site and add `http://localhost:5173/**` to the redirect URLs.
3. Copy `client/.env.example` and `server/.env.example` to `client/.env.local` and `server/.env`, and fill in the project URL and keys from **Project Settings > API Keys**. Both files are ignored by git.
4. Start the API with `uvicorn main:app --reload --port 8000 --env-file .env`.
5. To make yourself an admin, sign up on the site, copy your user id from **Authentication > Users** into `ADMIN_USER_IDS`, and restart the API.

## Rebuild the data

The map data for the five boroughs is about 50 MB and replaced every month, so it isn't kept in git. It's in the repo's GitHub releases, and `server/data-release.json`, which is in git, names the release in use and each file's SHA-256 fingerprint. `server/scripts/get_data.py` downloads the files that are missing or different and checks each one; Render's build, the test job, and local setup all run it.

A GitHub Actions job (`.github/workflows/refresh-data.yml`) rebuilds the data on the 1st of every month: it downloads everything again (OpenStreetMap from Overpass, curb ramps from NYC Open Data), checks that no count dropped by more than 15% (`server/scripts/check_data.py`), runs the tests, and scores the city grid again. Then it uploads the files as a new release (`data-YYYY-MM-DD-N`), commits `data-release.json` naming it, which makes Render redeploy both the API and the site, and deletes all but the three newest data releases. It takes 1 to 4 hours, mostly waiting for Overpass. If it fails partway, **Re-run failed jobs** reuses the pieces it already downloaded. Its results table is on the run's summary page.

Run it by hand from the repo's **Actions** tab under **Refresh map data**, choosing **What to rebuild**:

| Choice | Rebuilds | Keeps from the current release | Time |
| --- | --- | --- | --- |
| everything | streets, lakes, places, curb ramps, grid | nothing | 1 to 4 hours |
| places and grid | lakes, places, park and other outlines, grid | streets, curb ramps | 1 to 4 hours |
| grid only | grid | everything else | about 5 minutes |

The data check also stops a refresh in which a named river or bay that OpenStreetMap maps as an area, of 0.1 km² or more, is gone or lost more than 15% of it. No count shows that, and clicks on the water there would get the wrong name. The Hudson, the East River, and Jamaica Bay are mapped only as a line or a point, so for those it checks that the name is still there. Other water without an outline isn't checked.

**Grid only** is for changes to `build_grid.py`; **places and grid** for changes to what counts as a place or as land where nobody lives (`osm_places.py`, `build_amenities.py`).

To try a refresh without publishing anything, tick **Dry run**. It builds the data, runs the data check and the tests, and writes each script's time and peak memory to the run's summary page. The data is at the bottom of that page for 5 days, as `map-data`. It runs as its own job, whose token can only read the repo, so it can't make a release, push, or delete an old release. Without that tick, a run from any branch publishes its data, if it changed, and pushes that branch to main.

To rebuild by hand:

```bash
cd server
source .venv/bin/activate
pip install -r requirements-build.txt
python scripts/build_graph.py      # walking network (up to 2 hours)
python scripts/build_water.py      # lakes and ponds
python scripts/build_amenities.py  # places and park outlines
python scripts/build_ramps.py      # curb ramps from NYC Open Data (after build_graph.py)
python scripts/build_grid.py       # score every 100 m of the city (after all the others, about 3 minutes)
```

The city is downloaded in pieces of at most 50 km², 48 requests for the streets and 40 for places and lakes, which `build_water.py` and `build_amenities.py` share (`server/scripts/osm_places.py`). Public Overpass servers are often busy. Each download retries up to 20 times with growing waits (30 s to 5 minutes), alternating between servers (`server/scripts/overpass.py`). Finished pieces are cached in `server/cache/`, whichever server sent them, so a script that fails partway can be run again. Running this on a slow or unsteady connection can take many hours; the GitHub Actions job is the easier way. If the default servers are blocked where you are, choose another:

```bash
OVERPASS_URL=https://overpass.kumi.systems/api python scripts/build_water.py
```

There's a second way that doesn't need Overpass: Geofabrik's daily file of New York State, about 500 MB. Set `OSM_SOURCE=extract` for `build_graph.py`, `build_water.py`, and `build_amenities.py`, or choose **extract** when running **Refresh map data**:

```bash
OSM_SOURCE=extract python scripts/build_graph.py
```

`build_water.py` also downloads New Jersey's and Connecticut's files, about 390 MB, because part of the shore of New York's big bays is only in those. With the files downloaded, the three scripts take about 5 minutes and up to 6.6 GB of memory (`server/scripts/osm_source.py`). The files stay in `server/cache/`; delete all three together to get newer ones. On GitHub they're downloaded again for each attempt instead, since they'd take about 890 MB of its 10 GB cache.

Two outlines of the city are in git, since they barely change, with copies for the site in `client/src/data/`:

- `server/geo/boroughs.json`: each borough's land, cut to the shoreline, made by `server/scripts/make_boroughs.py` from the Department of City Planning's borough boundaries. Walking areas and the heat map are cut to it, and clicks off it are turned away.
- `server/geo/city-outline.json`: the city's legal boundary, which runs through the water, made by `server/scripts/make_city_outline.py` from OpenStreetMap. The map greys out everything outside it.

If you change one, the script writes the site's copy too; check that both changed. After changing `boroughs.json`, also update the boroughs' boxes in `client/src/data/city.js`; a site test fails until they match.

The site is built in two parts, so that searching works before the map arrives: the main script, and the map (`CityMap.jsx` and MapLibre), a separate download. The browser fetches it once the still picture of the map has loaded, and runs it from the visitor's first action, or at once for a link that needs the live map. Nothing that `App.jsx` or the panel imports may import `maplibre-gl`, or it all goes back into the main script. `boroughs.json` is downloaded only when the score map or gap finder first opens.

## Tests

On GitHub, `.github/workflows/tests.yml` runs three jobs at once: the server's tests, the site's tests, and everything else for the site (format, lint, types, known holes in packages, and a build). Each part has a time budget (`.github/budget`): 30 s to set up a job, 60 s for each set of tests, and 5 s each for format, lint, and types. A job that goes over fails, even if its tests passed.

```bash
cd server
source .venv/bin/activate
pip install -r requirements-test.txt
pytest -n auto
```

`-n auto` runs them on every core. They run in a new random order each time, so a test that only passes after another one fails sooner or later. The first lines of the output have the seed; `pytest --randomly-seed=1234` repeats that order.

For the site:

```bash
cd client
bun run test
```

`bun run format` in `client/` formats the site's code (oxfmt, `client/.oxfmtrc.json`). The Tests workflow fails if it would change anything. `bun run lint` looks for mistakes (oxlint). Every rule is on except the ones listed in `client/.oxlintrc.json`. `bun run typecheck` checks the types that Bun can tell from the code and its JSDoc comments (`client/tsconfig.json`). Tests aren't checked yet. All three run on what you changed before each `git push` (`.githooks/pre-push`), once `bun install` has turned that on.

The server tests cover:

- Dijkstra on small made-up graphs, including the slower wheelchair speed and the extra minutes at corners without ramps
- the nearest-node index, checked against testing every node, and the search, checked against the original pure-Python Dijkstra on the city graph; saving and loading the NumPy file
- the walking area: block interiors filled, nothing drawn over the Hudson, Harlem Meer, or the Reservoir
- the five boroughs' land: test spots land in the right borough, and the rivers and New Jersey are left out; unnamed parks, cemeteries, and other outlines are called by their kind
- places and scoring, including custom weights, categories set to 0, and closed places; the NumPy place index, checked against checking every place
- opening hours at different times and days
- ranking a spot against its borough and the city with different weights, leaving out park squares
- the API routes, including bad `weights`, `at`, and `mode` values
- the rate limit and the shared area cache, with a stand-in for Redis
- `get_data.py`, with a local server standing in for GitHub: missing and changed files are downloaded, and a file that doesn't match its fingerprint is refused
- accounts: missing, forged, expired, and wrong-project tokens; people only seeing and deleting their own places; the two-tab profile conflict; deleting an account; each admin route refused to users; and the exact requests sent to Supabase, with a fake server in place of it
- unexpected errors: a crashing route answers with a plain message and a request id, keeps its security headers, and leaks nothing; bad input comes back as one sentence

The site tests share one page and run in random order; [AGENTS.md](../AGENTS.md) says what that asks of a test. `bun run test --sequence.seed=<seed>`, with the seed from the output, repeats an order.

The site tests (Vitest, with jsdom standing in for the browser) cover the 70-second timeout, retrying the shaded area once, readable messages for every kind of failure, the **Try again** button and its focus, the crash screens, decoding the grid files, and finding the borough a spot is in. `App.test.jsx` runs the whole page with a mock in place of the map. It checks that a shared link's settings are never saved to the browser or the account, that old links still open with the visitor's own settings, and that wheelchair mode is in a link only when its box is ticked. `App.loading.test.jsx` checks that searching works while the map downloads and when it can't be downloaded. `scripts/site.test.mjs` builds the site and checks what a crawler gets: each page's title, description, and canonical address, and that the sitemap lists exactly the pages there are. It counts every square in the grid files again and compares that with each figure on the pages, and it compares the weights with `server/scoring.py`. It also checks that the structured data (JSON-LD) says only what each page shows. `bun run test` copies the grid files in first, as the build does.

`chaos/` tests what neither can: the whole site in Docker with its dependencies killed, slowed, or answering nonsense. It isn't part of the GitHub Actions tests. See [chaos/README.md](../chaos/README.md).

## Deploy (Render, free plan)

`render.yaml` defines three services, created together in the Render dashboard under **New > Blueprint**:

- **nyc-15min-api**: the FastAPI server. 512 MB of memory and 0.1 CPU. Its build downloads the map data release named in `server/data-release.json`. It sleeps after 15 minutes without visits; the site shows "Starting up. This can take up to a minute…" while it starts again. A free cron-job.org job loads `/api/health` every 10 minutes from 7 am to 1 am New York time, so it stays awake while the city is up and sleeps overnight. That uses about 560 of Render's 750 free instance hours a month.
- **nyc-15min**: the built React site, served as static files. Always on. Its address is https://www.nyc15min.com; https://nyc15min.com redirects there, and https://nyc-15min.onrender.com still works.
- **nyc-15min-limits**: a free Key Value (Redis-compatible) instance for rate-limit counts and saved walking areas, reachable only from the API. When its 25 MB fill up, it drops the least recently used keys.

Set these in each service's **Environment** page:

| Service | Variable | Value |
| --- | --- | --- |
| nyc-15min-api | `ALLOWED_ORIGINS` | Every address the site is served from, comma-separated: `https://www.nyc15min.com,https://nyc15min.com,https://nyc-15min.onrender.com` |
| nyc-15min-api | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | From Supabase's **Project Settings > API Keys** (accounts) |
| nyc-15min-api | `ADMIN_USER_IDS` | Comma-separated Supabase user ids |
| nyc-15min-api | `GH_REFRESH_TOKEN` | A fine-grained GitHub token with Actions read and write on this repo |
| nyc-15min-api | `NTFY_TOPIC` | A long random ntfy topic for traffic alerts; anyone who knows it can read them |
| nyc-15min-api | `NTFY_TOKEN` | An ntfy.sh access token (**Account > Access tokens**). Without it, ntfy.sh can refuse alerts with 429, because Render's free instances share their outbound IP |
| nyc-15min-api | `RESEND_API_KEY`, `ALERT_EMAIL_TO` | A Resend API key with sending access, and the address that gets alert emails. Each alert is emailed as plain text from `alerts@nyc15min.com`, so nyc15min.com must be a verified domain in Resend. Without both, alerts go only to ntfy |
| nyc-15min-api | `CF_PROXY_SECRET` | The random value Cloudflare's Transform Rule adds as `X-Proxy-Secret` (see The domain) |
| nyc-15min | `VITE_API_URL` | The API's address: `https://api.nyc15min.com` |
| nyc-15min | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | From the same Supabase page; the publishable key is public by design |

Vite builds `VITE_API_URL` into the site, so changing it needs a new deploy of the site. When a change touches both the API and the site, wait for the API to finish deploying before testing, since the site finishes first.

On the live site, Stadia Maps allows tiles by checking the site's domain, which you register under **Authentication Configuration** in the Stadia dashboard. No key is shipped to the browser.

### The domain

nyc15min.com is registered with Cloudflare, which also runs its DNS. Two CNAME records point it at the site, both set to **DNS only** (grey cloud), so Render can verify the domain and issue its HTTPS certificate:

| Name | Target |
| --- | --- |
| `www` | `nyc-15min.onrender.com` |
| `@` | `nyc-15min.onrender.com` (Cloudflare flattens this to an address) |

The API is at https://api.nyc15min.com, a third CNAME, `api` → `nyc-15min-api.onrender.com`. Unlike the site's records it's **Proxied** (orange cloud), so Cloudflare's bot and rate-limit settings apply to it. To set it up again:

1. The domain is listed under the API's `domains` in `render.yaml` (a Blueprint-managed service has no Custom Domains section in the dashboard), so Render adds it when the Blueprint syncs.
2. Add the CNAME as **DNS only**, click **Verify** in Render, and wait for the certificate.
3. Set SSL/TLS > Overview to **Full**, then switch the record to **Proxied**.
4. Under **Rules > Transform Rules > Modify Request Header**, add a rule for requests where the hostname equals `api.nyc15min.com` that sets the static header `X-Proxy-Secret` to a long random value, and set the same value as `CF_PROXY_SECRET` on the API. Without it the API can't tell the visitor's address from Cloudflare's.

The API still answers at https://nyc-15min-api.onrender.com, where none of Cloudflare's settings apply; its own rate limits cover both addresses.

Adding another address for the site takes four places: Render (the site's **Custom Domains**), the API's `ALLOWED_ORIGINS`, Stadia's **Authentication Configuration**, and Supabase's **Redirect URLs**. Missing the API gives "Can't connect"; missing Stadia gives "401 Invalid Authentication" map tiles.

[Back to the README](../README.md)
