#!/bin/bash
# Prova do tema no simulador do iPhone: provas/tema-ios.sh <aparelho> <aplicativo.app> <pasta das fotos>
# Troca o tema com o aplicativo aberto e mede a cor da tela, porque foto sozinha não reprova ninguém.
set -euo pipefail
aparelho=$1 aplicativo=$2 fotos=$3
pacote=com.britossoftware.painelvps
mkdir -p "$fotos"

# Brilho médio e contraste da tela, de 0 a 255, com a foto reduzida a 8 por 16 pontos. O contraste deixa de fora
# as duas linhas do alto, que são do sistema: página que ainda não apareceu dá perto de zero.
medir() {
  sips -s format bmp -z 16 8 "$1" --out "$1.bmp" > /dev/null
  node -e '
    const b = require("fs").readFileSync(process.argv[1]), inicio = b.readUInt32LE(10), passo = b.readUInt16LE(28) / 8;
    const luz = i => (b[inicio + i * passo] + b[inicio + i * passo + 1] + b[inicio + i * passo + 2]) / 3;
    const pontos = Array.from({ length: 128 }, (_, i) => luz(i));
    const pagina = b.readInt32LE(22) > 0 ? pontos.slice(0, 112) : pontos.slice(16); // o BMP costuma vir de baixo para cima
    console.log(Math.round(pontos.reduce((a, v) => a + v) / 128), Math.round(Math.max(...pagina) - Math.min(...pagina)));' "$1.bmp"
  rm "$1.bmp"
}

conferir() { # tema, foto
  xcrun simctl ui "$aparelho" appearance "$1"
  for _ in $(seq 10); do
    sleep 2
    xcrun simctl io "$aparelho" screenshot "$fotos/$2.png" 2> /dev/null
    read -r valor contraste <<< "$(medir "$fotos/$2.png")"
    [ "$contraste" -ge 30 ] || continue # a página ainda não apareceu
    if [ "$1" = dark ] && [ "$valor" -lt 80 ]; then echo "ok  tema escuro, brilho $valor"; return; fi
    if [ "$1" = light ] && [ "$valor" -gt 175 ]; then echo "ok  tema claro, brilho $valor"; return; fi
  done
  echo "falhou: tema $1 com brilho $valor e contraste $contraste"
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
