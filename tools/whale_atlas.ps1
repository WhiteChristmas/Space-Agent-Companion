# Transcode a single opaque Blender atlas from stdin to stdout.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$buffer = New-Object System.IO.MemoryStream
[Console]::OpenStandardInput().CopyTo($buffer)
$buffer.Position = 0
$image = [Drawing.Image]::FromStream($buffer)
try {
    if ($image.Width -ne 4096 -or $image.Height -ne 4096 -or [Drawing.Image]::IsAlphaPixelFormat($image.PixelFormat)) {
        throw "Expected an opaque 4096-square whale atlas"
    }
    $target = New-Object Drawing.Bitmap 2048,2048
    $graphics = [Drawing.Graphics]::FromImage($target)
    $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.DrawImage($image,0,0,2048,2048)
    $codec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq "image/jpeg"
    $opts = New-Object Drawing.Imaging.EncoderParameters 1
    $opts.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality),([long]95)
    $target.Save([Console]::OpenStandardOutput(),$codec,$opts)
} finally {
    if ($opts) { $opts.Dispose() }
    if ($graphics) { $graphics.Dispose() }
    if ($target) { $target.Dispose() }
    $image.Dispose()
    $buffer.Dispose()
}
