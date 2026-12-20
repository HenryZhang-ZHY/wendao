#requires -Version 5.1
<#
Populate the ignored resources/ directory used by Wendao.

Run this only when rebuilding a release from a fresh checkout. The packaged
release already includes all of these files, so end users never run this script.
#>
param(
    [string]$FfmpegPath = "",
    [string]$Python = "python"
)

$ErrorActionPreference = "Stop"
$App = Split-Path -Parent $PSScriptRoot
$Resources = Join-Path $App "resources"
$Cache = Join-Path $App ".cache"
$Deps = Join-Path $Resources "engine\pydeps"
foreach ($dir in @($Resources, $Cache, $Deps, (Join-Path $Resources "python"), (Join-Path $Resources "tools"), (Join-Path $Resources "models"))) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
}

function Get-Asset([string]$Url, [string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) {
        Write-Host "Downloading $(Split-Path -Leaf $Path) ..."
        & curl.exe -L --fail --silent --show-error --output $Path $Url
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $Url" }
    }
}

# transcribe.cpp 0.6.0: Python binding + native CUDA/Vulkan/CPU backend modules.
$Release = "https://github.com/handy-computer/transcribe.cpp/releases/download/v0.6.0"
$Wheel = Join-Path $Cache "transcribe_cpp-0.6.0-py3-none-any.whl"
$Native = Join-Path $Cache "transcribe_cpp_native_cu12-0.6.0-py3-none-win_amd64.whl"
Get-Asset "$Release/transcribe_cpp-0.6.0-py3-none-any.whl" $Wheel
Get-Asset "$Release/transcribe_cpp_native_cu12-0.6.0-py3-none-win_amd64.whl" $Native
if (-not (Test-Path -LiteralPath (Join-Path $Deps "transcribe_cpp"))) {
    & $Python -m pip install --no-deps --disable-pip-version-check --target $Deps $Wheel $Native
    if ($LASTEXITCODE -ne 0) { throw "Could not install transcribe.cpp wheels" }
    & $Python -m pip install --only-binary=:all: --disable-pip-version-check --target $Deps "numpy==2.3.5"
    if ($LASTEXITCODE -ne 0) { throw "Could not install numpy" }
}

# Official embeddable CPython, so the GUI does not depend on a system Python.
$PythonZip = Join-Path $Cache "python-3.12.10-embed-amd64.zip"
Get-Asset "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip" $PythonZip
if (-not (Test-Path -LiteralPath (Join-Path $Resources "python\pythonw.exe"))) {
    Expand-Archive -LiteralPath $PythonZip -DestinationPath (Join-Path $Resources "python") -Force
}

# FFmpeg only extracts the audio track. --FfmpegPath lets a local build reuse a
# trusted binary; otherwise fetch the current Windows release essentials build.
$Ffmpeg = Join-Path $Resources "tools\ffmpeg.exe"
if (-not (Test-Path -LiteralPath $Ffmpeg)) {
    if ($FfmpegPath) {
        Copy-Item -LiteralPath $FfmpegPath -Destination $Ffmpeg
    } else {
        $Zip = Join-Path $Cache "ffmpeg-release-essentials.zip"
        Get-Asset "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" $Zip
        $Extract = Join-Path $Cache "ffmpeg"
        Expand-Archive -LiteralPath $Zip -DestinationPath $Extract -Force
        $Found = Get-ChildItem -LiteralPath $Extract -Recurse -Filter ffmpeg.exe | Select-Object -First 1
        if (-not $Found) { throw "ffmpeg.exe was not found in the downloaded archive" }
        Copy-Item -LiteralPath $Found.FullName -Destination $Ffmpeg
    }
}

# Qwen3-ASR-1.7B, Q6_K, conversion for transcribe.cpp 0.6.0.
$Model = Join-Path $Resources "models\Qwen3-ASR-1.7B-Q6_K.gguf"
if (-not (Test-Path -LiteralPath $Model)) {
    $Installed = Join-Path $env:USERPROFILE ".lmstudio\models\handy-computer\Qwen3-ASR-1.7B-gguf\Qwen3-ASR-1.7B-Q6_K.gguf"
    if (Test-Path -LiteralPath $Installed) {
        Copy-Item -LiteralPath $Installed -Destination $Model
    } else {
        Get-Asset "https://huggingface.co/handy-computer/Qwen3-ASR-1.7B-gguf/resolve/main/Qwen3-ASR-1.7B-Q6_K.gguf?download=true" $Model
    }
}

Write-Host "Runtime is ready under $Resources"
