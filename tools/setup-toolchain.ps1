# Prepara este PC para compilar o Cartógrafo 1.0 (toolchain GNU do Rust, sem MinGW nem Visual Studio).
# Uso: powershell -ExecutionPolicy Bypass -File .\tools\setup-toolchain.ps1
$ErrorActionPreference = "Stop"

$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$env:PATH = "$cargoBin;$env:PATH"
$tc = "stable-x86_64-pc-windows-gnu"

$rustup = Get-Command rustup -ErrorAction SilentlyContinue
if (-not $rustup) {
  Write-Error "rustup não encontrado em $cargoBin. Instale via https://win.rustup.rs/x86_64 antes de rodar este script."
  exit 1
}

Write-Host "Instalando toolchain $tc e componente llvm-tools..."
& rustup toolchain install $tc
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& rustup component add llvm-tools --toolchain $tc
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& rustup default $tc
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# O rustc procura "dlltool.exe" no PATH. O llvm-ar faz esse papel quando copiado como dlltool.exe.
$sysroot = (& rustc "+$tc" --print sysroot).Trim()
$llvmAr = Join-Path $sysroot "lib\rustlib\x86_64-pc-windows-gnu\bin\llvm-ar.exe"
if (-not (Test-Path $llvmAr)) {
  Write-Error "llvm-ar.exe não encontrado em $llvmAr"
  exit 1
}

$dlltool = Join-Path $cargoBin "dlltool.exe"
Copy-Item -Force $llvmAr $dlltool

$ver = (& rustc "+$tc" -V)
Write-Host "Pronto: $ver | dlltool em $dlltool"
