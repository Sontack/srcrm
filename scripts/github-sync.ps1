param(
  [string]$Message = ""
)

$ErrorActionPreference = "Stop"

$ExpectedRemote = "https://github.com/Sontack/srcrm.git"
$Branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $Branch -ne "main") {
  throw "Expected to be on branch 'main', found '$Branch'."
}

$RemoteUrl = (git remote get-url origin).Trim()
if ($LASTEXITCODE -ne 0 -or $RemoteUrl -ne $ExpectedRemote) {
  throw "Expected origin remote '$ExpectedRemote', found '$RemoteUrl'."
}

Write-Host "[sync] Checking git status..."
git status --short

# Ensure no untracked/staged secrets or forbidden artifacts would be added.
$ForbiddenRegex = '(^|[\\/])(\.env($|\.(?!example$|local\.example$).*)|node_modules([\\/]|$)|\.next([\\/]|$)|\.vercel([\\/]|$)|build([\\/]|$)|coverage([\\/]|$)|.*\.pem$|.*\.key$)'
$CandidateFiles = git status --porcelain | ForEach-Object {
  if ($_.Length -gt 3) { $_.Substring(3).Trim('"') }
}
$BadFiles = $CandidateFiles | Where-Object { $_ -match $ForbiddenRegex }
if ($BadFiles) {
  throw "Refusing to sync forbidden/secret/build file(s): $($BadFiles -join ', ')"
}

Write-Host "[sync] Running ESLint..."
npm.cmd run lint
if ($LASTEXITCODE -ne 0) { throw "ESLint failed." }

Write-Host "[sync] Running TypeScript typecheck..."
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw "TypeScript typecheck failed." }

Write-Host "[sync] Running unit tests..."
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw "Tests failed." }

Write-Host "[sync] Running production build..."
if (-not $env:NEXT_PUBLIC_SUPABASE_URL) {
  $env:NEXT_PUBLIC_SUPABASE_URL = "https://ci.example.supabase.co"
}
if (-not $env:NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  $env:NEXT_PUBLIC_SUPABASE_ANON_KEY = "ci-dummy-anon-key"
}
if (-not $env:ENCRYPTION_KEY) {
  $env:ENCRYPTION_KEY = "0000000000000000000000000000000000000000000000000000000000000000"
}
if (-not $env:META_APP_SECRET) {
  $env:META_APP_SECRET = "ci-dummy-meta-secret"
}
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "Production build failed." }

$Changes = git status --porcelain
if ($Changes) {
  Write-Host "[sync] Staging verified changes..."
  git add -A
  if ($LASTEXITCODE -ne 0) { throw "git add failed." }

  if (-not $Message) {
    $Timestamp = Get-Date -Format "yyyy-MM-dd HH:mm"
    $Message = "chore(sync): sync verified CRM updates ($Timestamp)"
  }

  Write-Host "[sync] Committing: $Message"
  git commit -m "$Message"
  if ($LASTEXITCODE -ne 0) { throw "git commit failed." }
} else {
  Write-Host "[sync] Working tree clean; checking if local main has unpushed commits."
}

Write-Host "[sync] Fetching origin/main to preserve history..."
$env:GCM_INTERACTIVE = "never"
$env:GIT_TERMINAL_PROMPT = "0"
git fetch origin main
if ($LASTEXITCODE -ne 0) { throw "git fetch failed." }

$BehindCount = [int](git rev-list --count HEAD..origin/main).Trim()
if ($BehindCount -gt 0) {
  throw "Local branch 'main' is behind 'origin/main' by $BehindCount commit(s). Pull/rebase first without force-pushing."
}

$AheadCount = [int](git rev-list --count origin/main..HEAD).Trim()
if ($AheadCount -gt 0) {
  Write-Host "[sync] Pushing $AheadCount commit(s) to origin/main..."
  $env:WACRM_SYNC_VERIFIED = "1"
  try {
    git push -u origin main
    if ($LASTEXITCODE -ne 0) { throw "git push failed." }
  } finally {
    Remove-Item Env:WACRM_SYNC_VERIFIED -ErrorAction SilentlyContinue
  }
} else {
  Write-Host "[sync] origin/main is already up to date."
}

$HeadSha = (git rev-parse --short HEAD).Trim()
Write-Host "[sync] Synced commit $HeadSha to $ExpectedRemote (branch: main)."
