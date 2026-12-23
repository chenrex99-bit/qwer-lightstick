# 零依赖 Windows PowerShell 5.1 本地静态服务器
# 用途：在 Chrome / Edge 中通过 http://localhost:8080/ 调试真实 Web Bluetooth
param(
    [int]$Port = 8080
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Prefix = "http://localhost:$Port/"

$MimeMap = @{
    '.html' = 'text/html; charset=utf-8'
    '.htm'  = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.ico'  = 'image/x-icon'
    '.txt'  = 'text/plain; charset=utf-8'
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "QWER 手灯调色器已启动: $Prefix" -ForegroundColor Yellow
Write-Host "静态目录: $Root" -ForegroundColor Gray
Write-Host "提示: 在 Chrome/Edge 打开 $Prefix 即可测试 Web Bluetooth；按 Ctrl+C 停止服务。" -ForegroundColor Cyan

try {
    while ($Listener.IsListening) {
        $Context = $Listener.GetContext()
        $Request = $Context.Request
        $Response = $Context.Response

        $RelPath = $Request.Url.AbsolutePath.TrimStart('/')
        if ([string]::IsNullOrEmpty($RelPath)) {
            $RelPath = 'index.html'
        }
        $RelPath = $RelPath -replace '/', '\'

        $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $RelPath))
        if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
            $Response.StatusCode = 403
            $Response.Close()
            continue
        }

        if ((Test-Path $FullPath) -and -not (Get-Item $FullPath).PSIsContainer) {
            $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
            if ($MimeMap.ContainsKey($Ext)) {
                $Response.ContentType = $MimeMap[$Ext]
            } else {
                $Response.ContentType = 'application/octet-stream'
            }
            $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
            $Response.ContentLength64 = $Bytes.Length
            $Response.StatusCode = 200
            $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
        } else {
            $Response.StatusCode = 404
            $Msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $RelPath")
            $Response.OutputStream.Write($Msg, 0, $Msg.Length)
        }
        $Response.Close()
    }
} finally {
    if ($Listener.IsListening) {
        $Listener.Stop()
    }
    $Listener.Close()
}
