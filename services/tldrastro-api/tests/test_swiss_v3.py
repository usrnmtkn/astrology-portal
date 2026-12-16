"""Direct pinned Swiss regressions. No birth or customer data."""
import math
from datetime import datetime

import swisseph as swe


def test_swiss_v3_coverage_and_january_moon_continuity():
    assert swe.version == "3.01.01"
    for stamp in ("1800-01-01T00:00:00+00:00", "2399-12-31T23:59:59+00:00"):
        jd = datetime.fromisoformat(stamp).timestamp() / 86400 + 2440587.5
        for body in (*range(10), swe.TRUE_NODE, swe.OSCU_APOG, swe.CHIRON):
            position, flags = swe.calc_ut(jd, body, swe.FLG_SWIEPH | swe.FLG_SPEED)
            assert flags & 7 == 2 and all(map(math.isfinite, position))
    for year, stamp in [(2026, 226), (2027, 227)]:
        tt = 2378495.580455287 + stamp * 365.259631152438
        ut = tt - swe.deltat(tt - swe.deltat(tt))
        assert swe.revjul(ut)[0] == year
        jd = [ut + seconds / 86400 for seconds in (-3, 0.5, 4)]
        positions = [swe.calc_ut(t, swe.MOON, swe.FLG_SWIEPH)[0][0] for t in jd]
        prediction = positions[0] + (positions[2]-positions[0]) * (jd[1]-jd[0]) / (jd[2]-jd[0])
        assert abs(positions[1]-prediction) * 3600 < 0.0001
