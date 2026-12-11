package main

import "testing"

func TestNormalizePlantSchema(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"", "", true},
		{"auto", "", true},
		{" hybrid-air ", "hybrid-air", true},
		{"brine", "brine", true},
		{"gas", "gas", true},
		{"oil", "", false},
	}
	for _, c := range cases {
		got, ok := normalizePlantSchema(c.in)
		if ok != c.ok || (ok && got != c.want) {
			t.Errorf("normalizePlantSchema(%q) = %q, %v; want %q, %v", c.in, got, ok, c.want, c.ok)
		}
	}
}
