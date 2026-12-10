


package profile

import "testing"

func TestNormalizeNigerianPhone(t *testing.T) {
	good := map[string]string{
		"08031234567":       "+2348031234567",
		"0803 123 4567":     "+2348031234567",
		"2348031234567":     "+2348031234567",
		"+234-803-123-4567": "+2348031234567",
		"07061234567":       "+2347061234567",
	}
	for in, want := range good {
		got, ok := NormalizeNigerianPhone(in)
		if !ok || got != want {
			t.Errorf("NormalizeNigerianPhone(%q) = %q, %v; want %q", in, got, ok, want)
		}
	}

	bad := []string{"", "0803123456", "080312345678", "05031234567", "0803abc4567"}
	for _, in := range bad {
		if _, ok := NormalizeNigerianPhone(in); ok {
			t.Errorf("NormalizeNigerianPhone(%q) should be rejected", in)
		}
	}
}