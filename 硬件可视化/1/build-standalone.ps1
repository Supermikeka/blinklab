# Build standalone offline HTML files (Stage 6)
# Inlines css/common.css and js/*.js into single HTML files
# Output: dist/student.html, dist/teacher.html

$ErrorActionPreference = 'Stop'
$root  = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist  = Join-Path $root 'dist'
if (!(Test-Path $dist)) { New-Item -ItemType Directory -Path $dist | Out-Null }

$jsOrder = @(
  'hardware-storage.js',
  'hardware-validator.js',
  'hardware-library.js',
  'permission-tool.js',
  'canvas-engine.js',
  'connection-tool.js',
  'calibration-page.js',
  'ai-recommender.js',
  'error-checker.js',
  'component-tooltip.js',
  'training-io.js',
  'question-bank.js',
  'constraint-judge.js',
  'grading-engine.js',
  'global-utils.js',
  'nl-parser.js',
  'resource-allocator.js',
  'ai-bridge.js',
  'demo-data.js',
  'agent-runner.js'
)

function Build-Standalone($srcHtml, $outHtml) {
  Write-Host "Building: $srcHtml"
  $html = Get-Content $srcHtml -Raw -Encoding UTF8

  # 1. Inline css/common.css
  $cssPath = Join-Path $root 'css\common.css'
  $css = Get-Content $cssPath -Raw -Encoding UTF8
  $html = $html -replace '<link\s+rel="stylesheet"\s+href="css/common\.css">', "<style>`n$css`n</style>"

  # 2. Inline each js file
  foreach ($js in $jsOrder) {
    $jsPath = Join-Path $root "js\$js"
    if (!(Test-Path $jsPath)) { Write-Warning "Missing: $js"; continue }
    $jsContent = Get-Content $jsPath -Raw -Encoding UTF8
    $pattern = '<script\s+src="js/' + [regex]::Escape($js) + '"></script>'
    $replacement = "<script>`n$jsContent`n</script>"
    $html = $html -replace $pattern, $replacement
  }

  # 3. Write output (UTF-8 with BOM for browser compatibility)
  $utf8WithBom = New-Object System.Text.UTF8Encoding $true
  [System.IO.File]::WriteAllText($outHtml, $html, $utf8WithBom)
  $size = (Get-Item $outHtml).Length / 1KB
  Write-Host ("Done: {0} ({1:N1} KB)" -f $outHtml, $size) -ForegroundColor Green
}

$studentSrc = Join-Path $root ([char]0x5B66 + [char]0x751F + [char]0x7AEF + '.html')
$teacherSrc = Join-Path $root ([char]0x6559 + [char]0x5E08 + [char]0x7AEF + '.html')
$studentOut = Join-Path $dist 'student.html'
$teacherOut = Join-Path $dist 'teacher.html'

Build-Standalone $studentSrc $studentOut
Build-Standalone $teacherSrc $teacherOut

Write-Host ""
Write-Host "Build complete. Open dist/student.html or dist/teacher.html in browser." -ForegroundColor Cyan
