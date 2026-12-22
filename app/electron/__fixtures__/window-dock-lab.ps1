# Janelas de teste do encaixe (window-dock-lab.cjs): cria janelas de verdade e mede
# o que o ajudante fez com elas. Um pedido JSON por linha; so mexe no que ele criou.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Lab {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out RECT value, int size);
  public static int[] Frame(IntPtr h) {
    RECT r;
    DwmGetWindowAttribute(h, 9, out r, 16);
    return new int[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
  }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls, string title);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT point);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, IntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, IntPtr extra);
  public static void Chord(byte[] keys) {
    foreach (byte k in keys) keybd_event(k, 0, 0, IntPtr.Zero);
    for (int i = keys.Length - 1; i >= 0; i--) keybd_event(keys[i], 0, 2, IntPtr.Zero);
  }
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder text, int max);
  public static string Under(int x, int y) {
    var point = new POINT { X = x, Y = y };
    return Describe(GetAncestor(WindowFromPoint(point), 2));
  }
  public static string Describe(IntPtr h) {
    var name = new System.Text.StringBuilder(128);
    GetClassNameW(h, name, name.Capacity);
    return h.ToInt64() + " " + name;
  }
  // Com as filas de entrada juntas, o Windows aceita o pedido de quem nao esta em primeiro plano.
  public static void Force(IntPtr h) {
    uint other = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero), mine = GetCurrentThreadId();
    AttachThreadInput(mine, other, true);
    SetForegroundWindow(h);
    AttachThreadInput(mine, other, false);
  }
  public static bool Above(IntPtr a, IntPtr b) {
    for (IntPtr w = GetWindow(b, 3); w != IntPtr.Zero; w = GetWindow(w, 3)) if (w == a) return true;
    return false;
  }
}
'@
[void][Lab]::SetThreadDpiAwarenessContext([IntPtr](-4))

$forms = @{}
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding $false))
$pending = $reader.ReadLineAsync()
while ($true) {
  [System.Windows.Forms.Application]::DoEvents()
  if (-not $pending.Wait(20)) { continue }
  $line = $pending.Result
  if ($null -eq $line) { break }
  $pending = $reader.ReadLineAsync()
  $r = $line | ConvertFrom-Json
  $h = [IntPtr][int64]$r.hwnd
  $result = $null
  switch ($r.cmd) {
    'create' {
      $form = New-Object System.Windows.Forms.Form
      $form.Text = $r.title
      $form.StartPosition = 'Manual'
      $form.SetBounds($r.x, $r.y, $r.width, $r.height)
      $form.Show()
      # Quem sobe o laboratorio pede janela escondida, e o Windows aplica isso a primeira
      # exibida: a segunda chamada vale.
      [void][Lab]::ShowWindow($form.Handle, 1)
      $result = [string]$form.Handle
      $forms[$result] = $form
    }
    'state' {
      $f = [Lab]::Frame($h)
      $result = @{ x = $f[0]; y = $f[1]; width = $f[2]; height = $f[3]; iconic = [Lab]::IsIconic($h); zoomed = [Lab]::IsZoomed($h) }
    }
    'above' { $result = [Lab]::Above($h, [IntPtr][int64]$r.other) }
    'maximize' { $forms[$r.hwnd].WindowState = 'Maximized' }
    'front' {
      [void][Lab]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13)
      [void][Lab]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13)
    }
    'move' { [void][Lab]::SetWindowPos($h, [IntPtr]::Zero, $r.x, $r.y, $r.width, $r.height, 0x14) }
    'close' { $forms[$r.hwnd].Close() }
    'origin' {
      # [NullString]: o $null do PowerShell chegaria como texto vazio e nao acharia nada.
      $window = [Lab]::FindWindowW([NullString]::Value, $r.title)
      # A janela filha em que o Chromium desenha: a origem dela e a da pagina (sem titulo nem menu).
      $page = [Lab]::FindWindowExW($window, [IntPtr]::Zero, 'Chrome_RenderWidgetHostHWND', [NullString]::Value)
      $point = New-Object Lab+POINT
      [void][Lab]::ClientToScreen($page, [ref]$point)
      $result = @{ hwnd = [string]$window; page = [string]$page; x = $point.X; y = $point.Y }
    }
    'show' { [void][Lab]::ShowWindow($h, $r.how) }
    'force' { [Lab]::Force($h) }
    'why' { $result = @{ sobOClique = [Lab]::Under($r.x, $r.y); emFoco = [Lab]::Describe([Lab]::GetForegroundWindow()) } }
    'foreground' { $result = [string][Lab]::GetForegroundWindow() }
    'click' {
      # Clique de verdade, como o da pessoa: ativa a janela sem as restricoes do SetForegroundWindow.
      [void][Lab]::SetCursorPos($r.x, $r.y)
      [Lab]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero)
      [Lab]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero)
    }
    'chord' { [Lab]::Chord([byte[]]$r.keys) }
    'screenshot' {
      Add-Type -AssemblyName System.Drawing
      $area = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
      $drawing = [System.Drawing.Graphics]::FromImage($image)
      $drawing.CopyFromScreen($area.X, $area.Y, 0, 0, $image.Size)
      $image.Save($r.path)
      $drawing.Dispose(); $image.Dispose()
    }
    'hang' { }
  }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ id = $r.id; result = $result } -Compress -Depth 4))
  [Console]::Out.Flush()
  # Responde e para de bombear mensagens: as janelas daqui ficam "nao respondendo".
  if ($r.cmd -eq 'hang') { Start-Sleep -Milliseconds $r.ms }
}
