<#
.SYNOPSIS
    Finds the largest files under a folder.
.EXAMPLE
    Get-LargeFile -Path C:\Users -Count 20 | Format-Table
#>
[CmdletBinding()]
param(
    [Parameter(ValueFromPipeline)]
    [ValidateScript({ Test-Path $_ -PathType Container })]
    [string] $Path = '.',

    [ValidateRange(1, 1000)]
    [int] $Count = 10,

    [switch] $Hidden
)

process {
    $files = Get-ChildItem -LiteralPath $Path -File -Recurse -Force:$Hidden -ErrorAction SilentlyContinue
    $total = ($files | Measure-Object -Property Length -Sum).Sum

    $files |
        Sort-Object -Property Length -Descending |
        Select-Object -First $Count |
        ForEach-Object {
            [pscustomobject]@{
                Name    = $_.Name
                SizeMB  = [math]::Round($_.Length / 1MB, 1)
                Share   = '{0:P1}' -f ($_.Length / $total)
                Changed = $_.LastWriteTime.ToString('yyyy-MM-dd')
                Folder  = $_.DirectoryName
            }
        }

    Write-Verbose "$($files.Count) files, $([math]::Round($total / 1GB, 2)) GB in total"
}
