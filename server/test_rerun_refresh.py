"""Tests for scripts/rerun_refresh.py, with answers shaped like GitHub's."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent / "scripts"))
from rerun_refresh import DOWNLOADS, why_rerun  # noqa: E402

REFRESH = Path(__file__).parent.parent / ".github" / "workflows" / "refresh-data.yml"

EXIT_1 = "Process completed with exit code 1."
OUT_OF_TIME = "The job has exceeded the maximum execution time of 5h30m0s"
STOPPED = "The run was canceled by @someone."
CANCELED = "The operation was canceled."


def ended(step, step_conclusion, job_conclusion, *messages, attempt=1):
    """What why_rerun says about a job that ended at this step."""
    steps = [
        {"name": "Install", "conclusion": "success"},
        {"name": step, "conclusion": step_conclusion},
        {"name": "Delete old data releases", "conclusion": "skipped"},
    ]
    job = {"run_attempt": attempt, "conclusion": job_conclusion, "steps": steps}
    return why_rerun(job, [{"message": m} for m in messages])


@pytest.mark.parametrize("step", sorted(DOWNLOADS))
def test_reruns_a_failed_download_twice(step):
    assert step in ended(step, "failure", "failure", EXIT_1)
    assert step in ended(step, "failure", "failure", EXIT_1, attempt=2)
    assert ended(step, "failure", "failure", EXIT_1, attempt=3) is None


def test_reruns_a_download_that_reached_its_own_limit():
    message = "The action 'Download places' has timed out after 30 minutes."
    assert ended("Download places", "failure", "failure", message)


def test_reruns_a_job_that_ran_out_of_time_twice():
    assert ended("Download places", "cancelled", "cancelled", OUT_OF_TIME, CANCELED)
    assert ended("Download places", "cancelled", "cancelled", OUT_OF_TIME, CANCELED, attempt=3) is None


@pytest.mark.parametrize("step_conclusion", ["cancelled", "failure"])
def test_leaves_a_run_that_a_person_stopped(step_conclusion):
    assert ended("Download places", step_conclusion, "cancelled", STOPPED, CANCELED) is None


@pytest.mark.parametrize("step", ["Check the new data", "Run the server's tests", "Score the city grid"])
def test_leaves_other_failures(step):
    assert ended(step, "failure", "failure", EXIT_1) is None


def test_knows_the_refresh_by_its_step_names():
    steps = REFRESH.read_text()
    for name in DOWNLOADS:
        assert f"- name: {name}\n" in steps
