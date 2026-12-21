param(
    [string]$FolderId = "1qau0JJAF9A66NSSGt7kn-P3_vVrn-xWb",
    [string]$DestDir = "C:\Users\nicoz\.gemini\antigravity\scratch\salud-nico\estudios"
)

New-Item -ItemType Directory -Force -Path $DestDir | Out-Null

function Invoke-GDriveWithRetry {
    param([scriptblock]$Action, [int]$MaxRetries = 5)
    for ($i = 1; $i -le $MaxRetries; $i++) {
        $out = & $Action 2>&1
        if ($LASTEXITCODE -eq 0) {
            return $out
        }
        $msg = ($out | Out-String)
        if ($msg -match "rateLimitExceeded|RATE_LIMIT_EXCEEDED|403|429") {
            $wait = 2 * $i
            Write-Warning "Rate limited, waiting ${wait}s (attempt $i/$MaxRetries)..."
            Start-Sleep -Seconds $wait
        } else {
            throw "gdrive failed: $msg"
        }
    }
    throw "gdrive failed after $MaxRetries retries"
}

$foldersRaw = Invoke-GDriveWithRetry { gdrive readonly ls $FolderId --json }
$folders = ($foldersRaw | Out-String) | ConvertFrom-Json

foreach ($item in $folders) {
    if ($item.mimeType -eq "application/vnd.google-apps.folder") {
        $subDir = Join-Path $DestDir $item.name
        New-Item -ItemType Directory -Force -Path $subDir | Out-Null
        Start-Sleep -Milliseconds 300
        $filesRaw = Invoke-GDriveWithRetry { gdrive readonly ls $item.id --json }
        $files = ($filesRaw | Out-String) | ConvertFrom-Json
        foreach ($f in $files) {
            $outPath = Join-Path $subDir $f.name
            if (-not (Test-Path $outPath)) {
                Write-Output "Downloading $($item.name)/$($f.name)..."
                Start-Sleep -Milliseconds 300
                Invoke-GDriveWithRetry { gdrive readonly download $f.id --out $outPath } | Out-Null
            } else {
                Write-Output "Skipping existing $($item.name)/$($f.name)"
            }
        }
    } else {
        $outPath = Join-Path $DestDir $item.name
        if (-not (Test-Path $outPath)) {
            Write-Output "Downloading $($item.name)..."
            Start-Sleep -Milliseconds 300
            Invoke-GDriveWithRetry { gdrive readonly download $item.id --out $outPath } | Out-Null
        }
    }
}

Write-Output "SYNC_COMPLETE"
Get-ChildItem -Recurse -File $DestDir | Select-Object @{N='RelPath';E={$_.FullName.Replace($DestDir + '\','')}}, Length | Format-Table -AutoSize
