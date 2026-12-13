# Windows 에 들어 있는 한국어 음성(Microsoft Heami)으로 여러 문장을 WAV 로 만든다. build.mjs 가 부른다.
#   powershell -File tts-sapi.ps1 <목록.json> <빠르기 -10~10>
param([string]$List, [int]$Rate = 2)
Add-Type -AssemblyName System.Speech
$items = Get-Content -Raw -Encoding UTF8 $List | ConvertFrom-Json
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice("Microsoft Heami Desktop")
$s.Rate = $Rate
foreach ($i in $items) {
  $s.SetOutputToWaveFile($i.out)
  $s.Speak($i.text)
}
$s.SetOutputToNull()
$s.Dispose()
