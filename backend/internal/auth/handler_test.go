

package auth

import "testing"

func TestPasswordProblem(t *testing.T) {
	cases := map[string]bool{ // password -> should it be accepted?
		"short1":                 false,
		"longenoughbutnodigits":  false,
		"12345678901":            false,
		"Passw0rd123":            true,
		string(make([]byte, 73)): false,
	}
	for pw, wantOK := range cases {
		gotOK := passwordProblem(pw) == ""
		if gotOK != wantOK {
			t.Errorf("passwordProblem(%q): accepted=%v, want %v", pw, gotOK, wantOK)
		}
	}
}