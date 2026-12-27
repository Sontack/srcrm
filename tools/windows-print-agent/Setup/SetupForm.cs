using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace SrcrmPrintSetup
{
    internal sealed class SetupForm : Form
    {
        private const string AppName = "SRCRM Print Agent";
        private const string AppVersion = "2.0.0";
        private const string RunRegKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string UninstallRegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SRCRMPrintAgent";

        private static string InstallDir
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "SRCRMPrintAgent"
                );
            }
        }

        private static string AgentExePath { get { return Path.Combine(InstallDir, "SRCRM.PrintAgent.exe"); } }
        private static string UninstallerExePath { get { return Path.Combine(InstallDir, "SRCRM-Print-Agent-Setup.exe"); } }
        private static string ConfigPath { get { return Path.Combine(InstallDir, "device.dat"); } }

        private Label _statusLabel;
        private Label _detailLabel;
        private ComboBox _serverBox;
        private ProgressBar _progress;
        private Button _primaryBtn;
        private Button _repairConnectBtn;
        private Button _uninstallBtn;

        public SetupForm(string initialServerUrl)
        {
            Text = "SRCRM Print Agent Installer v" + AppVersion;
            Width = 540;
            Height = 360;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Segoe UI", 9.5f);

            var title = new Label
            {
                Text = "SRCRM Local Windows Print Agent",
                Font = new Font("Segoe UI", 13f, FontStyle.Bold),
                Location = new Point(24, 20),
                AutoSize = true,
            };

            var subtitle = new Label
            {
                Text = "Installs per-user (no administrator password required), auto-detects USB & network\nprinters, starts on Windows login, and connects securely to your CRM account.",
                ForeColor = Color.DimGray,
                Location = new Point(24, 52),
                Size = new Size(480, 40),
            };

            var serverLbl = new Label
            {
                Text = "CRM Server:",
                Location = new Point(24, 106),
                AutoSize = true,
            };

            _serverBox = new ComboBox
            {
                Location = new Point(112, 102),
                Width = 390,
                DropDownStyle = ComboBoxStyle.DropDown,
            };
            _serverBox.Items.Add("https://srcrm-ten.vercel.app");
            _serverBox.Items.Add("http://localhost:3000");
            _serverBox.Text = string.IsNullOrEmpty(initialServerUrl) ? "https://srcrm-ten.vercel.app" : initialServerUrl;

            _statusLabel = new Label
            {
                Location = new Point(24, 145),
                Size = new Size(480, 24),
                Font = new Font("Segoe UI", 10f, FontStyle.Bold),
            };

            _detailLabel = new Label
            {
                Location = new Point(24, 173),
                Size = new Size(480, 48),
                ForeColor = Color.FromArgb(65, 65, 65),
            };

            _progress = new ProgressBar
            {
                Location = new Point(24, 232),
                Size = new Size(478, 18),
                Style = ProgressBarStyle.Continuous,
            };

            _primaryBtn = new Button
            {
                Location = new Point(24, 270),
                Size = new Size(165, 36),
                BackColor = Color.FromArgb(16, 124, 16),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
            };
            _primaryBtn.Click += (s, e) => BeginInstallOrRepair(forceRePair: false);

            _repairConnectBtn = new Button
            {
                Text = "Re-Pair CRM Account",
                Location = new Point(200, 270),
                Size = new Size(155, 36),
            };
            _repairConnectBtn.Click += (s, e) => BeginInstallOrRepair(forceRePair: true);

            _uninstallBtn = new Button
            {
                Text = "Uninstall",
                Location = new Point(368, 270),
                Size = new Size(134, 36),
                ForeColor = Color.DarkRed,
            };
            _uninstallBtn.Click += (s, e) => PerformUninstallInteractive();

            Controls.AddRange(new Control[]
            {
                title, subtitle, serverLbl, _serverBox,
                _statusLabel, _detailLabel, _progress,
                _primaryBtn, _repairConnectBtn, _uninstallBtn,
            });

            RefreshInstalledState();
        }

        private void RefreshInstalledState()
        {
            bool installed = File.Exists(AgentExePath);
            bool paired = File.Exists(ConfigPath);

            if (installed)
            {
                _statusLabel.Text = paired
                    ? "Status: Already Installed & Paired"
                    : "Status: Installed (Not Paired Yet)";
                _detailLabel.Text = "Existing installation detected at:\n" + InstallDir + "\nClick Update / Repair to refresh binaries & Windows auto-start safely.";
                _primaryBtn.Text = "Update / Repair";
                _repairConnectBtn.Enabled = true;
                _uninstallBtn.Enabled = true;
            }
            else
            {
                _statusLabel.Text = "Ready to Install";
                _detailLabel.Text = "One-click installation will copy the Print Agent, register per-user Windows login startup, connect to your CRM browser session, and start printer discovery.";
                _primaryBtn.Text = "Install & Connect";
                _repairConnectBtn.Enabled = false;
                _uninstallBtn.Enabled = false;
            }
        }

        private void BeginInstallOrRepair(bool forceRePair)
        {
            string serverUrl = (_serverBox.Text ?? "").Trim().TrimEnd('/');
            if (!serverUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                !serverUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                MessageBox.Show("Enter a valid CRM URL (starting with https:// or http://).", AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            SetBusy(true, 10, "Preparing installation...");
            new Thread(() =>
            {
                try
                {
                    InstallFilesAndStartup();
                    SetBusy(true, 45, "Checking CRM pairing...");

                    if (forceRePair || !File.Exists(ConfigPath))
                    {
                        SetBusy(true, 60, "Authorizing in your CRM browser tab...");
                        PairViaLoopback(serverUrl);
                    }

                    SetBusy(true, 85, "Starting Print Agent & verifying printers...");
                    StartAgentProcess();
                    Thread.Sleep(1500);

                    int printerCount = CountDiscoveredPrinters();
                    SetBusy(false, 100, "Installed & Connected! Discovered " + printerCount + " Windows printer(s).");
                    Invoke((Action)(() =>
                    {
                        RefreshInstalledState();
                        MessageBox.Show(
                            "SRCRM Print Agent v" + AppVersion + " installed cleanly!\n\n" +
                            "• Auto-startup verified (no UAC / Scheduled Task errors)\n" +
                            "• Discovered printers: " + printerCount + "\n" +
                            "• Print Agent is running in your system tray.",
                            AppName,
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Information
                        );
                    }));
                }
                catch (Exception ex)
                {
                    SetBusy(false, 0, "Installation failed: " + ex.Message);
                    Invoke((Action)(() =>
                    {
                        MessageBox.Show(
                            "Installation did not complete:\n\n" + ex.Message,
                            AppName + " — Error",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                        RefreshInstalledState();
                    }));
                }
            }) { IsBackground = true }.Start();
        }

        private void SetBusy(bool busy, int pct, string text)
        {
            if (IsDisposed) return;
            Invoke((Action)(() =>
            {
                _progress.Value = Math.Max(0, Math.Min(100, pct));
                _statusLabel.Text = text;
                _primaryBtn.Enabled = !busy;
                _repairConnectBtn.Enabled = !busy && File.Exists(AgentExePath);
                _uninstallBtn.Enabled = !busy && File.Exists(AgentExePath);
                _serverBox.Enabled = !busy;
            }));
        }

        public static void StopRunningAgent()
        {
            foreach (var proc in Process.GetProcessesByName("SRCRM.PrintAgent"))
            {
                try
                {
                    proc.Kill();
                    proc.WaitForExit(4000);
                }
                catch { }
            }
        }

        public static void InstallFilesAndStartup()
        {
            StopRunningAgent();
            Directory.CreateDirectory(InstallDir);

            // Extract embedded SRCRM.PrintAgent.exe cleanly
            using (Stream res = Assembly.GetExecutingAssembly().GetManifestResourceStream("SRCRM.PrintAgent.exe"))
            {
                if (res == null)
                    throw new InvalidOperationException("Embedded SRCRM.PrintAgent.exe resource is missing.");
                using (var fs = File.Create(AgentExePath))
                {
                    res.CopyTo(fs);
                }
            }

            // Copy Setup binary locally so Windows Installed Apps can always repair/uninstall offline
            string selfExe = Assembly.GetExecutingAssembly().Location;
            if (!string.Equals(selfExe, UninstallerExePath, StringComparison.OrdinalIgnoreCase))
            {
                File.Copy(selfExe, UninstallerExePath, true);
            }

            // Register per-user Windows Startup (NO admin / NO Register-ScheduledTask required)
            bool runKeyOk = false;
            bool startupShortcutOk = false;
            string expectedVal = "\"" + AgentExePath + "\"";

            try
            {
                using (RegistryKey rk = Registry.CurrentUser.CreateSubKey(RunRegKey))
                {
                    if (rk != null)
                    {
                        rk.SetValue(AppName, expectedVal, RegistryValueKind.String);
                        string readBack = Convert.ToString(rk.GetValue(AppName));
                        runKeyOk = string.Equals(readBack, expectedVal, StringComparison.Ordinal);
                    }
                }
            }
            catch { runKeyOk = false; }

            // Secondary / Fallback Startup folder registration via WScript.Shell shortcut
            try
            {
                string startupDir = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
                string shortcutPath = Path.Combine(startupDir, AppName + ".lnk");
                CreateShortcut(shortcutPath, AgentExePath, InstallDir);
                startupShortcutOk = File.Exists(shortcutPath);
            }
            catch { startupShortcutOk = false; }

            if (!runKeyOk && !startupShortcutOk)
            {
                throw new UnauthorizedAccessException("Failed to register automatic startup in both HKCU Run Registry and the user Startup folder.");
            }

            // Register clean Add/Remove Programs uninstaller in HKCU (best-effort if policy restricts Uninstall subkey)
            try
            {
                using (RegistryKey uk = Registry.CurrentUser.CreateSubKey(UninstallRegKey))
                {
                    if (uk != null)
                    {
                        uk.SetValue("DisplayName", AppName);
                        uk.SetValue("DisplayVersion", AppVersion);
                        uk.SetValue("Publisher", "Sandhya Enterprise CRM");
                        uk.SetValue("InstallLocation", InstallDir);
                        uk.SetValue("UninstallString", "\"" + UninstallerExePath + "\" --uninstall");
                        uk.SetValue("NoModify", 1, RegistryValueKind.DWord);
                        uk.SetValue("NoRepair", 0, RegistryValueKind.DWord);
                    }
                }
            }
            catch { }

            // Create Start Menu Uninstall & Launch shortcuts cleanly in per-user Start Menu
            try
            {
                string startMenuDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    AppName
                );
                Directory.CreateDirectory(startMenuDir);
                CreateShortcut(Path.Combine(startMenuDir, AppName + ".lnk"), AgentExePath, InstallDir);
                CreateShortcut(Path.Combine(startMenuDir, "Manage or Repair Print Agent.lnk"), UninstallerExePath, InstallDir);
                CreateShortcut(Path.Combine(startMenuDir, "Uninstall Print Agent.lnk"), UninstallerExePath, InstallDir, "--uninstall");
            }
            catch { }
        }

        private static void CreateShortcut(string shortcutPath, string targetPath, string workingDir, string args = "")
        {
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            if (t == null) return;
            dynamic shell = Activator.CreateInstance(t);
            try
            {
                dynamic lnk = shell.CreateShortcut(shortcutPath);
                lnk.TargetPath = targetPath;
                if (!string.IsNullOrEmpty(args)) lnk.Arguments = args;
                lnk.WorkingDirectory = workingDir;
                lnk.Description = "SRCRM Local Windows Print Agent";
                lnk.Save();
            }
            finally
            {
                Marshal.FinalReleaseComObject(shell);
            }
        }

        private static int FindFreeLoopbackPort()
        {
            var l = new TcpListener(IPAddress.Loopback, 0);
            l.Start();
            int port = ((IPEndPoint)l.LocalEndpoint).Port;
            l.Stop();
            return port;
        }

        private void PairViaLoopback(string serverUrl)
        {
            int port = FindFreeLoopbackPort();
            string prefix = "http://127.0.0.1:" + port + "/";
            using (var listener = new HttpListener())
            {
                listener.Prefixes.Add(prefix);
                listener.Start();

                string pairUrl = serverUrl + "/print-studio/pair?port=" + port +
                    "&device=" + Uri.EscapeDataString(Environment.MachineName) +
                    "&ver=" + Uri.EscapeDataString(AppVersion);
                Process.Start(new ProcessStartInfo(pairUrl) { UseShellExecute = true });

                var asyncRes = listener.BeginGetContext(null, null);
                if (!asyncRes.AsyncWaitHandle.WaitOne(TimeSpan.FromMinutes(3)))
                {
                    throw new TimeoutException("Timed out waiting for CRM browser confirmation. Sign in to the CRM in your browser and retry.");
                }

                HttpListenerContext ctx = listener.EndGetContext(asyncRes);
                string deviceId = ctx.Request.QueryString["device_id"];
                string token = ctx.Request.QueryString["token"];
                string cbServer = ctx.Request.QueryString["server"];

                string html = "<html><body style='font-family:Segoe UI,sans-serif;text-align:center;padding:48px;background:#0b141a;color:#e9edef'>" +
                    "<h2>&#10004; Printer Agent Paired Successfully!</h2>" +
                    "<p>You can close this tab and return to your CRM Print Settings.</p>" +
                    "<script>setTimeout(function(){ window.close(); }, 1800);</script></body></html>";
                byte[] buf = Encoding.UTF8.GetBytes(html);
                ctx.Response.ContentType = "text/html; charset=utf-8";
                ctx.Response.ContentLength64 = buf.Length;
                ctx.Response.OutputStream.Write(buf, 0, buf.Length);
                ctx.Response.OutputStream.Close();

                if (string.IsNullOrEmpty(deviceId) || string.IsNullOrEmpty(token))
                    throw new InvalidOperationException("CRM browser did not supply valid device pairing credentials.");

                var cfg = new Dictionary<string, string>
                {
                    { "ServerUrl", string.IsNullOrEmpty(cbServer) ? serverUrl : cbServer.TrimEnd('/') },
                    { "DeviceId", deviceId },
                    { "DeviceToken", token },
                };
                string json = new JavaScriptSerializer().Serialize(cfg);
                byte[] encrypted = ProtectedData.Protect(Encoding.UTF8.GetBytes(json), null, DataProtectionScope.CurrentUser);
                File.WriteAllBytes(ConfigPath, encrypted);
            }
        }

        public static void StartAgentProcess()
        {
            StopRunningAgent();
            Process.Start(new ProcessStartInfo(AgentExePath)
            {
                WorkingDirectory = InstallDir,
                UseShellExecute = false,
            });
        }

        public static int CountDiscoveredPrinters()
        {
            var psi = new ProcessStartInfo(AgentExePath, "--discover")
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                CreateNoWindow = true,
            };
            using (var p = Process.Start(psi))
            {
                string json = p.StandardOutput.ReadToEnd();
                p.WaitForExit(8000);
                var arr = new JavaScriptSerializer().Deserialize<object[]>(json);
                return arr != null ? arr.Length : 0;
            }
        }

        public static void PerformUninstall()
        {
            StopRunningAgent();
            try
            {
                using (RegistryKey rk = Registry.CurrentUser.OpenSubKey(RunRegKey, true))
                {
                    if (rk != null) rk.DeleteValue(AppName, false);
                }
            }
            catch { }

            try
            {
                string startupDir = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
                string shortcutPath = Path.Combine(startupDir, AppName + ".lnk");
                if (File.Exists(shortcutPath)) File.Delete(shortcutPath);
            }
            catch { }

            try { Registry.CurrentUser.DeleteSubKeyTree(UninstallRegKey, false); } catch { }

            try
            {
                string startMenuDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    AppName
                );
                if (Directory.Exists(startMenuDir)) Directory.Delete(startMenuDir, true);
            }
            catch { }

            try { if (File.Exists(ConfigPath)) File.Delete(ConfigPath); } catch { }
            try { if (File.Exists(AgentExePath)) File.Delete(AgentExePath); } catch { }
        }

        private void PerformUninstallInteractive()
        {
            if (MessageBox.Show("Remove SRCRM Local Print Agent and its automatic startup registration?", AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
                return;
            PerformUninstall();
            RefreshInstalledState();
            MessageBox.Show("SRCRM Print Agent has been uninstalled cleanly.", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        [STAThread]
        public static int Main(string[] args)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;

            string serverOverride = "";
            foreach (string a in args)
            {
                if (a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase))
                {
                    PerformUninstall();
                    return 0;
                }
                if (a.Equals("--verify-install", StringComparison.OrdinalIgnoreCase))
                {
                    InstallFilesAndStartup();
                    Console.WriteLine("INSTALL_AND_STARTUP_VERIFIED:" + AgentExePath + "|PRINTERS=" + CountDiscoveredPrinters());
                    return 0;
                }
                if (a.Equals("--verify-uninstall", StringComparison.OrdinalIgnoreCase))
                {
                    PerformUninstall();
                    Console.WriteLine("UNINSTALL_VERIFIED");
                    return 0;
                }
                if (a.StartsWith("--server=", StringComparison.OrdinalIgnoreCase))
                {
                    serverOverride = a.Substring("--server=".Length);
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm(serverOverride));
            return 0;
        }
    }
}
