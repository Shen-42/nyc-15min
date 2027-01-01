"""Decide whether a failed data refresh should run again, for rerun-refresh.yml.

    python scripts/rerun_refresh.py jobs.json annotations.json

The files are GitHub's answers about one attempt: its jobs, and the
annotations of its only job. Prints why to run it again, or nothing if it
shouldn't.
"""

import json
import sys
from pathlib import Path

MAX_ATTEMPTS = 3

# The steps in refresh-data.yml that fail when another server is down or slow.
# The first and last don't use Overpass. They're quick to repeat, since an
# attempt starts with what the one before got from Overpass.
DOWNLOADS = {
    "Get the current data",
    "Download the walking graph (if rebuilding everything), lakes and ponds",
    "Download places",
    "Download curb ramps",
}

# A job that runs out of time ends as "cancelled", as if a person had stopped
# it. Only this annotation tells them apart.
OUT_OF_TIME = "The job has exceeded the maximum execution time"


def why_rerun(job, annotations):
    if job["run_attempt"] >= MAX_ATTEMPTS:
        return None
    if any(a["message"].startswith(OUT_OF_TIME) for a in annotations):
        return "the job ran out of time"
    # A step that reaches its own limit counts as failed. If a person stops
    # the job after that, the job is "cancelled" and stays stopped.
    if job["conclusion"] == "failure":
        for step in job["steps"]:
            if step["conclusion"] == "failure" and step["name"] in DOWNLOADS:
                return f'"{step["name"]}" failed'
    return None


if __name__ == "__main__":
    jobs, annotations = (json.loads(Path(p).read_text()) for p in sys.argv[1:])
    print(why_rerun(jobs["jobs"][0], annotations) or "")
