<#
  Crea dos accesos directos en el escritorio para abrir la POS en Chrome:
    "POS (impresión directa)"  -> Chrome con --kiosk-printing: imprime sin mostrar el diálogo.
    "POS (con diálogo)"        -> Chrome normal: muestra el diálogo de impresión de siempre.
  Requisito: la POS-80 debe ser la impresora PREDETERMINADA de Windows (ver LEEME.txt).
  Uso (PowerShell):  .\crear-accesos-directos.ps1
  Opcional:          .\crear-accesos-directos.ps1 -Url "https://otra-direccion"
#>
param(
  [string]$Url = "https://plazoleta-del-pollo-pos.vercel.app"
)

$ErrorActionPreference = "Stop"

# Busca chrome.exe
$candidatos = @(
  (Join-Path $env:ProgramFiles "Google\Chrome\Application\chrome.exe"),
  (Join-Path ${env:ProgramFiles(x86)} "Google\Chrome\Application\chrome.exe"),
  (Join-Path $env:LOCALAPPDATA "Google\Chrome\Application\chrome.exe")
)
$chrome = $candidatos | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $chrome) {
  Write-Host "No encontré Google Chrome. Instálalo y vuelve a ejecutar este archivo." -ForegroundColor Red
  exit 1
}

$escritorio = [Environment]::GetFolderPath("Desktop")
$shell = New-Object -ComObject WScript.Shell

function Nuevo-Acceso($nombre, $argumentos) {
  $ruta = Join-Path $escritorio ($nombre + ".lnk")
  $a = $shell.CreateShortcut($ruta)
  $a.TargetPath = $chrome
  $a.Arguments = $argumentos
  $a.WorkingDirectory = Split-Path $chrome
  $a.IconLocation = "$chrome,0"
  $a.Description = $nombre
  $a.Save()
  Write-Host "Creado: $ruta"
}

# Perfil propio para la impresión directa: Chrome solo aplica --kiosk-printing si arranca una
# sesión nueva; con el perfil normal, si Chrome ya estaba abierto, ignoraría la opción.
# (Los datos locales de este acceso son aparte; todo lo importante se sincroniza por la nube.)
$perfil = Join-Path $env:LOCALAPPDATA "PlazoletaPOS\perfil-impresion-directa"

Nuevo-Acceso "POS (impresión directa)" ("--kiosk-printing --user-data-dir=`"$perfil`" --app=$Url")
Nuevo-Acceso "POS (con diálogo)" ("--app=$Url")

Write-Host ""
Write-Host "Listo. Recuerda dejar la POS-80 como impresora predeterminada de Windows."
Write-Host "La primera vez que abras «POS (impresión directa)» tendrás que iniciar sesión."
