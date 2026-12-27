# Faults found by the chaos test

Found on commit 2b4dce5 in the sandbox described in [README.md](README.md). Each one was reproduced at least twice. Line numbers are that commit's.

S1: data loss, a security failure, or the whole site down. S2: a main feature broken, or no recovery without a restart or a reload. S3: slow, or a wrong or missing message. S4: cosmetic, or log noise.

| ID | Severity | Component | Fault injected | Expected | Observed | Root cause | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | S1 | API | 50 requests waiting on a Supabase that hangs | Searches and `/api/health` carry on | The whole API stops. Waiting on the keys: `/api/health` and searches got no answer in 90 s. Waiting on the tables: `/api/health` took 9.6 s. Render restarts an API whose health check fails, and the new one has no keys saved, so it stalls again | Every route runs in one pool of 40 threads. The key download waits up to 30 s (`auth.py:39`), a table call 10 s (`store.py:95`), and nothing limits how many wait at once (`accounts.py:76`, `accounts.py:103`) | Fixed |
| F02 | S1 | API | A map data file cut to 50 KB | The API starts without that file | It doesn't start, for any of the 7 files tried, the ramps and one borough's grid included | `lifespan` allows for a missing file, not a damaged one (`main.py:112` to `main.py:157`) | Fixed |
| F03 | S2 | Redis | A saved area that isn't gzip, is cut short, or isn't an area | It's drawn again and replaced | 500 for everyone who picks that spot, for up to 30 days. A value that is JSON but no area is served as it is (and see F11) | The value is decoded outside the `try` and not checked (`shared_cache.py:53`) | Fixed |
| F04 | S2 | Sign-in | The key download fails just after the API starts | 503: it can't tell whether the token is good | 401 when it's refused, answers 500, hangs, or has no keys, and 500 when it's cut short, reset, or not JSON. On the 401 the site refreshes the token, gets another 401, and signs the visitor out | Every `PyJWTError` is a 401, a failed download included (`auth.py:61`). Other errors aren't caught. `useAccount.js:63` then signs out | Fixed |
| F05 | S2 | Sign-in | HS256 tokens, and `/auth/v1/user` answers 500 or 429, answers garbage, or is down | 503 | 401 "Your session expired" for 500 and 429, 401 when it's down, 500 for garbage | Anything but a 200 counts as an expired session (`auth.py:74`), an outage is an `AuthError` too (`auth.py:72`), and the answer isn't checked (`auth.py:76`) | Fixed |
| F06 | S2 | Accounts | Supabase answers 200 with a page, or with JSON of another shape | A plain 503 | 500 on every accounts route for a page. For other JSON, saved places come back as `{"message": …}`, which isn't a list, and removing a place reports success | `store.py` trusts the body: `store.py:122`, `134`, `143`, `151`, `176` | Fixed |
| F07 | S2 | Accounts | Supabase answers 409 where no conflict is expected | A plain 503 | Deleting the account answers 204, so the site says "Your account and its data were deleted" when nothing was | `_request` lets a 409 through for every call, though only the first save of a profile expects one (`store.py:103`) | Fixed |
| F08 | S2 | Sign-in | Pressing Sign out while Supabase is down | This browser is signed out | Nothing happens and nothing is said. After a reload the visitor is still signed in, which matters on a shared computer | `signOut()` asks Supabase to end every session, and keeps this one if it can't; the error is dropped (`useAccount.js:95`) | Fixed |
| F09 | S2 | Accounts | Saved places and needs can't be loaded | The panel says so, and loads them once Supabase is back | "Saved places 0. Nothing saved yet." They never load without a reload, and changes to the needs aren't saved for the rest of the visit | A failed load is ignored and not repeated (`useAccountData.js:44`, `useAccountData.js:51`) | Fixed |
| F10 | S2 | Search | `/api/places` answers 200 with garbage | The search says the answer was no good, with Try again | `{}` crashes the panel, search box included, until a reload. A page or `null` gives "Can't reach the server. Check your connection" | The answer goes to the panel unchecked (`App.jsx:405`), and every error is called a connection problem (`App.jsx:441`) | Fixed |
| F11 | S2 | Map | `/api/area` answers 200 with something that isn't an area | The score stays, and the panel says the area couldn't be drawn | The map crashes until a reload. A body of `null` gives a ring that pulses for good | The geometry goes to the map unchecked (`area.js:19`, `App.jsx:474`) | Fixed |
| F12 | S3 | Redis | Redis accepts connections and never answers | One slow search, then normal speed | Every search is about 1 s slower for the score and 2 s for the area, for as long as it lasts. The admin page takes 4.6 s | Nothing remembers that Redis is down: 2 calls for `/api/places`, 4 for `/api/area`, 9 for the admin page, 0.5 s each (`main.py:398`) | Fixed |
| F13 | S3 | Accounts | Supabase saves a place, but its answer is lost | Pressing Save again leaves one copy | Two copies | Each try is a new row (`store.py:125`) | Fixed |
| F14 | S3 | Accounts | Supabase deletes the account, but its answer is lost | Deleting again finishes | Every later try is a 503, and the visitor stays signed in to an account that's gone | "No such user" counts as a failure (`store.py:185`) | Fixed |
| F15 | S3 | Sign-in | A token is refused while Supabase sign-in is down, so it can't be refreshed | It says it couldn't check the sign-in | "Your session expired. Sign in again", which can't work, and isn't true | A refresh that failed is taken for one that was refused (`useAccount.js:62`) | Fixed |
| F16 | S3 | Panel | The API is down when the page opens, then comes back | The message goes by itself | "Can't connect" stays until Try again is pressed or a search is made | The health check runs once (`App.jsx:189`) | Fixed |
| F17 | S3 | Address search | GeoSearch never answers | It says address search isn't working | "Searching…" for good | No time limit (`geosearch.js:13`) | Fixed |
| F18 | S3 | Sign-in | Supabase never answers a sign-in | The dialog says so | "Please wait…" for good, with the button disabled | The Supabase client has no time limit (`supabase.js:26`) | Fixed |
| F19 | S3 | Accounts | A change to the needs can't be saved | The panel says so and saves it later | Nothing is said, and nothing is saved until the next change | Any answer but 200 and 409 is ignored, and so is an error (`useAccountData.js:77`) | Fixed |
| F20 | S3 | Accounts | A change to the needs is saved, but the answer is lost | The next change is saved as usual | The next change is undone, with "Your needs were changed in another tab or device" | The 409 that follows is taken for another tab's save, though the profile is the one this tab sent (`useAccountData.js:72`) | Fixed |
| F21 | S3 | Score map | A grid file or the boroughs' outlines never arrive | It says so, with Try again | An empty map and no message | No time limit (`grid.js:41`, `grid.js:51`, `land.js:17`) | Fixed |
| F22 | S3 | Sign-in | Supabase answers a sign-in with an error page, an empty error, or a 429 | A plain message | `{}`, or `Unexpected token '<', "<html>" is not valid JSON`, or for a 429 "Too many emails sent. Try again in an hour" | Supabase's text is shown as it is (`account/errors.js:13`), and every 429 is taken for the email limit (`account/errors.js:9`) | Fixed |
| F23 | S3 | Sign-in | The sign-in script fails to download once | Trying again works, or it says what will | It never works again in that tab, and the message blames the connection. Firefox shows the script's address | Browsers remember a script that failed (seen in Chromium and Firefox), so calling `import()` again can't help (`supabase.js:32`) | Fixed (needs a reload) |
| F24 | S3 | Admin | "Start data refresh" while the API is down | It says it couldn't start | Nothing is said; an uncaught error in the console | `startRefresh` has no `catch` (`AdminPanel.jsx:35`) | Fixed |
| F25 | S4 | Score map | A grid file holds garbage | It says so in words | `Unexpected token '<', "<html>" is not valid JSON`, or "Check your connection" for `{}` | The parser's own message is shown (`grid.js:53`, `useGrid.js:30`) | Fixed |
| F26 | S4 | API | `waterways.json` is missing at startup | The log says so, as for the other files | Nothing is logged, and rivers lose their names | No `else` (`main.py:127`) | Fixed |
| F27 | S4 | API | `walk_graph.npz` is missing at startup | A 503 a visitor can read | "Walking graph not built yet. Run: python scripts/build_graph.py" | The message was written for a developer (`main.py:300`) | Fixed |

## Fixes, before and after

"Before" and "after" come from the same experiment, on the code before and after the fix.

| ID | Fix | Commit | Before | After |
| --- | --- | --- | --- | --- |
| F01 | `/api/health` no longer needs a thread. At most 10 requests wait on Supabase's tables and 10 on sign-in; the rest get a 503. Keys time out after 10 s, and after a failure aren't asked for again for 5 s | d914d69 | `/api/health` 90,092 and 90,091 ms, no answer; `/api/places` and `/api/area` the same. With the keys known: `/api/health` 9,645 and 9,659 ms, the last 503 after 20.1 s | `/api/health` 4 and 3 ms, searches under 80 ms, all stuck requests ended as 503 within 10.1 s |
| F02 | A file that can't be read is treated as missing, and named in the log. A damaged grid file turns off the ranking, because a city rank can't leave out a borough | e67de6f | `ERROR: Application startup failed. Exiting.` for walk_graph, amenities, parks, water, waterways, ramps, and grid-bronx, both times | Starts without each of the 7; `Couldn't read water.json, starting without it: …` |
| F03 | Decoding is inside the `try`, the value has to be an area, and a bad one is drawn again and replaced | 9581016 | `500 in 26 ms`, again `500 in 15 ms`, and the 8 bad bytes still there. The third: `200 {"area":"hello"}` | 200 in 26 to 28 ms, then 4 to 5 ms; 8 bad bytes replaced by 2,520 |
| F04 | Not having the keys is an `AuthUnavailable`, answered with a 503. A bad token is still a 401 | cf865ef | `401 {"detail":"Sign in again to continue."}` for a valid token (after 30,048 ms when it hangs); browser: `signed in: False; Your session expired.` | 503 in all 7 cases, a made-up token 401; still signed in; back 5 s after the keys were |
| F05 | Only a 401 or 403 from Supabase means the session is over; anything else but a readable 200 is a 503 | 76135d1 | 500: `401 Your session expired`; 429: the same; `<html>`: 500; refused: `401 Couldn't check your sign-in` | 503 in all 5 cases; Supabase's own 401 is still a 401 |
| F06 | Answers have to be rows with the right columns | 8c3e6ab | 6 unhandled 500s per turn; `200 {"places":{"message":"maintenance"}}`; DELETE `204` with nothing removed | 503 on every accounts route, no unhandled 500s |
| F07 | A 409 counts only where the caller expects one | ed11b67 | `DELETE /api/account: 204 in 54 ms` with the row still there | 503 everywhere, the delete included |
| F08 | If Supabase can't be told, this browser forgets the session, and a message says other devices may still be signed in | cdcf528 | `signed in: True` 10 s after pressing it, and after a reload | Signed out in 0.1 s, and after a reload |
| F09 | Says the list isn't loaded, tries again every 15 s, and keeps needs changed in the meantime | efd7ddb | `Saved places 0 Nothing saved yet.`; not loaded 60 s after Supabase was back | `not loaded`; loaded by itself 12.1 s after Supabase was back |
| F10 | The answer has to have a score and places in it. The same for comparing spots | b639c62 | `The panel stopped working` for `{}` | `Something went wrong on our side (unreadable answer)`, with Try again, for all 3 |
| F11 | The area has to be a polygon, or it counts as a failed request | e793a05 | `The map stopped working` for `{"area": "hello"}` and `{"area": null}` | `Couldn't draw the walking area. The score is still correct.` for all 4 |
| F12 | After a failure Redis is left alone for 5 s, then one request tries it | 09ccd8f | `/api/places` 1,021 ms (12 ms without the fault), `/api/area` 2,060 ms (47 ms), `/api/admin/usage` 4,611 ms | First search 508 ms, then 8 and 19 ms; admin page 569 ms |
| F13 | The browser makes the place's id and sends the same one again; a repeat gives back the saved place | 1baa7a9 | answers 503, 201; 2 rows | answers 503, 201; 1 row |
| F14 | Supabase's "no such user" counts as done | 8717ebd | answers 503, 503; already deleted | answers 503, 204 |
| F15 | Only a refused refresh signs out. A failed one is a "Couldn't check your sign-in" | 548fd14 | `Your session expired. Sign in again to continue.` with the session intact | That message, still signed in; a session that really expired still signs out |
| F16 | The check is repeated every 15 s until it works, then stops | 63e0508 | still showing 60 s after the API was back | Gone 14.8 s after the API was back |
| F17 | Gives up after 8 s | 8bf1fdf | still `Searching…` after 60 s | `Address search isn't working right now` after 8.4 s |
| F18 | Requests to Supabase from the browser give up after 15 s | 6544cd1 | still `Please wait…` after 60 s | `took too long to answer` after 15.2 s |
| F19 | Says so, and tries again every 15 s | 4a041d6 | no message; not saved 60 s after Supabase was back | Message shown; saved 15.8 s after Supabase was back, and the message went |
| F20 | A 409 with needs this tab sent itself, and got no answer for, is its own save | fb8354c | chose Student, shows Retiree | Student stays; no message |
| F21 | Gives up after 30 s | 6670c59 | no message after 60 s | `The map data took too long to load`, with Try again, after 30.5 and 30.0 s |
| F22 | Every failure on Supabase's side gets one plain sentence, and too many tries has its own | fddcb78 | `{}`, `Unexpected token …`, `Too many emails sent. Try again in an hour.` | `The sign-in service isn't working right now`; `Too many tries. Wait a few minutes, then try again.` |
| F23 | The message says to reload. The script still can't be fetched again without one | 853f986 | same message on every later try, with no request sent | `Sign-in couldn't be loaded. Check your connection, then reload the page.`; works after a reload |
| F24 | Catches it and says so | 2d1c199 | uncaught `Failed to fetch` | `Couldn't reach the server. Try again in a minute.` |
| F25 | The file is checked when it's read | 5961b5a | `Unexpected token …`, `Can't reach the server. Check your connection…` | `The map data couldn't be read. Try again in a minute.` for both |
| F26 | Logs it like the others | 35a3767 | no line in the log names it | `No waterways file at …` |
| F27 | A message for visitors; the log still names the script | dff70b0 | `Walking graph not built yet. Run: python scripts/build_graph.py`, in the panel | `Searching isn't available right now. Try again later.` |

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
Seen: `{}`, `Unexpected token …`, `Too many emails sent. Try again in an hour.`.

**F23** `python3 chaos/experiments.py script-signin-fails`  
Seen: same message on every later try, with no request sent.

**F24** `python3 chaos/experiments.py admin-refresh-api-down`  
Seen: uncaught `Failed to fetch`.

**F25** `python3 chaos/experiments.py grid-garbage`  
Seen: `Unexpected token …`, `Can't reach the server. Check your connection…`.

**F26** `python3 chaos/experiments.py data-missing`  
Seen: no line in the log names it.

**F27** `python3 chaos/experiments.py data-missing`  
Seen: `Walking graph not built yet. Run: python scripts/build_graph.py`, in the panel.

## Experiments that passed

These met their expectation both times on the original code, and still do. All 73 experiments pass on the fixed code. `script-signin-fails` (F23) had its expectation changed along with the fix, from "trying again works" to "it says to reload, and that works".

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

## Random kills, steady traffic

`python3 chaos/monkey_run.py --seed 15 --duration 900`, on the original code and on the fixed code. The seed gives both the same choices.

| Check | Original | Fixed |
| --- | --- | --- |
| No unhandled 500s | 0 | 0 answers, 0 in the log |
| No wrongful sign-outs | 0 | 0 |
| Healthy within 60 s of each of 7 API restarts | 2.0 to 4.8 s | 2.9, 2.5, 2.7, 2.0, 2.2, 2.2, 1.8 s |
| Searches never fail while the API is up | 0 of 1,291 failed | 0 of 1295 failed |
| Slowest search while the API is up | 93 ms | 518 ms |
| Slowest answer while the API is up | under 15 s | save 565 ms |

The last check was changed. It first counted every request, and two runs on the fixed code failed it with one answer each, after 19.5 and 19.6 s. A request sent within about 0.15 s of the API's container being killed isn't refused: the computer keeps trying to connect until the container is back. The original code gives the same 19.6 s when requests are sent at that moment on purpose. So this check now leaves out the time the API is dead, like the two above it.

## Response times with nothing broken

p95 in ms, the median of 3 runs of 150 requests each. The original and the fixed code took turns on the same machine.

| | Original | Fixed |
| --- | --- | --- |
| `/api/health` | 1.7 | 1.5 |
| `/api/places`, uncached | 8.0 | 8.0 |
| `/api/places`, cached | 6.2 | 6.1 |
| `/api/area`, uncached | 28.0 | 27.5 |
| `/api/area`, cached | 4.6 | 4.7 |

p50 in ms, original and fixed: health 1.4 and 1.3; places 6.6 and 6.7 uncached, 4.9 and 4.9 cached; area 23.6 and 23.8 uncached, 3.7 and 3.7 cached.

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
