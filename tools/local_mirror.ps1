<#
.SYNOPSIS
  ŽYREN AI Companion v1.0 — Layer 3 Local Laptop Physical Mirror (`3-2-1` Sovereignty)
  Zero-RAM scheduled `git pull --ff-only` mirror of your Private GitHub Memory Vault
  onto your laptop's local drive, with optional offline SQLite snapshot rebuild.

.EXAMPLE
  # One-time mirror pull + local SQLite verification:
  .\tools\local_mirror.ps1 -RepoUrl "https://github.com/YOUR_USER/zyren-memory-vault.git"

  # Register silent daily + at-logon Windows Task Scheduler job (0 MB background RAM!):
  .\tools\local_mirror.ps1 -InstallScheduledTask -RepoUrl "https://github.com/YOUR_USER/zyren-memory-vault.git"
#>

param(
  [string]$VaultDir = "D:\MemoryVault\zyren-memory-vault",
  [string]$RepoUrl = "",
  [switch]$RebuildSqlite,
  [switch]$InstallScheduledTask
)

$ErrorActionPreference = "Stop"
$ScriptPath = $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent (Split-Path -Parent $ScriptPath)

if ($InstallScheduledTask) {
  $TaskName = "ZyrenAICompanionLocalMirror"
  $ArgList = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptPath`" -VaultDir `"$VaultDir`""
  if ($RepoUrl) { $ArgList += " -RepoUrl `"$RepoUrl`"" }
  if ($RebuildSqlite) { $ArgList += " -RebuildSqlite" }

  $Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $ArgList
  $TriggerDaily = New-ScheduledTaskTrigger -Daily -At "03:30AM"
  $TriggerLogon = New-ScheduledTaskTrigger -AtLogOn
  $Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

  Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger @($TriggerDaily, $TriggerLogon) -Settings $Settings -Force | Out-Null
  Write-Host "[OK] Registered Windows Scheduled Task '$TaskName' (Daily 03:30 + AtLogOn, 0 MB RAM)." -ForegroundColor Green
  exit 0
}

if (-not (Test-Path $VaultDir)) {
  if (-not $RepoUrl) {
    Write-Error "VaultDir '$VaultDir' does not exist. Provide -RepoUrl for initial clone."
    exit 1
  }
  $Parent = Split-Path -Parent $VaultDir
  if (-not (Test-Path $Parent)) { New-Item -ItemType Directory -Path $Parent -Force | Out-Null }
  Write-Host "[INFO] Cloning private vault into $VaultDir ..."
  git clone $RepoUrl $VaultDir
} else {
  Write-Host "[INFO] Pulling latest immutable deltas into $VaultDir ..."
  git -C $VaultDir pull --ff-only
}

if ($RebuildSqlite) {
  $SnapshotDb = Join-Path $VaultDir "offline_snapshot.db"
  $RebuildScript = Join-Path $RepoRoot "tools\rebuild_from_git.py"
  Write-Host "[INFO] Rebuilding verified offline SQLite + FTS5 snapshot at $SnapshotDb ..."
  python $RebuildScript --vault-dir $VaultDir --output-db $SnapshotDb
}

Write-Host "[OK] Local 3-2-1 mirror complete: $VaultDir" -ForegroundColor Green
