param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("ngrok", "local")]
    [string]$Mode
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$backendEnvPath = Join-Path $repoRoot "backend\.env"
$frontendEnvPath = Join-Path $repoRoot "frontend\.env"

function Get-NgrokHttpsUrl {
    param(
        [object[]]$Tunnels,
        [string]$Name,
        [int]$Port
    )

    $match = $Tunnels | Where-Object {
        $_.public_url -like "https://*" -and (
            $_.name -eq $Name -or
            $_.config.addr -match "(^|[:/])$Port`$"
        )
    } | Select-Object -First 1

    if (-not $match) {
        throw "Could not find active HTTPS ngrok tunnel for '$Name' (port $Port). Run 'ngrok start --all' first."
    }

    return $match.public_url.TrimEnd("/")
}

function Set-EnvVars {
    param(
        [string]$Path,
        [System.Collections.IDictionary]$Updates,
        [System.Collections.IDictionary]$UpdateIfPresent = @{}
    )

    $lines = if (Test-Path $Path) {
        [System.IO.File]::ReadAllLines($Path)
    } else {
        @()
    }

    $seen = @{}
    $updatedLines = foreach ($line in $lines) {
        $replaced = $false
        foreach ($key in $Updates.Keys) {
            if ($line -match "^$([regex]::Escape($key))=") {
                "$key=$($Updates[$key])"
                $seen[$key] = $true
                $replaced = $true
                break
            }
        }
        if (-not $replaced) {
            foreach ($key in $UpdateIfPresent.Keys) {
                if ($line -match "^$([regex]::Escape($key))=") {
                    "$key=$($UpdateIfPresent[$key])"
                    $replaced = $true
                    break
                }
            }
        }
        if (-not $replaced) {
            $line
        }
    }

    $output = [System.Collections.Generic.List[string]]::new()
    foreach ($l in $updatedLines) {
        $output.Add($l)
    }
    foreach ($key in $Updates.Keys) {
        if (-not $seen.ContainsKey($key)) {
            $output.Add("$key=$($Updates[$key])")
        }
    }

    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllLines($Path, $output, $utf8NoBom)
}

if ($Mode -eq "ngrok") {
    try {
        $response = Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -Method Get -TimeoutSec 5
    } catch {
        throw "Failed to query ngrok local API at http://127.0.0.1:4040/api/tunnels. Ensure 'ngrok start --all' is running. $($_.Exception.Message)"
    }

    $tunnels = @($response.tunnels)
    $frontendUrl = Get-NgrokHttpsUrl -Tunnels $tunnels -Name "frontend" -Port 5173
    $backendUrl = Get-NgrokHttpsUrl -Tunnels $tunnels -Name "backend" -Port 3000
} else {
    $frontendUrl = "http://localhost:5173"
    $backendUrl = "http://localhost:3000"
}

Set-EnvVars -Path $backendEnvPath -Updates @{
    CORS_ORIGIN = $frontendUrl
}

Set-EnvVars -Path $frontendEnvPath -Updates ([ordered]@{
    VITE_API_URL    = $backendUrl
    VITE_SOCKET_URL = $backendUrl
}) -UpdateIfPresent @{
    VITE_API_BASE_URL = $backendUrl
}

Write-Output "Synced ($Mode): CORS_ORIGIN=$frontendUrl | VITE_API_URL=$backendUrl | VITE_SOCKET_URL=$backendUrl"
