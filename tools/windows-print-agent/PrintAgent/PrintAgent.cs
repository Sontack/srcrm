using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Printing;
using System.IO;
using System.Management;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Windows.Data.Pdf;
using Windows.Foundation;
using Windows.Storage;
using Windows.Storage.Streams;

namespace SrcrmPrintAgent
{
    internal sealed class AgentConfig
    {
        public string ServerUrl { get; set; }
        public string DeviceId { get; set; }
        public string DeviceToken { get; set; }
    }

    internal sealed class DiscoveredPrinter
    {
        public string name;
        public string driverName;
        public string portName;
        public bool isDefault;
        public bool isNetwork;
        public string status;
        public string statusDetail;
        public bool supportsColor;
        public bool supportsDuplex;
    }

    internal static class ConfigStore
    {
        public static string InstallDir
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "SRCRMPrintAgent"
                );
            }
        }

        public static string ConfigPath { get { return Path.Combine(InstallDir, "device.dat"); } }
        public static string LogPath { get { return Path.Combine(InstallDir, "agent.log"); } }

        public static AgentConfig Load()
        {
            if (!File.Exists(ConfigPath)) return null;
            byte[] encrypted = File.ReadAllBytes(ConfigPath);
            byte[] raw = ProtectedData.Unprotect(encrypted, null, DataProtectionScope.CurrentUser);
            string json = Encoding.UTF8.GetString(raw);
            return new JavaScriptSerializer().Deserialize<AgentConfig>(json);
        }

        public static void Save(AgentConfig cfg)
        {
            Directory.CreateDirectory(InstallDir);
            string json = new JavaScriptSerializer().Serialize(cfg);
            byte[] encrypted = ProtectedData.Protect(Encoding.UTF8.GetBytes(json), null, DataProtectionScope.CurrentUser);
            File.WriteAllBytes(ConfigPath, encrypted);
        }

        public static void Log(string msg)
        {
            try
            {
                Directory.CreateDirectory(InstallDir);
                File.AppendAllText(
                    LogPath,
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + msg + Environment.NewLine
                );
            }
            catch { }
        }
    }

    internal static class PrinterDiscovery
    {
        public static List<DiscoveredPrinter> Enumerate()
        {
            var list = new List<DiscoveredPrinter>();
            try
            {
                using (var searcher = new ManagementObjectSearcher("SELECT Name, DriverName, PortName, Default, Network, WorkOffline, PrinterStatus, DetectedErrorState FROM Win32_Printer"))
                {
                    foreach (ManagementObject p in searcher.Get())
                    {
                        bool offline = ConvertToBool(p["WorkOffline"]);
                        int printerStatus = ConvertToInt(p["PrinterStatus"]);
                        int errorState = ConvertToInt(p["DetectedErrorState"]);

                        string status = "online";
                        string detail = "Ready";

                        if (offline || printerStatus == 7)
                        {
                            status = "offline";
                            detail = "Printer is offline";
                        }
                        else if (errorState == 4 || errorState == 5)
                        {
                            status = "paper_error";
                            detail = errorState == 4 ? "Out of paper" : "Paper jam";
                        }
                        else if (printerStatus == 2 || printerStatus == 6 || printerStatus == 8 || errorState > 0)
                        {
                            status = "error";
                            detail = "Printer reported error state (" + errorState + ")";
                        }
                        else if (printerStatus == 4)
                        {
                            status = "busy";
                            detail = "Printing";
                        }

                        string pName = Convert.ToString(p["Name"]) ?? "";
                        bool canColor = true;
                        bool canDuplex = false;
                        try
                        {
                            var ps = new PrinterSettings { PrinterName = pName };
                            canColor = ps.SupportsColor;
                            canDuplex = ps.CanDuplex;
                        }
                        catch { }

                        list.Add(new DiscoveredPrinter
                        {
                            name = pName,
                            driverName = Convert.ToString(p["DriverName"]) ?? "",
                            portName = Convert.ToString(p["PortName"]) ?? "",
                            isDefault = ConvertToBool(p["Default"]),
                            isNetwork = ConvertToBool(p["Network"]),
                            status = status,
                            statusDetail = detail,
                            supportsColor = canColor,
                            supportsDuplex = canDuplex,
                        });
                    }
                }
            }
            catch (Exception ex)
            {
                ConfigStore.Log("Printer discovery error: " + ex.Message);
            }
            return list;
        }

        private static bool ConvertToBool(object val)
        {
            if (val == null || val == DBNull.Value) return false;
            try { return Convert.ToBoolean(val); } catch { return false; }
        }

        private static int ConvertToInt(object val)
        {
            if (val == null || val == DBNull.Value) return 0;
            try { return Convert.ToInt32(val); } catch { return 0; }
        }
    }

    internal static class WindowsSpoolerExecutor
    {
        public static void PrintFile(string filePath, string printerName, int copies, IDictionary<string, object> settings)
        {
            var printers = PrinterDiscovery.Enumerate();
            var target = printers.Find(p => string.Equals(p.name, printerName, StringComparison.OrdinalIgnoreCase));
            if (target == null)
                throw new InvalidOperationException("Printer '" + printerName + "' was not found on this Windows PC.");
            if (target.status == "offline")
                throw new InvalidOperationException("Printer '" + printerName + "' is currently Offline.");
            if (target.status == "paper_error")
                throw new InvalidOperationException("Printer '" + printerName + "': " + target.statusDetail);

            List<Image> pages = LoadPrintablePages(filePath);
            try
            {
                if (pages.Count == 0)
                    throw new InvalidOperationException("No printable pages found in file.");

                using (var doc = new PrintDocument())
                {
                    doc.DocumentName = Path.GetFileName(filePath);
                    doc.PrinterSettings.PrinterName = printerName;
                    doc.PrinterSettings.Copies = (short)Math.Max(1, Math.Min(200, copies));

                    string outPdf = GetSettingStr(settings, "print_to_file", "");
                    if (!string.IsNullOrEmpty(outPdf))
                    {
                        doc.PrinterSettings.PrintToFile = true;
                        doc.PrinterSettings.PrintFileName = outPdf;
                    }

                    string orientation = GetSettingStr(settings, "orientation", "portrait");
                    doc.DefaultPageSettings.Landscape = string.Equals(orientation, "landscape", StringComparison.OrdinalIgnoreCase);

                    string colorMode = GetSettingStr(settings, "color_mode", "color");
                    if (doc.PrinterSettings.SupportsColor)
                        doc.DefaultPageSettings.Color = string.Equals(colorMode, "color", StringComparison.OrdinalIgnoreCase);

                    string duplex = GetSettingStr(settings, "duplex_mode", "single");
                    if (doc.PrinterSettings.CanDuplex)
                    {
                        if (duplex == "long_edge") doc.PrinterSettings.Duplex = Duplex.Vertical;
                        else if (duplex == "short_edge") doc.PrinterSettings.Duplex = Duplex.Horizontal;
                        else doc.PrinterSettings.Duplex = Duplex.Simplex;
                    }

                    string paperSize = GetSettingStr(settings, "paper_size", "A4");
                    foreach (PaperSize ps in doc.PrinterSettings.PaperSizes)
                    {
                        if (ps.PaperName.IndexOf(paperSize, StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            doc.DefaultPageSettings.PaperSize = ps;
                            break;
                        }
                    }

                    int idx = 0;
                    doc.PrintPage += (sender, e) =>
                    {
                        Image img = pages[idx];
                        RectangleF bounds = e.PageBounds;
                        float ratio = Math.Min(bounds.Width / img.Width, bounds.Height / img.Height);
                        float drawW = img.Width * ratio;
                        float drawH = img.Height * ratio;
                        float x = bounds.Left + (bounds.Width - drawW) / 2f;
                        float y = bounds.Top + (bounds.Height - drawH) / 2f;
                        e.Graphics.DrawImage(img, x, y, drawW, drawH);
                        idx++;
                        e.HasMorePages = idx < pages.Count;
                    };

                    doc.PrintController = new StandardPrintController();
                    doc.Print();
                }

                VerifySpoolerCompletion(printerName);
            }
            finally
            {
                foreach (var img in pages) img.Dispose();
            }
        }

        private static T AwaitOp<T>(IAsyncOperation<T> op)
        {
            using (var done = new ManualResetEventSlim(false))
            {
                op.Completed = (info, status) => done.Set();
                done.Wait();
                if (op.Status == AsyncStatus.Error)
                {
                    throw op.ErrorCode ?? new InvalidOperationException("Windows WinRT operation failed.");
                }
                return op.GetResults();
            }
        }

        private static void AwaitAction(IAsyncAction action)
        {
            using (var done = new ManualResetEventSlim(false))
            {
                action.Completed = (info, status) => done.Set();
                done.Wait();
                if (action.Status == AsyncStatus.Error)
                {
                    throw action.ErrorCode ?? new InvalidOperationException("Windows WinRT action failed.");
                }
            }
        }

        private static List<Image> LoadPrintablePages(string filePath)
        {
            var pages = new List<Image>();
            string ext = (Path.GetExtension(filePath) ?? "").ToLowerInvariant();
            if (ext == ".pdf")
            {
                Exception threadErr = null;
                var mta = new Thread(() =>
                {
                    StorageFile file = null;
                    PdfDocument pdfDoc = null;
                    try
                    {
                        string absPath = Path.GetFullPath(filePath);
                        file = AwaitOp(StorageFile.GetFileFromPathAsync(absPath));
                        pdfDoc = AwaitOp(PdfDocument.LoadFromFileAsync(file));
                        for (uint i = 0; i < pdfDoc.PageCount; i++)
                        {
                            using (PdfPage page = pdfDoc.GetPage(i))
                            using (var outStream = new InMemoryRandomAccessStream())
                            {
                                var renderOpts = new PdfPageRenderOptions
                                {
                                    DestinationWidth = (uint)Math.Round(page.Size.Width * 3.0),
                                    DestinationHeight = (uint)Math.Round(page.Size.Height * 3.0),
                                };
                                AwaitAction(page.RenderToStreamAsync(outStream, renderOpts));
                                uint size = (uint)outStream.Size;
                                outStream.Seek(0);
                                using (var reader = new DataReader(outStream))
                                {
                                    AwaitOp(reader.LoadAsync(size));
                                    byte[] pngBytes = new byte[size];
                                    reader.ReadBytes(pngBytes);
                                    using (var ms = new MemoryStream(pngBytes))
                                    using (var tmp = new Bitmap(ms))
                                    {
                                        pages.Add(new Bitmap(tmp));
                                    }
                                }
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        threadErr = ex;
                    }
                    finally
                    {
                        if (pdfDoc != null && Marshal.IsComObject(pdfDoc))
                            try { Marshal.FinalReleaseComObject(pdfDoc); } catch { }
                        if (file != null && Marshal.IsComObject(file))
                            try { Marshal.FinalReleaseComObject(file); } catch { }
                        GC.Collect();
                        GC.WaitForPendingFinalizers();
                    }
                });
                mta.SetApartmentState(ApartmentState.MTA);
                mta.Start();
                mta.Join();
                if (threadErr != null) throw new InvalidOperationException(threadErr.Message, threadErr);
            }
            else
            {
                using (var fs = File.OpenRead(filePath))
                using (var tmp = new Bitmap(fs))
                {
                    pages.Add(new Bitmap(tmp));
                }
            }
            return pages;
        }

        private static void VerifySpoolerCompletion(string printerName)
        {
            DateTime deadline = DateTime.UtcNow.AddSeconds(30);
            string escaped = printerName.Replace("'", "''");
            while (DateTime.UtcNow < deadline)
            {
                Thread.Sleep(1200);
                int activeCount = 0;
                using (var searcher = new ManagementObjectSearcher("SELECT Name, JobStatus, Status FROM Win32_PrintJob"))
                {
                    foreach (ManagementObject job in searcher.Get())
                    {
                        string jName = Convert.ToString(job["Name"]) ?? "";
                        if (!jName.StartsWith(printerName + ",", StringComparison.OrdinalIgnoreCase)) continue;
                        activeCount++;
                        string jStatus = Convert.ToString(job["JobStatus"]) ?? "";
                        if (jStatus.IndexOf("Error", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            jStatus.IndexOf("Paper", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            jStatus.IndexOf("Offline", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            throw new InvalidOperationException("Windows Spooler error on " + escaped + ": " + jStatus);
                        }
                    }
                }
                if (activeCount == 0) return;
            }
            throw new TimeoutException("Timed out waiting for Windows Print Spooler confirmation.");
        }

        private static string GetSettingStr(IDictionary<string, object> dict, string key, string fallback)
        {
            object val;
            if (dict != null && dict.TryGetValue(key, out val) && val != null)
                return Convert.ToString(val);
            return fallback;
        }
    }
}
