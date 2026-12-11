// Command simulate-salary sends a sealed, Monnify-shaped "salary received" webhook to PaySplit.
// It exists because Monnify's sandbox bank simulator was unreachable during development.
// It uses the sandbox secret key and marks every payment reference with "SIM|".
package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

func main() {
	_ = godotenv.Load()

	accountRef := flag.String("account-ref", "", "the salary account's reference (the user's id)")
	accountNumber := flag.String("account", "", "the salary account number that receives the money")
	amount := flag.String("amount", "", "amount in naira, e.g. 600000 or 1500.50")
	ref := flag.String("ref", "", "payment reference; reuse one to test duplicate delivery")
	target := flag.String("url", "http://localhost:8080/api/webhooks/monnify", "PaySplit webhook address")
	flag.Parse()

	secret := os.Getenv("MONNIFY_SECRET_KEY")
	if secret == "" {
		log.Fatal("MONNIFY_SECRET_KEY is not set: run this from the backend folder")
	}
	if !strings.Contains(os.Getenv("MONNIFY_BASE_URL"), "sandbox") {
		log.Fatal("refusing to run: MONNIFY_BASE_URL is not a sandbox address")
	}
	if *accountRef == "" || *accountNumber == "" || *amount == "" {
		flag.Usage()
		os.Exit(2)
	}
	if *ref == "" {
		*ref = fmt.Sprintf("SIM|%d", time.Now().UnixNano())
	}
	if !strings.HasPrefix(*ref, "SIM|") {
		log.Fatal("simulated references must start with SIM|")
	}

	payload := map[string]any{
		"eventType": "SUCCESSFUL_TRANSACTION",
		"eventData": map[string]any{
			"product":              map[string]string{"type": "RESERVED_ACCOUNT", "reference": *accountRef},
			"transactionReference": *ref,
			"paymentReference":     *ref,
			"paidOn":               time.Now().Format("2006-01-02 15:04:05.000"),
			"amountPaid":           json.Number(*amount),
			"totalPayable":         json.Number(*amount),
			"settlementAmount":     *amount,
			"paymentStatus":        "PAID",
			"paymentMethod":        "ACCOUNT_TRANSFER",
			"currency":             "NGN",
			"destinationAccountInformation": map[string]string{"accountNumber": *accountNumber},
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		log.Fatal("build letter: ", err)
	}

	mac := hmac.New(sha512.New, []byte(secret))
	mac.Write(body)
	seal := hex.EncodeToString(mac.Sum(nil))

	req, err := http.NewRequest(http.MethodPost, *target, bytes.NewReader(body))
	if err != nil {
		log.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("monnify-signature", seal)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatal("send: ", err)
	}
	defer resp.Body.Close()
	answer, _ := io.ReadAll(resp.Body)

	fmt.Printf("sent %s for N%s to account %s\nPaySplit answered: %d %s\n",
		*ref, *amount, *accountNumber, resp.StatusCode, strings.TrimSpace(string(answer)))
}