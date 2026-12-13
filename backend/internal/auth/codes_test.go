package auth

import "testing"

func TestNewCodeIsSixDigits(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		c, err := newCode()
		if err != nil || !validCodeFormat(c) {
			t.Fatalf("bad code %q %v", c, err)
		}
		seen[c] = true
	}
	if len(seen) < 190 {
		t.Fatalf("codes repeat too often: %d unique of 200", len(seen))
	}
}

func TestHashCodeIsBoundToUser(t *testing.T) {
	if hashCode("user-a", "123456") == hashCode("user-b", "123456") {
		t.Fatal("the same code for two users must hash differently")
	}
	if hashCode("user-a", "123456") != hashCode("user-a", "123456") {
		t.Fatal("hash must be stable")
	}
}

func TestValidCodeFormat(t *testing.T) {
	for code, want := range map[string]bool{"004215": true, "12345": false, "1234567": false, "12a456": false, "": false} {
		if validCodeFormat(code) != want {
			t.Errorf("%q: want %v", code, want)
		}
	}
}
