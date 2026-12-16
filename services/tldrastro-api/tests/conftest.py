import os
import swisseph as swe

import pytest

from tldrastro_api.services.ephemeris import configure_swiss

PINNED_ENGINE = "3.01.01"


@pytest.fixture(autouse=True)
def configure_direct_engine():
    # Direct comparisons run in pytest's thread, separate from FastAPI workers.
    configure_swiss(swe, os.getenv("TLDR_ASTRO_EPHEMERIS_PATH"))

PORTABLE_EPHEMERIS_PROFILE = ["swiss"]


def _expected_engines():
    configured = os.getenv("TLDR_ASTRO_TEST_EPHEMERIS_ENGINES")
    if not configured:
        return PORTABLE_EPHEMERIS_PROFILE
    return sorted(engine.strip() for engine in configured.split(",") if engine.strip())


@pytest.fixture
def assert_known_ephemeris_profile():
    def assert_profile(metadata):
        provenance = metadata["ephemeris"]
        expected_engines = _expected_engines()

        assert swe.version == PINNED_ENGINE
        assert provenance["libraryVersion"] == PINNED_ENGINE
        assert provenance["actualEngines"] == expected_engines
        assert provenance["actualEngine"] == (
            expected_engines[0] if len(expected_engines) == 1 else "mixed"
        )
        assert provenance["fallback"] is (expected_engines != ["swiss"])

    return assert_profile
