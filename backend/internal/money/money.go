
package money

import (
	"fmt"
	"strconv"
	"strings"
)

// FormatNaira turns kobo into a human amount: 60000000 becomes "₦600,000.00".
func FormatNaira(kobo int64) string {
	sign := ""
	if kobo < 0 {
		sign, kobo = "-", -kobo
	}
	whole := strconv.FormatInt(kobo/100, 10)

	var b strings.Builder
	first := len(whole) % 3
	if first > 0 {
		b.WriteString(whole[:first])
	}
	for i := first; i < len(whole); i += 3 {
		if b.Len() > 0 {
			b.WriteByte(',')
		}
		b.WriteString(whole[i : i+3])
	}
	return fmt.Sprintf("%s₦%s.%02d", sign, b.String(), kobo%100)
}