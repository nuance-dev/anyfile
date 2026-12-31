// Package guestbook keeps what visitors write, for ever.
package guestbook

import (
	"std"
	"strings"
	"time"

	"gno.land/p/demo/ufmt"
)

type entry struct {
	author std.Address
	text   string
	at     time.Time
}

var entries []entry

// Sign adds a line. Everyone may write one.
func Sign(text string) string {
	text = strings.TrimSpace(text)
	if text == "" {
		panic("write something first")
	}
	entries = append(entries, entry{std.PreviousRealm().Address(), text, time.Now()})
	return ufmt.Sprintf("Thank you, you are number %d", len(entries))
}

// Render shows the book as a page.
func Render(path string) string {
	page := "# Guest book\n\n"
	for i := len(entries) - 1; i >= 0; i-- {
		e := entries[i]
		page += ufmt.Sprintf("- **%s**: %s\n", e.author.String(), e.text)
	}
	return page
}
