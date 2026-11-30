# Génère icons/icon-192.png et icon-512.png (même motif que icon.svg). Usage : powershell -File tools/make-icons.ps1
Add-Type -AssemblyName System.Drawing
$out = Join-Path (Split-Path $PSScriptRoot) "icons"
foreach ($size in 192, 512) {
  $k = $size / 512.0
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.Clear([System.Drawing.Color]::Transparent)
  $r = 96 * $k * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, $r, $r, 180, 90); $path.AddArc($size - $r, 0, $r, $r, 270, 90)
  $path.AddArc($size - $r, $size - $r, $r, $r, 0, 90); $path.AddArc(0, $size - $r, $r, $r, 90, 90)
  $path.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml("#1e1e24"))), $path)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml("#e6e6e6")), (40 * $k)
  $pen.StartCap = "Round"; $pen.EndCap = "Round"; $pen.LineJoin = "Round"
  $pts = @((New-Object System.Drawing.PointF (130*$k), (170*$k)), (New-Object System.Drawing.PointF (240*$k), (256*$k)), (New-Object System.Drawing.PointF (130*$k), (342*$k)))
  $g.DrawLines($pen, [System.Drawing.PointF[]]$pts)
  $g.DrawLine($pen, (270*$k), (352*$k), (382*$k), (352*$k))
  $bmp.Save((Join-Path $out "icon-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
