#!/usr/bin/env bash
# Prepara um Linux descartável (runner do GitHub Actions) para gravar: fontes, tela virtual com o dobro da densidade e uma pasta pessoal
# neutra, para nenhum caminho de máquina real aparecer. Uso: source scripts/midia/preparar-runner.sh [en_US]
# O idioma do sistema decide o formato das datas na tela; sem ele, português do Brasil.
idioma=${1:-pt_BR}
sudo apt-get update -qq
sudo apt-get install -y -qq ffmpeg xvfb fonts-inter fonts-jetbrains-mono fonts-noto-color-emoji locales >/dev/null
sudo locale-gen "$idioma.UTF-8" >/dev/null
sudo mkdir -p "/home/demo" && sudo chown "$(id -u):$(id -g)" "/home/demo"
export HOME="/home/demo" LANG="$idioma.UTF-8" LC_ALL="$idioma.UTF-8" LANGUAGE="$idioma" TZ=America/Sao_Paulo XDG_CONFIG_HOME=/home/demo/.config
mkdir -p "$XDG_CONFIG_HOME/fontconfig"
# O terminal do app pede ui-monospace, SFMono, Menlo...: num Linux sem elas, cai na JetBrains Mono.
cat > "$XDG_CONFIG_HOME/fontconfig/fonts.conf" <<'XML'
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>
<match target="pattern"><test name="family"><string>Menlo</string></test><edit name="family" mode="assign" binding="strong"><string>JetBrains Mono</string></edit></match>
<alias><family>monospace</family><prefer><family>JetBrains Mono</family></prefer></alias>
<alias><family>sans-serif</family><prefer><family>Inter</family></prefer></alias>
<alias><family>system-ui</family><prefer><family>Inter</family></prefer></alias>
</fontconfig>
XML
# A versão do package.json é 0.1.0 até o release: a tela mostra a última publicada.
npm pkg set version="$(git ls-remote --tags origin | sed -n 's#.*refs/tags/v\([0-9.]*\)$#\1#p' | sort -V | tail -1)"
Xvfb :77 -screen 0 3200x1800x24 -nolisten tcp >/dev/null 2>&1 &
export DISPLAY=:77
sleep 2
