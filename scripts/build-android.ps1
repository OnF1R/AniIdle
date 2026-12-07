param(
    [switch]$SkipGradle,
    [string]$WebRoot,
    [string]$OutputApk,
    [string]$ApplicationId = 'com.animeidle.game'
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$webRoot = if ($WebRoot) {
    if ([System.IO.Path]::IsPathRooted($WebRoot)) { [System.IO.Path]::GetFullPath($WebRoot) }
    else { [System.IO.Path]::GetFullPath((Join-Path $projectRoot $WebRoot)) }
} else { Join-Path $projectRoot 'web' }
$webRoot = [System.IO.Path]::GetFullPath($webRoot)
$apkOutput = if ($OutputApk) {
    if ([System.IO.Path]::IsPathRooted($OutputApk)) { [System.IO.Path]::GetFullPath($OutputApk) }
    else { [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputApk)) }
} else { Join-Path $projectRoot 'dist\AniIdle-debug.apk' }
$apkOutput = [System.IO.Path]::GetFullPath($apkOutput)
$projectPrefix = $projectRoot.TrimEnd('\') + '\'
if (-not $apkOutput.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'APK output must stay inside the project directory.' }
if ($ApplicationId -notmatch '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$') { throw 'ApplicationId is not a valid Android package name.' }
$sdk = if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { 'C:\Program Files (x86)\Android\android-sdk' }
$buildTools = Join-Path $sdk 'build-tools\36.0.0'
$androidJar = Join-Path $sdk 'platforms\android-35\android.jar'
$build = Join-Path $projectRoot 'android\build\manual'
$staging = Join-Path $projectRoot 'android\build\apk-assets'
$dist = Split-Path -Parent $apkOutput
New-Item -ItemType Directory -Force -Path $dist, (Join-Path $build 'classes'), (Join-Path $build 'dex'), $staging | Out-Null

$stagingRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'android\build'))
if (-not ([System.IO.Path]::GetFullPath($staging).StartsWith($stagingRoot, [System.StringComparison]::OrdinalIgnoreCase))) { throw 'APK staging directory escaped the Android build directory.' }
Get-ChildItem $staging -Force | Remove-Item -Recurse -Force
Copy-Item (Join-Path $webRoot '*') $staging -Recurse -Force
$entry = Join-Path $staging 'index.html'
$html = [System.IO.File]::ReadAllText($entry, [System.Text.Encoding]::UTF8)
$entryMatch = [regex]::Match($html, '<script\s+type="module"\s+src="([^"]+)"\s*></script>')
if (-not $entryMatch.Success) { throw 'Expected a JavaScript module entry in index.html.' }
$gameEntry = Join-Path $webRoot $entryMatch.Groups[1].Value
$esbuild = Join-Path $projectRoot 'node_modules\.bin\esbuild.cmd'
if (-not (Test-Path $esbuild)) { throw 'Run npm install before building Android.' }
$bundle = "--outfile=$(Join-Path $staging 'game.bundle.js')"
& $esbuild $gameEntry --bundle --format=iife --target=chrome70 $bundle
if ($LASTEXITCODE -ne 0) { throw 'esbuild failed to bundle the game for WebView 70.' }
$html = $html.Replace($entryMatch.Value, '<script defer src="game.bundle.js"></script>')
[System.IO.File]::WriteAllText($entry, $html, [System.Text.UTF8Encoding]::new($false))

$key = Join-Path $projectRoot 'android\debug.keystore'
$oldKey = Join-Path $projectRoot 'android\build\manual\debug.keystore'
if (-not (Test-Path $key) -and (Test-Path $oldKey)) { Copy-Item $oldKey $key }
if (-not (Test-Path $key)) {
    & (Join-Path $env:JAVA_HOME 'bin\keytool.exe') -genkeypair -noprompt -keystore $key -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug,O=Android,C=US'
    if ($LASTEXITCODE -ne 0) { throw 'Debug key generation failed.' }
}

$cachedGradle = Join-Path $env:USERPROFILE '.gradle\wrapper\dists\gradle-8.9-bin\90cnw93cvbtalezasaz0blq0a\gradle-8.9\bin\gradle.bat'
if (-not $SkipGradle -and (Test-Path $cachedGradle)) {
    Push-Location (Join-Path $projectRoot 'android')
    try { & $cachedGradle --offline --no-daemon "-PapplicationId=$ApplicationId" :app:assembleDebug } finally { Pop-Location }
    if ($LASTEXITCODE -eq 0) {
        Copy-Item (Join-Path $projectRoot 'android\app\build\outputs\apk\debug\app-debug.apk') $apkOutput -Force
        Write-Output "APK: $apkOutput"
        exit 0
    }
    Write-Warning 'Gradle dependencies are unavailable offline; using installed Android SDK tools.'
}

$source = Join-Path $projectRoot 'android\app\src\main'
$java = Join-Path $source 'java\com\animeidle\game\MainActivity.java'
$manifest = Join-Path $build 'AndroidManifest.xml'
$manifestText = [System.IO.File]::ReadAllText((Join-Path $source 'AndroidManifest.xml'), [System.Text.Encoding]::UTF8)
$manifestText = $manifestText.Replace('package="com.animeidle.game"', "package=`"$ApplicationId`"")
[System.IO.File]::WriteAllText($manifest, $manifestText, [System.Text.UTF8Encoding]::new($false))
& (Join-Path $env:JAVA_HOME 'bin\javac.exe') -source 8 -target 8 -classpath $androidJar -d (Join-Path $build 'classes') $java
if ($LASTEXITCODE -ne 0) { throw 'javac failed.' }
& (Join-Path $env:JAVA_HOME 'bin\jar.exe') cf (Join-Path $build 'app.jar') -C (Join-Path $build 'classes') .
& (Join-Path $buildTools 'd8.bat') --lib $androidJar --min-api 24 --output (Join-Path $build 'dex') (Join-Path $build 'app.jar')
if ($LASTEXITCODE -ne 0) { throw 'D8 failed.' }

$unsigned = Join-Path $build 'unsigned.apk'
& (Join-Path $buildTools 'aapt2.exe') link -o $unsigned -I $androidJar --manifest $manifest --min-sdk-version 24 --target-sdk-version 28 --debug-mode
if ($LASTEXITCODE -ne 0) { throw 'aapt2 failed.' }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($unsigned, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    foreach ($asset in (Get-ChildItem -LiteralPath $staging -File -Recurse)) {
        $relative = $asset.FullName.Substring($staging.Length + 1).Replace('\', '/')
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $asset.FullName, "assets/$relative") | Out-Null
    }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $build 'dex\classes.dex'), 'classes.dex') | Out-Null
}
finally { $zip.Dispose() }

$aligned = Join-Path $build 'aligned.apk'
& (Join-Path $buildTools 'zipalign.exe') -f 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed.' }
& (Join-Path $buildTools 'apksigner.bat') sign --ks $key --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out $apkOutput $aligned
if ($LASTEXITCODE -ne 0) { throw 'APK signing failed.' }
Write-Output "APK: $apkOutput"
