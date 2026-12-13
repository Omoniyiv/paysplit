package auth

import "testing"

func TestRegisterValidate(t *testing.T) {
	ok := registerRequest{FirstName: "Ada", LastName: "Obi", Email: "ada@example.com", Password: "Passw0rd1", ConfirmPassword: "Passw0rd1"}
	if errs := ok.validate(); len(errs) != 0 {
		t.Fatalf("unexpected errors: %v", errs)
	}
	bad := ok
	bad.ConfirmPassword = "different1"
	if errs := bad.validate(); errs["confirm_password"] == "" {
		t.Fatal("expected a confirm_password error")
	}
}
