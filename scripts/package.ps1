#requires -Version 5.1
<#
Build and stage a self-contained Windows x64 release:
  dist/Wendao-win64-v<version>/Wendao.exe   double-click this
  dist/Wendao-win64-v<version>.zip          portable archive for copying elsewhere
#>
param(
    [switch]$SkipTests,
    [string]$Python = "",
    [switch]$IncludeLocalHistory
)

$ErrorActionPreference = "Stop"
$App = Split-Path -Parent $PSScriptRoot
$ProductName = "Wendao"
if (-not $Python) {
    $PythonCommand = Get-Command python -ErrorAction SilentlyContinue
    if ($PythonCommand) { $Python = $PythonCommand.Source }
}
if (-not $Python -or -not (Test-Path -LiteralPath $Python)) {
    throw "Python 3.12 is required to run worker tests. Pass its executable with -Python C:\Path\python.exe."
}
Set-Location -LiteralPath $App

$Version = (& nsh --version 2>&1 | Out-String).Trim()
if ($Version -notmatch '^nsh 0\.10\.') { throw "This project requires nsh 0.10.x; found: $Version" }
foreach ($required in @(
    "resources\python\pythonw.exe",
    "resources\engine\worker.py",
    "resources\engine\pydeps\transcribe_cpp\__init__.py",
    "resources\tools\ffmpeg.exe",
    "resources\models\Qwen3-ASR-1.7B-Q6_K.gguf"
)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "Missing $required. Run scripts\prepare_runtime.ps1 first."
    }
}

if (-not $SkipTests) {
    & nsh check
    if ($LASTEXITCODE -ne 0) { throw "nsh check failed" }
    & nsh test
    if ($LASTEXITCODE -ne 0) { throw "nsh test failed" }
    & $Python -m unittest discover -s tests -v
    if ($LASTEXITCODE -ne 0) { throw "worker tests failed" }
}

& nsh package --target windows
if ($LASTEXITCODE -ne 0) { throw "nsh package failed" }

$Built = Join-Path $App ".nsh\out\$ProductName"
if (-not (Test-Path -LiteralPath (Join-Path $Built "$ProductName.exe"))) {
    throw "Expected packaged executable was not produced at $Built"
}
$Dist = Join-Path $App "dist"
$Version = (Get-Content -LiteralPath (Join-Path $App "nsh.json") -Raw | ConvertFrom-Json).version
$ReleaseName = "${ProductName}-win64-v$Version"
$Stage = Join-Path $Dist $ReleaseName
New-Item -ItemType Directory -Path $Dist -Force | Out-Null
if (Test-Path -LiteralPath $Stage) {
    $ResolvedStage = (Resolve-Path -LiteralPath $Stage).Path
    if (-not $ResolvedStage.StartsWith($Dist + "\", [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to replace unexpected path: $ResolvedStage"
    }
    Remove-Item -LiteralPath $ResolvedStage -Recurse -Force
}
Copy-Item -LiteralPath $Built -Destination $Stage -Recurse
Copy-Item -LiteralPath (Join-Path $App "resources") -Destination (Join-Path $Stage "resources") -Recurse
foreach ($doc in @("README.md", "THIRD_PARTY_NOTICES.md", "LICENSE")) {
    $Source = Join-Path $App $doc
    if (Test-Path -LiteralPath $Source) { Copy-Item -LiteralPath $Source -Destination $Stage }
}
if (Test-Path -LiteralPath (Join-Path $App "docs\screenshots")) {
    $StageDocs = Join-Path $Stage "docs\screenshots"
    New-Item -ItemType Directory -Path $StageDocs -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $App "docs\screenshots") -File |
        Copy-Item -Destination $StageDocs
}
if (Test-Path -LiteralPath (Join-Path $App "licenses")) {
    Copy-Item -LiteralPath (Join-Path $App "licenses") -Destination (Join-Path $Stage "licenses") -Recurse -Force
}

# A distributable build must never contain the maintainer's transcripts.
# -IncludeLocalHistory is an explicit opt-in for a personal in-place upgrade.
$StageEngine = Join-Path $Stage "resources\engine"
foreach ($Kind in @("outputs", "history")) {
    $StageData = Join-Path $StageEngine $Kind
    if (Test-Path -LiteralPath $StageData) {
        Remove-Item -LiteralPath $StageData -Recurse -Force
    }
}
foreach ($PrivateFile in @("settings.json", "settings.json.tmp")) {
    $PrivatePath = Join-Path $StageEngine $PrivateFile
    if (Test-Path -LiteralPath $PrivatePath) {
        Remove-Item -LiteralPath $PrivatePath -Force
    }
}
if ($IncludeLocalHistory) {
    # Version folders are immutable release folders, so carry local outputs and
    # self-contained history forward from earlier versions already unpacked here.
    # Missing files only: the newest old version wins and nothing is overwritten.
    $OldReleases = Get-ChildItem -LiteralPath $Dist -Directory -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Name -like "${ProductName}-win64-v*" -and
            $_.Name -ne $ReleaseName
        } |
        Sort-Object LastWriteTime -Descending
    foreach ($OldRelease in $OldReleases) {
        foreach ($Kind in @("outputs", "history")) {
            $OldData = Join-Path $OldRelease.FullName "resources\engine\$Kind"
            if (-not (Test-Path -LiteralPath $OldData)) { continue }
            $NewData = Join-Path $StageEngine $Kind
            New-Item -ItemType Directory -Path $NewData -Force | Out-Null
            Get-ChildItem -LiteralPath $OldData -File -Recurse | ForEach-Object {
                $Relative = $_.FullName.Substring($OldData.Length).TrimStart('\')
                $Destination = Join-Path $NewData $Relative
                if (-not (Test-Path -LiteralPath $Destination)) {
                    New-Item -ItemType Directory -Path (Split-Path -Parent $Destination) -Force | Out-Null
                    Copy-Item -LiteralPath $_.FullName -Destination $Destination
                }
            }
        }
    }
}

$Zip = Join-Path $Dist "$ReleaseName.zip"
if (Test-Path -LiteralPath $Zip) {
    $ResolvedZip = (Resolve-Path -LiteralPath $Zip).Path
    if (-not $ResolvedZip.StartsWith($Dist + "\", [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to replace unexpected path: $ResolvedZip"
    }
    Remove-Item -LiteralPath $ResolvedZip -Force
}
Write-Host "Compressing self-contained release ..."
& tar.exe -a -c -f $Zip -C $Dist $ReleaseName
if ($LASTEXITCODE -ne 0) { throw "Could not create $Zip" }
$Hash = (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$Zip.sha256" -Value "$Hash  $ReleaseName.zip" -Encoding ascii
Write-Host ""
Write-Host "Ready:"
Write-Host "  $(Join-Path $Stage "$ProductName.exe")"
Write-Host "  $Zip"
