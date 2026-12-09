# 把 unlock-music 转好的歌搬进网站
# 用法：把 mp3/flac/m4a 直接拖到桌面上的「把歌放进网站.bat」图标上
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Files)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
$dst  = Join-Path $root 'source\music'
$exts = @('.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav')

if (-not (Test-Path $dst)) { New-Item -ItemType Directory -Force -Path $dst | Out-Null }

if (-not $Files -or $Files.Count -eq 0) {
    Write-Host ""
    Write-Host "  没有收到文件。" -ForegroundColor Yellow
    Write-Host "  做法：把转好的 mp3 拖到这个 bat 图标上（一次可以拖好几个）"
    Write-Host "  或者：把歌丢进这个文件夹再双击本程序 -> $dst"
    Write-Host ""
    $pick = Read-Host "  要现在手动选文件吗？(y/N)"
    if ($pick -eq 'y') {
        Add-Type -AssemblyName System.Windows.Forms
        $dlg = New-Object System.Windows.Forms.OpenFileDialog
        $dlg.Multiselect = $true
        $dlg.Filter = '音频|*.mp3;*.flac;*.m4a;*.aac;*.ogg;*.opus;*.wav'
        if ($dlg.ShowDialog() -eq 'OK') { $Files = $dlg.FileNames } else { return }
    } else { return }
}

# 收集：拖进来的 + 目录里已有的未处理文件
$pool = New-Object System.Collections.Generic.List[string]
foreach ($f in $Files) { if (Test-Path -LiteralPath $f) { $pool.Add((Resolve-Path -LiteralPath $f).Path) } }
Get-ChildItem $dst -File | Where-Object { $exts -contains $_.Extension.ToLower() } | ForEach-Object { $pool.Add($_.FullName) }

$ok = 0
foreach ($p in ($pool | Select-Object -Unique)) {
    $ext = [IO.Path]::GetExtension($p).ToLower()
    if ($exts -notcontains $ext) { Write-Host ("  跳过（不是音频）: " + (Split-Path $p -Leaf)) -ForegroundColor DarkGray; continue }
    if ((Split-Path $p -Parent) -eq $dst) { $ok++; continue }

    # 目标文件名：纯英文安全名，避免 URL 里一堆 %E6%B5%85
    $base = [IO.Path]::GetFileNameWithoutExtension($p)
    $safe = ($base -replace '[^\x00-\x7F]', '' -replace '[^\w\-]', '-' -replace '-{2,}', '-').Trim('-')
    if (-not $safe) { $safe = 'song' }
    $target = Join-Path $dst ($safe + $ext)
    $i = 2
    while (Test-Path -LiteralPath $target) { $target = Join-Path $dst ("$safe-$i" + $ext); $i++ }
    Copy-Item -LiteralPath $p -Destination $target
    Write-Host ("  收下: " + (Split-Path $p -Leaf) + "  ->  " + (Split-Path $target -Leaf)) -ForegroundColor Green
    $ok++
}

Write-Host ""
Write-Host ("  完成，source\music 现在有 " + $ok + " 个文件可用。") -ForegroundColor Cyan
Write-Host "  下一步：打开站长管理台 -> 音乐 -> 点「扫描 source/music 补进歌单」-> 发布上线" -ForegroundColor Cyan
Write-Host ""
Read-Host "  按回车关闭"
