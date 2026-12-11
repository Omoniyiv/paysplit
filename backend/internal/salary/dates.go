


package salary

import "time"

// NextExpectedDate returns the next date (today or later) when salary is expected.
// A day that doesn't exist in a month (e.g. 31 in February) uses that month's last day.
func NextExpectedDate(day int, now time.Time) time.Time {
	loc := now.Location()
	y, m, d := now.Date()
	today := time.Date(y, m, d, 0, 0, 0, 0, loc)

	candidate := dayInMonth(y, m, day, loc)
	if candidate.Before(today) {
		candidate = dayInMonth(y, m+1, day, loc)
	}
	return candidate
}

func dayInMonth(y int, m time.Month, day int, loc *time.Location) time.Time {
	lastDay := time.Date(y, m+1, 0, 0, 0, 0, 0, loc).Day()
	if day > lastDay {
		day = lastDay
	}
	return time.Date(y, m, day, 0, 0, 0, 0, loc)
}