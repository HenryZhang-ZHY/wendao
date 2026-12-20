#requires -Version 5.1
<#
The packaged app is allowed to launch the Windows PowerShell host, which in
turn starts the bundled embeddable Python worker. This keeps the executable
path independent of where the portable folder is unpacked.
#>
param(
    [string]$InputFile = "",
    [string]$OutputFile = "",
    [string]$Url = "",
    [string]$Backend = "auto",
    [ValidateSet("transcribe", "settings-read", "settings-save", "settings-clear")]
    [string]$Action = "transcribe"
)

$ErrorActionPreference = "Stop"
$Engine = Split-Path -Parent $PSCommandPath
$Resources = Split-Path -Parent $Engine
$Python = Join-Path $Resources "python\python.exe"
$Worker = Join-Path $Engine "worker.py"

# Keep Python's working directory on a normal writable app folder, whatever
# directory the Windows shell gave the GUI process.
Set-Location -LiteralPath $Engine
if ($Action -ne "transcribe") {
    & $Python $Worker "--$Action"
} elseif ($Url) {
    & $Python $Worker --url $Url --backend $Backend
} else {
    if (-not $InputFile -or -not $OutputFile) {
        Write-Error "InputFile and OutputFile are required for a local transcription."
        exit 2
    }
    & $Python $Worker --input $InputFile --output $OutputFile --backend $Backend
}
exit $LASTEXITCODE
