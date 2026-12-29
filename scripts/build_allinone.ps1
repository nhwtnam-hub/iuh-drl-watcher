# Build dist/IUH_DRL_Watcher_AllInOne.gs từ các module trong src/*.gs
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$srcDir = Join-Path $root 'src'
$distDir = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

$order = @(
  'Config.gs',
  'Parsers.gs',
  'CalendarChecker.gs',
  'DiscordNotifier.gs',
  'SheetStore.gs',
  'Watchers.gs',
  'Main.gs'
)

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('/**')
[void]$sb.AppendLine(' * IUH DRL Watcher — All-in-One Google Apps Script Bundle')
[void]$sb.AppendLine(' * Tu dong sinh tu src/*.gs (chay 24/7 mien phi tren Google Cloud).')
[void]$sb.AppendLine(' * Cach dung: Dan toan bo file nay vao Code.gs trong Google Sheets -> Tien ich mo rong -> Apps Script.')
[void]$sb.AppendLine(' */')
[void]$sb.AppendLine('')

foreach ($file in $order) {
  $fullPath = Join-Path $srcDir $file
  $content = [System.IO.File]::ReadAllText($fullPath, [System.Text.Encoding]::UTF8).Trim()
  [void]$sb.AppendLine('// ============================================================================')
  [void]$sb.AppendLine("// FILE: $file")
  [void]$sb.AppendLine('// ============================================================================')
  [void]$sb.AppendLine($content)
  [void]$sb.AppendLine('')
}

$distPath = Join-Path $distDir 'IUH_DRL_Watcher_AllInOne.gs'
[System.IO.File]::WriteAllText($distPath, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Write-Output "Built: $distPath ($($sb.Length) chars)"
