package activity

import (
	"testing"
	"time"
)

func TestPeriodBounds(t *testing.T) {
	lagos := time.FixedZone("WAT", 3600)
	now := time.Date(2026, 3, 15, 10, 0, 0, 0, lagos)
	day := func(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 0, 0, 0, 0, lagos) }

	cases := []struct {
		in, name string
		from, to time.Time
	}{
		{"", "this_month", day(2026, 3, 1), day(2026, 4, 1)},
		{"nonsense", "this_month", day(2026, 3, 1), day(2026, 4, 1)},
		{"last_month", "last_month", day(2026, 2, 1), day(2026, 3, 1)},
		{"last_3_months", "last_3_months", day(2026, 1, 1), day(2026, 4, 1)},
		{"this_year", "this_year", day(2026, 1, 1), day(2027, 1, 1)},
	}
	for _, c := range cases {
		name, from, to := periodBounds(c.in, now)
		if name != c.name || !from.Equal(c.from) || !to.Equal(c.to) {
			t.Errorf("%q: got %s %v..%v", c.in, name, from, to)
		}
	}
}
