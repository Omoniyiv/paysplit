

package money

import "testing"

func TestFormatNaira(t *testing.T) {
	cases := map[int64]string{
		0:         "₦0.00",
		5:         "₦0.05",
		100:       "₦1.00",
		60000000:  "₦600,000.00",
		123456789: "₦1,234,567.89",
		-150050:   "-₦1,500.50",
	}
	for in, want := range cases {
		if got := FormatNaira(in); got != want {
			t.Errorf("FormatNaira(%d) = %q, want %q", in, got, want)
		}
	}
}