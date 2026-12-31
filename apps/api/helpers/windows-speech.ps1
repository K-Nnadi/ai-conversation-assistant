$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech

function Write-Json($obj) {
  $json = ($obj | ConvertTo-Json -Compress -Depth 5)
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

function Get-Rms([byte[]]$pcm) {
  if (-not $pcm -or $pcm.Length -lt 2) { return 0.0 }
  $count = [int]($pcm.Length / 2)
  $sum = 0.0
  for ($i = 0; $i -lt $count; $i++) {
    $sample = [BitConverter]::ToInt16($pcm, $i * 2) / 32768.0
    $sum += $sample * $sample
  }
  return [Math]::Sqrt($sum / $count)
}

function New-WavBytes([byte[]]$pcm) {
  $dataLength = $pcm.Length
  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($ms)
  $bw.Write([Text.Encoding]::ASCII.GetBytes("RIFF"))
  $bw.Write([int](36 + $dataLength))
  $bw.Write([Text.Encoding]::ASCII.GetBytes("WAVE"))
  $bw.Write([Text.Encoding]::ASCII.GetBytes("fmt "))
  $bw.Write([int]16)
  $bw.Write([int16]1)
  $bw.Write([int16]1)
  $bw.Write([int]16000)
  $bw.Write([int]32000)
  $bw.Write([int16]2)
  $bw.Write([int16]16)
  $bw.Write([Text.Encoding]::ASCII.GetBytes("data"))
  $bw.Write([int]$dataLength)
  $bw.Write($pcm)
  $bw.Flush()
  return $ms.ToArray()
}

function Recognize-Pcm([byte[]]$pcm) {
  if (-not $pcm -or $pcm.Length -lt 3200) { return $null }
  $wav = New-WavBytes $pcm
  $stream = New-Object System.IO.MemoryStream(,$wav)
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine $script:recognizer
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  try {
    $engine.SetInputToWaveStream($stream)
    $result = $engine.Recognize()
    if ($result -and $result.Text) { return $result.Text }
    return $null
  } finally {
    $engine.Dispose()
    $stream.Dispose()
  }
}

$recognizers = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
if (-not $recognizers -or $recognizers.Count -eq 0) {
  Write-Json @{ type = "error"; message = "Windows speech recognition is not installed on this machine." }
  exit 2
}
$script:recognizer = $recognizers[0]

# Probe the recognizer once so startup fails clearly if WAV input is unavailable.
try {
  $probeEngine = New-Object System.Speech.Recognition.SpeechRecognitionEngine $script:recognizer
  $probeEngine.Dispose()
} catch {
  Write-Json @{ type = "error"; message = "Windows speech recognition could not start." }
  exit 2
}

Write-Json @{ type = "ready"; provider = "windows-speech"; culture = $recognizers[0].Culture.Name }

$buffer = New-Object System.Collections.Generic.List[byte]
$speechMs = 0
$silenceMs = 0
$lastPartialAt = 0
$startedAt = [DateTime]::UtcNow
$stdin = [Console]::OpenStandardInput()
$reader = New-Object System.IO.StreamReader($stdin)

function Flush-Utterance([bool]$final) {
  if ($buffer.Count -lt 3200) { return }
  $pcm = $buffer.ToArray()
  $text = Recognize-Pcm $pcm
  if ($text) {
    Write-Json @{
      type = $(if ($final) { "final" } else { "partial" })
      text = $text
      startedAtMs = [int]([DateTime]::UtcNow - $startedAt).TotalMilliseconds
    }
  }
  if ($final) {
    $buffer.Clear()
    $script:speechMs = 0
    $script:silenceMs = 0
  }
}

try {
  while ($true) {
    $line = $reader.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $msg = $line | ConvertFrom-Json
    if ($msg.type -eq "stop") { break }
    if ($msg.type -ne "audio" -or -not $msg.pcm) { continue }

    $bytes = [Convert]::FromBase64String([string]$msg.pcm)
    $buffer.AddRange($bytes)
    $durationMs = [int](($bytes.Length / 2) / 16)
    $rms = Get-Rms $bytes
    if ($rms -ge 0.02) {
      $speechMs += $durationMs
      $silenceMs = 0
    } elseif ($speechMs -gt 0) {
      $silenceMs += $durationMs
    }

    $elapsed = [int]([DateTime]::UtcNow - $startedAt).TotalMilliseconds
    if ($speechMs -ge 700 -and ($elapsed - $lastPartialAt) -ge 900 -and $silenceMs -lt 500) {
      Flush-Utterance $false
      $lastPartialAt = $elapsed
    }

    if ($speechMs -ge 400 -and $silenceMs -ge 700) {
      Flush-Utterance $true
    }

    # Bound the in-memory utterance buffer to about 12 seconds.
    if ($buffer.Count -gt 384000) {
      Flush-Utterance $true
    }
  }

  if ($speechMs -gt 0) {
    Flush-Utterance $true
  }
} catch {
  Write-Json @{ type = "error"; message = "Windows speech recognition failed while processing audio." }
  exit 1
}
