// Command quizbolt validates and compiles QuizBolt's Nigerian catalogue.
package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/didagu/quizbolt/backend/internal/catalog"
	"github.com/didagu/quizbolt/backend/internal/pack"
)

func run(args []string, out io.Writer) error {
	flags := flag.NewFlagSet("quizbolt", flag.ContinueOnError)
	flags.SetOutput(out)
	dir := flags.String("in", "../content/ng", "directory of Nigerian question files")
	dest := flags.String("out", "../generated/ng.json", "output path for compile")
	if len(args) == 0 || (args[0] != "validate" && args[0] != "compile" && args[0] != "stats") {
		return fmt.Errorf("usage: quizbolt {validate|compile|stats} [-in directory] [-out file]")
	}
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("unexpected argument: %s", flags.Arg(0))
	}
	if args[0] == "compile" && !strings.EqualFold(filepath.Ext(*dest), ".json") {
		return fmt.Errorf("output must be a .json file")
	}
	questions, err := catalog.Load(*dir)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Validated %d questions\n", len(questions))
	if args[0] == "validate" {
		return nil
	}
	bank := pack.Compile(questions)
	fmt.Fprintf(out, "Solo %d · Live %d · Sources %d\n", len(bank.Solo), len(bank.Live), len(bank.Sources))
	if args[0] == "compile" {
		if err := pack.Write(*dest, bank); err != nil {
			return err
		}
		fmt.Fprintln(out, "Generated", *dest)
	}
	return nil
}

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "quizbolt:", err)
		os.Exit(1)
	}
}
