using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace SrcrmPrintAgent
{
    internal static class Program
    {
        public const string AgentVersion = "2.0.0";
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
        private static volatile bool _running = true;
        private static volatile bool _connected = false;
        private static NotifyIcon _tray;

        [STAThread]
        public static int Main(string[] args)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;

            // CLI utility modes for quick diagnostics / automated verification
            if (args.Length > 0 && args[0] == "--discover")
            {
                Console.WriteLine(Json.Serialize(PrinterDiscovery.Enumerate()));
                return 0;
            }
            if (args.Length >= 3 && args[0] == "--print-local")
            {
                var testSettings = new Dictionary<string, object>();
                if (args.Length >= 4 && !string.IsNullOrEmpty(args[3]))
                {
                    testSettings["print_to_file"] = args[3];
                }
                WindowsSpoolerExecutor.PrintFile(args[1], args[2], 1, testSettings);
                Console.WriteLine("PRINTED_OK");
                return 0;
            }

            bool createdNew;
            using (var mutex = new Mutex(true, "Local\\SRCRMPrintAgentInstance", out createdNew))
            {
                if (!createdNew)
                {
                    ConfigStore.Log("Duplicate instance prevented cleanly.");
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                var menu = new ContextMenuStrip();
                var statusItem = new ToolStripMenuItem("SRCRM Print Agent v" + AgentVersion) { Enabled = false };
                var openCrm = new ToolStripMenuItem("Open Print Studio Settings", null, (s, e) =>
                {
                    var c = ConfigStore.Load();
                    string baseUrl = (c != null && !string.IsNullOrEmpty(c.ServerUrl))
                        ? c.ServerUrl.TrimEnd('/')
                        : "https://srcrm-ten.vercel.app";
                    Process.Start(new ProcessStartInfo(baseUrl + "/print-studio") { UseShellExecute = true });
                });
                var syncNow = new ToolStripMenuItem("Refresh Printers Now", null, (s, e) =>
                {
                    ThreadPool.QueueUserWorkItem(_ => PollOnce(statusItem));
                });
                var exitItem = new ToolStripMenuItem("Exit Print Agent", null, (s, e) =>
                {
                    _running = false;
                    if (_tray != null) _tray.Visible = false;
                    Application.ExitThread();
                });

                menu.Items.Add(statusItem);
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add(openCrm);
                menu.Items.Add(syncNow);
                menu.Items.Add(exitItem);

                _tray = new NotifyIcon
                {
                    Icon = SystemIcons.Information,
                    Text = "SRCRM Local Print Agent v" + AgentVersion,
                    ContextMenuStrip = menu,
                    Visible = true,
                };

                var worker = new Thread(() =>
                {
                    ConfigStore.Log("Print Agent v" + AgentVersion + " background worker started.");
                    while (_running)
                    {
                        PollOnce(statusItem);
                        for (int i = 0; i < 40 && _running; i++) Thread.Sleep(100);
                    }
                }) { IsBackground = true };
                worker.Start();

                Application.Run();
                return 0;
            }
        }

        private static void PollOnce(ToolStripMenuItem statusItem)
        {
            AgentConfig cfg = ConfigStore.Load();
            if (cfg == null || string.IsNullOrEmpty(cfg.ServerUrl) || string.IsNullOrEmpty(cfg.DeviceToken))
            {
                UpdateStatusUI(statusItem, "Not paired with CRM yet", false);
                return;
            }

            try
            {
                var printers = PrinterDiscovery.Enumerate();
                var payload = new Dictionary<string, object>
                {
                    { "deviceId", cfg.DeviceId },
                    { "hostname", Environment.MachineName },
                    { "agentVersion", AgentVersion },
                    { "printers", printers },
                };

                string respJson = PostJson(cfg.ServerUrl.TrimEnd('/') + "/api/print-studio/agent/poll", cfg.DeviceToken, Json.Serialize(payload));
                var res = Json.Deserialize<Dictionary<string, object>>(respJson);

                if (!_connected)
                {
                    ConfigStore.Log("Connected to CRM cleanly (" + printers.Count + " printers).");
                }
                UpdateStatusUI(statusItem, "Connected (" + printers.Count + " printer(s))", true);

                object jobObj;
                if (res != null && res.TryGetValue("job", out jobObj) && jobObj is Dictionary<string, object>)
                {
                    ExecuteClaimedJob(cfg, (Dictionary<string, object>)jobObj);
                }
            }
            catch (Exception ex)
            {
                if (_connected)
                {
                    ConfigStore.Log("Disconnected / Poll retry pending: " + ex.Message);
                }
                UpdateStatusUI(statusItem, "Offline (Reconnecting...)", false);
            }
        }

        private static void ExecuteClaimedJob(AgentConfig cfg, Dictionary<string, object> job)
        {
            string queueId = Convert.ToString(job["queueId"]);
            string printerName = Convert.ToString(job["printerName"]);
            string downloadUrl = Convert.ToString(job["downloadUrl"]);
            string fileName = job.ContainsKey("fileName") ? Convert.ToString(job["fileName"]) : "job.pdf";
            int copies = job.ContainsKey("copies") ? Convert.ToInt32(job["copies"]) : 1;
            var settings = job.ContainsKey("settings") ? job["settings"] as IDictionary<string, object> : null;

            string workDir = Path.Combine(ConfigStore.InstallDir, "work");
            Directory.CreateDirectory(workDir);
            string localFile = Path.Combine(workDir, queueId + "-" + fileName);

            try
            {
                ReportStatus(cfg, queueId, "printing", null);

                using (var wc = new WebClient())
                {
                    wc.DownloadFile(downloadUrl, localFile);
                }

                WindowsSpoolerExecutor.PrintFile(localFile, printerName, copies, settings);
                ReportStatus(cfg, queueId, "printed", null);
                ConfigStore.Log("Verified Printed job " + queueId + " on " + printerName);
            }
            catch (Exception ex)
            {
                ConfigStore.Log("Job " + queueId + " failed: " + ex.Message);
                try { ReportStatus(cfg, queueId, "failed", ex.Message); } catch { }
            }
            finally
            {
                try { if (File.Exists(localFile)) File.Delete(localFile); } catch { }
            }
        }

        private static void ReportStatus(AgentConfig cfg, string queueId, string status, string error)
        {
            var payload = new Dictionary<string, object>
            {
                { "queueId", queueId },
                { "status", status },
            };
            if (!string.IsNullOrEmpty(error)) payload["error"] = error;
            PostJson(cfg.ServerUrl.TrimEnd('/') + "/api/print-studio/agent/status", cfg.DeviceToken, Json.Serialize(payload));
        }

        private static string PostJson(string url, string bearerToken, string jsonBody)
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "POST";
            req.Timeout = 18000;
            req.ContentType = "application/json";
            req.Headers["Authorization"] = "Bearer " + bearerToken;
            byte[] data = Encoding.UTF8.GetBytes(jsonBody);
            req.ContentLength = data.Length;
            using (var s = req.GetRequestStream()) s.Write(data, 0, data.Length);
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static void UpdateStatusUI(ToolStripMenuItem item, string text, bool online)
        {
            _connected = online;
            try
            {
                if (_tray != null)
                {
                    _tray.Text = "SRCRM Print Agent: " + text;
                }
                if (item != null && item.GetCurrentParent() != null && item.GetCurrentParent().InvokeRequired)
                {
                    item.GetCurrentParent().BeginInvoke((Action)(() => { item.Text = text; }));
                }
                else if (item != null)
                {
                    item.Text = text;
                }
            }
            catch { }
        }
    }
}
