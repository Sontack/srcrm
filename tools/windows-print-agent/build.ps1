$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $Root "..\..")).Path
$Csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$WinRt = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.WindowsRuntime.dll"
$WinData = "C:\Windows\System32\WinMetadata\Windows.Data.winmd"
$WinStorage = "C:\Windows\System32\WinMetadata\Windows.Storage.winmd"
$WinFoundation = "C:\Windows\System32\WinMetadata\Windows.Foundation.winmd"

if (-not (Test-Path $Csc)) { throw "csc.exe not found at $Csc" }

$BuildDir = Join-Path $Root "build"
New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null

$AgentExe = Join-Path $BuildDir "SRCRM.PrintAgent.exe"
$SetupExe = Join-Path $RepoRoot "public\downloads\SRCRM-Print-Agent-Setup.exe"
New-Item -ItemType Directory -Force -Path (Split-Path $SetupExe -Parent) | Out-Null

$SysRuntime = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll"
$SysTasks = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Threading.Tasks.dll"
$SysInteropRt = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll"

Write-Host "[1/2] Compiling SRCRM.PrintAgent.exe..."
& $Csc /nologo /optimize+ /platform:anycpu /target:winexe `
  /out:$AgentExe `
  /r:System.dll `
  /r:System.Core.dll `
  /r:System.Drawing.dll `
  /r:System.Management.dll `
  /r:System.Security.dll `
  /r:System.Web.Extensions.dll `
  /r:System.Windows.Forms.dll `
  /r:$SysRuntime `
  /r:$SysTasks `
  /r:$SysInteropRt `
  /r:$WinRt `
  /r:$WinData `
  /r:$WinStorage `
  /r:$WinFoundation `
  (Join-Path $Root "PrintAgent\PrintAgent.cs") `
  (Join-Path $Root "PrintAgent\Program.cs")

if ($LASTEXITCODE -ne 0) { throw "Failed to compile SRCRM.PrintAgent.exe" }

Write-Host "[2/2] Compiling SRCRM-Print-Agent-Setup.exe..."
& $Csc /nologo /optimize+ /platform:anycpu /target:winexe `
  /out:$SetupExe `
  /resource:"$AgentExe,SRCRM.PrintAgent.exe" `
  /r:System.dll `
  /r:System.Core.dll `
  /r:System.Drawing.dll `
  /r:System.Security.dll `
  /r:System.Web.Extensions.dll `
  /r:System.Windows.Forms.dll `
  /r:Microsoft.CSharp.dll `
  (Join-Path $Root "Setup\SetupForm.cs")

if ($LASTEXITCODE -ne 0) { throw "Failed to compile SRCRM-Print-Agent-Setup.exe" }

Get-Item $SetupExe | Select-Object Name, Length, LastWriteTime
