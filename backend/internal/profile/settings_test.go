package profile

import "testing"

func TestAccountID(t *testing.T) {
	if got := AccountID("1a2b3c4d-0000-4000-8000-000000000000"); got != "USER1A2B3C4D" {
		t.Fatalf("got %q", got)
	}
}

func TestDetailsValidate(t *testing.T) {
	current := Settings{FirstName: "Ada", LastName: "Obi"}

	t.Run("cleans spaces and normalises the phone", func(t *testing.T) {
		req := detailsRequest{FirstName: "  Ada  ", LastName: "Obi", Phone: "0803 123 4567"}
		phone, errs := req.validate(false, current)
		if len(errs) != 0 || phone != "+2348031234567" || req.FirstName != "Ada" {
			t.Fatalf("got %q %v %+v", phone, errs, req)
		}
	})
	t.Run("unlocked names can change", func(t *testing.T) {
		req := detailsRequest{FirstName: "Adaeze", LastName: "Obi", Phone: "08031234567"}
		if _, errs := req.validate(false, current); len(errs) != 0 {
			t.Fatalf("unexpected %v", errs)
		}
	})
	t.Run("locked names cannot change", func(t *testing.T) {
		req := detailsRequest{FirstName: "Someone", LastName: "Else", Phone: "08031234567"}
		_, errs := req.validate(true, current)
		if errs["first_name"] == "" || errs["last_name"] == "" {
			t.Fatalf("expected name errors, got %v", errs)
		}
	})
	t.Run("locked names may be re-sent unchanged", func(t *testing.T) {
		req := detailsRequest{FirstName: "Ada", LastName: "Obi", Phone: "+234 803 123 4567"}
		if _, errs := req.validate(true, current); len(errs) != 0 {
			t.Fatalf("unexpected %v", errs)
		}
	})
	t.Run("admins may leave the phone empty", func(t *testing.T) {
		req := detailsRequest{FirstName: "Ada", LastName: "Obi", Phone: " ", phoneOptional: true}
		if phone, errs := req.validate(false, current); len(errs) != 0 || phone != "" {
			t.Fatalf("got %q %v", phone, errs)
		}
	})
	t.Run("users may not", func(t *testing.T) {
		req := detailsRequest{FirstName: "Ada", LastName: "Obi", Phone: ""}
		if _, errs := req.validate(false, current); errs["phone"] == "" {
			t.Fatal("expected a phone error")
		}
	})
	t.Run("bad phone", func(t *testing.T) {
		req := detailsRequest{FirstName: "Ada", LastName: "Obi", Phone: "12345"}
		if _, errs := req.validate(false, current); errs["phone"] == "" {
			t.Fatal("expected a phone error")
		}
	})
}

func TestSalarySourceValidate(t *testing.T) {
	i64 := func(v int64) *int64 { return &v }
	day := func(v int) *int { return &v }

	ok := salarySourceRequest{Employer: "  Talent   Nation ", ExpectedSalaryKobo: i64(85_000_000), ExpectedSalaryDay: day(28)}
	if errs := ok.validate(); len(errs) != 0 || ok.Employer != "Talent Nation" {
		t.Fatalf("unexpected %v %q", errs, ok.Employer)
	}
	empty := salarySourceRequest{}
	if errs := empty.validate(); len(errs) != 0 {
		t.Fatalf("everything is optional, got %v", errs)
	}
	bad := salarySourceRequest{ExpectedSalaryKobo: i64(0), ExpectedSalaryDay: day(32)}
	errs := bad.validate()
	if errs["expected_salary_kobo"] == "" || errs["expected_salary_day"] == "" {
		t.Fatalf("expected errors, got %v", errs)
	}
}

func TestNamesLocked(t *testing.T) {
	for status, want := range map[string]bool{
		"approved": true, "pending_review": true, "not_started": false, "rejected": false, "action_required": false,
	} {
		if namesLocked(status) != want {
			t.Errorf("%s: want %v", status, want)
		}
	}
}

func TestNormalizePhone(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"0803 123 4567", "+2348031234567", true},
		{"+234 803 123 4567", "+2348031234567", true},
		{"+1 345 567 4567", "+13455674567", true},
		{"+44 7911 123456", "+447911123456", true},
		{"+1 23", "", false},           // too short
		{"+0123456789", "", false},     // a country code never starts with 0
		{"+1 345 abc 4567", "", false}, // letters
		{"+234 123", "", false},        // Nigerian rules still apply to +234
	}
	for _, c := range cases {
		got, ok := NormalizePhone(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("NormalizePhone(%q) = %q, %v; want %q, %v", c.in, got, ok, c.want, c.ok)
		}
	}
}
