<#
    .SYNOPSIS
    Portable Verification & Normalization Suite (RE-Remake-AI-Studio)
    .DESCRIPTION
    Checks .gitattributes, conditional Batch L-1/L-2 & PowerShell UTF-8 BOM/CRLF/dual-AST,
    AGENTS.md line budget, full public-zone Hangul/PII & binary guard, and Git .local/ hygiene.
#>

param(
    [switch]$Normalize
)

$ErrorActionPreference = 'Stop'

$testsDir = $PSScriptRoot
$repoRoot = Split-Path -Path $testsDir -Parent

function Test-ExcludedRelPath {
    param([Parameter(Mandatory = $true)][string]$RelPath)
    $normRel = '\' + ($RelPath -replace '/', '\')
    return ($normRel -match '\\(\.git|\.local|dist|build|\.venv|venv|node_modules|__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache)\\')
}

function Test-AllowedDocsImagePath {
    param([Parameter(Mandatory = $true)][string]$RelPath)
    $norm = ($RelPath -replace '/', '\')
    return ($norm -match '^docs\\(?:personal\\)?images\\[^\\]+\.png$')
}

function Test-BytesEqual {
    param([byte[]]$A, [byte[]]$B)
    if ($null -eq $A -or $null -eq $B -or $A.Length -ne $B.Length) { return $false }
    for ($i = 0; $i -lt $A.Length; $i++) {
        if ($A[$i] -ne $B[$i]) { return $false }
    }
    return $true
}

function Invoke-GitLines {
    param(
        [Parameter(Mandatory = $true)][string]$GitExe,
        [Parameter(Mandatory = $true)][string]$RepoDir,
        [Parameter(Mandatory = $true)][string[]]$GitArgs
    )
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $rawOut = & $GitExe -C $RepoDir @GitArgs 2>&1
        $rc = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    $lines = @($rawOut | ForEach-Object { $_.ToString() } | Where-Object { $_ -and $_.Length -gt 0 })
    return [PSCustomObject]@{
        ExitCode = $rc
        Lines    = $lines
    }
}

$batFiles = @(Get-ChildItem -Path $repoRoot -Include '*.bat', '*.cmd' -Recurse -File -Force | Where-Object {
    $rel = $_.FullName.Substring($repoRoot.Length + 1)
    -not (Test-ExcludedRelPath -RelPath $rel)
})
$ps1Files = @(Get-ChildItem -Path $repoRoot -Filter '*.ps1' -Recurse -File -Force | Where-Object {
    $rel = $_.FullName.Substring($repoRoot.Length + 1)
    -not (Test-ExcludedRelPath -RelPath $rel)
})

if ($Normalize) {
    Write-Output '=== 0. NORMALIZE ENCODINGS & CRLF ==='
    $normCount = 0
    foreach ($bf in $batFiles) {
        $curBytes = [System.IO.File]::ReadAllBytes($bf.FullName)
        $raw      = [System.IO.File]::ReadAllText($bf.FullName, [System.Text.Encoding]::UTF8)
        $norm     = ($raw -replace "`r?`n", "`r`n")
        $tgtBytes = [System.Text.Encoding]::ASCII.GetBytes($norm)
        if (-not (Test-BytesEqual -A $curBytes -B $tgtBytes)) {
            [System.IO.File]::WriteAllBytes($bf.FullName, $tgtBytes)
            $normCount++
        }
    }
    $utf8Bom     = New-Object System.Text.UTF8Encoding($true)
    $bomPreamble = $utf8Bom.GetPreamble()
    foreach ($pf in $ps1Files) {
        $curBytes  = [System.IO.File]::ReadAllBytes($pf.FullName)
        $raw       = [System.IO.File]::ReadAllText($pf.FullName, [System.Text.Encoding]::UTF8)
        $norm      = ($raw -replace "`r?`n", "`r`n")
        $bodyBytes = $utf8Bom.GetBytes($norm)
        $tgtBytes  = New-Object byte[] ($bomPreamble.Length + $bodyBytes.Length)
        [Array]::Copy($bomPreamble, 0, $tgtBytes, 0, $bomPreamble.Length)
        [Array]::Copy($bodyBytes, 0, $tgtBytes, $bomPreamble.Length, $bodyBytes.Length)
        if (-not (Test-BytesEqual -A $curBytes -B $tgtBytes)) {
            [System.IO.File]::WriteAllBytes($pf.FullName, $tgtBytes)
            $normCount++
        }
    }
    Write-Output ("Checked {0} batch and {1} PowerShell file(s); normalized {2} file(s)." -f $batFiles.Count, $ps1Files.Count, $normCount)
}

Write-Output "`n=== 1. GITATTRIBUTES & EOL POLICY ==="
$gitAttrPath = Join-Path $repoRoot '.gitattributes'
if (-not (Test-Path -LiteralPath $gitAttrPath -PathType Leaf)) {
    throw "Missing required .gitattributes at $gitAttrPath"
}
$gitAttrText = [System.IO.File]::ReadAllText($gitAttrPath, [System.Text.Encoding]::UTF8)
$reqRules = New-Object 'System.Collections.Generic.List[string]'
if ($batFiles.Count -gt 0) {
    $reqRules.Add('\*\.bat\s+text\s+eol=crlf')
    $reqRules.Add('\*\.cmd\s+text\s+eol=crlf')
}
if ($ps1Files.Count -gt 0) {
    $reqRules.Add('\*\.ps1\s+text\s+eol=crlf')
}
foreach ($req in $reqRules) {
    if ($gitAttrText -notmatch $req) {
        throw ".gitattributes missing required CRLF rule matching /$req/"
    }
}
Write-Output '.gitattributes policy: PASS'

Write-Output "`n=== 2. ENCODING, CRLF & CONDITIONAL STACK CHECKS ==="
if ($batFiles.Count -eq 0) {
    Write-Output 'No .bat/.cmd files found (skipped)'
} else {
    foreach ($bf in $batFiles) {
        $bytes    = [System.IO.File]::ReadAllBytes($bf.FullName)
        $raw      = [System.IO.File]::ReadAllText($bf.FullName, [System.Text.Encoding]::UTF8)
        $lfOnly   = [regex]::Matches($raw, "(?<!`r)`n").Count
        $nonAscii = [regex]::Matches($raw, '[^\x00-\x7F]').Count
        $hasBom   = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
        $codeLines = @(($raw -split "`r`n") | Where-Object {
            $t = $_.Trim()
            $t -and ($t -notmatch '^::') -and ($t -notmatch '^REM\b')
        })
        $parens = @($codeLines | Where-Object { ($_ -replace '%ProgramFiles\(x86\)%', '') -match '[\(\)]' })
        Write-Output ("{0}: HasBom={1} | LfOnly={2} | NonAscii={3} | ParenLines={4}" -f $bf.Name, $hasBom, $lfOnly, $nonAscii, $parens.Count)
        if ($hasBom -or $lfOnly -ne 0 -or $nonAscii -ne 0 -or $parens.Count -ne 0) {
            throw "Batch file $($bf.Name) failed L-1/L-2 checks!"
        }
    }
}

$backtickToken = ([char]0x60 + 'e')
if ($ps1Files.Count -eq 0) {
    Write-Output 'No .ps1 files found (skipped)'
} else {
    foreach ($pf in $ps1Files) {
        $bytes    = [System.IO.File]::ReadAllBytes($pf.FullName)
        $raw      = [System.IO.File]::ReadAllText($pf.FullName, [System.Text.Encoding]::UTF8)
        $lfOnly   = [regex]::Matches($raw, "(?<!`r)`n").Count
        $backtick = [regex]::Matches($raw, [regex]::Escape($backtickToken)).Count
        $hasBom   = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
        Write-Output ("{0}: Utf8Bom={1} | LfOnly={2} | PS6-BacktickE={3}" -f $pf.Name, $hasBom, $lfOnly, $backtick)
        if (-not $hasBom -or $lfOnly -ne 0 -or $backtick -ne 0) {
            throw "$($pf.Name) failed UTF-8 BOM, CRLF, or PS 5.1 escape check!"
        }
    }
}

Write-Output "`n=== 3. DUAL-ENGINE AST PARSE ==="
if ($ps1Files.Count -eq 0) {
    Write-Output 'No .ps1 files found (skipped)'
} else {
    $verifiedEngines = 0

    $pwshExe = $null
    $pwshCandidates = New-Object 'System.Collections.Generic.List[string]'
    $pwshCmd = Get-Command 'pwsh' -ErrorAction SilentlyContinue
    if ($pwshCmd -and $pwshCmd.Source) { $pwshCandidates.Add($pwshCmd.Source) }
    $pwshCandidates.Add("$env:ProgramFiles\PowerShell\7\pwsh.exe")
    $pwshCandidates.Add("${env:ProgramFiles(x86)}\PowerShell\7\pwsh.exe")

    foreach ($cand in $pwshCandidates) {
        if (-not $cand) { continue }
        $ok = $false
        try {
            $null = & $cand -NoProfile -Command 'exit 0' 2>$null
            if ($LASTEXITCODE -eq 0) { $ok = $true }
        } catch {
            $ok = $false
        }
        if ($ok) {
            $pwshExe = $cand
            break
        }
    }

    if (-not $pwshExe) {
        Write-Output 'pwsh inaccessible/not found in current environment (skipped)'
    } else {
        foreach ($pf in $ps1Files) {
            $safeP     = $pf.FullName.Replace("'", "''")
            $astScript = "`$errs = `$null; [void][System.Management.Automation.Language.Parser]::ParseFile('$safeP', [ref]`$null, [ref]`$errs); Write-Output ('ParseErrors=' + `$errs.Count); if (`$errs.Count -gt 0) { `$errs | ForEach-Object { Write-Output `$_ }; exit 1 }"
            $encCmd    = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($astScript))
            $out       = & $pwshExe -NoProfile -EncodedCommand $encCmd 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw "pwsh AST parse failed on $($pf.Name): $out"
            }
            $summary = $out | Where-Object { $_ -match 'ParseErrors=' } | Select-Object -First 1
            Write-Output "pwsh [$($pf.Name)]: $summary"
        }
        $verifiedEngines++
    }

    $ps51Cmd = Get-Command 'powershell.exe' -ErrorAction SilentlyContinue
    if (-not $ps51Cmd) {
        Write-Output 'powershell.exe not found (skipped)'
    } else {
        foreach ($pf in $ps1Files) {
            $safeP     = $pf.FullName.Replace("'", "''")
            $astScript = "`$errs = `$null; [void][System.Management.Automation.Language.Parser]::ParseFile('$safeP', [ref]`$null, [ref]`$errs); Write-Output ('ParseErrors=' + `$errs.Count); if (`$errs.Count -gt 0) { `$errs | ForEach-Object { Write-Output `$_ }; exit 1 }"
            $encCmd    = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($astScript))
            $out       = & $ps51Cmd.Source -NoProfile -EncodedCommand $encCmd 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw "powershell.exe AST parse failed on $($pf.Name): $out"
            }
            $summary = $out | Where-Object { $_ -match 'ParseErrors=' } | Select-Object -First 1
            Write-Output "powershell.exe [$($pf.Name)]: $summary"
        }
        $verifiedEngines++
    }

    if ($verifiedEngines -eq 0) {
        throw 'No PowerShell engine was available to verify AST parsing!'
    }
}

Write-Output "`n=== 4. AGENTS.MD, PUBLIC-ZONE HYGIENE & BINARY GUARD ==="
$agentsPath = Join-Path $repoRoot 'AGENTS.md'
if (-not (Test-Path -LiteralPath $agentsPath -PathType Leaf)) {
    throw "Missing required concise AGENTS.md at $agentsPath"
}
$agentsLines = ([System.IO.File]::ReadAllLines($agentsPath, [System.Text.Encoding]::UTF8)).Count
if ($agentsLines -gt 80) {
    throw "AGENTS.md exceeds 80 lines ($agentsLines lines). Move details into .local/context/ or docs/."
}
Write-Output "AGENTS.md line budget ($agentsLines <= 80): PASS"

# Opt-in e.g. @('.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico') if this repo intentionally tracks docs images.
$allowedBinaryExts = @()
$forbiddenBinaryExts = @(
    '.exe', '.dll', '.msi', '.so', '.dylib',
    '.zip', '.7z', '.rar', '.tar', '.gz',
    '.db', '.sqlite', '.sqlite3', '.pyc', '.pyo',
    '.mp4', '.mkv', '.mov', '.avi', '.wav', '.mp3', '.flac',
    '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp'
)

$piiRegex    = 'C:\\Users\\'
$hangulRegex = '[\uAC00-\uD7A3\u3131-\u318E]'

$publicFiles = @(Get-ChildItem -Path $repoRoot -Recurse -File -Force | Where-Object {
    $rel = $_.FullName.Substring($repoRoot.Length + 1)
    ($rel -ne '.git') -and (-not (Test-ExcludedRelPath -RelPath $rel))
})

$checkedPublic = 0
foreach ($pf in $publicFiles) {
    $rel = $pf.FullName.Substring($repoRoot.Length + 1)
    $ext = $pf.Extension.ToLowerInvariant()
    if (($ext -in $allowedBinaryExts) -or (Test-AllowedDocsImagePath -RelPath $rel)) {
        $checkedPublic++
        continue
    }
    if ($ext -in $forbiddenBinaryExts) {
        throw "Public hygiene failed: binary file detected in $rel"
    }

    $sample = $null
    $fs = [System.IO.File]::OpenRead($pf.FullName)
    try {
        $bufLen = [int][Math]::Min(8192, $fs.Length)
        if ($bufLen -gt 0) {
            $sample = New-Object byte[] $bufLen
            $read = $fs.Read($sample, 0, $bufLen)
            if ($read -lt $bufLen) {
                [Array]::Resize([ref]$sample, $read)
            }
        }
    } finally {
        $fs.Dispose()
    }
    if ($null -ne $sample -and [Array]::IndexOf($sample, [byte]0) -ge 0) {
        throw "Public hygiene failed: binary (null-byte) file detected in $rel"
    }

    $text = [System.IO.File]::ReadAllText($pf.FullName, [System.Text.Encoding]::UTF8)
    if ($text -match $hangulRegex) {
        throw "Public hygiene failed: Hangul detected in $rel"
    }
    if ($text -match $piiRegex) {
        throw "Public hygiene failed: local user path detected in $rel"
    }
    $checkedPublic++
}

$releaseNotes = @(Get-ChildItem -Path (Join-Path $repoRoot '.local\release\RELEASE_NOTES_*.md') -File -ErrorAction SilentlyContinue)
foreach ($rn in $releaseNotes) {
    $rel  = $rn.FullName.Substring($repoRoot.Length + 1)
    $text = [System.IO.File]::ReadAllText($rn.FullName, [System.Text.Encoding]::UTF8)
    if ($text -match $hangulRegex) {
        throw "Public hygiene failed: Hangul detected in $rel"
    }
    if ($text -match $piiRegex) {
        throw "Public hygiene failed: local user path detected in $rel"
    }
}
Write-Output ("Checked {0} public file(s) and {1} release note(s): zero Hangul, PII, or unauthorized binaries." -f $checkedPublic, $releaseNotes.Count)

Write-Output "`n=== 5. GIT HYGIENE (.LOCAL/ & TRACKED BINARIES, CONDITIONAL) ==="
$dotGitPath = Join-Path $repoRoot '.git'
$gitCmd     = Get-Command 'git' -ErrorAction SilentlyContinue
if (-not (Test-Path -LiteralPath $dotGitPath) -or -not $gitCmd) {
    Write-Output 'No .git directory or git binary found (Git leak check skipped)'
} else {
    $lsLocal = Invoke-GitLines -GitExe $gitCmd.Source -RepoDir $repoRoot -GitArgs @('ls-files', '--', '.local')
    if ($lsLocal.ExitCode -ne 0) {
        throw "git ls-files failed: $($lsLocal.Lines -join ' ')"
    }
    if ($lsLocal.Lines.Count -gt 0) {
        throw "Git hygiene failed: tracked .local/ file(s) detected: $($lsLocal.Lines -join ', ')"
    }

    $statusRes = Invoke-GitLines -GitExe $gitCmd.Source -RepoDir $repoRoot -GitArgs @('status', '--porcelain', '--untracked-files=all')
    if ($statusRes.ExitCode -ne 0) {
        throw "git status failed: $($statusRes.Lines -join ' ')"
    }
    foreach ($line in $statusRes.Lines) {
        if ($line.Length -le 3) { continue }
        $rawPath = $line.Substring(3)
        if ($rawPath -match '(^| -> )"?\.local/') {
            throw "Git hygiene failed: .local/ exposed in git status (check .gitignore or unstage): $rawPath"
        }
    }

    $lsAll = Invoke-GitLines -GitExe $gitCmd.Source -RepoDir $repoRoot -GitArgs @('ls-files')
    if ($lsAll.ExitCode -ne 0) {
        throw "git ls-files failed: $($lsAll.Lines -join ' ')"
    }
    $gitCandidatePaths = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($tp in $lsAll.Lines) {
        $null = $gitCandidatePaths.Add($tp.Trim('"'))
    }
    foreach ($line in $statusRes.Lines) {
        if ($line.Length -le 3) { continue }
        $xy = $line.Substring(0, 2)
        if ($xy -match 'D' -and $xy -notmatch 'A|M|R|C|\?') { continue }
        $rawPath = $line.Substring(3)
        if ($rawPath -match '^.+ -> (.+)$') {
            $rawPath = $Matches[1]
        }
        $null = $gitCandidatePaths.Add($rawPath.Trim('"'))
    }
    foreach ($gp in $gitCandidatePaths) {
        $ext = [System.IO.Path]::GetExtension($gp).ToLowerInvariant()
        if ($ext -and ($ext -in $forbiddenBinaryExts) -and ($ext -notin $allowedBinaryExts) -and (-not (Test-AllowedDocsImagePath -RelPath $gp))) {
            throw "Git hygiene failed: binary file tracked or exposed in Git: $gp"
        }
    }
    Write-Output 'Git hygiene (.local/ & tracked binaries): PASS'
}

Write-Output "`nALL CHECKS PASSED!"
exit 0
