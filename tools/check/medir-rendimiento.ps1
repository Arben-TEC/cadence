# Mide arranque, RAM y CPU en reposo de una build de Cadence.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File tools\check\medir-rendimiento.ps1 `
#     -Exe "dist\win-unpacked\Cadence.exe" -Runs 3
#
# El arranque se mide hasta que Windows da una ventana principal al proceso.
# No es "primer pintado", pero es un proxy estable y repetible.
# La RAM es la suma del arbol de procesos (Electron usa varios).
# La CPU es el porcentaje de UN nucleo durante la ventana de medida.
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$Runs = 3,
  [int]$SettleSeconds = 8,
  [int]$CpuSeconds = 10,
  [int]$TimeoutSeconds = 40
)

$ErrorActionPreference = 'Stop'
$exePath = (Resolve-Path -LiteralPath $Exe).Path
$exeDir = Split-Path -Parent $exePath

if (Get-Process -Name 'Cadence' -ErrorAction SilentlyContinue) {
  throw 'Hay un Cadence abierto. Cierralo antes de medir.'
}

function Get-Tree([object]$procObj) {
  $rootId = [int]$procObj.Id
  $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
  $ids = New-Object 'System.Collections.Generic.HashSet[int]'
  [void]$ids.Add($rootId)
  do {
    $added = $false
    foreach ($p in $all) {
      if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) {
        [void]$ids.Add([int]$p.ProcessId)
        $added = $true
      }
    }
  } while ($added)
  return @($all | Where-Object { $ids.Contains([int]$_.ProcessId) })
}

function Get-Stats([object]$procObj) {
  $tree = Get-Tree $procObj
  $ws = 0.0
  $cpu = 0.0
  foreach ($p in $tree) {
    $ws += [double]$p.WorkingSetSize
    $cpu += ([double]$p.UserModeTime + [double]$p.KernelModeTime) / 10000000.0
  }
  return [pscustomobject]@{
    Procesos = $tree.Count
    RamMB    = [math]::Round($ws / 1MB, 1)
    CpuSeg   = [math]::Round($cpu, 2)
  }
}

$runs = @()
for ($i = 1; $i -le $Runs; $i++) {
  Get-Process -Name 'Cadence' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800

  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $proc = Start-Process -FilePath $exePath -PassThru
  $limit = $sw.Elapsed.TotalSeconds + $TimeoutSeconds
  while (-not $proc.HasExited) {
    $proc.Refresh()
    if ($proc.MainWindowHandle -ne [IntPtr]::Zero) { break }
    if ($sw.Elapsed.TotalSeconds -gt $limit) { break }
    Start-Sleep -Milliseconds 50
  }
  $startup = [math]::Round($sw.Elapsed.TotalSeconds, 2)

  Start-Sleep -Seconds $SettleSeconds
  $a = Get-Stats $proc
  Start-Sleep -Seconds $CpuSeconds
  $b = Get-Stats $proc

  $cpuPct = 0.0
  if ($CpuSeconds -gt 0) {
    $cpuPct = [math]::Round((($b.CpuSeg - $a.CpuSeg) / $CpuSeconds) * 100.0, 1)
  }

  $runs += [pscustomobject]@{
    Intento     = $i
    ArranqueSeg = $startup
    Procesos    = $b.Procesos
    RamMB       = $b.RamMB
    CpuUnNucleo = $cpuPct
  }

  & taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null
  Start-Sleep -Seconds 2
}

$runs | Format-Table -AutoSize

$ram = ($runs | Measure-Object -Property RamMB -Average).Average
$arranque = ($runs | Measure-Object -Property ArranqueSeg -Average).Average
$cpu = ($runs | Measure-Object -Property CpuUnNucleo -Average).Average
$ramMax = ($runs | Measure-Object -Property RamMB -Maximum).Maximum

"MEDIA  arranque={0:N2}s  ram={1:N1}MB  cpu={2:N1}% de un nucleo" -f $arranque, $ram, $cpu
"MAX    ram={0:N1}MB" -f $ramMax

$total = (Get-ChildItem -LiteralPath $exeDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
"TAMANO ejecutable={0:N1}MB  carpeta={1:N1}MB  archivos={2}" -f `
  ((Get-Item -LiteralPath $exePath).Length / 1MB), ($total / 1MB), `
  ((Get-ChildItem -LiteralPath $exeDir -Recurse -File).Count)
