// Developer tool: set a new password for a test account.
// Only someone with DATABASE_URL (the database key) can run it, so it is not a back door.
package main

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/joho/godotenv"
	"golang.org/x/crypto/bcrypt"
)

func main() {
	_ = godotenv.Load()
	if len(os.Args) != 2 {
		fmt.Println("usage: go run ./cmd/set-password you@example.com")
		os.Exit(2)
	}
	email := strings.ToLower(strings.TrimSpace(os.Args[1]))

	fmt.Print("New password (at least 8 characters): ")
	line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	password := strings.TrimRight(line, "\r\n")
	if len(password) < 8 {
		fmt.Println("Too short. Nothing changed.")
		os.Exit(1)
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		fmt.Println("hash:", err)
		os.Exit(1)
	}

	ctx := context.Background()
	conn, err := pgx.Connect(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		fmt.Println("connect:", err)
		os.Exit(1)
	}
	defer conn.Close(ctx)

	tag, err := conn.Exec(ctx,
		`UPDATE users SET password_hash = $2, password_changed_at = now(), updated_at = now() WHERE email = $1`, email, string(hash))
	if err != nil {
		fmt.Println("update:", err)
		os.Exit(1)
	}
	if tag.RowsAffected() == 0 {
		fmt.Println("No user with that email. Nothing changed.")
		os.Exit(1)
	}

	// Sign out every device that was logged in with the old password.
	_, _ = conn.Exec(ctx, `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)`, email)
	fmt.Println("Password updated for", email, "- log in again with the new password.")
}
