package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCommands(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "bank.jsonl")
	dest := filepath.Join(dir, "output", "bank.json")
	write := func(data string) {
		t.Helper()
		if err := os.WriteFile(src, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(`{"prompt":"Capital of Nigeria?","answer":"Abuja","wrong":["Kano","Lagos","Ibadan"],"explanation":"Abuja is the capital.","source":"https://example.org/facts","fact":"ng:capital","difficulty":"easy","category":"places","pack":"general"}`)
	var buf bytes.Buffer
	invoke := func(cmd, path string) error {
		buf.Reset()
		return run([]string{cmd, "-in", dir, "-out", path}, &buf)
	}
	for _, cmd := range []string{"validate", "stats"} {
		if err := invoke(cmd, dest); err != nil || !strings.Contains(buf.String(), "Validated 1 questions") {
			t.Fatalf("%s: %v %s", cmd, err, buf.String())
		}
		if _, err := os.Stat(dest); !os.IsNotExist(err) {
			t.Fatal("unexpected output")
		}
	}
	if invoke("compile", src) == nil {
		t.Fatal("accepted a JSONL destination")
	}
	read := func() []byte {
		t.Helper()
		data, err := os.ReadFile(dest)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	if err := invoke("compile", dest); err != nil {
		t.Fatal(err)
	}
	initial := read()
	if err := invoke("compile", dest); err != nil || !bytes.Equal(initial, read()) {
		t.Fatalf("unstable output: %v", err)
	}
	write("invalid")
	if err := invoke("compile", dest); err == nil || !strings.Contains(err.Error(), "bank.jsonl:1") || !bytes.Equal(initial, read()) {
		t.Fatalf("bad input handling: %v", err)
	}
}
