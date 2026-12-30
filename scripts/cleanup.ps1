#requires -Version 7.2
# No caller-supplied paths. Work only in the selected checkout. No purge mode.
[CmdletBinding()]
param(
    [ValidateSet('Report','Routine','Build','Tests','Browser','Temp','Full')]
    [string] $Scope = 'Routine',
    [ValidateRange(1,36500)][int] $KeepDays = 14,
    [switch] $Apply,
    [switch] $DryRun,
    [string] $Restore
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Use PowerShell 7 on Windows.' }
if ($Apply -and ($DryRun -or $Scope -eq 'Report')) { throw 'A preview cannot apply changes.' }
if ($PSBoundParameters.ContainsKey('Restore') -and ($Restore -cnotmatch '^[0-9]{8}-[0-9]{6}-[a-f0-9]{12}$' -or $PSBoundParameters.ContainsKey('Scope'))) {
    throw 'Use -Restore RUN_ID without -Scope.'
}
$root = [IO.Path]::GetFullPath((Get-Location).ProviderPath)
if ((git rev-parse --show-toplevel) -replace '/', '\' -ne $root -or $LASTEXITCODE -or
    !(Test-Path -LiteralPath "$root/.git")) { throw 'Run from a Git checkout root.' }
foreach ($checkout in $root,$PSScriptRoot) {
    $common = git -C $checkout rev-parse --path-format=absolute --git-common-dir
    if ($LASTEXITCODE -or !$common -or ($repository -and $common -ne $repository)) {
        throw 'Use the cleanup script from this repository or a linked worktree.'
    }
    $repository = $common
}
for ($parent = [IO.DirectoryInfo]::new($root); $parent; $parent = $parent.Parent) {
    if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked checkout path.' }
}
$cutoff = [DateTime]::UtcNow.AddDays(-$KeepDays)
$entries = [Collections.Generic.List[object]]::new()
$protected = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
function Update-ProtectedPaths {
    git --no-optional-locks ls-files --cached --others --exclude-standard -- .100x dist |
        ForEach-Object { [void]$protected.Add($_) }
    if ($LASTEXITCODE) { throw 'Could not establish Git ownership.' }
}
Update-ProtectedPaths

# Refuse a redirect at any level, including a pre-existing quarantine or nested checkout.
function Resolve-SafePath([string]$Name) {
    if ($Name -cnotmatch '^(?:[a-zA-Z0-9_.-]+/)*[a-zA-Z0-9_.-]+$' -or $Name -match '\.(?:/|$)') {
        throw "Unsafe relative path $Name"
    }
    $path = $root
    foreach ($part in $Name.Split('/')) {
        $path = [IO.Path]::Combine($path, $part)
        try { $attributes = [IO.File]::GetAttributes($path) }
        catch [IO.FileNotFoundException],[IO.DirectoryNotFoundException] { continue }
        if ($attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked path $Name" }
        if ($attributes -band [IO.FileAttributes]::Directory) {
            if (Test-Path -LiteralPath "$path/.git") { throw "Nested checkout at $Name" }
        } elseif ((Get-Item -LiteralPath $path -Force).LinkType) { throw "Linked file $Name" }
    }
    return $path
}
function Test-DisposableName([string]$Name) {
    return $Name -cmatch '^\.100x/smoke-data-[a-zA-Z0-9]{6}$' -or
        $Name -cmatch '^\.100x/call-mutations-[a-zA-Z0-9]{6}/streamWindows/[a-zA-Z0-9_-]+\.(tsx?|css)$' -or
        $Name -cmatch '^dist/design-diffs/[a-zA-Z0-9_-]+-expected\.png$' -or
        $Name -cmatch '^\.100x/live-Win-(113|114|12[0-6])/tested/1\.[12]\.\d+(?:-(?:stable|rc1|test[2-6]|test-eb6b2df))?/dist/(desktop/(renderer\.(js|css)|preload\.js|patcher\.js)|equibop/(renderer\.(js|css)|preload\.js|main\.js))\.map$'
}
function Get-Digest([IO.Stream]$Stream, [switch]$LeaveOpen) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToHexString($sha.ComputeHash($Stream)) }
    finally {
        $sha.Dispose()
        if (!$LeaveOpen) { $Stream.Dispose() }
    }
}
function Get-Children([string]$Name, [string]$Pattern) {
    $dir = Resolve-SafePath $Name
    if ([IO.Directory]::Exists($dir)) {
        Get-ChildItem -LiteralPath $dir -Force | Where-Object {
            $_.Name -cmatch $Pattern -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
        }
    }
}
function Test-ExtraStreams([string]$Path) {
    return [bool](Get-Item -LiteralPath $Path -Force -Stream * | Where-Object Stream -ne ':$DATA')
}
function Add-Output($Name, $Class, $Reason, $Source, $Expected = '') {
    if (!(Test-DisposableName $Name) -or $protected.Contains($Name)) { return }
    try {
        $item = Get-Item -LiteralPath (Resolve-SafePath $Name) -Force
        if ($item.LastWriteTimeUtc -gt $cutoff -or (Test-ExtraStreams $item.FullName)) { return }
        $size = 0
        $digest = ''
        if ($item.PSIsContainer) {
            if ($Class -ne 'A' -or $item.GetFileSystemInfos().Length) { return }
        } else {
            if ($Class -eq 'A' -or $item.IsReadOnly) { return }
            $size = $item.Length
            $digest = Get-Digest $item.OpenRead()
            if (!$Expected) { $Expected = Get-Digest ([IO.File]::OpenRead((Resolve-SafePath $Source))) }
            if ($Expected -ne $digest) { return }
        }
        $entries.Add([pscustomobject]@{path=$Name; size=$size; sha256=$digest; classification=$Class; reason=$Reason
            dependency=$Source; regenerable=$true; recovery='Restore from the compressed quarantine or the recorded source'
            modified=$item.LastWriteTimeUtc.ToString('o')})
    } catch { Write-Warning "Protected $Name. $($_.Exception.Message)" }
}

if ($Scope -eq 'Report') {
    $options = [IO.EnumerationOptions]::new()
    $options.AttributesToSkip = [IO.FileAttributes]::ReparsePoint
    $options.RecurseSubdirectories = $true
    $options.IgnoreInaccessible = $false
    foreach ($dir in Get-ChildItem -LiteralPath $root -Force -Directory) {
        if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        $usage = $dir.EnumerateFiles('*', $options) | Measure-Object -Property Length -Sum
        Write-Output "$($dir.Name)  $($usage.Count) files  $($usage.Sum) logical bytes"
    }
    return
}

if (!$Restore) {
    if ($Scope -in 'Temp','Routine','Full') {
        foreach ($dir in Get-Children '.100x' '^smoke-data-[a-zA-Z0-9]{6}$') {
            Add-Output ".100x/$($dir.Name)" A 'Empty installer smoke profile' 'Created empty by the smoke test'
        }
    }
    if ($Scope -in 'Browser','Routine','Full') {
        $refs = @(git ls-files -- tests/design)
        if ($LASTEXITCODE) { throw 'Cannot inspect design references.' }
        foreach ($file in Get-Children 'dist/design-diffs' '^[a-zA-Z0-9_-]+-expected\.png$') {
            $ref = 'tests/design/' + ($file.Name -replace '-expected\.png$', '.png')
            if ($refs -ccontains $ref) {
                Add-Output "dist/design-diffs/$($file.Name)" C 'Duplicate expected image, keep actual and difference images' $ref
            }
        }
    }
    if ($Scope -in 'Build','Full') {
        # The old offline upgrade sweep parked generated copies here. Never inspect real client dist or backup folders.
        foreach ($run in Get-Children '.100x' '^live-Win-(113|114|12[0-6])$') {
            $tested = ".100x/$($run.Name)/tested"
            foreach ($fixture in Get-Children $tested '^1\.[12]\.\d+(?:-[a-z0-9-]+)?$') {
                foreach ($client in 'desktop','equibop') {
                    $sub = "dist/$client"
                    try {
                        $maps = Get-Children "$tested/$($fixture.Name)/$sub" '\.map$'
                    } catch { Write-Warning $_.Exception.Message; continue }
                    foreach ($file in $maps) {
                        Add-Output "$tested/$($fixture.Name)/$sub/$($file.Name)" C 'Duplicate parked mock build map' "$tested/retry/$sub/$($file.Name)"
                    }
                }
            }
        }
    }
    if ($Scope -in 'Tests','Full') {
        # The old mutation harness copied the 1.1.4 tree. Retain any changed or incomplete copy.
        $tree = 'fea8178979208fee1cc0729df69c0eeca9e194d7'
        foreach ($dir in Get-Children '.100x' '^call-mutations-[a-zA-Z0-9]{6}$') {
            $base = ".100x/$($dir.Name)/streamWindows"
            if (!$dir.PSIsContainer -or $dir.GetFileSystemInfos().Length -ne 1) { continue }
            $tracked = @(git ls-tree --name-only $tree 2>$null)
            if ($LASTEXITCODE -or $tracked.Count -ne 17) { continue }
            $folder = Resolve-SafePath $base
            if (![IO.Directory]::Exists($folder)) { continue }
            $items = @(Get-ChildItem -LiteralPath $folder -Force)
            if ($items | Where-Object { $_.PSIsContainer -or $_.LinkType -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) }) { continue }
            if ($items.Count -ne 17 -or (Compare-Object $tracked $items.Name -CaseSensitive)) { continue }
            $start = $entries.Count
            foreach ($item in $items) {
                $blob = git rev-parse "$tree`:$($item.Name)"
                $file = Resolve-SafePath "$base/$($item.Name)"
                $guard = [IO.File]::OpenRead($file)
                try {
                    if ((git hash-object --no-filters -- $file) -ne $blob -or $LASTEXITCODE) { break }
                    $digest = Get-Digest $guard -LeaveOpen
                    Add-Output "$base/$($item.Name)" B 'Exact copy of an unmodified mutation fixture' "$tree/$($item.Name)" $digest
                } finally { $guard.Dispose() }
            }
            if ($entries.Count -ne $start + 17) { $entries.RemoveRange($start, $entries.Count - $start) }
        }
    }
}

function Get-Usage([string]$Relative) {
    $parts = $Relative.Split('/')
    if ($parts[0] -eq 'dist') { return 'dist/design-diffs' }
    if ($parts[1].StartsWith('live-Win-')) { return ".100x/$($parts[1])/tested" }
    return ".100x/$($parts[1])"
}
function Assert-Inactive($Rows) {
    $commands = @(Get-CimInstance Win32_Process -ErrorAction Stop |
        Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine } |
        ForEach-Object { $_.CommandLine.Replace('\','/') }) -join [Environment]::NewLine
    foreach ($prefix in $Rows | ForEach-Object { Get-Usage $_.path } | Sort-Object -Unique) {
        $relative = $prefix.Substring($prefix.IndexOf('/') + 1)
        $atRoot = $relative.EndsWith('/tested') -and $commands -match
            ([regex]::Escape($relative.Split('/')[0]) + '/?(?=["''\s]|$)')
        if ($atRoot -or $commands.Contains($relative, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Active process references $prefix"
        }
    }
}
function Assert-Available($Rows) {
    Assert-Inactive $Rows
    foreach ($row in $Rows) {
        if (!$row.sha256) { continue }
        $file = Resolve-SafePath $row.path
        try { [IO.File]::Open($file, 'Open', 'Read', 'None').Dispose() }
        catch { throw "Close applications using $file and preview again. No files moved." }
    }
}

function Assert-Target($row) {
    if (!(Test-DisposableName $row.path) -or $protected.Contains($row.path)) { throw 'Invalid or protected recovery target.' }
    [void](Resolve-SafePath $row.path)
    if ($row.path.StartsWith('.100x/smoke-data-')) {
        if ($row.classification -ne 'A' -or $row.sha256 -or $row.size -ne 0) { throw 'Invalid directory entry.' }
    } elseif ($row.classification -notin 'B','C' -or $row.sha256 -cnotmatch '^[A-F0-9]{64}$') {
        throw 'Invalid recovery entry.'
    }
}

function Assert-VerifiedArchive($Zip, $Rows) {
    $seen = @{}
    foreach ($row in $Rows) {
        Assert-Target $row
        if ($row.classification -eq 'A') { continue }
        $member = $Zip.GetEntry($row.sha256)
        if (!$member -or $member.Length -ne $row.size) { throw "Missing recovery data for $($row.path)" }
        if (!$seen[$row.sha256] -and (Get-Digest $member.Open()) -ne $row.sha256) { throw 'Corrupt recovery archive.' }
        $seen[$row.sha256] = $true
    }
}

if ($Restore) {
    $run = ".100x/quarantine/$Restore"
    $manifest = Get-Content -LiteralPath (Resolve-SafePath "$run/manifest.json") -Raw | ConvertFrom-Json
    if ($manifest.format -ne 1 -or $manifest.id -ne $Restore) { throw 'Invalid quarantine manifest.' }
    $entries = $manifest.entries
    foreach ($entry in $entries) { Assert-Target $entry }
}
foreach ($entry in $entries) { Write-Output "$($entry.path)  $($entry.size) bytes  $($entry.reason)" }
$total = ($entries | Measure-Object -Property size -Sum).Sum
Write-Output "Selected $($entries.Count) entries, $([long]$total) logical bytes before quarantine compression."
if (!$Apply -or !$entries.Count) { return }
if (!$Restore) {
    Assert-Available $entries
    $id = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0,12)
    $run = ".100x/quarantine/$id"
    $dest = Resolve-SafePath $run
    if (Test-Path -LiteralPath $dest) { throw 'Quarantine already exists.' }
    [void][IO.Directory]::CreateDirectory($dest)
    $manifest = [ordered]@{format=1; id=$id; scope=$Scope; entries=$entries}
    $manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Resolve-SafePath "$run/manifest.json") -Encoding utf8NoBOM
    Write-Output "Recover with -Restore $id -Apply"
    # Store each distinct payload once. The manifest preserves every relative path.
    $zip = [IO.Compression.ZipFile]::Open((Resolve-SafePath "$run/data.zip"), 'Create')
    try {
        $saved = @{}
        foreach ($entry in $entries) {
            if (!$entry.sha256 -or $saved[$entry.sha256]) { continue }
            $path = Resolve-SafePath $entry.path
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $path, $entry.sha256)
            $saved[$entry.sha256] = $true
        }
    } finally { $zip.Dispose() }
}

$conflicts = [Collections.Generic.List[string]]::new()
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-SafePath "$run/data.zip"))
try {
    Update-ProtectedPaths
    Assert-VerifiedArchive $zip $entries
    if ($Restore) { Assert-Inactive $entries } else { Assert-Available $entries }
    foreach ($entry in $entries) {
        $file = Resolve-SafePath $entry.path
        if ($Restore) {
            try {
                if (!$entry.sha256) { [void][IO.Directory]::CreateDirectory($file); continue }
                if ([IO.File]::Exists($file)) {
                    if ((Get-Digest ([IO.File]::OpenRead($file))) -ne $entry.sha256) { $conflicts.Add($entry.path) }
                    continue
                }
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
                # Interrupted extraction must never leave a partial file at the original path.
                $staged = Resolve-SafePath "$run/restore-$([Guid]::NewGuid().ToString('N'))"
                [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($entry.sha256), $staged, $false)
                if ((Get-FileHash -LiteralPath $staged).Hash -ne $entry.sha256) { throw "Recovery failed at $staged" }
                [IO.File]::SetLastWriteTimeUtc($staged, [datetime]$entry.modified)
                [IO.File]::Move($staged, (Resolve-SafePath $entry.path))
            } catch [IO.IOException],[UnauthorizedAccessException] {
                $conflicts.Add("$($entry.path) ($($_.Exception.Message))")
            }
            continue
        }
        $item = Get-Item -LiteralPath $file -Force
        if ($item.LastWriteTimeUtc.ToString('o') -ne $entry.modified -or (Test-ExtraStreams $file)) {
            throw "Changed during cleanup $file"
        }
        if (!$entry.sha256) {
            [IO.Directory]::Delete($file, $false)
        } else {
            if ($entry.classification -eq 'C' -and (Get-Digest ([IO.File]::OpenRead((Resolve-SafePath $entry.dependency)))) -ne $entry.sha256) {
                throw "Duplicate source changed for $file"
            }
            # Deny other readers/writers while checking bytes and staging the exact file.
            $staged = Resolve-SafePath "$run/pending"
            $handle = [IO.File]::Open($file, 'Open', 'Read', 'Delete')
            try {
                if ((Get-Digest $handle -LeaveOpen) -ne $entry.sha256) {
                    throw "Content changed during cleanup $file"
                }
                [IO.File]::Move($file, $staged)
            } finally { $handle.Dispose() }
            if ((Get-FileHash -LiteralPath $staged).Hash -ne $entry.sha256) { throw "Review unexpected data at $staged" }
            [IO.File]::Delete($staged)
        }
    }
} finally { $zip.Dispose() }
if ($conflicts.Count) { throw "Could not restore $($conflicts -join ', '). Existing work preserved." }
Write-Output "Completed $run"
