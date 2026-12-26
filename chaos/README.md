# Chaos test

Breaks one thing at a time in a copy of the site that runs on your computer, and checks that the rest keeps working, that the site says what's wrong, and that it recovers by itself. What it found is in [FAULTS.md](FAULTS.md).

Nothing here touches the live site or any real service. The sandbox's Docker network has no way out (`internal: true`), and every run first checks that the API's container can't reach the internet, and stops if it can. The map tiles and address search are stood in for by the test's own browser. The keys and accounts are made up, and `.env` files are never read.

## Set up

You need Docker on this computer (a remote `DOCKER_HOST` or context is refused), Python 3.10 or newer, and about 6 GB of disk. From the project's folder:

```bash
docker compose -f chaos/docker-compose.yml build
docker pull redis:7.4-alpine
docker pull ghcr.io/shopify/toxiproxy:2.12.0
```

This needs the internet, for packages and the map data. After changing the server or the site, build again. The files in `chaos/` are read as they are, apart from `fake_supabase.py`.

## Run

```bash
python3 chaos/experiments.py                                  # every experiment, about 7 minutes
python3 chaos/experiments.py redis-hangs jwks-down --repeat 2 # some of them, twice
python3 chaos/monkey_run.py --seed 15 --duration 900          # random kills under steady traffic
python3 chaos/latency.py                                      # p50 and p95 with nothing broken
```

Each command starts its own sandbox and takes it down when it's done. `experiments.py` runs up to 11 at once, which takes about 6 GB of memory; name a few experiments, or a `--group`, on a smaller computer. Run `latency.py` with nothing else going on.

Results are printed, and saved in `chaos/results/` (ignored by git) with the API's log.

## Tear down

Only needed if a run was stopped halfway, or to get the disk space back:

```bash
docker ps -aq --filter name=nyc15min-chaos | xargs -r docker rm -f
docker network ls -q --filter name=nyc15min-chaos | xargs -r docker network rm
docker images -q 'nyc15min-chaos-*' | xargs -r docker rmi -f
```

## What's here

| File | What it does |
| --- | --- |
| `docker-compose.yml`, `Dockerfile`, `Caddyfile` | The API (512 MB, as on Render), Redis (25 MB), the built site, the stand-in for Supabase, Toxiproxy, and the test driver |
| `fake_supabase.py` | Stands in for Supabase: signs tokens, serves its keys, keeps the tables. Can be told to fail |
| `toxiproxy.json` | The proxies between the API, Redis, and Supabase, where connections are cut, slowed, and hung |
| `sandbox.py`, `agent.py` | Start and stop a sandbox, break things in it, and send requests from inside it |
| `experiments.py`, `browser.py` | The experiments, and the ones that need a browser |
| `monkey.py` | Kills random containers labelled `chaos=nyc15min` and starts them again |
| `monkey_run.py`, `latency.py` | The monkey with traffic and a verdict; response times |
