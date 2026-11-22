package httpapi

import (
	"strings"

	"qr-inspector/internal/analyze"
	"qr-inspector/internal/redirect"
)

func enrichWithChain(result *analyze.Result, chain redirect.Result, expected string) {
	result.RedirectStatus = chain.Status
	targets := chainTargets(chain)
	for i, target := range targets {
		stage := "hop"
		if i == len(targets)-1 && chain.Status == "complete" && target.URL == chain.FinalURL {
			stage = "final"
		}
		observed, parseErr := analyze.Analyze(target.URL)
		if parseErr != nil {
			continue
		}
		result.Domains = append(result.Domains, analyze.Observation{
			URL:              observed.URL,
			Domain:           observed.UnicodeHost,
			RegisteredDomain: observed.RegisteredDomain,
			Step:             target.Step,
			Reached:          target.Reached,
		})
		if target.URL == result.URL && target.Step == 0 && stage != "final" {
			continue
		}
		if stage == "final" {
			result.FinalUnicodeHost = observed.UnicodeHost
			result.FinalRegisteredDomain = observed.RegisteredDomain
		}
		if expected != "" {
			observed.CompareExpected(expected, stage)
		}
		observed.At(stage, target.Step)
		result.Comparisons = append(result.Comparisons, observed.Comparisons...)
		if target.Step != 0 || target.URL != result.URL {
			result.Findings = append(result.Findings, observed.Findings...)
		} else {
			for _, f := range observed.Findings {
				if strings.HasPrefix(f.Code, "expected_domain_") {
					result.Findings = append(result.Findings, f)
				}
			}
		}
	}
	for _, f := range chain.Findings {
		if f.Code == "domain_changed" || f.Code == "https_downgrade" {
			result.Findings = append(result.Findings, f)
		}
	}
}

func chainTargets(chain redirect.Result) []redirect.Target {
	targets := append([]redirect.Target(nil), chain.Targets...)
	if len(targets) == 0 {
		for i, hop := range chain.Hops {
			targets = append(targets, redirect.Target{URL: hop.URL, Step: i, Reached: true})
		}
		if chain.PendingURL != "" {
			targets = append(targets, redirect.Target{URL: chain.PendingURL, Step: len(targets)})
		}
	}
	if chain.FinalURL != "" && (len(targets) == 0 || targets[len(targets)-1].URL != chain.FinalURL) {
		targets = append(targets, redirect.Target{URL: chain.FinalURL, Step: len(targets), Reached: true})
	}
	return targets
}
