param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$source = @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class KkbInput {
 public delegate bool EnumProc(IntPtr window,IntPtr data);
 [StructLayout(LayoutKind.Sequential)] public struct POINT {public int X,Y;}
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int Left,Top,Right,Bottom;}
 [StructLayout(LayoutKind.Sequential)] public struct MOUSE {public int X,Y;public uint Data,Flags,Time;public UIntPtr Extra;}
 [StructLayout(LayoutKind.Sequential)] public struct KEY {public ushort Vk,Scan;public uint Flags,Time;public UIntPtr Extra;}
 [StructLayout(LayoutKind.Explicit)] public struct UNION {[FieldOffset(0)] public MOUSE Mouse;[FieldOffset(0)] public KEY Key;}
 [StructLayout(LayoutKind.Sequential)] public struct INPUT {public uint Type;public UNION Value;}
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback,IntPtr data);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window,out RECT rect);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window,out RECT rect);
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window,ref POINT point);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window,int command);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int width,int height,uint flags);
 [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
 [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
 [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint action,uint parameter,out RECT rect,uint flags);
 [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
 [DllImport("user32.dll")] public static extern uint GetDoubleClickTime();
 [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT point);
 [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window,uint flags);
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll",SetLastError=true)] public static extern uint SendInput(uint count,INPUT[] inputs,int size);
 public static void Owned(IntPtr window,uint pid) {uint owner;GetWindowThreadProcessId(window,out owner);if(owner!=pid)throw new Exception("wrong_process");}
 public static void Focused(uint pid){if((GetAsyncKeyState(123)&0x8000)!=0)throw new Exception("user_abort");Owned(GetForegroundWindow(),pid);}
 public static List<long> Windows(uint pid){
  var windows=new List<long>();EnumWindows(delegate(IntPtr window,IntPtr data){uint owner;GetWindowThreadProcessId(window,out owner);if(owner==pid&&IsWindowVisible(window))windows.Add(window.ToInt64());return true;},IntPtr.Zero);return windows;
 }
 public static void Mouse(int x,int y,uint flags){
  var input=new INPUT();input.Type=0;
  input.Value.Mouse.X=(int)Math.Round((x-GetSystemMetrics(76))*65535.0/Math.Max(1,GetSystemMetrics(78)-1));
  input.Value.Mouse.Y=(int)Math.Round((y-GetSystemMetrics(77))*65535.0/Math.Max(1,GetSystemMetrics(79)-1));
  input.Value.Mouse.Flags=flags|0x8000|0x4000;
  Send(input);
 }
 public static void Key(ushort key,bool up,bool unicode){
  var input=new INPUT();input.Type=1;input.Value.Key.Vk=unicode?(ushort)0:key;input.Value.Key.Scan=unicode?key:(ushort)0;input.Value.Key.Flags=(up?2u:0u)|(unicode?4u:0u);Send(input);
 }
 static void Send(INPUT input){if(SendInput(1,new INPUT[]{input},Marshal.SizeOf(typeof(INPUT)))!=1)throw new Exception("input_denied");}
}
'@
Add-Type -TypeDefinition $source
if ($CheckOnly) { @{compiled=$true;inputSize=[Runtime.InteropServices.Marshal]::SizeOf([type][KkbInput+INPUT])}|ConvertTo-Json -Compress; exit 0 }
[void][KkbInput]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
$ownedPid = 0
$pressedButtons = [Collections.Generic.HashSet[string]]::new()
$pressedKeys = [Collections.Generic.HashSet[int]]::new()
$lastX = 0; $lastY = 0
function Release-Input {
 foreach ($button in @($pressedButtons)) { [KkbInput]::Mouse($lastX,$lastY, $(if($button -eq 'left'){4}else{16})) }
 foreach ($key in @($pressedKeys)) { [KkbInput]::Key([ushort]$key,$true,$false) }
 $pressedButtons.Clear(); $pressedKeys.Clear()
}
try {
 while ($null -ne ($line = [Console]::ReadLine())) {
  $request = $null
  try {
   $request = $line | ConvertFrom-Json
   if ($request.op -eq 'bind') {
    if ($ownedPid -ne 0 -or [int]$request.pid -le 0) { throw 'invalid_pid' }
    $ownedPid=[uint32]$request.pid
   }
   if ($ownedPid -eq 0) { throw 'not_bound' }
   $value=$null
   switch ($request.op) {
    'bind' { $value=@{doubleClickMs=[KkbInput]::GetDoubleClickTime()} }
    'area' { $area=[KkbInput+RECT]::new();[void][KkbInput]::SystemParametersInfo(48,0,[ref]$area,0);$value=@{x=$area.Left;y=$area.Top;width=$area.Right-$area.Left;height=$area.Bottom-$area.Top} }
    'windows' {
     $value=@([KkbInput]::Windows($ownedPid) | ForEach-Object {
      $handle=[IntPtr]::new($_);$rect=[KkbInput+RECT]::new();$client=[KkbInput+RECT]::new();$origin=[KkbInput+POINT]::new()
      [void][KkbInput]::GetWindowRect($handle,[ref]$rect);[void][KkbInput]::GetClientRect($handle,[ref]$client);[void][KkbInput]::ClientToScreen($handle,[ref]$origin)
      @{handle=[string]$_;x=$rect.Left;y=$rect.Top;width=$rect.Right-$rect.Left;height=$rect.Bottom-$rect.Top;clientX=$origin.X;clientY=$origin.Y;clientWidth=$client.Right;clientHeight=$client.Bottom;dpi=[KkbInput]::GetDpiForWindow($handle)}
     })
    }
    'focus' {
     $handle=[IntPtr]::new([long]$request.handle);[KkbInput]::Owned($handle,$ownedPid);[void][KkbInput]::ShowWindow($handle,9)
     $accepted=[KkbInput]::SetForegroundWindow($handle);$watch=[Diagnostics.Stopwatch]::StartNew();$actual=[KkbInput]::GetForegroundWindow()
     if(-not $accepted -and $actual -ne $handle){
      # A background runner may not steal foreground. Activate by clicking only
      # the verified test window's inert left border, like a user would.
      [void][KkbInput]::SetWindowPos($handle,[IntPtr]::Zero,0,0,0,0,0x13)
      $rect=[KkbInput+RECT]::new();[void][KkbInput]::GetWindowRect($handle,[ref]$rect);$scale=[KkbInput]::GetDpiForWindow($handle)/96
      $point=[KkbInput+POINT]::new();$point.X=$rect.Left+[int](8*$scale);$point.Y=$rect.Top+[int](20*$scale)
      $hit=[KkbInput]::GetAncestor([KkbInput]::WindowFromPoint($point),2)
      if($hit -ne $handle){throw ('activation_obscured:expected='+$handle.ToInt64()+':hit='+$hit.ToInt64()+':x='+$point.X+':y='+$point.Y+':width='+($rect.Right-$rect.Left))}
      if(([KkbInput]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'user_abort'}
      $lastX=$point.X;$lastY=$point.Y;[KkbInput]::Mouse($lastX,$lastY,1);[void]$pressedButtons.Add('left');[KkbInput]::Mouse($lastX,$lastY,2)
      [Threading.Thread]::Sleep(35);[KkbInput]::Mouse($lastX,$lastY,4);[void]$pressedButtons.Remove('left')
     }
     # Cross-thread activation is asynchronous even when SetForegroundWindow succeeds.
     while($actual -ne $handle -and $watch.ElapsedMilliseconds -lt 1000){
      if(([KkbInput]::GetAsyncKeyState(123) -band 0x8000) -ne 0){throw 'user_abort'}
      [Threading.Thread]::Sleep(10);$actual=[KkbInput]::GetForegroundWindow()
     }
     if($actual -ne $handle){throw ('focus_denied:expected='+$handle.ToInt64()+':actual='+$actual.ToInt64()+':accepted='+$accepted)}
     [KkbInput]::Focused($ownedPid)
     $value=@{handle=[string]$actual.ToInt64();waitMs=$watch.ElapsedMilliseconds;activationClick=(-not $accepted)}
    }
    'arrange' { $handle=[IntPtr]::new([long]$request.handle);[KkbInput]::Owned($handle,$ownedPid);if(-not [KkbInput]::SetWindowPos($handle,[IntPtr]::Zero,[int]$request.x,[int]$request.y,[int]$request.width,[int]$request.height,0x14)){throw 'arrange_failed'};$value=$true }
    'mouse' {
     [KkbInput]::Focused($ownedPid)
     if([double]::IsNaN([double]$request.x) -or [double]::IsInfinity([double]$request.x) -or [double]::IsNaN([double]$request.y) -or [double]::IsInfinity([double]$request.y)){throw 'invalid_point'}
     $lastX=[int]$request.x;$lastY=[int]$request.y;$flag=1
     if($request.action -eq 'down'){
      $point=[KkbInput+POINT]::new();$point.X=$lastX;$point.Y=$lastY;$hit=[KkbInput]::GetAncestor([KkbInput]::WindowFromPoint($point),2);[KkbInput]::Owned($hit,$ownedPid)
      if($hit -ne [IntPtr]::new([long]$request.handle)){throw 'target_obscured'}
      if($request.button -notin @('left','right')){throw 'invalid_button'}
      [void]$pressedButtons.Add($request.button);$flag=$(if($request.button -eq 'left'){2}else{8})
     }elseif($request.action -eq 'up'){
      if(-not $pressedButtons.Remove($request.button)){throw 'button_not_pressed'}
      $flag=$(if($request.button -eq 'left'){4}else{16})
     }elseif($request.action -ne 'move'){throw 'invalid_mouse_action'}
     [KkbInput]::Mouse($lastX,$lastY,$flag);$value=$true
    }
    'key' { [KkbInput]::Focused($ownedPid);$key=[int]$request.key;if($key -lt 1 -or $key -gt 254){throw 'invalid_key'};if($request.up){[void]$pressedKeys.Remove($key)}else{[void]$pressedKeys.Add($key)};[KkbInput]::Key([ushort]$key,[bool]$request.up,$false);$value=$true }
    'text' { [KkbInput]::Focused($ownedPid);foreach($char in $request.text.ToCharArray()){[KkbInput]::Focused($ownedPid);[KkbInput]::Key([ushort][char]$char,$false,$true);[KkbInput]::Key([ushort][char]$char,$true,$true)};$value=$true }
    'release' { Release-Input;$value=$true }
    default { throw 'invalid_operation' }
   }
   @{id=$request.id;value=$value}|ConvertTo-Json -Depth 7 -Compress|ForEach-Object{[Console]::WriteLine($_)}
  } catch {
   Release-Input
   @{id=$request.id;error=$_.Exception.Message}|ConvertTo-Json -Compress|ForEach-Object{[Console]::WriteLine($_)}
  }
 }
} finally { Release-Input }
