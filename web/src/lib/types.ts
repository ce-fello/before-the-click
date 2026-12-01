export type Severity = 'info' | 'warning'
export type Stage = 'input' | 'hop' | 'final' | 'both'
export type Risk = 'no_signals' | 'caution'
export type ChainStatus = 'complete' | 'blocked' | 'failed' | 'limit'
export type ChainCode =
  | 'complete'
  | 'invalid_redirect'
  | 'network_policy'
  | 'redirect_loop'
  | 'connection_failed'
  | 'cancelled'
  | 'timeout'
  | 'dns_failed'
  | 'tls_invalid'
  | 'http_error'
  | 'redirect_limit'
export type Finding = {
  code: string
  severity: Severity
  message: string
  domain?: string
  stage?: Stage
  step?: number
  positions?: number[]
  characters?: string[]
}
export type Difference = { position: number; actual: string; expected: string; message: string }
export type Comparison = {
  severity: Severity
  stage: Stage
  step?: number
  status: 'match' | 'subdomain' | 'lookalike' | 'embedded' | 'different'
  expected_host: string
  actual_host: string
  message: string
  differences: Difference[]
}
export type Result = {
  sticker?: ReturnType<typeof import('./registry').compareSticker>
  risk: Risk
  expected_checked?: boolean
  registered_domain?: string
  final_registered_domain?: string
  final_unicode_host?: string
  domains?: {
    url: string
    domain: string
    registered_domain: string
    step: number
    reached: boolean
  }[]
  comparisons?: Comparison[]
  normalized_url: string
  ascii_host: string
  unicode_host: string
  verdict: Risk | 'incomplete'
  findings: Finding[]
  redirect_status: ChainStatus | 'not_requested'
  chain?: {
    status: ChainStatus
    reason: string
    code: ChainCode
    final_url?: string
    last_response_url?: string
    pending_url?: string
    targets?: { url: string; step: number; reached: boolean }[]
    duration_ms: number
    hops: { url: string; status: number }[]
  }
}
export type Example = {
  expected_domain?: string
  label: string
  url: string
  follow: boolean
  description: string
}
