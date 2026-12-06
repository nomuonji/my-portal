$ErrorActionPreference = 'Stop'
# Run from an owner-controlled PC, not GitHub Actions or a cloud runner.
if ($env:GITHUB_ACTIONS) { throw 'Private data processing is not permitted on GitHub Actions.' }
$env:HF_HUB_DISABLE_TELEMETRY = '1'
$env:DO_NOT_TRACK = '1'
$env:TOKENIZERS_PARALLELISM = 'false'
$base = Join-Path $env:LOCALAPPDATA 'MyPortal\WorldviewEmbedding'
$venv = Join-Path $base 'venv'
$python = Join-Path $venv 'Scripts\python.exe'
if (-not (Test-Path $python)) {
    New-Item -ItemType Directory -Force $base | Out-Null
    & py -3.12 -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw 'Python 3.12 is required. Install it from python.org first.' }
}
$stamp = Join-Path $base 'deps-torch2.15-st6.3-tf5.24'
if (-not (Test-Path $stamp)) {
    & $python -m pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.15.0'
    if ($LASTEXITCODE -ne 0) { throw 'CPU PyTorch setup failed.' }
    & $python -m pip install 'sentence-transformers==6.3.0' 'transformers==5.24.0'
    if ($LASTEXITCODE -ne 0) { throw 'Embedding setup failed.' }
    & $python -m pip check
    if ($LASTEXITCODE -ne 0) { throw 'Dependency check failed.' }
    New-Item -ItemType File -Force $stamp | Out-Null
}
& $python (Join-Path $PSScriptRoot 'worldview_embedding.py') gui
if ($LASTEXITCODE -ne 0) { throw 'Embedding failed. See the preceding error.' }
