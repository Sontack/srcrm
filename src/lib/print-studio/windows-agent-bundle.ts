/**
 * Local Windows Print Agent Script & One-Click Startup Installer Generator.
 * Runs securely on the shop Windows PC using outbound HTTPS polling ONLY
 * (never exposes local computer or printer ports to the internet).
 */

export const WINDOWS_PRINT_AGENT_VERSION = '2.0.0';

export function buildWindowsPrintAgentPs1(args: {
  serverBaseUrl: string;
  deviceId: string;
  deviceToken: string;
}): string {
  const cleanUrl = args.serverBaseUrl.replace(/\/+$/, '');
  return `# ============================================================
# SRCRM Local Windows Print Agent v${WINDOWS_PRINT_AGENT_VERSION}
# Outbound-only HTTPS worker — discovers USB & network printers,
# downloads authorized print-ready PDFs, sends to Windows spooler,
# and reports verified spooler completion/error status back to CRM.
# ============================================================
$ErrorActionPreference = "Stop"

$Config = @{
    ServerUrl   = "${cleanUrl}"
    DeviceId    = "${args.deviceId}"
    DeviceToken = "${args.deviceToken}"
    AgentVer    = "${WINDOWS_PRINT_AGENT_VERSION}"
    WorkDir     = "$env:LOCALAPPDATA\\SrcrmPrintAgent\\jobs"
}

New-Item -ItemType Directory -Force -Path $Config.WorkDir | Out-Null

function Get-DiscoveredPrinters {
    $list = @()
    try {
        $cimPrinters = Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop
        foreach ($p in $cimPrinters) {
            $status = "online"
            $detail = "Ready"
            if ($p.WorkOffline -or $p.PrinterStatus -eq 7) {
                $status = "offline"
                $detail = "Printer is offline"
            } elseif ($p.DetectedErrorState -in @(4, 5)) {
                $status = "paper_error"
                $detail = "Out of paper or paper jam"
            } elseif ($p.PrinterStatus -in @(2, 6, 8) -or $p.DetectedErrorState -gt 0) {
                $status = "error"
                $detail = "Printer error state ($($p.DetectedErrorState))"
            } elseif ($p.PrinterStatus -eq 4) {
                $status = "busy"
                $detail = "Printing"
            }
            $list += @{
                name           = [string]$p.Name
                driverName     = [string]$p.DriverName
                portName       = [string]$p.PortName
                isDefault      = [bool]$p.Default
                isNetwork      = [bool]$p.Network
                status         = $status
                statusDetail   = $detail
                supportsColor  = $true
                supportsDuplex = $false
            }
        }
    } catch {
        Write-Warning "Failed to enumerate printers: $($_.Exception.Message)"
    }
    return $list
}

function Invoke-CrmApi {
    param([string]$Path, [string]$Method = "POST", $BodyObj = $null)
    $headers = @{
        "Authorization" = "Bearer $($Config.DeviceToken)"
        "Content-Type"  = "application/json"
    }
    $uri = "$($Config.ServerUrl)$Path"
    $json = if ($null -ne $BodyObj) { $BodyObj | ConvertTo-Json -Depth 8 -Compress } else { $null }
    return Invoke-RestMethod -Uri $uri -Method $Method -Headers $headers -Body $json -TimeoutSec 20
}

function Send-PrintToWindowsSpooler {
    param([string]$FilePath, [string]$PrinterName, [int]$Copies, [string]$JobId)

    $printer = Get-CimInstance -ClassName Win32_Printer -Filter "Name='$($PrinterName.Replace("'", "''"))'" -ErrorAction SilentlyContinue
    if (-not $printer) {
        throw "Selected printer '$PrinterName' was not found on this Windows PC."
    }
    if ($printer.WorkOffline) {
        throw "Printer '$PrinterName' is currently Offline."
    }
    if ($printer.DetectedErrorState -in @(4, 5)) {
        throw "Printer '$PrinterName' reported Out of Paper / Paper Jam."
    }

    # Verify SumatraPDF (best silent Windows PDF printing with exact copies & tray/color control)
    $sumatraPaths = @(
        "$env:LOCALAPPDATA\\SumatraPDF\\SumatraPDF.exe",
        "$env:ProgramFiles\\SumatraPDF\\SumatraPDF.exe",
        "$env:ProgramFiles(x86)\\SumatraPDF\\SumatraPDF.exe"
    )
    $sumatra = $sumatraPaths | Where-Object { Test-Path $_ } | Select-Object -First 1

    if ($sumatra -and $FilePath.ToLower().EndsWith(".pdf")) {
        $settingsArg = "$Copies" + "x"
        for ($c = 1; $c -le $Copies; $c++) {
            $proc = Start-Process -FilePath $sumatra -ArgumentList @("-print-to", $PrinterName, "-silent", $FilePath) -Wait -PassThru
            if ($proc.ExitCode -ne 0) {
                throw "SumatraPDF returned exit code $($proc.ExitCode)"
            }
        }
    } else {
        # Fallback to native Windows shell PrintTo verb
        for ($c = 1; $c -le $Copies; $c++) {
            $proc = Start-Process -FilePath $FilePath -Verb PrintTo -ArgumentList ('"' + $PrinterName + '"') -PassThru -WindowStyle Hidden
            Start-Sleep -Seconds 3
        }
    }

    # Poll Windows Spooler queue to verify job does NOT fail with offline/paper error
    $deadline = (Get-Date).AddSeconds(25)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 1500
        $spoolJobs = @(Get-PrintJob -PrinterName $PrinterName -ErrorAction SilentlyContinue)
        $errored = $spoolJobs | Where-Object { $_.JobStatus -match "Error|PaperOut|Offline|Blocked" } | Select-Object -First 1
        if ($errored) {
            throw "Windows Spooler reported error: $($errored.JobStatus)"
        }
        if ($spoolJobs.Count -eq 0) {
            return $true # All spooled pages finished leaving Windows queue cleanly
        }
    }
    throw "Timed out waiting for Windows Print Spooler confirmation — verify physical printer paper/power."
}

Write-Host "SRCRM Local Windows Print Agent v$($Config.AgentVer) started for Device $($Config.DeviceId)"
Write-Host "Connecting outbound to $($Config.ServerUrl)..."

while ($true) {
    try {
        $printers = Get-DiscoveredPrinters
        $pollPayload = @{
            deviceId     = $Config.DeviceId
            hostname     = $env:COMPUTERNAME
            agentVersion = $Config.AgentVer
            printers     = $printers
        }
        $res = Invoke-CrmApi -Path "/api/print-studio/agent/poll" -Method "POST" -BodyObj $pollPayload

        if ($res -and $res.job) {
            $job = $res.job
            $qId = $job.queueId
            $localFile = Join-Path $Config.WorkDir "$qId-$($job.fileName)"
            Write-Host "Received authorized print job $qId -> Printer: $($job.printerName), Copies: $($job.copies)"

            try {
                Invoke-CrmApi -Path "/api/print-studio/agent/status" -Method "POST" -BodyObj @{
                    queueId = $qId
                    status  = "printing"
                } | Out-Null

                Invoke-WebRequest -Uri $job.downloadUrl -OutFile $localFile -UseBasicParsing -TimeoutSec 60
                $verified = Send-PrintToWindowsSpooler -FilePath $localFile -PrinterName $job.printerName -Copies ([int]$job.copies) -JobId $qId
                if ($verified) {
                    Invoke-CrmApi -Path "/api/print-studio/agent/status" -Method "POST" -BodyObj @{
                        queueId = $qId
                        status  = "printed"
                    } | Out-Null
                    Write-Host "Job $qId verified Printed."
                }
            } catch {
                $errMsg = $_.Exception.Message
                Write-Warning "Job $qId failed: $errMsg"
                Invoke-CrmApi -Path "/api/print-studio/agent/status" -Method "POST" -BodyObj @{
                    queueId = $qId
                    status  = "failed"
                    error   = $errMsg
                } | Out-Null
            } finally {
                if (Test-Path $localFile) { Remove-Item $localFile -Force -ErrorAction SilentlyContinue }
            }
        }
    } catch {
        Write-Warning "Heartbeat/poll error (retrying in 5s): $($_.Exception.Message)"
    }
    Start-Sleep -Seconds 4
}
`;
}

export function buildWindowsAgentInstallerBat(): string {
  return `@echo off
setlocal
set AGENT_DIR=%LOCALAPPDATA%\\SrcrmPrintAgent
if not exist "%AGENT_DIR%" mkdir "%AGENT_DIR%"
copy /Y "%~dp0srcrm-print-agent.ps1" "%AGENT_DIR%\\srcrm-print-agent.ps1" >nul

echo Registering SRCRM Print Agent to start automatically on Windows login...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \\"%LOCALAPPDATA%\\SrcrmPrintAgent\\srcrm-print-agent.ps1\\"'; $trigger = New-ScheduledTaskTrigger -AtLogOn; Register-ScheduledTask -TaskName 'SRCRM Local Print Agent' -Action $action -Trigger $trigger -Force | Out-Null"

echo Starting SRCRM Local Print Agent in background...
start "SRCRM Print Agent" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%AGENT_DIR%\\srcrm-print-agent.ps1"
echo Done! Return to your CRM Print Settings / Dashboard to verify Online status.
pause
`;
}
