# Combines src and the PDF/OCR libraries into one shareable file: dist\PileLength.html
param([string]$OutFile, [string]$ExtraScript)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $here 'src'
$pk = Join-Path $here 'vendor\packages'
$page = [IO.File]::ReadAllText((Join-Path $src 'index.html'))
# No connect-src: the page cannot send anything out. blob: is for the embedded libraries only.
$csp = '<meta http-equiv="Content-Security-Policy" content="default-src ''none''; style-src ''unsafe-inline''; script-src ''unsafe-inline'' ''wasm-unsafe-eval'' blob:; worker-src blob:; img-src data: blob:; font-src data: blob:">'
$page = $page.Replace('<!--CSP-->', $csp)
$css = [IO.File]::ReadAllText((Join-Path $src 'app.css'))
# Fonts go inside the file, so the app looks the same on every PC
foreach ($m in [regex]::Matches($css, 'url\(\.\./vendor/fonts/([^)]+)\)')) { $css = $css.Replace($m.Value, 'url(data:font/ttf;base64,' + [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $here "vendor\fonts\$($m.Groups[1].Value)"))) + ')') }
$page = $page.Replace('<link rel="stylesheet" href="app.css">', "<style>`n" + $css + '</style>')
foreach ($m in [regex]::Matches($page, '<script src="([^"]+)"></script>')) {
  $code = [IO.File]::ReadAllText((Join-Path $src $m.Groups[1].Value))
  if ($code -match '</script') { throw "$($m.Groups[1].Value) contains a closing script tag." }
  $page = $page.Replace($m.Value, "<script>`n$code</script>")
}
$libs = [ordered]@{
  pdf = 'pdfjs-dist\package\legacy\build\pdf.min.mjs'; pdfworker = 'pdfjs-dist\package\legacy\build\pdf.worker.min.mjs'
  ocr = 'tesseract.js\package\dist\tesseract.esm.min.js'; ocrworker = 'tesseract.js\package\dist\worker.min.js'
  ocrcore = 'tesseract.js-core\package\tesseract-core-simd-lstm.wasm.js'; ocrlang = 'tesseract.js-data_eng\package\4.0.0_best_int\eng.traineddata.gz'
}
$sb = New-Object Text.StringBuilder
[void]$sb.AppendLine('<!-- Embedded open-source libraries: pdf.js 6.5.438, Tesseract.js 7.0.0, tesseract.js-core 7.0.0 (Apache-2.0); English OCR data (package MIT). Roboto font 2.137 (Apache-2.0). -->')
foreach ($k in $libs.Keys) {
  $b = [IO.File]::ReadAllBytes((Join-Path $pk $libs[$k]))
  if ($k -ne 'ocrlang') { $ms = New-Object IO.MemoryStream; $gz = New-Object IO.Compression.GZipStream($ms, [IO.Compression.CompressionLevel]::Optimal, $true); $gz.Write($b, 0, $b.Length); $gz.Close(); $b = $ms.ToArray() }
  [void]$sb.AppendLine("<script type=`"text/plain`" id=`"vendor-$k`">" + [Convert]::ToBase64String($b) + '</script>')
}
$page = $page.Replace('<!--VENDOR-->', $sb.ToString())
if ($ExtraScript) { $page = $page.Replace('</body>', "<script>`n" + [IO.File]::ReadAllText($ExtraScript) + "</script>`n</body>") }
$main = -not $OutFile
if ($main) { $d = Join-Path $here 'dist'; [void][IO.Directory]::CreateDirectory($d); $OutFile = Join-Path $d 'PileLength.html' }
[IO.File]::WriteAllText($OutFile, $page, (New-Object Text.UTF8Encoding $false))
# The same file as index.html, so the web link opens the app without /dist/ in the address
if ($main) { [IO.File]::Copy($OutFile, (Join-Path $here 'index.html'), $true) }
"Built $(Split-Path -Leaf $OutFile), $([Math]::Round((Get-Item $OutFile).Length / 1MB, 1)) MB"
