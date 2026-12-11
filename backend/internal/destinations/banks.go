

package destinations

import (
	"net/http"

	"paysplit/internal/httpx"
)

type Bank struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

// Nigerian commercial banks with their CBN codes. Step 7 may replace this with the
// payment provider's own bank list, which is the authority for transfers.
var banks = []Bank{
	{"044", "Access Bank"}, {"023", "Citibank Nigeria"}, {"050", "Ecobank Nigeria"},
	{"070", "Fidelity Bank"}, {"011", "First Bank of Nigeria"}, {"214", "First City Monument Bank"},
	{"058", "Guaranty Trust Bank"}, {"030", "Heritage Bank"}, {"082", "Keystone Bank"},
	{"076", "Polaris Bank"}, {"101", "Providus Bank"}, {"221", "Stanbic IBTC Bank"},
	{"068", "Standard Chartered Bank"}, {"232", "Sterling Bank"}, {"032", "Union Bank of Nigeria"},
	{"033", "United Bank for Africa"}, {"215", "Unity Bank"}, {"035", "Wema Bank"},
	{"057", "Zenith Bank"},
}

var bankByCode = func() map[string]Bank {
	m := make(map[string]Bank, len(banks))
	for _, b := range banks {
		m[b.Code] = b
	}
	return m
}()

func (h *Handler) ListBanks(w http.ResponseWriter, r *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, banks)
}