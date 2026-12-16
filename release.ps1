# Publishes the version in package.json as a GitHub release: the installer, and the two small files the installed app reads to find it.
#
#   npm run release            builds, then creates the release  (needs: gh auth login, a clean main that is pushed)
#   npm run release -- -Notes "What changed, in a sentence or two."
#
# Installed copies find the newest release by themselves (updates.js). The first release that had no updater, 0.0.1, cannot.
param(
  [string]$Notes = ""
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { Write-Error "GitHub's command line tool (gh) is not installed or this window has not found it yet. Open a new terminal."; exit 1 }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tag = "v$version"
$repo = "mikemartinez1974/twilite-desktop"

$dirty = (git status --porcelain | Out-String).Trim()
if ($dirty) { Write-Error "There are changes that are not committed. Commit them first, so the release matches the code:`n$dirty"; exit 1 }
git fetch --quiet origin main
$ahead = (git rev-list --count origin/main..HEAD | Out-String).Trim()
if ($ahead -ne "0") { Write-Error "There are $ahead commit(s) that are not pushed. Push first (git push)."; exit 1 }
$tags = (gh release list --repo $repo --limit 200 --json tagName --jq ".[].tagName" | Out-String)
if ($tags -split "\s+" -contains $tag) { Write-Error "$tag already exists. Raise the version in package.json first."; exit 1 }

npm run installer
if ($LASTEXITCODE -ne 0) { Write-Error "The installer did not build."; exit 1 }

$files = @("dist\Twilite-Setup-$version.exe", "dist\Twilite-Setup-$version.exe.blockmap", "dist\latest.yml")
foreach ($f in $files) { if (-not (Test-Path $f)) { Write-Error "Missing $f"; exit 1 } }

if (-not $Notes) { $Notes = "Twilite $version." }
$notesFile = Join-Path $env:TEMP "twilite-release-notes.md"
@"
$Notes

**To install:** download Twilite-Setup-$version.exe and run it. It installs for you alone and asks nothing.

**Windows will warn you.** The installer is not signed yet, so Windows shows a "Windows protected your PC" screen. Click **More info**, then **Run anyway**.

An installed copy checks for newer versions by itself and asks before it restarts.
"@ | Set-Content -Path $notesFile -Encoding utf8

gh release create $tag @files --repo $repo --target main --title "Twilite $version" --notes-file $notesFile
if ($LASTEXITCODE -ne 0) { Write-Error "The release was not created."; exit 1 }
Write-Host "Released $tag : https://github.com/$repo/releases/tag/$tag"
