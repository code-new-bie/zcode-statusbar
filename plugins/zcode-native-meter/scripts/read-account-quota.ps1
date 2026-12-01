param([ValidateRange(0,10)][int]$DelaySeconds=4,[switch]$SelfTest)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'

# Only the exact public labels of CodingPlanUsageRemainingPanel are recognized.
# No arbitrary UI text, window titles, account data or credentials leave this process.
function Get-Marker([string]$Text) {
  switch -CaseSensitive ($Text.Trim()) {
    '编程套餐' { return 'title' }
    'Coding Plan' { return 'title' }
    '个人' { return 'personal' }
    'Individual' { return 'personal' }
    '团队' { return 'team' }
    'Team' { return 'team' }
    '5 小时' { return 'hours5' }
    '5 hours' { return 'hours5' }
    '每周' { return 'weekly' }
    'Weekly' { return 'weekly' }
    '工具调用' { return 'toolCalls' }
    'Tool calls' { return 'toolCalls' }
    'ZCode MCP' { return 'mcp' }
    default { return '' }
  }
}
function Read-QuotaNames([string[]]$Names) {
  $counts=@{}; $values=@{}; $current=''; $scope='unknown'
  foreach($name in $Names) {
    if([string]::IsNullOrWhiteSpace($name)) { continue }
    $marker=Get-Marker $name
    if($marker) {
      if(-not $counts.ContainsKey($marker)){ $counts[$marker]=0 }
      $counts[$marker]++
      if($marker -eq 'personal' -or $marker -eq 'team'){
        if($scope -ne 'unknown' -and $scope -ne $marker){ return $null }
        $scope=$marker
      }
      $current=''
      if($counts['title'] -eq 1 -and $marker -in @('hours5','weekly','toolCalls','mcp')){
        if($counts[$marker] -ne 1){ return $null }
        $current=$marker
      }
      continue
    }
    if($current -and $name -match '^\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*[%％]\s*$'){
      $number=[double]::Parse($Matches[1].Replace(',','.'),[Globalization.CultureInfo]::InvariantCulture)
      if($number -lt 0 -or $number -gt 100 -or $values.ContainsKey($current)){ return $null }
      $values[$current]=$number
    }
  }
  if($counts['title'] -ne 1 -or $counts['hours5'] -ne 1 -or $counts['weekly'] -ne 1 -or -not $values.ContainsKey('hours5') -or -not $values.ContainsKey('weekly')){return $null}
  foreach($key in @('toolCalls','mcp')){if($counts[$key] -gt 1){return $null}}
  $result=@{state='ready';scope=$scope;hours5=$values['hours5'];weekly=$values['weekly']}
  foreach($key in @('toolCalls','mcp')){if($values.ContainsKey($key)){$result[$key]=$values[$key]}}
  return $result
}
function Write-Result($Result){ $Result | ConvertTo-Json -Depth 4 -Compress }
if($SelfTest){
  $r=Read-QuotaNames @('编程套餐','个人','5 小时','81%','14:30','每周','37.5%','工具调用','0%','ZCode MCP','99%')
  if($null -eq $r -or $r.hours5 -ne 81 -or $r.weekly -ne 37.5 -or $r.scope -ne 'personal' -or $r.toolCalls -ne 0 -or $r.mcp -ne 99){throw 'Chinese parser test failed'}
  $r=Read-QuotaNames @('Coding Plan','Team','5 hours','12,5%','Weekly','100%')
  if($null -eq $r -or $r.hours5 -ne 12.5 -or $r.scope -ne 'team'){throw 'English parser test failed'}
  if($null -ne (Read-QuotaNames @('Coding Plan','5 hours','12%','Weekly','40%','Coding Plan'))){throw 'Duplicate title accepted'}
  if($null -ne (Read-QuotaNames @('Coding Plan','5 hours','12%','13%','Weekly','40%'))){throw 'Ambiguous value accepted'}
  if($null -ne (Read-QuotaNames @('Coding Plan','5 hours','120%','Weekly','40%'))){throw 'Out of range accepted'}
  if($null -ne (Read-QuotaNames @('Coding Plan','5 hours','12%'))){throw 'Incomplete data accepted'}
  Write-Result @{state='self-test-ok'}
  exit 0
}
try{
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NativeMeterForeground {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
}
'@
  Start-Sleep -Seconds $DelaySeconds
  $hwnd=[NativeMeterForeground]::GetForegroundWindow()
  if($hwnd -eq [IntPtr]::Zero){Write-Result @{state='error';reason='wrong-window'};exit 0}
  [uint32]$owner=0
  [void][NativeMeterForeground]::GetWindowThreadProcessId($hwnd,[ref]$owner)
  $process=[Diagnostics.Process]::GetProcessById([int]$owner)
  if($process.ProcessName -notin @('ZCode','ZCode Preview')){Write-Result @{state='error';reason='wrong-window'};exit 0}
  $root=[Windows.Automation.AutomationElement]::FromHandle($hwnd)
  if($null -eq $root){Write-Result @{state='error';reason='unavailable'};exit 0}
  $rootId=($root.GetRuntimeId() -join ',')
  $walker=[Windows.Automation.TreeWalker]::RawViewWalker
  function Walk-Names($Node,$State,[int]$Depth){
    $State.Visited++
    if($State.Visited -gt 100 -or $Depth -gt 12){$State.Complete=$false;return}
    $current=$Node.Current
    if($current.ControlType -eq [Windows.Automation.ControlType]::Text -and -not $current.IsOffscreen){
      $name=$current.Name
      # Keep only markers and standalone percentages. Do not retain other text.
      if($name -and ((Get-Marker $name) -or $name -match '^\s*\d{1,3}(?:[.,]\d{1,2})?\s*[%％]\s*$')){
        [void]$State.Names.Add($name)
      }
    }
    $child=$walker.GetFirstChild($Node)
    while($null -ne $child -and $State.Complete){
      Walk-Names $child $State ($Depth+1)
      if($State.Complete){$child=$walker.GetNextSibling($child)}
    }
  }
  $nameProp=[Windows.Automation.AutomationElement]::NameProperty
  $typeProp=[Windows.Automation.AutomationElement]::ControlTypeProperty
  $offscreenProp=[Windows.Automation.AutomationElement]::IsOffscreenProperty
  $titles=[Windows.Automation.OrCondition]::new([Windows.Automation.Condition[]]@(
    [Windows.Automation.PropertyCondition]::new($nameProp,'编程套餐'),
    [Windows.Automation.PropertyCondition]::new($nameProp,'Coding Plan')
  ))
  $cond=[Windows.Automation.AndCondition]::new([Windows.Automation.Condition[]]@(
    $titles,[Windows.Automation.PropertyCondition]::new($typeProp,[Windows.Automation.ControlType]::Text),
    [Windows.Automation.PropertyCondition]::new($offscreenProp,$false)
  ))
  $headers=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)
  # Multiple visible cards may refer to different accounts/projects: fail closed.
  if($headers.Count -ne 1){Write-Result @{state='error';reason=$(if($headers.Count -gt 1){'ambiguous'}else{'not-found'})};exit 0}
  $ancestor=$headers.Item(0)
  $result=$null
  for($i=0;$i -lt 7;$i++){
    $ancestor=$walker.GetParent($ancestor)
    if($null -eq $ancestor -or ($ancestor.GetRuntimeId() -join ',') -eq $rootId){break}
    $state=@{Visited=0;Complete=$true;Names=[Collections.Generic.List[string]]::new()}
    Walk-Names $ancestor $state 0
    if(-not $state.Complete){break}
    $result=Read-QuotaNames ($state.Names.ToArray())
    if($null -ne $result){break}
  }
  if([NativeMeterForeground]::GetForegroundWindow() -ne $hwnd){Write-Result @{state='error';reason='wrong-window'};exit 0}
  if($null -eq $result){Write-Result @{state='error';reason='not-found'};exit 0}
  Write-Result $result
}catch{
  # Do not forward exception text: it may include unrelated UI or local paths.
  Write-Result @{state='error';reason='unavailable'}
}
