# Faults found by the chaos test

Found on commit 2b4dce5 in the sandbox described in [README.md](README.md). Each one was reproduced at least twice. Line numbers are that commit's.

S1: data loss, a security failure, or the whole site down. S2: a main feature broken, or no recovery without a restart or a reload. S3: slow, or a wrong or missing message. S4: cosmetic, or log noise.

| ID | Severity | Component | Fault injected | Expected | Observed | Root cause |
| --- | --- | --- | --- | --- | --- | --- |
| F01 | S1 | API | 50 requests waiting on a Supabase that hangs | Searches and `/api/health` carry on | The whole API stops. Waiting on the keys: `/api/health` and searches got no answer in 90 s. Waiting on the tables: `/api/health` took 9.6 s. Render restarts an API whose health check fails, and the new one has no keys saved, so it stalls again | Every route runs in one pool of 40 threads. The key download waits up to 30 s (`auth.py:39`), a table call 10 s (`store.py:95`), and nothing limits how many wait at once (`accounts.py:76`, `accounts.py:103`) |
| F02 | S1 | API | A map data file cut to 50 KB | The API starts without that file | It doesn't start, for any of the 7 files tried, the ramps and one borough's grid included | `lifespan` allows for a missing file, not a damaged one (`main.py:112` to `main.py:157`) |
| F03 | S2 | Redis | A saved area that isn't gzip, is cut short, or isn't an area | It's drawn again and replaced | 500 for everyone who picks that spot, for up to 30 days. A value that is JSON but no area is served as it is (and see F11) | The value is decoded outside the `try` and not checked (`shared_cache.py:53`) |
| F04 | S2 | Sign-in | The key download fails just after the API starts | 503: it can't tell whether the token is good | 401 when it's refused, answers 500, hangs, or has no keys, and 500 when it's cut short, reset, or not JSON. On the 401 the site refreshes the token, gets another 401, and signs the visitor out | Every `PyJWTError` is a 401, a failed download included (`auth.py:61`). Other errors aren't caught. `useAccount.js:63` then signs out |
| F05 | S2 | Sign-in | HS256 tokens, and `/auth/v1/user` answers 500 or 429, answers garbage, or is down | 503 | 401 "Your session expired" for 500 and 429, 401 when it's down, 500 for garbage | Anything but a 200 counts as an expired session (`auth.py:74`), an outage is an `AuthError` too (`auth.py:72`), and the answer isn't checked (`auth.py:76`) |
| F06 | S2 | Accounts | Supabase answers 200 with a page, or with JSON of another shape | A plain 503 | 500 on every accounts route for a page. For other JSON, saved places come back as `{"message": …}`, which isn't a list, and removing a place reports success | `store.py` trusts the body: `store.py:122`, `134`, `143`, `151`, `176` |
| F07 | S2 | Accounts | Supabase answers 409 where no conflict is expected | A plain 503 | Deleting the account answers 204, so the site says "Your account and its data were deleted" when nothing was | `_request` lets a 409 through for every call, though only the first save of a profile expects one (`store.py:103`) |
| F08 | S2 | Sign-in | Pressing Sign out while Supabase is down | This browser is signed out | Nothing happens and nothing is said. After a reload the visitor is still signed in, which matters on a shared computer | `signOut()` asks Supabase to end every session, and keeps this one if it can't; the error is dropped (`useAccount.js:95`) |
| F09 | S2 | Accounts | Saved places and needs can't be loaded | The panel says so, and loads them once Supabase is back | "Saved places 0. Nothing saved yet." They never load without a reload, and changes to the needs aren't saved for the rest of the visit | A failed load is ignored and not repeated (`useAccountData.js:44`, `useAccountData.js:51`) |
| F10 | S2 | Search | `/api/places` answers 200 with garbage | The search says the answer was no good, with Try again | `{}` crashes the panel, search box included, until a reload. A page or `null` gives "Can't reach the server. Check your connection" | The answer goes to the panel unchecked (`App.jsx:405`), and every error is called a connection problem (`App.jsx:441`) |
| F11 | S2 | Map | `/api/area` answers 200 with something that isn't an area | The score stays, and the panel says the area couldn't be drawn | The map crashes until a reload. A body of `null` gives a ring that pulses for good | The geometry goes to the map unchecked (`area.js:19`, `App.jsx:474`) |
| F12 | S3 | Redis | Redis accepts connections and never answers | One slow search, then normal speed | Every search is about 1 s slower for the score and 2 s for the area, for as long as it lasts. The admin page takes 4.6 s | Nothing remembers that Redis is down: 2 calls for `/api/places`, 4 for `/api/area`, 9 for the admin page, 0.5 s each (`main.py:398`) |
| F13 | S3 | Accounts | Supabase saves a place, but its answer is lost | Pressing Save again leaves one copy | Two copies | Each try is a new row (`store.py:125`) |
| F14 | S3 | Accounts | Supabase deletes the account, but its answer is lost | Deleting again finishes | Every later try is a 503, and the visitor stays signed in to an account that's gone | "No such user" counts as a failure (`store.py:185`) |
| F15 | S3 | Sign-in | A token is refused while Supabase sign-in is down, so it can't be refreshed | It says it couldn't check the sign-in | "Your session expired. Sign in again", which can't work, and isn't true | A refresh that failed is taken for one that was refused (`useAccount.js:62`) |
| F16 | S3 | Panel | The API is down when the page opens, then comes back | The message goes by itself | "Can't connect" stays until Try again is pressed or a search is made | The health check runs once (`App.jsx:189`) |
| F17 | S3 | Address search | GeoSearch never answers | It says address search isn't working | "Searching…" for good | No time limit (`geosearch.js:13`) |
| F18 | S3 | Sign-in | Supabase never answers a sign-in | The dialog says so | "Please wait…" for good, with the button disabled | The Supabase client has no time limit (`supabase.js:26`) |
| F19 | S3 | Accounts | A change to the needs can't be saved | The panel says so and saves it later | Nothing is said, and nothing is saved until the next change | Any answer but 200 and 409 is ignored, and so is an error (`useAccountData.js:77`) |
| F20 | S3 | Accounts | A change to the needs is saved, but the answer is lost | The next change is saved as usual | The next change is undone, with "Your needs were changed in another tab or device" | The 409 that follows is taken for another tab's save, though the profile is the one this tab sent (`useAccountData.js:72`) |
| F21 | S3 | Score map | A grid file or the boroughs' outlines never arrive | It says so, with Try again | An empty map and no message | No time limit (`grid.js:41`, `grid.js:51`, `land.js:17`) |
| F22 | S3 | Sign-in | Supabase answers a sign-in with an error page, an empty error, or a 429 | A plain message | `{}`, or `Unexpected token '<', "<html>" is not valid JSON`, or for a 429 "Too many emails sent. Try again in an hour" | Supabase's text is shown as it is (`account/errors.js:13`), and every 429 is taken for the email limit (`account/errors.js:9`) |
| F23 | S3 | Sign-in | The sign-in script fails to download once | Trying again works, or it says what will | It never works again in that tab, and the message blames the connection. Firefox shows the script's address | Browsers remember a script that failed (seen in Chromium and Firefox), so calling `import()` again can't help (`supabase.js:32`) |
| F24 | S3 | Admin | "Start data refresh" while the API is down | It says it couldn't start | Nothing is said; an uncaught error in the console | `startRefresh` has no `catch` (`AdminPanel.jsx:35`) |
| F25 | S4 | Score map | A grid file holds garbage | It says so in words | `Unexpected token '<', "<html>" is not valid JSON`, or "Check your connection" for `{}` | The parser's own message is shown (`grid.js:53`, `useGrid.js:30`) |
| F26 | S4 | API | `waterways.json` is missing at startup | The log says so, as for the other files | Nothing is logged, and rivers lose their names | No `else` (`main.py:127`) |
| F27 | S4 | API | `walk_graph.npz` is missing at startup | A 503 a visitor can read | "Walking graph not built yet. Run: python scripts/build_graph.py" | The message was written for a developer (`main.py:300`) |

## Reproducing them

Build the images first ([README.md](README.md)). To see a fault again, check out 2b4dce5's `server/` and `client/` and build once more: `git checkout 2b4dce5 -- server client`.

**F01** `python3 chaos/experiments.py jwks-hangs-many supabase-hangs-many`  
Seen: `/api/health` 90,092 and 90,091 ms, no answer; `/api/places` and `/api/area` the same. With the keys known: `/api/health` 9,645 and 9,659 ms, the last 503 after 20.1 s.

**F02** `python3 chaos/experiments.py data-truncated`  
Seen: `ERROR: Application startup failed. Exiting.` for walk_graph, amenities, parks, water, waterways, ramps, and grid-bronx, both times.

**F03** `python3 chaos/experiments.py redis-corrupt-value redis-half-a-value redis-not-an-area`  
Seen: `500 in 26 ms`, again `500 in 15 ms`, and the 8 bad bytes still there. The third: `200 {"area":"hello"}`.

**F04** `python3 chaos/experiments.py jwks-down jwks-500 jwks-hangs jwks-empty jwks-bad-json jwks-cut-short jwks-resets signed-in-keys-down`  
Seen: `401 {"detail":"Sign in again to continue."}` for a valid token (after 30,048 ms when it hangs); browser: `signed in: False; Your session expired.`.

**F05** `python3 chaos/experiments.py old-tokens`  
Seen: 500: `401 Your session expired`; 429: the same; `<html>`: 500; refused: `401 Couldn't check your sign-in`.

**F06** `python3 chaos/experiments.py supabase-bad-json supabase-wrong-json`  
Seen: 6 unhandled 500s per turn; `200 {"places":{"message":"maintenance"}}`; DELETE `204` with nothing removed.

**F07** `python3 chaos/experiments.py supabase-409-everywhere`  
Seen: `DELETE /api/account: 204 in 54 ms` with the row still there.

**F08** `python3 chaos/experiments.py signed-in-sign-out-auth-down`  
Seen: `signed in: True` 10 s after pressing it, and after a reload.

**F09** `python3 chaos/experiments.py signed-in-places-down`  
Seen: `Saved places 0 Nothing saved yet.`; not loaded 60 s after Supabase was back.

**F10** `python3 chaos/experiments.py api-garbage`  
Seen: `The panel stopped working` for `{}`.

**F11** `python3 chaos/experiments.py area-garbage`  
Seen: `The map stopped working` for `{"area": "hello"}` and `{"area": null}`.

**F12** `python3 chaos/experiments.py redis-hangs redis-hangs-admin`  
Seen: `/api/places` 1,021 ms (12 ms without the fault), `/api/area` 2,060 ms (47 ms), `/api/admin/usage` 4,611 ms.

**F13** `python3 chaos/experiments.py lost-answer-save-place`  
Seen: answers 503, 201; 2 rows.

**F14** `python3 chaos/experiments.py lost-answer-delete-account`  
Seen: answers 503, 503; already deleted.

**F15** `python3 chaos/experiments.py signed-in-auth-down`  
Seen: `Your session expired. Sign in again to continue.` with the session intact.

**F16** `python3 chaos/experiments.py api-down`  
Seen: still showing 60 s after the API was back.

**F17** `python3 chaos/experiments.py geosearch-hangs`  
Seen: still `Searching…` after 60 s.

**F18** `python3 chaos/experiments.py signin-hangs`  
Seen: still `Please wait…` after 60 s.

**F19** `python3 chaos/experiments.py signed-in-needs-not-saved`  
Seen: no message; not saved 60 s after Supabase was back.

**F20** `python3 chaos/experiments.py signed-in-needs-lost-answer`  
Seen: chose Student, shows Retiree.

**F21** `python3 chaos/experiments.py grid-hangs outline-hangs`  
Seen: no message after 60 s.

**F22** `python3 chaos/experiments.py signin-down`  
Seen: the three texts on the left.

**F23** `python3 chaos/experiments.py script-signin-fails`  
Seen: same message on every later try, with no request sent.

**F24** `python3 chaos/experiments.py admin-refresh-api-down`  
Seen: uncaught `Failed to fetch`.

**F25** `python3 chaos/experiments.py grid-garbage`  
Seen: the two texts on the left.

**F26** `python3 chaos/experiments.py data-missing`  
Seen: no line in the log names it.

**F27** `python3 chaos/experiments.py data-missing`  
Seen: that text, in the panel.

## Experiments that passed

These met their expectation both times on the original code.

| Experiment | What was seen |
| --- | --- |
| `api-killed-idle`, `api-killed-mid-request`, `api-killed-starting` | Cut requests failed at once; healthy again within 60 s; the same requests then worked |
| `api-20-areas-at-once` | 20 uncached areas under the 512 MB limit: all 200, nothing killed |
| `cold-start-tenth-cpu` | Healthy within the 70 s the site waits for, at 0.1 CPU |
| `redis-killed`, `redis-refuses`, `redis-resets`, `redis-cut-short` | Searches carried on at normal speed, and Redis was used again afterwards |
| `redis-slow`, `redis-trickles` | 300 ms a call, and 1 KB/s: under 2 s a request |
| `redis-full`, `redis-emptied` | Old keys were dropped, areas were drawn and saved again |
| `redis-hangs-many-visitors` | 30 at once: all answered, `/api/health` under 1 s |
| `rate-limit` | 30 searches passed, the 31st was a 429 with `Retry-After` |
| `supabase-down`, `supabase-500`, `supabase-429`, `supabase-hangs`, `supabase-cut-short` | Plain 503s, still signed in, searches not affected |
| `lost-answer-remove-place` | Gone, and removing it again says so |
| `api-down-search`, `api-slow`, `offline-mid-search` | A clear message, and Try again worked |
| `reversed-answers` | The last click's score stayed |
| `geosearch-down`, `geosearch-garbage` | "Address search isn't working right now", and it worked again afterwards |
| `stadia-style-down`, `stadia-tiles-down`, `stadia-hangs`, `script-map-fails` | Searching carried on. The map says it needs a reload; see below |
| `grid-file-down` | A message, and Try again loaded it |
| `signed-in-reload-auth-down` | An expired session came back by itself |
| `signed-in-really-expired` | Signed out, and told why |

## By design, not counted

- The map doesn't come back by itself after Stadia or its script fails. The message says so and has a button to reload. A failed script can't be downloaded again without a reload (F23), and the map is made once per visit.
- With Redis down there is no rate limit. `rate_limit.py` chooses that on purpose, over refusing everyone.

## Unconfirmed

Nothing here was seen twice.

- Address search keeps the last list of suggestions until the new one arrives, so Enter pressed quickly while GeoSearch is slow could pick an old one. Seen once, by accident, in a test script.

## Not tested

- GitHub failing when an admin starts a refresh: that needs `GH_REFRESH_TOKEN`, which stayed unset. Only the API being down was tried.
- ntfy and Resend failing: also unset. They're sent from a background thread and their errors are logged.
- Render itself and Cloudflare: how long Render waits for `/api/health`, and what Cloudflare answers while the API is down.
- Safari. The browser scenarios ran in Chromium, with F23 checked in Firefox too.
