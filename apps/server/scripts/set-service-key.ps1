# Saves the Supabase service role key into apps/server/.env without showing it
# on screen. The .env file is ignored by git.
#
#   powershell -ExecutionPolicy Bypass -File .\scripts\set-service-key.ps1

$ErrorActionPreference = 'Stop'
$envFile = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\.env'))
$example = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\.env.example'))

Write-Host ''
Write-Host 'Supabase dashboard > Project Settings > API Keys > secret key (or legacy service_role key).'
Write-Host 'Paste it below. It will not be shown.'
$secure = Read-Host -Prompt 'Service role key' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim()
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if (-not $key) {
  Write-Host 'No key entered. Nothing was saved.'
  exit 1
}

if (Test-Path $envFile) { $lines = @(Get-Content $envFile) } else { $lines = @(Get-Content $example) }
$found = $false
$out = foreach ($line in $lines) {
  if ($line -match '^SUPABASE_SERVICE_ROLE_KEY=') { $found = $true; "SUPABASE_SERVICE_ROLE_KEY=$key" } else { $line }
}
if (-not $found) { $out = @($out) + "SUPABASE_SERVICE_ROLE_KEY=$key" }
[IO.File]::WriteAllLines($envFile, [string[]]$out)
$key = $null

Write-Host ''
Write-Host 'Saved to apps/server/.env (git ignores this file).'
Write-Host 'Go back to Claude and say the key is saved.'
