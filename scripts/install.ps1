# Wrapper: installs via the cross-platform Node script.
$ErrorActionPreference = "Stop"
node (Join-Path (Split-Path -Parent $PSScriptRoot) "scripts\install.mjs") @args
