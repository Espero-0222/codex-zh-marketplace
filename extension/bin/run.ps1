$ErrorActionPreference = 'Stop'

$node = $null
$cmd = Get-Command node -ErrorAction SilentlyContinue
if ($cmd) { $node = $cmd.Source }

if (-not $node) {
  try {
    $pkg = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1
    if ($pkg) {
      $candidate = Join-Path $pkg.InstallLocation 'app\resources\cua_node\bin\node.exe'
      if (Test-Path -LiteralPath $candidate) { $node = $candidate }
    }
  } catch {}
}

if (-not $node) {
  $runtimeRoot = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\runtimes\cua_node'
  if (Test-Path -LiteralPath $runtimeRoot) {
    $candidate = Get-ChildItem -LiteralPath $runtimeRoot -Recurse -Filter node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($candidate) { $node = $candidate.FullName }
  }
}

if (-not $node) {
  Write-Error 'Node.js 22+ not found. Install Node.js or make sure the Codex desktop app is installed.'
  exit 1
}

& $node (Join-Path $PSScriptRoot 'codex-market.mjs') @args
exit $LASTEXITCODE
