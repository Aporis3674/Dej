param(
  [string]$FilePath = '',
  [string]$Lang = '',
  [int]$MaxPages = 4,
  [int]$TargetWidth = 2200,
  [switch]$ProbeOnly
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

function Write-JsonResult($obj) {
  $json = $obj | ConvertTo-Json -Depth 8 -Compress
  [Console]::Out.WriteLine($json)
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  Add-Type -AssemblyName System.Drawing
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Data.Pdf.PdfDocument, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
} catch {
  Write-JsonResult @{
    ok = $false
    engine = 'windows-ocr'
    error = "WinRT OCR/PDF assemblies unavailable: $($_.Exception.Message)"
    languages = @()
    pdfRender = $false
  }
  exit 0
}

$asTaskGenericOp = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function Await-Op($winRtTask, [Type]$resultType) {
  $netTask = $asTaskGenericOp.MakeGenericMethod($resultType).Invoke($null, @($winRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

function Await-Action($winRtAction) {
  $netTask = $asTaskAction.Invoke($null, @($winRtAction))
  $netTask.Wait(-1) | Out-Null
}

$availableLangs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
$maxDim = [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension

function Get-OcrEngine([string]$preferredLang) {
  if ($preferredLang) {
    try {
      $l = [Windows.Globalization.Language]::new($preferredLang)
      $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l)
      if ($null -ne $e) { return $e }
    } catch {}
  }
  foreach ($tag in $availableLangs) {
    if ($tag -like 'en*') {
      try {
        $l = [Windows.Globalization.Language]::new($tag)
        $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l)
        if ($null -ne $e) { return $e }
      } catch {}
    }
  }
  $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -ne $e) { return $e }
  foreach ($tag in $availableLangs) {
    try {
      $l = [Windows.Globalization.Language]::new($tag)
      $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l)
      if ($null -ne $e) { return $e }
    } catch {}
  }
  return $null
}

$engine = Get-OcrEngine $Lang
if ($ProbeOnly) {
  Write-JsonResult @{
    ok = ($null -ne $engine)
    engine = 'windows-ocr'
    lang = $(if ($engine) { $engine.RecognizerLanguage.LanguageTag } else { '' })
    languages = $availableLangs
    pdfRender = $true
    maxDim = $maxDim
  }
  exit 0
}

if ($null -eq $engine) {
  Write-JsonResult @{
    ok = $false
    engine = 'windows-ocr'
    error = 'No Windows OCR language pack is installed. Install English OCR in Windows Settings > Time & Language > Language & Region.'
    languages = $availableLangs
    pdfRender = $true
  }
  exit 0
}

if (-not $FilePath -or -not (Test-Path -LiteralPath $FilePath)) {
  Write-JsonResult @{
    ok = $false
    engine = 'windows-ocr'
    error = "File not found: $FilePath"
    languages = $availableLangs
    pdfRender = $true
  }
  exit 0
}

function Convert-SoftwareBitmapForOcr($bmp) {
  if ($bmp.BitmapPixelFormat -ne [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8 -or $bmp.BitmapAlphaMode -ne [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied) {
    return [Windows.Graphics.Imaging.SoftwareBitmap]::Convert(
      $bmp,
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
    )
  }
  return $bmp
}

function Invoke-OcrOnDrawingBitmap($ocrEngine, [System.Drawing.Bitmap]$drawBmp) {
  $outMs = [System.IO.MemoryStream]::new()
  try {
    $drawBmp.Save($outMs, [System.Drawing.Imaging.ImageFormat]::Png)
    $outMs.Position = 0
    $wrt = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($outMs)
    $dec = Await-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($wrt)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $sb = Await-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
      $conv = Convert-SoftwareBitmapForOcr $sb
      try {
        $ocrRes = Await-Op ($ocrEngine.RecognizeAsync($conv)) ([Windows.Media.Ocr.OcrResult])
        return ($ocrRes.Text -replace '\s+', ' ').Trim()
      } finally {
        if ($conv -ne $sb) { $conv.Dispose() }
      }
    } finally {
      $sb.Dispose()
    }
  } finally {
    $outMs.Dispose()
  }
}

function Read-CropBox($ocrEngine, [System.Drawing.Bitmap]$fullBmp, [double]$fx, [double]$fy, [double]$fw, [double]$fh, [string]$prefix = '', [double[]]$scales = @(0.55, 0.75)) {
  if ($null -eq $fullBmp) { return '' }
  $W = $fullBmp.Width
  $H = $fullBmp.Height
  $rx = [int][math]::Max(0, [math]::Min($W - 2, [math]::Round($fx * $W)))
  $ry = [int][math]::Max(0, [math]::Min($H - 2, [math]::Round($fy * $H)))
  $rw = [int][math]::Max(2, [math]::Min($W - $rx, [math]::Round($fw * $W)))
  $rh = [int][math]::Max(2, [math]::Min($H - $ry, [math]::Round($fh * $H)))

  # Normalize scale relative to 2200px reference width so small/large images all land in Windows OCR's sweet spot
  $dpiNorm = 2200.0 / [double][math]::Max(400, $W)

  foreach ($sc in $scales) {
    $eff = $sc * $dpiNorm
    $tw = [math]::Max(12, [int][math]::Round($rw * $eff))
    $th = [math]::Max(12, [int][math]::Round($rh * $eff))
    $pad = 32
    $prefixW = if ($prefix) { [int]([math]::Max(55, $th * 2.3)) } else { 0 }
    $crop = [System.Drawing.Bitmap]::new($tw + $prefixW + 2 * $pad, $th + 2 * $pad)
    $g = [System.Drawing.Graphics]::FromImage($crop)
    try {
      $g.Clear([System.Drawing.Color]::White)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      if ($prefix) {
        $fontPx = [math]::Max(12, [math]::Min(42, [int]($th * 0.52)))
        $font = [System.Drawing.Font]::new('Arial', $fontPx, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
        try {
          $g.DrawString($prefix, $font, [System.Drawing.Brushes]::Black, [float]$pad, [float]($pad + ($th - $fontPx) * 0.45))
        } finally {
          $font.Dispose()
        }
      }
      $g.DrawImage($fullBmp, [System.Drawing.Rectangle]::new($pad + $prefixW, $pad, $tw, $th), [System.Drawing.Rectangle]::new($rx, $ry, $rw, $rh), [System.Drawing.GraphicsUnit]::Pixel)
    } finally {
      $g.Dispose()
    }
    try {
      $raw = Invoke-OcrOnDrawingBitmap $ocrEngine $crop
    } finally {
      $crop.Dispose()
    }
    if ($prefix) {
      $clean = ($raw -replace '^(?:Value|Valu|Val|V\s*al[a-z\-\s]*|Score|Dice|Hit|Total|XP|GP|CP|SP|EP|PP)[:.,;\s]*', '' -replace '[:.,;\s]*(?:Value|Score|Dice)$', '').Trim()
      if ($clean) { return $clean }
    } elseif ($raw) {
      return $raw
    }
  }
  return ''
}

function Measure-CoreDarkness([System.Drawing.Bitmap]$bmp, [double]$cx, [double]$cy) {
  # Sample the circle directly to the left of a Saving Throw / Skill label
  # Inner fill core gives a sharp gap between filled proficient dots and hollow circles
  $W = $bmp.Width
  $H = $bmp.Height
  $y0 = [int][math]::Max(0, [math]::Round(($cy - 0.0040) * $H))
  $y1 = [int][math]::Min($H - 1, [math]::Round(($cy + 0.0040) * $H))
  $xMin = [int][math]::Max(0, [math]::Round(($cx - 0.056) * $W))
  $xMax = [int][math]::Min($W - 1, [math]::Round(($cx - 0.032) * $W))
  if ($xMax - $xMin -lt 8 -or $y1 - $y0 -lt 4) { return 0.0 }

  # First locate the exact horizontal center of the circle, then measure inner 55% darkness
  $winW = [math]::Max(8, [int][math]::Round(0.0115 * $W))
  $bestDark = 0.0
  $bestX = $xMin
  for ($x = $xMin; $x + $winW -le $xMax; $x += 2) {
    $dark = 0
    $total = 0
    for ($yy = $y0; $yy -le $y1; $yy += 2) {
      for ($xx = $x; $xx -lt $x + $winW; $xx += 2) {
        $px = $bmp.GetPixel($xx, $yy)
        $lum = 0.299 * $px.R + 0.587 * $px.G + 0.114 * $px.B
        if ($lum -lt 135) { $dark++ }
        $total++
      }
    }
    if ($total -gt 0) {
      $r = $dark / [double]$total
      if ($r -gt $bestDark) { $bestDark = $r; $bestX = $x }
    }
  }
  # Measure the inner core of the detected circle (hollow circle stays near 0.0, filled dot stays near 1.0!)
  $corePadX = [int][math]::Max(2, [math]::Round($winW * 0.24))
  $coreY0 = [int][math]::Max(0, [math]::Round(($cy - 0.0020) * $H))
  $coreY1 = [int][math]::Min($H - 1, [math]::Round(($cy + 0.0020) * $H))
  $cDark = 0
  $cTotal = 0
  for ($yy = $coreY0; $yy -le $coreY1; $yy++) {
    for ($xx = $bestX + $corePadX; $xx -lt $bestX + $winW - $corePadX; $xx++) {
      $px = $bmp.GetPixel($xx, $yy)
      $lum = 0.299 * $px.R + 0.587 * $px.G + 0.114 * $px.B
      if ($lum -lt 135) { $cDark++ }
      $cTotal++
    }
  }
  if ($cTotal -le 0) { return [math]::Round($bestDark, 4) }
  return [math]::Round($cDark / [double]$cTotal, 4)
}

function Find-Line($lines, [string]$pattern, [double]$minX = 0, [double]$maxX = 1, [double]$minY = 0, [double]$maxY = 1) {
  foreach ($ln in $lines) {
    if ($ln.x -ge $minX -and $ln.x -le $maxX -and $ln.y -ge $minY -and $ln.y -le $maxY) {
      if ($ln.text -match $pattern) { return $ln }
    }
  }
  return $null
}

function Extract-WotcBoxesAndDots($ocrEngine, [System.Drawing.Bitmap]$fullBmp, $lines) {
  $boxes = @{}
  $saveDots = @{}
  $skillDots = @{}
  if ($null -eq $fullBmp -or $lines.Count -lt 10) {
    return @{ boxes = $boxes; saveDots = $saveDots; skillDots = $skillDots }
  }

  # Detect if this page is a standard WotC 5e Page 1
  $strLbl = Find-Line $lines '^STRENGTH$' 0 0.25 0.08 0.35
  $dexLbl = Find-Line $lines '^DEXTERITY$' 0 0.25 0.18 0.45
  $acLbl  = Find-Line $lines 'ARMOR' 0.28 0.55 0.12 0.32
  $hpLbl  = Find-Line $lines 'CURRENT HIT POINTS' 0.32 0.65 0.20 0.45
  if (-not ($strLbl -and $dexLbl -and ($acLbl -or $hpLbl))) {
    return @{ boxes = $boxes; saveDots = $saveDots; skillDots = $skillDots }
  }

  # 6 Ability Scores + Modifiers anchored strictly to each label!
  $abSpecs = @(
    @('str', '^STRENGTH$',     0.185),
    @('dex', '^DEXTERITY$',    0.276),
    @('con', '^CONSTITUTION$', 0.366),
    @('int', '^INTELLIGENCE$', 0.457),
    @('wis', '^WISDOM$',       0.547),
    @('cha', '^CHARISMA$',     0.637)
  )
  foreach ($sp in $abSpecs) {
    $key, $pat, $defY = $sp
    $lbl = Find-Line $lines $pat 0 0.25 0.08 0.85
    $cx = if ($lbl) { $lbl.x + $lbl.w / 2.0 } else { 0.093 }
    $ay = if ($lbl) { $lbl.y } else { $defY }
    $boxes[$key + 'Score'] = Read-CropBox $ocrEngine $fullBmp ($cx - 0.030) ($ay + 0.010) 0.060 0.036 '' @(0.55, 0.70)
    if (-not $boxes[$key + 'Score']) {
      $boxes[$key + 'Score'] = Read-CropBox $ocrEngine $fullBmp ($cx - 0.030) ($ay + 0.010) 0.060 0.036 'Value:' @(0.70, 0.95)
    }
    $boxes[$key + 'Mod'] = Read-CropBox $ocrEngine $fullBmp ($cx - 0.022) ($ay + 0.048) 0.044 0.020 '' @(0.55, 0.85)
    if (-not $boxes[$key + 'Mod']) {
      $boxes[$key + 'Mod'] = Read-CropBox $ocrEngine $fullBmp ($cx - 0.022) ($ay + 0.048) 0.044 0.020 'Value:' @(0.75, 1.05)
    }
  }

  # AC, Initiative, Speed (anchored strictly to their own column centers!)
  if ($acLbl) {
    $acCx = $acLbl.x + $acLbl.w / 2.0
    $boxes['ac'] = Read-CropBox $ocrEngine $fullBmp ($acCx - 0.027) ($acLbl.y - 0.036) 0.054 0.032 '' @(0.55, 0.45, 0.72)
    if (-not $boxes['ac']) {
      $boxes['ac'] = Read-CropBox $ocrEngine $fullBmp ($acCx - 0.027) ($acLbl.y - 0.036) 0.054 0.032 'Value:' @(0.70, 0.55, 0.95)
    }
  }
  $initLbl = Find-Line $lines 'INITIATIVE' 0.38 0.60 0.14 0.32
  if ($initLbl) {
    $iCx = $initLbl.x + $initLbl.w / 2.0
    $boxes['init'] = Read-CropBox $ocrEngine $fullBmp ($iCx - 0.028) ($initLbl.y - 0.047) 0.056 0.036 '' @(0.55, 0.75)
    if (-not $boxes['init']) {
      $boxes['init'] = Read-CropBox $ocrEngine $fullBmp ($iCx - 0.028) ($initLbl.y - 0.047) 0.056 0.036 'Value:' @(0.75, 1.0)
    }
  }
  $spdLbl = Find-Line $lines '^SPEED$' 0.48 0.70 0.14 0.32
  if ($spdLbl) {
    $sCx = $spdLbl.x + $spdLbl.w / 2.0
    $boxes['speed'] = Read-CropBox $ocrEngine $fullBmp ($sCx - 0.034) ($spdLbl.y - 0.047) 0.068 0.038 '' @(0.55, 0.75)
  }

  # Proficiency Bonus
  $profLbl = Find-Line $lines 'PROFICIENCY BONUS' 0.14 0.38 0.14 0.32
  if ($profLbl) {
    $boxes['prof'] = Read-CropBox $ocrEngine $fullBmp ($profLbl.x - 0.066) ($profLbl.y - 0.017) 0.042 0.032 '' @(0.55, 0.75)
    if (-not $boxes['prof']) {
      $boxes['prof'] = Read-CropBox $ocrEngine $fullBmp ($profLbl.x - 0.066) ($profLbl.y - 0.017) 0.042 0.032 'Value:' @(0.75, 1.0)
    }
  }

  # HP Max & Current
  $hpMaxLbl = Find-Line $lines 'Hit Point Maximum' 0.32 0.58 0.20 0.36
  if ($hpMaxLbl) {
    $boxes['hpMax'] = Read-CropBox $ocrEngine $fullBmp ($hpMaxLbl.x + $hpMaxLbl.w + 0.002) ($hpMaxLbl.y - 0.009) 0.065 0.020 '' @(0.55, 0.85)
    if (-not $boxes['hpMax']) {
      $boxes['hpMax'] = Read-CropBox $ocrEngine $fullBmp ($hpMaxLbl.x + $hpMaxLbl.w + 0.002) ($hpMaxLbl.y - 0.009) 0.065 0.020 'Value:' @(0.85, 1.1)
    }
  }
  if ($hpLbl) {
    $hCx = $hpLbl.x + $hpLbl.w / 2.0
    $boxes['hpCur'] = Read-CropBox $ocrEngine $fullBmp ($hCx - 0.050) ($hpLbl.y - 0.044) 0.100 0.038 '' @(0.55, 0.70)
    if (-not $boxes['hpCur']) {
      $boxes['hpCur'] = Read-CropBox $ocrEngine $fullBmp ($hCx - 0.050) ($hpLbl.y - 0.044) 0.100 0.038 'Value:' @(0.70, 0.95)
    }
  }

  # Hit Dice (Total + Die e.g. d8)
  $hdLbl = Find-Line $lines 'HIT DICE' 0.34 0.55 0.34 0.56
  if ($hdLbl) {
    $hdCx = $hdLbl.x + $hdLbl.w / 2.0
    $boxes['hdTotal'] = Read-CropBox $ocrEngine $fullBmp ($hdCx - 0.032) ($hdLbl.y - 0.048) 0.046 0.015 'Value:' @(0.90, 1.25)
    $boxes['hdDie'] = Read-CropBox $ocrEngine $fullBmp ($hdCx - 0.034) ($hdLbl.y - 0.032) 0.068 0.028 '' @(0.42, 0.55, 0.70)
    if (-not $boxes['hdDie']) {
      $boxes['hdDie'] = Read-CropBox $ocrEngine $fullBmp ($hdCx - 0.034) ($hdLbl.y - 0.032) 0.068 0.028 'Dice:' @(0.55, 0.80)
    }
  }

  # Passive Wisdom (Perception)
  $ppLbl = Find-Line $lines 'PASSIVE WISDOM' 0.08 0.36 0.60 0.86
  if ($ppLbl) {
    $boxes['pp'] = Read-CropBox $ocrEngine $fullBmp ($ppLbl.x - 0.095) ($ppLbl.y - 0.014) 0.046 0.028 '' @(0.55, 0.80)
    if (-not $boxes['pp']) {
      $boxes['pp'] = Read-CropBox $ocrEngine $fullBmp ($ppLbl.x - 0.095) ($ppLbl.y - 0.014) 0.046 0.028 'Value:' @(0.80, 1.1)
    }
  }

  # XP
  $xpLbl = Find-Line $lines 'EXPERIENCE POINTS' 0.70 0.96 0.06 0.20
  if ($xpLbl) {
    $boxes['xp'] = Read-CropBox $ocrEngine $fullBmp ($xpLbl.x - 0.005) ($xpLbl.y - 0.025) 0.115 0.022 'Value:' @(0.75, 1.1)
  }

  # 5 Currency boxes (CP, SP, EP, GP, PP) directly left of EQUIPMENT
  $eqLbl = Find-Line $lines '^EQUIPMENT$' 0.38 0.65 0.85 0.99
  $atkLbl = Find-Line $lines 'ATTACKS & SPELLCASTING' 0.36 0.66 0.65 0.80
  if ($eqLbl) {
    $cpLbl = Find-Line $lines '^CP$' 0.32 0.40 0.70 0.82
    $cpTop = if ($cpLbl) { $cpLbl.y - 0.014 } elseif ($atkLbl) { $atkLbl.y + 0.030 } else { 0.751 }
    $step = 0.033
    $coins = @('cp', 'sp', 'ep', 'gp', 'pp')
    for ($ci = 0; $ci -lt 5; $ci++) {
      $cy = $cpTop + $ci * $step
      $val = Read-CropBox $ocrEngine $fullBmp 0.368 $cy 0.062 0.028 'Value:' @(0.70, 0.90)
      if (-not $val) {
        $val = Read-CropBox $ocrEngine $fullBmp 0.368 $cy 0.062 0.028 '' @(0.55, 0.75)
      }
      $boxes['coin_' + $coins[$ci]] = $val
    }
  }

  # Measure proficiency radio button darkness for all 6 Saving Throws
  $stPairs = @(
    @('str', '^Strength$'),
    @('dex', '^Dexterity$'),
    @('con', '^Constitution$'),
    @('int', '^Intelligence$'),
    @('wis', '^Wisdom$'),
    @('cha', '^Charisma$')
  )
  foreach ($sp in $stPairs) {
    $key, $pat = $sp
    $ln = Find-Line $lines $pat 0.18 0.32 0.22 0.40
    if ($ln) {
      $saveDots[$key] = Measure-CoreDarkness $fullBmp $ln.x ($ln.y + $ln.h / 2.0)
    }
  }

  # Measure proficiency radio button darkness for all 18 Skills
  $skPairs = @(
    @('acrobatics',     '^Acrobatics\b'),
    @('animalHandling', '^Animal\s+Handling\b'),
    @('arcana',         '^Arcana\b'),
    @('athletics',      '^Athletics\b'),
    @('deception',      '^Deception\b'),
    @('history',        '^History\b'),
    @('insight',        '^Insight\b'),
    @('intimidation',   '^Intimidation\b'),
    @('investigation',  '^Investigation\b'),
    @('medicine',       '^Medicine\b'),
    @('nature',         '^Nature\b'),
    @('perception',     '^Perception\b'),
    @('performance',    '^Performance\b'),
    @('persuasion',     '^Persuasion\b'),
    @('religion',       '^Religion\b'),
    @('sleightOfHand',  '^Sleight\s+[Oo]f\s+Hand\b'),
    @('stealth',        '^Stealth\b'),
    @('survival',       '^Survival\b')
  )
  foreach ($sp in $skPairs) {
    $key, $pat = $sp
    $ln = Find-Line $lines $pat 0.18 0.34 0.38 0.74
    if ($ln) {
      $skillDots[$key] = Measure-CoreDarkness $fullBmp $ln.x ($ln.y + $ln.h / 2.0)
    }
  }

  return @{ boxes = $boxes; saveDots = $saveDots; skillDots = $skillDots }
}

function Invoke-OcrOnBitmap($ocrEngine, $softwareBmp, [System.Drawing.Bitmap]$drawBmp, [int]$pageNum) {
  $w = [int]$softwareBmp.PixelWidth
  $h = [int]$softwareBmp.PixelHeight
  if ($w -le 0 -or $h -le 0) {
    return @{ page = $pageNum; width = 0; height = 0; lines = @(); boxes = @{}; saveDots = @{}; skillDots = @{} }
  }
  $bmp = Convert-SoftwareBitmapForOcr $softwareBmp
  $ocrRes = Await-Op ($ocrEngine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])

  $lines = New-Object System.Collections.Generic.List[object]
  foreach ($line in $ocrRes.Lines) {
    $words = New-Object System.Collections.Generic.List[object]
    $minX = [double]::MaxValue
    $minY = [double]::MaxValue
    $maxX = 0.0
    $maxY = 0.0
    foreach ($word in $line.Words) {
      $r = $word.BoundingRect
      if ($r.X -lt $minX) { $minX = $r.X }
      if ($r.Y -lt $minY) { $minY = $r.Y }
      if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
      if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
      $words.Add(@{
        text = [string]$word.Text
        x = [math]::Round($r.X / $w, 5)
        y = [math]::Round($r.Y / $h, 5)
        w = [math]::Round($r.Width / $w, 5)
        h = [math]::Round($r.Height / $h, 5)
      })
    }
    if ($words.Count -gt 0) {
      $lines.Add(@{
        text = [string]$line.Text
        x = [math]::Round($minX / $w, 5)
        y = [math]::Round($minY / $h, 5)
        w = [math]::Round(($maxX - $minX) / $w, 5)
        h = [math]::Round(($maxY - $minY) / $h, 5)
        words = $words.ToArray()
      })
    }
  }

  $arrLines = $lines.ToArray()
  $extras = @{ boxes = @{}; saveDots = @{}; skillDots = @{} }
  if ($pageNum -eq 1 -and $null -ne $drawBmp) {
    try {
      $extras = Extract-WotcBoxesAndDots $ocrEngine $drawBmp $arrLines
    } catch {}
  }

  if ($bmp -ne $softwareBmp) { $bmp.Dispose() }
  return @{
    page = $pageNum
    width = $w
    height = $h
    lines = $arrLines
    boxes = $extras.boxes
    saveDots = $extras.saveDots
    skillDots = $extras.skillDots
  }
}

function Invoke-OcrOnStream($ocrEngine, $stream, [int]$pageNum, [int]$targetW) {
  $decoder = Await-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $origW = [int]$decoder.PixelWidth
  $origH = [int]$decoder.PixelHeight
  $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()

  $scale = 1.0
  if ($origW -gt 0 -and $origH -gt 0) {
    $maxSide = [math]::Max($origW, $origH)
    if ($maxSide -gt $maxDim) {
      $scale = ($maxDim - 64) / [double]$maxSide
    } elseif ($origW -lt 1200 -and $targetW -gt $origW) {
      $scale = [math]::Min(2.5, $targetW / [double]$origW)
      if (($maxSide * $scale) -gt $maxDim) {
        $scale = ($maxDim - 64) / [double]$maxSide
      }
    }
  }

  if ([math]::Abs($scale - 1.0) -gt 0.05) {
    $transform.ScaledWidth = [uint32][math]::Max(1, [math]::Round($origW * $scale))
    $transform.ScaledHeight = [uint32][math]::Max(1, [math]::Round($origH * $scale))
    $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
    $bmp = Await-Op ($decoder.GetSoftwareBitmapAsync(
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,
      $transform,
      [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
      [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage
    )) ([Windows.Graphics.Imaging.SoftwareBitmap])
  } else {
    $bmp = Await-Op ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  }

  $drawBmp = $null
  if ($pageNum -eq 1) {
    try {
      $stream.Seek(0)
      $ns = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
      $bufMs = [System.IO.MemoryStream]::new()
      try {
        $ns.CopyTo($bufMs)
        $bufMs.Position = 0
        $tmpBmp = [System.Drawing.Bitmap]::new($bufMs)
        try {
          $drawBmp = [System.Drawing.Bitmap]::new($tmpBmp)
        } finally {
          $tmpBmp.Dispose()
        }
      } finally {
        $bufMs.Dispose()
      }
    } catch { $drawBmp = $null }
  }

  try {
    return Invoke-OcrOnBitmap $ocrEngine $bmp $drawBmp $pageNum
  } finally {
    if ($null -ne $drawBmp) { $drawBmp.Dispose() }
    $bmp.Dispose()
  }
}

try {
  $resolved = (Resolve-Path -LiteralPath $FilePath).Path
  $ext = [System.IO.Path]::GetExtension($resolved).ToLowerInvariant()
  $storageFile = Await-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($resolved)) ([Windows.Storage.StorageFile])
  $pagesOut = New-Object System.Collections.Generic.List[object]
  $totalPages = 1

  if ($ext -eq '.pdf') {
    $pdfDoc = Await-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($storageFile)) ([Windows.Data.Pdf.PdfDocument])
    $totalPages = [int]$pdfDoc.PageCount
    $pagesToRead = [math]::Min($totalPages, [math]::Max(1, $MaxPages))
    for ($i = 0; $i -lt $pagesToRead; $i++) {
      $pdfPage = $pdfDoc.GetPage([uint32]$i)
      $memStream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
      try {
        $opts = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
        $pageW = [double]$pdfPage.Size.Width
        $pageH = [double]$pdfPage.Size.Height
        if ($pageW -gt 0 -and $pageH -gt 0) {
          $desiredW = [math]::Min($TargetWidth, $maxDim - 64)
          $aspect = $pageH / $pageW
          if ($desiredW * $aspect -gt ($maxDim - 64)) {
            $desiredW = [math]::Floor(($maxDim - 64) / $aspect)
          }
          $opts.DestinationWidth = [uint32][math]::Max(800, $desiredW)
        }
        $opts.BackgroundColor = [Windows.UI.Color]::FromArgb(255, 255, 255, 255)
        Await-Action ($pdfPage.RenderToStreamAsync($memStream, $opts))
        $memStream.Seek(0)
        $res = Invoke-OcrOnStream $engine $memStream ($i + 1) $TargetWidth
        $pagesOut.Add($res)
      } finally {
        $memStream.Dispose()
        $pdfPage.Dispose()
      }
    }
  } else {
    $stream = Await-Op ($storageFile.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    try {
      $res = Invoke-OcrOnStream $engine $stream 1 $TargetWidth
      $pagesOut.Add($res)
    } finally {
      $stream.Dispose()
    }
  }

  Write-JsonResult @{
    ok = $true
    engine = 'windows-ocr'
    lang = $engine.RecognizerLanguage.LanguageTag
    languages = $availableLangs
    pdfRender = $true
    pageCount = $totalPages
    pages = $pagesOut.ToArray()
  }
} catch {
  Write-JsonResult @{
    ok = $false
    engine = 'windows-ocr'
    error = $_.Exception.Message
    languages = $availableLangs
    pdfRender = $true
  }
}
