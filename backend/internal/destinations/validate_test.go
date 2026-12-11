


package destinations

import "testing"

func ptr(s string) *string { return &s }

func TestWalletValidate(t *testing.T) {
	neg := int64(-5)
	in := walletInput{Name: "  ", Category: "holiday", TargetKobo: &neg}
	errs := in.validate()
	for _, field := range []string{"name", "category", "target_kobo"} {
		if errs[field] == "" {
			t.Errorf("expected an error for %s", field)
		}
	}

	ok := walletInput{Name: " Rent ", Category: "RENT", Description: ptr("   ")}
	if errs := ok.validate(); len(errs) != 0 {
		t.Fatalf("unexpected errors: %v", errs)
	}
	if ok.Name != "Rent" || ok.Category != "rent" || ok.Description != nil {
		t.Fatalf("input not cleaned: %+v", ok)
	}
}

func TestBeneficiaryValidate(t *testing.T) {
	bad := beneficiaryInput{Name: "Mama", Category: "family", BankCode: "999", AccountNumber: "12345"}
	if _, errs := bad.validate(); errs["bank_code"] == "" || errs["account_number"] == "" {
		t.Fatalf("expected bank and account errors, got %v", errs)
	}

	good := beneficiaryInput{Name: "Mama", Category: "Family", BankCode: "058", AccountNumber: "0123456789"}
	bank, errs := good.validate()
	if len(errs) != 0 || bank.Name != "Guaranty Trust Bank" {
		t.Fatalf("unexpected result: %v %+v", errs, bank)
	}
}

func TestMaskAccount(t *testing.T) {
	if got := maskAccount("0123456789"); got != "******6789" {
		t.Fatalf("maskAccount = %q", got)
	}
}