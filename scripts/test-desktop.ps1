# Usage: npm run test:desktop [-- -Spec tests/desktop/<file>.spec.ts] [-- -NoBuild]
param([string]$Spec = '', [switch]$NoBuild)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$desktopProcess = $null
$previousBrowserArgs = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$previousUserData = $env:WEBVIEW2_USER_DATA_FOLDER
$previousKubeconfig = $env:KUBECONFIG
try {
    if (Get-NetTCPConnection -LocalPort 9228 -State Listen -ErrorAction SilentlyContinue) {
        throw 'Port 9228 is already in use; close the previous desktop test first.'
    }
    if (-not $NoBuild) {
        & npm.cmd run tauri build -- --debug --no-bundle
        if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed' }
    }
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9228 --remote-debugging-address=127.0.0.1'
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path (Get-Location) '.test-artifacts/webview-profile'
    # Live Discovery tests read the lab cluster through a test-only kubeconfig; the user's ~/.kube/config is never used.
    $testKubeconfig = Join-Path (Get-Location) '.test-artifacts/kubeconfig'
    Remove-Item -LiteralPath $testKubeconfig -ErrorAction SilentlyContinue
    try {
        $previousPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        if ((Get-Command kind -ErrorAction SilentlyContinue) -and ((& kind get clusters 2>$null) -contains 'stratum-lab')) {
            & kind export kubeconfig --name stratum-lab --kubeconfig $testKubeconfig 2>$null | Out-Null
        }
    } catch {
        Write-Host "kind non disponibile: test Live Discovery su Kubernetes saltati"
    } finally {
        $ErrorActionPreference = $previousPreference
    }
    $env:KUBECONFIG = $testKubeconfig
    $desktopProcess = Start-Process -FilePath (Join-Path (Get-Location) 'src-tauri/target/debug/stratum-studio.exe') -PassThru -WindowStyle Hidden -RedirectStandardOutput '.test-artifacts/desktop-stdout.log' -RedirectStandardError '.test-artifacts/desktop-stderr.log'
    if ($Spec) { & npx.cmd playwright test $Spec } else { & npx.cmd playwright test }
    if ($LASTEXITCODE -ne 0) { throw 'Desktop tests failed' }
} finally {
    if ($desktopProcess -and !$desktopProcess.HasExited) { Stop-Process -Id $desktopProcess.Id }
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previousBrowserArgs
    $env:WEBVIEW2_USER_DATA_FOLDER = $previousUserData
    $env:KUBECONFIG = $previousKubeconfig
    Pop-Location
}
