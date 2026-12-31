<img src="icone/painel-vps.png" width="96" align="right" alt="">

# Painel VPS

Todas as suas VPS num lugar só. Junta as da Hostinger e as da DigitalOcean na mesma tela, sem entrar no
site de cada uma. Cole o token uma vez e pronto. De código aberto, para Windows, Linux, Android e iPhone.

<img src="docs/painel.png" alt="Painel com o resumo de três VPS de dois serviços, os cartões de CPU, memória, disco e tráfego e os gráficos dos últimos 7 dias, com dados de exemplo">

**Gostou? Deixa uma estrela ⭐** no botão Star, no alto desta página. Leva um segundo e ajuda mais gente
a encontrar o projeto.

**Like it? Give it a star ⭐** with the Star button at the top of this page. It takes a second and helps
more people find the project.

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

**Android 10 ou mais novo.** Baixe o `.apk` no celular e abra. Na primeira vez o Android pede para
liberar a instalação pelo navegador ou pelo aplicativo de arquivos.

**iPhone, iOS 16 ou mais novo.** A Apple só deixa abrir aplicativo assinado, e assinatura que vale para
todo mundo é paga. Por isso o `.ipa` daqui vai sem assinatura, e cada pessoa assina com a própria conta
Apple, de graça, por um programa como o [Sideloadly](https://sideloadly.io) ou o
[AltStore](https://altstore.io). Com conta gratuita a assinatura vence em 7 dias e precisa ser renovada.
Quem tem um Mac pode abrir o projeto no Xcode e instalar pelo cabo, veja em [Rodar pelo código](#rodar-pelo-código).

Para conferir o que baixou, compare com o `SHA256SUMS` da mesma página.

## Usar

1. Crie um token com prazo de validade. Ele aparece uma vez só.
   - Hostinger: na [página de API do hPanel](https://hpanel.hostinger.com/profile/api).
   - DigitalOcean: na [página de tokens](https://cloud.digitalocean.com/account/api/tokens), com a opção
     "Read Only".
2. Abra o Painel VPS, escolha o serviço e cole.
3. Tem VPS nos dois? Clique em "Serviços", no alto, e conecte o outro.

Não tem VPS? Na primeira tela, escolha ver com dados de exemplo.

## O que aparece

- Uma ficha por VPS, de todos os serviços, com CPU, memória e disco de agora. Clique para ver os detalhes.
- Aviso de atenção e de crítico em cada medida.

Cada serviço informa coisas diferentes, e o painel mostra só o que existe:

| | Hostinger | DigitalOcean |
|---|---|---|
| CPU, memória, disco e tráfego | sim | sim, CPU e memória com o agente de métricas |
| Períodos | 24 horas, 7 dias, 30 dias e 6 meses | 24 horas, 7 e 14 dias |
| Backups e últimas ações | sim | sim |
| Contêineres Docker e processos nos picos de CPU | sim | não |

## O token

O token da Hostinger tem as mesmas permissões da sua conta, e quem tiver o seu pode mexer na VPS. O da
DigitalOcean pode ser só de leitura. Vale saber o que o painel faz com eles:

- Só consulta. Todos os pedidos são de leitura, saem do [`src/api.js`](src/api.js), e os endereços usados em
  cada serviço estão em [`src/servicos/`](src/servicos).
- Vai direto do seu aparelho para o serviço dono dele, `developers.hostinger.com` ou `api.digitalocean.com`.
  O token não faz escala em lugar nenhum e o programa não coleta nada.
- Fica criptografado com o cofre do sistema: DPAPI no Windows, KWallet ou GNOME Keyring no Linux,
  Android Keystore no Android e Keychain no iPhone. Sem cofre ativo, ele não é gravado e o painel pede de
  novo a cada abertura.
- No celular, a página do painel não tem acesso à internet. Quem fala com os serviços é a parte nativa,
  que só aceita os caminhos de VPS de cada API.
- "Desconectar", na tela "Serviços", apaga o token guardado. Para cancelar de vez, revogue no site do serviço.

Nunca mande o token para outra pessoa nem cole em issue.

## Limites

- A Hostinger publica uma medição a cada 30 minutos nas últimas 24 horas. Não é um monitor em tempo real.
- Os contêineres só aparecem se o sistema da VPS for aceito pelo Gerenciador Docker da Hostinger.
- O tráfego do mês na Hostinger é a soma das medições por hora e pode ter uma pequena diferença do hPanel.
- Na DigitalOcean, CPU e memória dependem do agente de métricas dela, e o tráfego é calculado pela velocidade
  média. O suporte foi feito pela documentação e ainda não foi testado numa conta de verdade. Se algum
  número não bater, abra uma issue, sem o token.
- Uma conta por serviço.
- Não avisa sozinho quando sai versão nova.

## Rodar pelo código

Node.js 22 ou mais novo.

```bash
git clone https://github.com/RafaTheMonk/painel-vps
cd painel-vps
npm ci
npm start
```

**Android.** Com o Android SDK e o JDK 17 instalados e o celular ligado no cabo:

```bash
cd android
./gradlew installDebug
```

**iPhone.** Num Mac com Xcode 26, monte a página, abra o projeto, escolha a sua conta em Signing e rode:

```bash
node movel/montar.mjs ios/pagina
open ios/PainelVPS.xcodeproj
```

| Pasta | O que tem |
|---|---|
| `src/` | A lógica comum (API, ações e dados de exemplo) e o programa de computador, em Electron |
| `src/servicos/` | Um arquivo por serviço de VPS: endereços e tradução para o formato comum |
| `web/` | A página do painel, a mesma nos quatro sistemas, com os gráficos em SVG feitos à mão |
| `movel/` | Leva a página e a lógica para dentro do celular |
| `android/` | Aplicativo Android em Java, sem dependências |
| `ios/` | Aplicativo do iPhone em Swift, sem dependências |
| `testes/` | Testes sem rede: `npm test` |
| `provas/` | Abrem o programa pronto e conferem as telas: `npm run prova -- <executável>` e `npm run prova:android -- <apk>` |

Os pacotes são montados e provados pelo GitHub Actions: no Windows e no Linux, num emulador Android e num
simulador do iPhone.

## Licença

GPL-3.0. Projeto independente, sem vínculo com a Hostinger nem com a DigitalOcean.

<img src="icone/britos-software.png" width="48" align="left" alt="">

Um produto **Brito's Software**, de Rafael Brito.<br>
© 2026 Brito's Software
