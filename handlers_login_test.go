package main

import (
	"html/template"
	"strings"
	"testing"
)

// The note below the login form must say what the build does with a login: a build
// without keyring keeps nothing, so it must not promise the keyring.
func TestLoginNoteFollowsBuild(t *testing.T) {
	tmpl, err := template.ParseFS(templatesFS, "templates/partials/*.html", "templates/login.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, keyring := range []bool{true, false} {
		data := newTemplateData()
		data.Page = "login"
		data.CredentialsInKeyring = keyring

		var out strings.Builder
		if err := tmpl.ExecuteTemplate(&out, "login.html", data); err != nil {
			t.Fatal(err)
		}
		page := out.String()
		if got := strings.Contains(page, "Schlüsselbund des Systems"); got != keyring {
			t.Errorf("keyring=%v: keyring note shown=%v", keyring, got)
		}
		if got := strings.Contains(page, "VICARE_EMAIL"); got == keyring {
			t.Errorf("keyring=%v: note on environment variables shown=%v", keyring, got)
		}
	}
}
