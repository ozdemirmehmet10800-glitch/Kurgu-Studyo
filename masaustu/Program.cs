// Kurgu Stüdyo masaüstü başlatıcısı.
// Arayüz dosyaları exe'nin içine gömülür; yalnızca bu bilgisayardan erişilen küçük bir
// sunucuyla verilir ve Microsoft Edge motorunda, adres çubuğu olmayan kendi penceresinde açılır.
// C# 5 ile derlenir (Windows ile gelen csc.exe).
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Kurgu Stüdyo")]
[assembly: AssemblyProduct("Kurgu Stüdyo")]
[assembly: AssemblyDescription("Video kurgu uygulaması")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class Program
{
    const string Title = "Kurgu Stüdyo";
    // Sabit kalmalı: kayıtlı projeler tarayıcı depolamasında bu adrese bağlıdır.
    const int Port = 47615;
    static readonly string Url = "http://127.0.0.1:" + Port + "/";

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string className, string windowName);
    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr window, int command);

    [STAThread]
    static int Main(string[] args)
    {
        string browser = FindBrowser();
        if (browser == null) return Fail("Microsoft Edge veya Google Chrome bulunamadı.");

        // Uygulamaya özel profil: kullanıcının tarayıcı ayarlarından ve verilerinden ayrı
        string profile = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KurguStudyo", "profil");
        Directory.CreateDirectory(profile);
        string arguments = "--app=" + Url + " --user-data-dir=\"" + profile + "\"" +
            " --no-first-run --no-default-browser-check --disable-sync --disable-background-mode --start-maximized";
        foreach (string arg in args)
            if (arg.StartsWith("--")) arguments += " " + arg;

        bool first;
        using (Mutex mutex = new Mutex(true, "Local\\KurguStudyo", out first))
        {
            if (!first)
            {
                // Zaten çalışıyor: açık pencereyi öne getir, pencere yoksa yenisini aç
                IntPtr window = FindWindow(null, Title);
                if (window == IntPtr.Zero) Process.Start(browser, arguments);
                else
                {
                    if (IsIconic(window)) ShowWindow(window, 9);
                    SetForegroundWindow(window);
                }
                return 0;
            }

            TcpListener server = new TcpListener(IPAddress.Loopback, Port);
            try
            {
                server.ExclusiveAddressUse = true;
                server.Start();
            }
            catch (SocketException)
            {
                return Fail(Port + " numaralı bağlantı noktasını başka bir program kullanıyor.");
            }
            Thread listener = new Thread(delegate() { Serve(server); });
            listener.IsBackground = true;
            listener.Start();

            try
            {
                using (Process process = Process.Start(browser, arguments)) process.WaitForExit();
                // Edge işi başka bir sürece devredebilir; profil kapanana kadar sunucu açık kalır
                Thread.Sleep(1500);
                while (ProfileInUse(profile)) Thread.Sleep(1000);
            }
            catch (Exception error)
            {
                return Fail("Pencere açılamadı: " + error.Message);
            }
            finally
            {
                server.Stop();
            }
        }
        return 0;
    }

    static int Fail(string message)
    {
        MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }

    static string FindBrowser()
    {
        foreach (string name in new string[] { "msedge.exe", "chrome.exe" })
        {
            foreach (RegistryKey root in new RegistryKey[] { Registry.LocalMachine, Registry.CurrentUser })
            {
                using (RegistryKey key = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + name))
                {
                    string path = key == null ? null : key.GetValue(null) as string;
                    if (path != null && File.Exists(path.Trim('"'))) return path.Trim('"');
                }
            }
        }
        return null;
    }

    // Chromium açık olduğu sürece profil klasöründeki "lockfile" silinemez
    static bool ProfileInUse(string profile)
    {
        string path = Path.Combine(profile, "lockfile");
        if (!File.Exists(path)) return false;
        try
        {
            File.Delete(path);
            return false;
        }
        catch (IOException) { return true; }
        catch (UnauthorizedAccessException) { return true; }
    }

    static void Serve(TcpListener server)
    {
        while (true)
        {
            TcpClient client;
            try { client = server.AcceptTcpClient(); }
            catch (SocketException) { return; }
            catch (ObjectDisposedException) { return; }
            catch (InvalidOperationException) { return; }
            ThreadPool.QueueUserWorkItem(delegate { Handle(client); });
        }
    }

    // Yalnızca exe'ye gömülü dosyalar verilir; diskten hiçbir şey okunmaz
    static void Handle(TcpClient client)
    {
        try
        {
            using (client)
            using (NetworkStream stream = client.GetStream())
            {
                stream.ReadTimeout = 5000;
                stream.WriteTimeout = 5000;
                StreamReader reader = new StreamReader(stream, Encoding.ASCII);
                string request = reader.ReadLine();
                if (request == null) return;
                string header;
                while (!string.IsNullOrEmpty(header = reader.ReadLine())) { }

                string[] parts = request.Split(' ');
                byte[] body = null;
                string name = "";
                if (parts.Length >= 2 && (parts[0] == "GET" || parts[0] == "HEAD"))
                {
                    name = Uri.UnescapeDataString(parts[1].Split('?')[0]).TrimStart('/');
                    if (name.Length == 0) name = "index.html";
                    body = Resource(name);
                }

                string head = body == null
                    ? "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n"
                    : "HTTP/1.1 200 OK\r\nContent-Type: " + ContentType(name) +
                      "\r\nContent-Length: " + body.Length + "\r\nCache-Control: no-store\r\n";
                byte[] headBytes = Encoding.ASCII.GetBytes(head + "Connection: close\r\n\r\n");
                stream.Write(headBytes, 0, headBytes.Length);
                if (body != null && parts[0] == "GET") stream.Write(body, 0, body.Length);
            }
        }
        // Tarayıcı bağlantıyı yarıda kesebilir; sunucu çalışmaya devam eder
        catch (IOException) { }
        catch (SocketException) { }
    }

    static byte[] Resource(string name)
    {
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (stream == null) return null;
            MemoryStream copy = new MemoryStream();
            stream.CopyTo(copy);
            return copy.ToArray();
        }
    }

    static string ContentType(string name)
    {
        switch (Path.GetExtension(name))
        {
            case ".html": return "text/html; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".js": return "text/javascript; charset=utf-8";
            case ".ico": return "image/x-icon";
            default: return "application/octet-stream";
        }
    }
}
