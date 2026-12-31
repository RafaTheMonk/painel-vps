<img src="icone/painel-vps.png" width="96" align="right" alt="">

# Painel VPS

As métricas da sua VPS da Hostinger numa janela, sem entrar no hPanel. Cole o token uma vez e pronto.
De código aberto, para Windows e Linux.

<img src="docs/painel.png" alt="Painel com cartões de CPU, memória, disco e tráfego e os gráficos dos últimos 7 dias, com dados de exemplo">

**Usou o programa ou aproveitou alguma parte do código? Deixa pelo menos uma estrela no repositório,
é só clicar em Star lá em cima.**

## Instalar

Baixe na página de [versões](https://github.com/RafaTheMonk/painel-vps/releases/latest).

**Windows 10 e 11.** Rode o `PainelVPS-...-windows-instalador.exe`. Não pede senha de administrador.
O instalador não tem assinatura digital paga, então o Windows pode mostrar "O Windows protegeu o
computador". Para seguir, "Mais informações" e "Executar assim mesmo".

**Ubuntu, Debian e Mint.** Baixe o `.deb` e instale:

```bash
sudo apt install ./PainelVPS-*.deb
```

**Outras distribuições.** Baixe o `.AppImage`, dê permissão de execução e abra:

```bash
chmod +x PainelVPS-*.AppImage
./PainelVPS-*.AppImage
```

Para conferir o que baixou, compare com o `SHA256SUMS` da mesma página.

## Usar

1. Crie um token na [página de API do hPanel](https://hpanel.hostinger.com/profile/api), com prazo de
   validade. A Hostinger mostra o token uma vez só.
2. Abra o Painel VPS e cole.

Não tem VPS? Na primeira tela, escolha ver com dados de exemplo.

## O que aparece

- CPU, memória, disco e tráfego em 24 horas, 7 dias, 30 dias e 6 meses.
- Aviso de atenção e de crítico em cada um.
- Contêineres Docker, processos nos picos de CPU, backups e últimas ações.
- Mais de uma VPS na conta: escolha na lista ao lado do período.

## O token

O token da Hostinger tem as mesmas permissões da sua conta. Quem tiver o seu pode mexer na VPS, então
vale saber o que o painel faz com ele:

- Só consulta. Todos os pedidos à API são de leitura e estão num arquivo só, o [`src/api.js`](src/api.js).
- Vai direto do seu computador para `developers.hostinger.com`. O token não faz escala em lugar nenhum
  e o programa não coleta nada.
- Fica criptografado com o cofre do sistema: DPAPI no Windows, KWallet ou GNOME Keyring no Linux. Sem
  cofre ativo, ele não é gravado e o painel pede de novo a cada abertura.
- "Trocar token" apaga o que estava guardado. Para cancelar de vez, revogue no hPanel.

Nunca mande o token para outra pessoa nem cole em issue.

## Limites

- A Hostinger publica uma medição a cada 30 minutos nas últimas 24 horas. Não é um monitor em tempo real.
- Os contêineres só aparecem se o sistema da VPS for aceito pelo Gerenciador Docker da Hostinger.
- O tráfego do mês é a soma das medições por hora e pode ter uma pequena diferença do hPanel.
- Não avisa sozinho quando sai versão nova.

## Rodar pelo código

Node.js 22 ou mais novo.

```bash
git clone https://github.com/RafaTheMonk/painel-vps
cd painel-vps
npm ci
npm start
```

| Pasta | O que tem |
|---|---|
| `src/` | O programa: janela, API, cofre do token e dados de exemplo |
| `web/` | A página do painel, com os gráficos em SVG feitos à mão |
| `testes/` | Testes sem rede: `npm test` |
| `provas/` | Abre o programa pronto e confere as telas: `npm run prova -- <executável>` |

Os pacotes são montados, instalados e provados no Windows e no Linux pelo GitHub Actions.

## Licença

GPL-3.0. Projeto independente, sem vínculo com a Hostinger.

<img src="icone/britos-software.png" width="48" align="left" alt="">

Um produto **Brito's Software**, de Rafael Brito.<br>
© 2026 Brito's Software
