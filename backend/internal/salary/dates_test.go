


package salary

import (
	"testing"
	"time"
)

func TestNextExpectedDate(t *testing.T) {
	lagos, _ := time.LoadLocation("Africa/Lagos")
	at := func(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 14, 30, 0, 0, lagos) }

	cases := []struct {
		name string
		day  int
		now  time.Time
		want string
	}{
		{"later this month", 25, at(2026, 12, 11), "2026-12-25"},
		{"already passed, so next month and next year", 5, at(2026, 12, 11), "2027-01-05"},
		{"today counts", 11, at(2026, 12, 11), "2026-12-11"},
		{"31st in February uses the 28th", 31, at(2027, 2, 1), "2027-02-28"},
		{"31st in a leap-year February uses the 29th", 31, at(2028, 2, 1), "2028-02-29"},
		{"30th, asked on 31 Jan, gives end of February", 30, at(2027, 1, 31), "2027-02-28"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := NextExpectedDate(tc.day, tc.now).Format("2006-01-02")
			if got != tc.want {
				t.Fatalf("got %s, want %s", got, tc.want)
			}
		})
	}
}