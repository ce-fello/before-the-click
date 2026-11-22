package analyze

func (r *Result) Summarize() {
	finalMatches := false
	for _, c := range r.Comparisons {
		if c.Stage == "final" && (c.Status == "match" || c.Status == "subdomain") {
			finalMatches = true
		}
	}
	if r.RedirectStatus == "complete" && finalMatches {
		for i := range r.Comparisons {
			c := &r.Comparisons[i]
			if c.Stage != "final" && c.Status == "different" {
				c.Severity = "info"
				c.Message = "В цепочке был другой домен. После переходов достигнут ожидаемый сайт."
				for j := range r.Findings {
					if r.Findings[j].Code == "expected_domain_"+c.Stage && r.Findings[j].Step == c.Step {
						r.Findings[j].Severity = "info"
						r.Findings[j].Message = c.Message
					}
				}
			}
		}
	}
	r.Risk = "no_signals"
	for _, f := range r.Findings {
		if f.Severity == "warning" {
			r.Risk = "caution"
			break
		}
	}
	r.Verdict = r.Risk
	if r.Risk == "no_signals" && r.RedirectStatus != "complete" && r.RedirectStatus != "not_requested" {
		r.Verdict = "incomplete"
	}
}
