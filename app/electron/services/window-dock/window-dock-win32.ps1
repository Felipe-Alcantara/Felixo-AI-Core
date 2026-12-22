# Ajudante do encaixe de janelas no Windows (window-dock-win32.cjs). Fica vivo,
# le um pedido JSON por linha na entrada e responde uma linha JSON na saida.
#
# Regras: nenhuma relacao de dono entre janelas (juntaria as filas de entrada e o
# Felixo travaria junto); toda escrita e assincrona (programa travado nao segura
# nada); titulos nunca vao para log. Arquivo em ASCII: o PowerShell 5.1 le script
# sem BOM na pagina de codigo do sistema.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public class Janela { public string id; public string title; public string app; public bool resizable; public bool elevated; }
public class Aviso { public string type; public string id; public bool tooBig; }

public static class Dock {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct PLACEMENT { public int length, flags, showCmd; public POINT min, max; public RECT normal; }

  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT rect);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref PLACEMENT placement);
  [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr h, ref PLACEMENT placement);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out RECT value, int size);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetWindowFlag(IntPtr h, int attribute, out int value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder path, ref int size);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int infoClass, IntPtr value, int length, out int needed);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);

  const int GWL_STYLE = -16, GWL_EXSTYLE = -20;
  const int WS_THICKFRAME = 0x40000, WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000;
  const uint GW_HWNDPREV = 3, GW_OWNER = 4;
  const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10, SWP_ASYNC = 0x4000;
  const int SW_SHOWNORMAL = 1, SW_SHOWMINIMIZED = 2, SW_SHOWNOACTIVATE = 4, SW_SHOWMINNOACTIVE = 7;
  const int WPF_ASYNC = 0x4;

  class Item {
    public IntPtr h; public PLACEMENT original; public RECT target; public bool shown, tooBig;
    public int tries, raises; public int applied, raised;
  }
  static readonly Dictionary<string, Item> items = new Dictionary<string, Item>();
  static IntPtr host = IntPtr.Zero, lastForeground = IntPtr.Zero;

  public static int Count { get { return items.Count; } }

  // Nivel de integridade (baixo, medio, alto): e o que o Windows usa para barrar um
  // processo comum mexendo em janela de administrador. Sem acesso, o maior possivel.
  static int Integrity(uint pid) {
    IntPtr process = OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return int.MaxValue;
    try {
      IntPtr token;
      if (!OpenProcessToken(process, 0x8, out token)) return int.MaxValue;
      try {
        int needed;
        GetTokenInformation(token, 25, IntPtr.Zero, 0, out needed);
        IntPtr label = Marshal.AllocHGlobal(needed);
        try {
          if (!GetTokenInformation(token, 25, label, needed, out needed)) return int.MaxValue;
          IntPtr sid = Marshal.ReadIntPtr(label);
          int last = Marshal.ReadByte(GetSidSubAuthorityCount(sid)) - 1;
          return Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)last));
        } finally { Marshal.FreeHGlobal(label); }
      } finally { CloseHandle(token); }
    } finally { CloseHandle(process); }
  }

  static bool Blocked(uint pid) {
    return Integrity(pid) > Integrity((uint)Process.GetCurrentProcess().Id);
  }

  static string AppName(uint pid) {
    IntPtr process = OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return "";
    try {
      var text = new StringBuilder(1024);
      int size = text.Capacity;
      if (!QueryFullProcessImageNameW(process, 0, text, ref size)) return "";
      try {
        string description = FileVersionInfo.GetVersionInfo(text.ToString()).FileDescription;
        if (!string.IsNullOrEmpty(description) && description.Trim().Length > 0) return description.Trim();
      } catch (Exception) { }
      return Path.GetFileNameWithoutExtension(text.ToString());
    } finally { CloseHandle(process); }
  }

  // Janelas de topo que a pessoa reconhece (as do Alt+Tab), fora as do Felixo.
  public static List<Janela> List(uint ownPid) {
    var list = new List<Janela>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      int style = GetWindowLong(h, GWL_STYLE), ex = GetWindowLong(h, GWL_EXSTYLE);
      if ((ex & WS_EX_TOOLWINDOW) != 0) return true;
      if (GetWindow(h, GW_OWNER) != IntPtr.Zero && (ex & WS_EX_APPWINDOW) == 0) return true;
      int cloaked;
      if (DwmGetWindowFlag(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      var title = new StringBuilder(512);
      GetWindowTextW(h, title, title.Capacity);
      if (title.Length == 0) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == ownPid) return true;
      list.Add(new Janela {
        id = h.ToInt64().ToString(), title = title.ToString(), app = AppName(pid),
        resizable = (style & WS_THICKFRAME) != 0, elevated = Blocked(pid)
      });
      return true;
    }, IntPtr.Zero);
    return list;
  }

  public static void Attach(string id) {
    if (items.ContainsKey(id)) return;
    var h = new IntPtr(long.Parse(id));
    if (!IsWindow(h)) throw new InvalidOperationException("closed");
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    if (Blocked(pid)) throw new InvalidOperationException("elevated");
    var placement = new PLACEMENT();
    placement.length = Marshal.SizeOf(typeof(PLACEMENT));
    if (!GetWindowPlacement(h, ref placement)) throw new InvalidOperationException("closed");
    items[id] = new Item { h = h, original = placement };
  }

  // O retangulo visivel: o GetWindowRect inclui as bordas invisiveis do Windows 10/11.
  static RECT Frame(IntPtr h) {
    RECT frame;
    if (DwmGetWindowAttribute(h, 9, out frame, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out frame);
    return frame;
  }

  static void Apply(Item item) {
    if (IsIconic(item.h) || IsZoomed(item.h)) ShowWindowAsync(item.h, SW_SHOWNOACTIVATE);
    int left = 0, top = 0, right = 0, bottom = 0;
    if (!IsIconic(item.h) && !IsZoomed(item.h)) {
      RECT outer, frame = Frame(item.h);
      GetWindowRect(item.h, out outer);
      left = frame.Left - outer.Left; top = frame.Top - outer.Top;
      right = outer.Right - frame.Right; bottom = outer.Bottom - frame.Bottom;
    }
    RECT t = item.target;
    SetWindowPos(item.h, IntPtr.Zero, t.Left - left, t.Top - top, t.Right - t.Left + left + right,
      t.Bottom - t.Top + top + bottom, SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNC);
    item.applied = Environment.TickCount;
  }

  static bool IsAbove(IntPtr h, IntPtr reference) {
    for (IntPtr w = GetWindow(reference, GW_HWNDPREV); w != IntPtr.Zero; w = GetWindow(w, GW_HWNDPREV))
      if (w == h) return true;
    return false;
  }

  static void Order(IntPtr h, IntPtr after) {
    SetWindowPos(h, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNC);
  }

  // Logo acima do Felixo. Se o Windows recusar (quem pede nao esta em primeiro
  // plano), sobe pelo caminho de sempre no topo e desfaz em seguida.
  static void Raise(Item item) {
    if (host == IntPtr.Zero || !IsWindow(host) || IsAbove(item.h, host)) { item.raises = 0; return; }
    if (item.raises >= 6 || Environment.TickCount - item.raised < 100) return;
    item.raises++;
    item.raised = Environment.TickCount;
    if (item.raises > 2) {
      Order(item.h, new IntPtr(-1));
      Order(item.h, new IntPtr(-2));
      return;
    }
    IntPtr previous = GetWindow(host, GW_HWNDPREV);
    bool top = previous == IntPtr.Zero || (GetWindowLong(previous, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0;
    Order(item.h, top ? IntPtr.Zero : previous);
  }

  public static void Place(string id, int x, int y, int width, int height, long hostHandle) {
    Item item;
    if (!items.TryGetValue(id, out item)) return;
    host = new IntPtr(hostHandle);
    var target = new RECT { Left = x, Top = y, Right = x + width, Bottom = y + height };
    bool same = item.shown && target.Equals(item.target) && !IsIconic(item.h);
    item.shown = true;
    item.target = target;
    if (!same) { item.tries = 0; Apply(item); }
    item.raises = 0;
    Raise(item);
  }

  public static void Minimize(string id) {
    Item item;
    if (!items.TryGetValue(id, out item)) return;
    item.shown = false;
    if (!IsIconic(item.h)) ShowWindowAsync(item.h, SW_SHOWMINNOACTIVE);
  }

  public static void Release(string id) {
    Item item;
    if (!items.TryGetValue(id, out item)) return;
    items.Remove(id);
    if (!IsWindow(item.h)) return;
    PLACEMENT p = item.original;
    p.flags |= WPF_ASYNC;
    if (p.showCmd == SW_SHOWNORMAL) p.showCmd = SW_SHOWNOACTIVATE;
    else if (p.showCmd == SW_SHOWMINIMIZED) p.showCmd = SW_SHOWMINNOACTIVE;
    SetWindowPlacement(item.h, ref p);
  }

  public static void ReleaseAll() {
    foreach (string id in new List<string>(items.Keys)) Release(id);
  }

  // Chamado a cada poucas dezenas de ms enquanto ha janela encaixada.
  public static List<Aviso> Tick() {
    var events = new List<Aviso>();
    foreach (string id in new List<string>(items.Keys)) {
      Item item = items[id];
      if (!IsWindow(item.h)) { items.Remove(id); events.Add(new Aviso { type = "closed", id = id }); }
    }
    if (host == IntPtr.Zero || !IsWindow(host) || IsIconic(host)) return events;

    IntPtr foreground = GetForegroundWindow();
    // Ordenar abaixo de uma janela "sempre no topo" poria a outra no topo tambem.
    if (foreground != lastForeground && (GetWindowLong(foreground, GWL_EXSTYLE) & WS_EX_TOPMOST) == 0) {
      lastForeground = foreground;
      bool dialog = foreground != IntPtr.Zero && GetWindow(foreground, GW_OWNER) == host;
      foreach (Item item in items.Values) {
        if (!item.shown) continue;
        item.raises = 0;
        // Clicou numa encaixada: a mesa sobe junto, logo abaixo dela.
        if (item.h == foreground) Order(host, foreground);
        // Dialogo nativo do Felixo (abrir arquivo, confirmar saida) fica por cima.
        else if (dialog) Order(item.h, foreground);
      }
    }

    bool dragging = (GetAsyncKeyState(1) & 0x8000) != 0;
    foreach (string id in new List<string>(items.Keys)) {
      Item item = items[id];
      // Minimizada pela propria barra de titulo: fica, ate o painel mudar.
      if (!item.shown || IsIconic(item.h)) continue;
      Raise(item);
      if (Environment.TickCount - item.applied < 150) continue;
      RECT f = Frame(item.h), t = item.target;
      bool matches = Math.Abs(f.Left - t.Left) <= 1 && Math.Abs(f.Top - t.Top) <= 1 &&
        Math.Abs(f.Right - t.Right) <= 1 && Math.Abs(f.Bottom - t.Bottom) <= 1;
      bool tooBig = f.Right - f.Left > t.Right - t.Left + 1 || f.Bottom - f.Top > t.Bottom - t.Top + 1;
      if (!matches) {
        // A pessoa arrastando a janela: volta ao painel quando soltar. Fora isso,
        // poucas tentativas, para nao brigar em laco com quem se reposiciona.
        if (dragging) { item.tries = 0; continue; }
        if (item.tries < 4) { item.tries++; Apply(item); continue; }
      }
      if (tooBig != item.tooBig) { item.tooBig = tooBig; events.Add(new Aviso { type = "size", id = id, tooBig = tooBig }); }
    }
    return events;
  }
}
'@

# Pixels fisicos por monitor (DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2).
[void][Dock]::SetThreadDpiAwarenessContext([IntPtr](-4))

function Send-Line($value) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $value -Compress -Depth 4))
  [Console]::Out.Flush()
}

$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding $false))
$pending = $reader.ReadLineAsync()
try {
  while ($true) {
    $wait = -1
    if ([Dock]::Count -gt 0) { $wait = 60 }
    if ($pending.Wait($wait)) {
      $line = $pending.Result
      if ($null -eq $line) { break }
      $pending = $reader.ReadLineAsync()
      $request = $null
      try {
        $request = $line | ConvertFrom-Json
        $result = $null
        switch ($request.cmd) {
          'list' { $result = @([Dock]::List([uint32]$request.pid)) }
          'dock' { [Dock]::Attach($request.id) }
          'place' { [Dock]::Place($request.id, $request.rect.x, $request.rect.y, $request.rect.width, $request.rect.height, [int64]$request.host) }
          'minimize' { [Dock]::Minimize($request.id) }
          'release' { [Dock]::Release($request.id) }
          'release-all' { [Dock]::ReleaseAll() }
          default { throw 'unknown command' }
        }
        Send-Line @{ seq = $request.seq; ok = $true; result = $result }
      } catch {
        $cause = $_.Exception
        while ($cause.InnerException) { $cause = $cause.InnerException }
        Send-Line @{ seq = $request.seq; ok = $false; error = $cause.Message }
      }
    }
    foreach ($notice in [Dock]::Tick()) { Send-Line $notice }
  }
} finally {
  # Entrada fechada (o Felixo saiu): devolve cada janela ao lugar de antes.
  [Dock]::ReleaseAll()
}
