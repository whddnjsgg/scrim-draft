$ErrorActionPreference = "Stop"

$root = [System.IO.Path]::GetFullPath($PSScriptRoot).TrimEnd("\") + "\"
$prefix = "http://127.0.0.1:8765/"
$mimeTypes = @{
  ".css"  = "text/css; charset=utf-8"
  ".html" = "text/html; charset=utf-8"
  ".ico"  = "image/x-icon"
  ".js"   = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)

try {
  $listener.Start()
} catch {
  throw "로컬 서버를 시작하지 못했습니다 ($prefix). 포트가 이미 사용 중인지 확인하세요. $($_.Exception.Message)"
}

Write-Host "스크림 랩 로컬 미리보기: $prefix"
Write-Host "종료하려면 Ctrl+C를 누르세요."

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response

    try {
      if ($context.Request.HttpMethod -notin @("GET", "HEAD")) {
        $response.StatusCode = 405
      } else {
        $relativePath = [System.Uri]::UnescapeDataString($context.Request.Url.AbsolutePath.TrimStart("/"))
        if ([string]::IsNullOrWhiteSpace($relativePath)) {
          $relativePath = "index.html"
        }

        $relativePath = $relativePath.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
        $pathSegments = $relativePath -split '[\\/]'
        $isEnvironmentFile = @($pathSegments | Where-Object { $_ -match '^\.env(?:\..*)?$' }).Count -gt 0
        $isPrivateGridData = $pathSegments.Count -ge 2 -and
          $pathSegments[0] -eq "data" -and $pathSegments[1] -in @("raw", "state")
        if ($isEnvironmentFile -or $isPrivateGridData) {
          $response.StatusCode = 404
        } else {
          $filePath = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($root, $relativePath))
          if (-not $filePath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or
              -not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
            $response.StatusCode = 404
          } else {
            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
            if ($mimeTypes.ContainsKey($extension)) {
              $response.ContentType = $mimeTypes[$extension]
            } else {
              $response.ContentType = "application/octet-stream"
            }
            $response.ContentLength64 = $bytes.Length
            if ($context.Request.HttpMethod -eq "GET") {
              $response.OutputStream.Write($bytes, 0, $bytes.Length)
            }
          }
        }
      }
    } catch {
      Write-Warning "요청 처리 실패: $($_.Exception.Message)"
      $response.StatusCode = 500
    } finally {
      $response.Close()
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
