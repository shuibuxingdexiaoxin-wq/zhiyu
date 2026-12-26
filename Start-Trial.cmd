@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1).Source; if (-not $node -or [int](& $node -p 'process.versions.node.split(String.fromCharCode(46))[0]') -lt 24) { $runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if ($runtime) { $node = Join-Path $runtime.InstallLocation 'dependencies\node\bin\node.exe' } else { $node = $null } }; if (-not $node -or -not (Test-Path -LiteralPath $node)) { Write-Host 'Install Node.js 24 or later from https://nodejs.org/'; exit 1 }; & $node scripts/trial.mjs; exit $LASTEXITCODE"
if errorlevel 1 pause
endlocal
