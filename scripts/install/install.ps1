<#
  One-line installer of Skribly Agent for Windows, served as https://agent.skribly.pl/install.ps1:
    irm https://agent.skribly.pl/install.ps1 | iex
  It picks the NSIS installer of this machine (x64 or arm64) from the GitHub Releases of skribly/agent (the fixed
  names of scripts/release.mjs), checks its SHA-256 against the release's SHA256SUMS.txt and stops on any difference.
  Invoke-WebRequest writes no Zone.Identifier stream (Mark of the Web), so SmartScreen does not stop the installer;
  Unblock-File removes one anyway as a second guard. The installer runs silently for the current user only
  (/S /currentuser): no administrator rights and no UAC prompt. The app stays unsigned.
  Settings, all optional: $env:SKRIBLY_VERSION = '1.1.0' (a given release instead of the latest).
  The whole script is one function called on its last line, so a cut download runs nothing.
#>
function Install-SkriblyAgent {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $repo = 'https://github.com/skribly/agent'
  $base = "$repo/releases/latest/download"
  if ($env:SKRIBLY_VERSION) { $base = "$repo/releases/download/v$($env:SKRIBLY_VERSION.TrimStart('v'))" }

  $arch = $env:PROCESSOR_ARCHITEW6432
  if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
  switch ($arch) {
    'ARM64' { $asset = 'Skribly-Setup-arm64.exe' }
    'AMD64' { $asset = 'Skribly-Setup-x64.exe' }
    default { throw "Skribly Agent for Windows is built for x64 and arm64, this machine is $arch" }
  }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("skribly-install-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Write-Host "==> Downloading $asset from $base"
    $sums = Join-Path $tmp 'SHA256SUMS.txt'
    $file = Join-Path $tmp $asset
    Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS.txt" -OutFile $sums
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$asset" -OutFile $file

    $line = Get-Content $sums | Where-Object { ($_ -split '\s+')[1] -eq $asset } | Select-Object -First 1
    if (-not $line) { throw "SHA256SUMS.txt has no line for $asset" }
    $expected = ($line -split '\s+')[0].ToLowerInvariant()
    $actual = (Get-FileHash -Algorithm SHA256 -Path $file).Hash.ToLowerInvariant()
    if ($actual -ne $expected) { throw "SHA-256 of $asset is $actual, but SHA256SUMS.txt says $expected; nothing was installed" }
    Write-Host "==> SHA-256 matches SHA256SUMS.txt: $actual"

    if (Get-Item -Path $file -Stream Zone.Identifier -ErrorAction SilentlyContinue) {
      Write-Host '==> Removing the Mark of the Web from the download'
    }
    Unblock-File -Path $file

    Write-Host '==> Installing for the current user (silent, no administrator rights)'
    $process = Start-Process -FilePath $file -ArgumentList '/S', '/currentuser' -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "the installer stopped with exit code $($process.ExitCode); is Skribly Agent running? Quit it and try again" }

    $entry = Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue |
      Get-ItemProperty | Where-Object { $_.DisplayName -like 'Skribly*' -or $_.DisplayName -like 'Skryba*' } | Select-Object -First 1
    $folder = if ($entry) { $entry.InstallLocation } else { $null }
    if (-not $folder -and $entry -and $entry.UninstallString -match '^"?(.+)\\[^\\]+\.exe') { $folder = $Matches[1] }
    if ($entry) { Write-Host "==> Installed Skribly Agent $($entry.DisplayVersion) in $folder" }
    else { Write-Host '==> Installed Skribly Agent' }
    Write-Host '==> Start it from the Start menu: Skribly'
  }
  finally {
    Remove-Item -Recurse -Force -Path $tmp -ErrorAction SilentlyContinue
  }
}

Install-SkriblyAgent
