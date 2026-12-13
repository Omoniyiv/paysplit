package admin

import "testing"

func TestMaskPhone(t *testing.T) {
	p := "+2348031231928"
	if got := maskPhone(&p); got == nil || *got != "+234 803 ••• 1928" {
		t.Fatalf("got %v", got)
	}
	if maskPhone(nil) != nil {
		t.Fatal("nil stays nil")
	}
}
