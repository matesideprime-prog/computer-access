import { runPowerShell } from "./powershell.js";

export const NATIVE_VERSION = "v4";

const csharp = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Comp
{
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public uint type; public InputUnion U; }

    public const uint INPUT_MOUSE = 0;
    public const uint INPUT_KEYBOARD = 1;

    public const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint KEYEVENTF_UNICODE = 0x0004;

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    public const uint MOUSEEVENTF_XDOWN = 0x0080;
    public const uint MOUSEEVENTF_XUP = 0x0100;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
    public const uint MOUSEEVENTF_HWHEEL = 0x1000;

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    static Dictionary<string, ushort> keyMap;

    public static Dictionary<string, ushort> KeyMap
    {
        get
        {
            if (keyMap != null) return keyMap;
            keyMap = new Dictionary<string, ushort>();
            keyMap["ctrl"] = 0x11; keyMap["control"] = 0x11;
            keyMap["shift"] = 0x10;
            keyMap["alt"] = 0x12;
            keyMap["win"] = 0x5B; keyMap["meta"] = 0x5B; keyMap["cmd"] = 0x5B; keyMap["super"] = 0x5B;
            keyMap["enter"] = 0x0D; keyMap["return"] = 0x0D;
            keyMap["tab"] = 0x09;
            keyMap["esc"] = 0x1B; keyMap["escape"] = 0x1B;
            keyMap["space"] = 0x20;
            keyMap["backspace"] = 0x08; keyMap["back"] = 0x08;
            keyMap["delete"] = 0x2E; keyMap["del"] = 0x2E;
            keyMap["insert"] = 0x2D; keyMap["ins"] = 0x2D;
            keyMap["home"] = 0x24; keyMap["end"] = 0x23;
            keyMap["pageup"] = 0x21; keyMap["pgup"] = 0x21;
            keyMap["pagedown"] = 0x22; keyMap["pgdn"] = 0x22;
            keyMap["up"] = 0x26; keyMap["down"] = 0x28; keyMap["left"] = 0x25; keyMap["right"] = 0x27;
            keyMap["capslock"] = 0x14; keyMap["numlock"] = 0x90; keyMap["scrolllock"] = 0x91;
            keyMap["printscreen"] = 0x2C; keyMap["prtsc"] = 0x2C;
            keyMap["pause"] = 0x13;
            keyMap["menu"] = 0x5D; keyMap["apps"] = 0x5D;
            keyMap["minus"] = 0xBD; keyMap["plus"] = 0xBB; keyMap["equal"] = 0xBB;
            keyMap["comma"] = 0xBC; keyMap["period"] = 0xBE;
            keyMap["slash"] = 0xBF; keyMap["backslash"] = 0xDC;
            keyMap["semicolon"] = 0xBA; keyMap["apostrophe"] = 0xDE;
            keyMap["bracketleft"] = 0xDB; keyMap["bracketright"] = 0xDD;
            keyMap["grave"] = 0xC0;
            keyMap["-"] = 0xBD; keyMap["="] = 0xBB; keyMap[","] = 0xBC; keyMap["."] = 0xBE;
            keyMap["/"] = 0xBF; keyMap["\\"] = 0xDC; keyMap[";"] = 0xBA; keyMap["'"] = 0xDE;
            keyMap["["] = 0xDB; keyMap["]"] = 0xDD; keyMap["\x60"] = 0xC0;
            keyMap["volumeup"] = 0xAF; keyMap["volumedown"] = 0xAE;
            keyMap["volumemute"] = 0xAD; keyMap["mute"] = 0xAD;
            keyMap["playpause"] = 0xB3; keyMap["nexttrack"] = 0xB0; keyMap["prevtrack"] = 0xB1; keyMap["stop"] = 0xB2;
            for (int i = 0; i < 24; i++) keyMap["f" + (i + 1)] = (ushort)(0x70 + i);
            for (char c = 'a'; c <= 'z'; c++) keyMap[c.ToString()] = (ushort)(0x41 + (c - 'a'));
            for (char c = '0'; c <= '9'; c++) keyMap[c.ToString()] = (ushort)(0x30 + (c - '0'));
            return keyMap;
        }
    }

    static readonly HashSet<ushort> extendedKeys = new HashSet<ushort>
    {
        0x26, 0x28, 0x25, 0x27, 0x2D, 0x2E, 0x24, 0x23, 0x21, 0x22, 0x2C, 0x90, 0x5B, 0x5D
    };

    static void Send(INPUT[] inputs)
    {
        int size = Marshal.SizeOf(typeof(INPUT));
        uint sent = SendInput((uint)inputs.Length, inputs, size);
        if (sent != (uint)inputs.Length)
            throw new Exception("SendInput failed, Win32 error " + Marshal.GetLastWin32Error());
    }

    public static void KeyEx(ushort vk, bool up)
    {
        INPUT inp = new INPUT();
        inp.type = INPUT_KEYBOARD;
        inp.U.ki.wVk = vk;
        inp.U.ki.wScan = 0;
        uint flags = up ? KEYEVENTF_KEYUP : 0;
        if (extendedKeys.Contains(vk)) flags |= KEYEVENTF_EXTENDEDKEY;
        inp.U.ki.dwFlags = flags;
        Send(new INPUT[] { inp });
    }

    public static string PressCombo(string spec, int repeat)
    {
        string[] parts = spec.Split('+');
        List<ushort> keys = new List<ushort>();
        foreach (string raw in parts)
        {
            string p = raw.Trim().ToLowerInvariant();
            ushort vk;
            if (!KeyMap.TryGetValue(p, out vk))
                throw new ArgumentException("Unknown key name: " + raw);
            keys.Add(vk);
        }
        if (keys.Count == 0) throw new ArgumentException("Empty key combination");
        if (repeat < 1) repeat = 1;
        for (int r = 0; r < repeat; r++)
        {
            for (int i = 0; i < keys.Count; i++) KeyEx(keys[i], false);
            for (int i = keys.Count - 1; i >= 0; i--) KeyEx(keys[i], true);
            Thread.Sleep(40);
        }
        return "pressed " + spec + " x" + repeat;
    }

    public static string TypeText(string text)
    {
        int count = 0;
        foreach (char c in text)
        {
            if (c == '\r') continue;
            if (c == '\n') { KeyEx(0x0D, false); KeyEx(0x0D, true); count++; continue; }
            if (c == '\t') { KeyEx(0x09, false); KeyEx(0x09, true); count++; continue; }
            INPUT down = new INPUT();
            down.type = INPUT_KEYBOARD;
            down.U.ki.wVk = 0;
            down.U.ki.wScan = (ushort)c;
            down.U.ki.dwFlags = KEYEVENTF_UNICODE;
            INPUT up = new INPUT();
            up.type = INPUT_KEYBOARD;
            up.U.ki.wVk = 0;
            up.U.ki.wScan = (ushort)c;
            up.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
            Send(new INPUT[] { down, up });
            count++;
        }
        return "typed " + count + " characters";
    }

    public static void MoveTo(int x, int y)
    {
        if (!SetCursorPos(x, y)) throw new Exception("SetCursorPos failed");
    }

    public static string GetPos()
    {
        POINT p;
        GetCursorPos(out p);
        return p.X + "," + p.Y;
    }

    static void MouseInput(uint flags, int data)
    {
        INPUT inp = new INPUT();
        inp.type = INPUT_MOUSE;
        inp.U.mi.dwFlags = flags;
        inp.U.mi.mouseData = (uint)data;
        inp.U.mi.dx = 0;
        inp.U.mi.dy = 0;
        Send(new INPUT[] { inp });
    }

    static void MouseDown(string button)
    {
        switch (button)
        {
            case "left": MouseInput(MOUSEEVENTF_LEFTDOWN, 0); break;
            case "right": MouseInput(MOUSEEVENTF_RIGHTDOWN, 0); break;
            case "middle": MouseInput(MOUSEEVENTF_MIDDLEDOWN, 0); break;
            default: throw new ArgumentException("Unknown mouse button: " + button);
        }
    }

    static void MouseUp(string button)
    {
        switch (button)
        {
            case "left": MouseInput(MOUSEEVENTF_LEFTUP, 0); break;
            case "right": MouseInput(MOUSEEVENTF_RIGHTUP, 0); break;
            case "middle": MouseInput(MOUSEEVENTF_MIDDLEUP, 0); break;
            default: throw new ArgumentException("Unknown mouse button: " + button);
        }
    }

    public static string Click(string button, int count)
    {
        string b = button.ToLowerInvariant();
        if (count < 1) count = 1;
        for (int i = 0; i < count; i++)
        {
            MouseDown(b);
            Thread.Sleep(30);
            MouseUp(b);
            if (i < count - 1) Thread.Sleep(60);
        }
        return b + " click x" + count + " at " + GetPos();
    }

    public static string Scroll(int notches)
    {
        MouseInput(MOUSEEVENTF_WHEEL, notches * 120);
        return "scrolled " + notches + " notch(es)";
    }

    public static string Drag(int x1, int y1, int x2, int y2, string button)
    {
        string b = button.ToLowerInvariant();
        MoveTo(x1, y1);
        Thread.Sleep(80);
        MouseDown(b);
        Thread.Sleep(80);
        int steps = 24;
        for (int i = 1; i <= steps; i++)
        {
            MoveTo(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
            Thread.Sleep(15);
        }
        Thread.Sleep(60);
        MouseUp(b);
        return "dragged " + b + " from " + x1 + "," + y1 + " to " + x2 + "," + y2;
    }

    static string WindowTitle(IntPtr h)
    {
        int len = GetWindowTextLength(h);
        if (len <= 0) return "";
        StringBuilder sb = new StringBuilder(len + 1);
        GetWindowText(h, sb, sb.Capacity);
        return sb.ToString();
    }

    public static string ListWindows()
    {
        StringBuilder sb = new StringBuilder();
        EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            if (!IsWindowVisible(h)) return true;
            string title = WindowTitle(h);
            if (title.Length == 0) return true;
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            string proc = "";
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
            string clean = title.Replace("\r", " ").Replace("\n", " ").Replace("\t", " ");
            sb.AppendLine(h.ToInt64() + "\t" + pid + "\t" + proc + "\t" + clean);
            return true;
        }, IntPtr.Zero);
        return sb.ToString();
    }

    public static long FindWindowByTitle(string part)
    {
        long found = 0;
        string needle = part.ToLowerInvariant();
        EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            if (found != 0) return false;
            if (!IsWindowVisible(h)) return true;
            string title = WindowTitle(h);
            if (title.Length == 0) return true;
            if (title.ToLowerInvariant().Contains(needle)) { found = h.ToInt64(); return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static long FindWindowByPid(int pid)
    {
        long found = 0;
        EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            if (found != 0) return false;
            if (!IsWindowVisible(h)) return true;
            if (WindowTitle(h).Length == 0) return true;
            uint p;
            GetWindowThreadProcessId(h, out p);
            if ((int)p != pid) return true;
            found = h.ToInt64();
            return false;
        }, IntPtr.Zero);
        return found;
    }

    public static long FindWindowByProcessName(string name)
    {
        long found = 0;
        EnumWindows(delegate(IntPtr h, IntPtr l)
        {
            if (found != 0) return false;
            if (!IsWindowVisible(h)) return true;
            if (WindowTitle(h).Length == 0) return true;
            uint p;
            GetWindowThreadProcessId(h, out p);
            string proc = "";
            try { proc = Process.GetProcessById((int)p).ProcessName; } catch { }
            if (string.Equals(proc, name, StringComparison.OrdinalIgnoreCase)) { found = h.ToInt64(); return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static bool Focus(IntPtr h)
    {
        ShowWindow(h, 9);
        if (SetForegroundWindow(h)) return true;
        uint dummy;
        uint fg = GetWindowThreadProcessId(GetForegroundWindow(), out dummy);
        uint me = GetCurrentThreadId();
        bool attached = false;
        if (fg != me) attached = AttachThreadInput(fg, me, true);
        bool ok = SetForegroundWindow(h);
        if (attached) AttachThreadInput(fg, me, false);
        return ok;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [DllImport("user32.dll")]
    public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    public static string WindowAction(long hwndValue, string action, int x, int y, int width, int height)
    {
        IntPtr hwnd = new IntPtr(hwndValue);
        string a = action.ToLowerInvariant();
        switch (a)
        {
            case "minimize": ShowWindow(hwnd, 6); return "minimized";
            case "maximize": ShowWindow(hwnd, 3); return "maximized";
            case "restore": ShowWindow(hwnd, 9); return "restored";
            case "hide": ShowWindow(hwnd, 0); return "hidden";
            case "show": ShowWindow(hwnd, 5); return "shown";
            case "close":
                PostMessage(hwnd, 0x0010, IntPtr.Zero, IntPtr.Zero);
                return "close requested";
            case "move":
            {
                RECT r;
                GetWindowRect(hwnd, out r);
                int w = width > 0 ? width : (r.Right - r.Left);
                int h = height > 0 ? height : (r.Bottom - r.Top);
                int nx = x < -100000 ? r.Left : x;
                int ny = y < -100000 ? r.Top : y;
                if (!MoveWindow(hwnd, nx, ny, w, h, true)) throw new Exception("MoveWindow failed");
                return "moved/resized to " + nx + "," + ny + " " + w + "x" + h;
            }
            default:
                throw new ArgumentException("Unknown window action: " + action);
        }
    }

    public static string WindowRect(long hwndValue)
    {
        RECT r;
        if (!GetWindowRect(new IntPtr(hwndValue), out r)) throw new Exception("GetWindowRect failed");
        return r.Left + "," + r.Top + " " + (r.Right - r.Left) + "x" + (r.Bottom - r.Top);
    }

    public static string GetWindowProcess(long hwndValue)
    {
        uint pid;
        GetWindowThreadProcessId(new IntPtr(hwndValue), out pid);
        if (pid == 0) return "";
        try { return Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { return ""; }
    }

    public static string GetForegroundProcess()
    {
        return GetWindowProcess(GetForegroundWindow().ToInt64());
    }

    [DllImport("user32.dll")]
    public static extern IntPtr WindowFromPoint(POINT point);

    public static string ProcessAtPoint(int x, int y)
    {
        POINT p;
        p.X = x;
        p.Y = y;
        return GetWindowProcess(WindowFromPoint(p).ToInt64());
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorComObject { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolume
    {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr pNotify);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr pNotify);
        [PreserveSig] int GetChannelCount(out uint pnChannelCount);
        [PreserveSig] int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
        [PreserveSig] int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
        [PreserveSig] int GetMasterVolumeLevel(out float pfLevelDB);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float pfLevel);
        [PreserveSig] int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
        [PreserveSig] int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
        [PreserveSig] int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        [PreserveSig] int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    static IAudioEndpointVolume GetVolume()
    {
        IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice device;
        int hr = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
        if (hr != 0) throw new Exception("GetDefaultAudioEndpoint failed: 0x" + hr.ToString("X8"));
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object obj;
        hr = device.Activate(ref iid, 23, IntPtr.Zero, out obj);
        if (hr != 0) throw new Exception("Activate failed: 0x" + hr.ToString("X8"));
        return (IAudioEndpointVolume)obj;
    }

    public static string VolumeGet()
    {
        IAudioEndpointVolume v = GetVolume();
        float level;
        bool mute;
        v.GetMasterVolumeLevelScalar(out level);
        v.GetMute(out mute);
        return ((int)Math.Round(level * 100)) + "% " + (mute ? "muted" : "unmuted");
    }

    public static string VolumeSet(int percent)
    {
        if (percent < 0) percent = 0;
        if (percent > 100) percent = 100;
        IAudioEndpointVolume v = GetVolume();
        v.SetMasterVolumeLevelScalar(percent / 100f, Guid.Empty);
        return "volume set to " + percent + "%";
    }

    public static string VolumeMute(bool mute)
    {
        IAudioEndpointVolume v = GetVolume();
        v.SetMute(mute, Guid.Empty);
        return mute ? "muted" : "unmuted";
    }
}
`;

/** Builds a PowerShell script that loads (and caches) the native helper DLL. */
export async function psNative(body: string, timeoutMs = 30_000): Promise<string> {
  const script = `
$dll = Join-Path (Join-Path $env:TEMP 'computer-access') 'Comp-${NATIVE_VERSION}.dll'
New-Item -ItemType Directory -Force -Path (Split-Path $dll) | Out-Null
if (-not (Test-Path $dll)) {
    $src = @'
${csharp}
'@
    try {
        Add-Type -TypeDefinition $src -OutputAssembly $dll
    } catch {
        if (-not (Test-Path $dll)) { throw }
    }
}
Add-Type -Path $dll
[Comp]::SetProcessDPIAware() | Out-Null
${body}
`;
  const res = await runPowerShell(script, timeoutMs);
  if (res.timedOut) throw new Error("PowerShell call timed out");
  if (res.exitCode !== 0) {
    const detail = [res.stderr, res.stdout].filter((s) => s.trim()).join("\n").trim();
    throw new Error(detail || `PowerShell exited with code ${res.exitCode}`);
  }
  return res.stdout.trim();
}
