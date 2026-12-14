$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$desktopProcess = $null
$previousBrowserArgs = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$previousUserData = $env:WEBVIEW2_USER_DATA_FOLDER
try {
    if (Get-NetTCPConnection -LocalPort 9228 -State Listen -ErrorAction SilentlyContinue) {
        throw 'Port 9228 is already in use; close the previous desktop test first.'
    }
    & npm.cmd run tauri build -- --debug --no-bundle
    if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed' }
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9228 --remote-debugging-address=127.0.0.1'
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path (Get-Location) '.test-artifacts/webview-profile'
    $desktopProcess = Start-Process -FilePath (Join-Path (Get-Location) 'src-tauri/target/debug/stratum-studio.exe') -PassThru -WindowStyle Hidden -RedirectStandardOutput '.test-artifacts/desktop-stdout.log' -RedirectStandardError '.test-artifacts/desktop-stderr.log'
    & npx.cmd playwright test
    if ($LASTEXITCODE -ne 0) { throw 'Desktop tests failed' }
} finally {
    if ($desktopProcess -and !$desktopProcess.HasExited) { Stop-Process -Id $desktopProcess.Id }
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previousBrowserArgs
    $env:WEBVIEW2_USER_DATA_FOLDER = $previousUserData
    Pop-Location
}
