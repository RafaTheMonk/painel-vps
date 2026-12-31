#!/bin/bash
# Prova do tema no simulador do iPhone: provas/tema-ios.sh <aparelho> <aplicativo.app> <pasta das fotos>
# Troca o tema com o aplicativo aberto e mede a cor da tela, porque foto sozinha não reprova ninguém.
set -euo pipefail
aparelho=$1 aplicativo=$2 fotos=$3
pacote=com.britossoftware.painelvps
mkdir -p "$fotos"

# Brilho médio da tela, de 0 a 255: reduz a foto a 8 por 16 pontos e tira a média das cores.
brilho() {
  sips -s format bmp -z 16 8 "$1" --out "$1.bmp" > /dev/null
  node -e '
    const b = require("fs").readFileSync(process.argv[1]), inicio = b.readUInt32LE(10), passo = b.readUInt16LE(28) / 8;
    let soma = 0;
    for (let i = 0; i < 128; i++) soma += b[inicio + i * passo] + b[inicio + i * passo + 1] + b[inicio + i * passo + 2];
    console.log(Math.round(soma / 384));' "$1.bmp"
  rm "$1.bmp"
}

conferir() { # tema, foto
  xcrun simctl ui "$aparelho" appearance "$1"
  for _ in $(seq 10); do
    sleep 2
    xcrun simctl io "$aparelho" screenshot "$fotos/$2.png" 2> /dev/null
    valor=$(brilho "$fotos/$2.png")
    if [ "$1" = dark ] && [ "$valor" -lt 80 ]; then echo "ok  tema escuro, brilho $valor"; return; fi
    if [ "$1" = light ] && [ "$valor" -gt 175 ]; then echo "ok  tema claro, brilho $valor"; return; fi
  done
  echo "falhou: tema $1 com brilho $valor"
  exit 1
}

xcrun simctl install "$aparelho" "$aplicativo"
xcrun simctl ui "$aparelho" appearance light
antes=$(xcrun simctl launch --terminate-running-process "$aparelho" "$pacote")
conferir light ios-tema-claro
conferir dark ios-tema-escuro
# Sem --terminate, o launch de um aplicativo aberto devolve o mesmo processo.
test "$antes" = "$(xcrun simctl launch "$aparelho" "$pacote")" || { echo "falhou: o aplicativo reabriu na troca do tema"; exit 1; }
echo "ok  trocou o tema sem fechar"
