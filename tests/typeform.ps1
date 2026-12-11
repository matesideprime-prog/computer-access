param([string]$OutFile = "C:\Projects\computer-access\tests\form-text.txt")

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object System.Windows.Forms.Form
$form.Text = "MCPTYPE"
$form.Width = 640
$form.Height = 260
$form.StartPosition = "CenterScreen"

$tb = New-Object System.Windows.Forms.TextBox
$tb.Multiline = $true
$tb.Dock = "Fill"
$tb.Font = New-Object System.Drawing.Font("Consolas", 14)
$form.Controls.Add($tb)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
    try { [System.IO.File]::WriteAllText($OutFile, $tb.Text, [System.Text.Encoding]::UTF8) } catch { }
})
$timer.Start()

$form.Add_Shown({ $tb.Focus() })
[void]$form.ShowDialog()
