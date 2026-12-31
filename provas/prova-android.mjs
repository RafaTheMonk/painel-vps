// Instala a versão de teste (com.britossoftware.painelvps.teste) no aparelho ligado, confere as telas e remove no fim.
// Não toca na versão de verdade. Uso: node provas/prova-android.mjs <apk de teste> [--fotos pasta]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { ate, dormir, ligar, provarEntrada, provarPainel } from './pagina.mjs';

const argumentos = process.argv.slice(2);
const f = argumentos.indexOf('--fotos');
const fotos = f < 0 ? null : argumentos.splice(f, 2)[1];
const PACOTE = 'com.britossoftware.painelvps.teste';
const PORTA = 9433;
const ADB = path.join(process.env.ANDROID_HOME ?? path.join(homedir(), 'Android/Sdk'), 'platform-tools/adb');
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
const casca = comando => adb('shell', comando).trim();
const tela = nome => {
  if (!fotos) return;
  mkdirSync(fotos, { recursive: true });
  writeFileSync(path.join(fotos, nome + '.png'), execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }));
};
const processo = () => { try { return casca(`pidof ${PACOTE}`); } catch { return ''; } };
const arquivos = () => { try { return casca(`run-as ${PACOTE} cat shared_prefs/cofre.xml`); } catch { return ''; } };

async function abrir() {
  casca(`am start -W -n ${PACOTE}/com.britossoftware.painelvps.Principal`);
  const pid = await ate('o aplicativo abrir', processo);
  adb('forward', `tcp:${PORTA}`, `localabstract:webview_devtools_remote_${pid}`);
  return ligar(PORTA, { vivo: processo });
}
async function fechar(pagina) {
  pagina.soltar();
  casca(`am force-stop ${PACOTE}`);
  await ate('o aplicativo fechar', () => !processo());
}

async function provarTudo() {
  let pagina = await abrir();
  await dormir(1500);
  tela('android-entrada');
  await provarEntrada(pagina);
  assert.equal(arquivos().includes('name="token'), false, 'token recusado não pode ser guardado');
  await provarPainel({ ...pagina, foto: async nome => tela('android-' + nome) });

  // Tocar no gráfico mostra os valores e deixa na tela depois que o dedo sai.
  await pagina.js(`document.getElementById('botao-exemplo').click()`);
  await ate('gráficos', () => pagina.js(`document.querySelectorAll('.area .linha').length >= 4`));
  const [x, y] = await pagina.js(`(a => { a.scrollIntoView({ block: 'center' }); const r = a.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })(document.querySelector('.area'))`);
  await dormir(300);
  await pagina.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await pagina.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await dormir(300);
  assert.ok(await pagina.js(`!document.querySelector('.area .dica').hidden`), 'o toque não mostrou os valores');
  tela('android-graficos');
  await pagina.js('scrollTo(0, 0)');
  console.log('ok  toque no gráfico');

  // Tema muda com o aplicativo aberto, sem recarregar a página.
  casca('cmd uimode night yes');
  await ate('tema escuro', () => pagina.js(`matchMedia('(prefers-color-scheme: dark)').matches`));
  await dormir(700);
  assert.ok(await pagina.visivel('tela'), 'mudar o tema não pode recarregar a página');
  tela('android-escuro');
  // Girar também não.
  casca('settings put system accelerometer_rotation 0; settings put system user_rotation 1');
  await ate('girar', () => pagina.js('innerWidth > innerHeight'));
  await dormir(700);
  assert.ok(await pagina.visivel('tela'), 'girar não pode recarregar a página');
  tela('android-deitado');
  casca('settings put system user_rotation 0');
  casca('cmd uimode night no');
  console.log('ok  tema escuro e tela deitada sem perder a página');

  // Cofre: guarda criptografado, sobrevive a fechar e nunca volta para a página.
  const falso = 'token-falso-' + crypto.randomUUID();
  const pedir = (nome, valor = '') => pagina.js(`new Promise(ok => { const antes = window.painelResposta;
    window.painelResposta = (id, r) => { if (id === -1) { window.painelResposta = antes; ok(r); } else antes(id, r); };
    PainelAndroid.chamar(-1, ${JSON.stringify(nome)}, ${JSON.stringify(valor)}); })`);
  assert.equal(await pedir('cofre'), true, 'o aparelho não tem cofre');
  assert.equal(await pedir('guardar', 'hostinger'), false, 'não há token para guardar');
  for (const servico of ['hostinger', 'digitalocean']) {
    await pedir('token', servico + ' ' + falso);
    assert.equal(await pedir('guardar', servico), true);
  }
  assert.match(arquivos(), /name="token"/);
  assert.match(arquivos(), /name="token-digitalocean"/);
  assert.ok(!arquivos().includes(falso), 'o token foi para o disco sem criptografia');
  assert.ok(!casca(`run-as ${PACOTE} grep -rl ${falso} . || true`), 'o token apareceu puro em algum arquivo');
  for (const ruim of ['/api/vps/v1/virtual-machines', 'https://developers.hostinger.com/api/domains/v1/portfolio', 'https://developers.hostinger.com/api/vps/v1/virtual-machines/../../../billing',
    'https://api.digitalocean.com/v2/account', 'https://api.digitalocean.com@exemplo.invalid/v2/droplets', 'https://exemplo.invalid/']) {
    assert.deepEqual(await pedir('buscar', ruim), { status: 0 }, 'caminho que devia ser barrado: ' + ruim);
  }
  assert.equal(await pedir('abrir', 'https://exemplo.invalid/'), false);
  await fechar(pagina);
  pagina = await abrir();
  // Com token guardado, abre tentando entrar. Como é falso, os serviços recusam e o painel explica.
  await ate('usar o token guardado', () => pagina.js(`/recusou o token|vários tokens errados/.test(document.body.textContent)`));
  assert.equal(await pagina.js(`document.documentElement.outerHTML.includes(${JSON.stringify(falso)})`), false);
  await pedir('apagar', 'hostinger');
  assert.ok(!arquivos().includes('name="token"'), 'apagar deixou o token');
  assert.match(arquivos(), /name="token-digitalocean"/, 'apagar um serviço levou o token do outro');
  await pedir('apagar', 'digitalocean');
  assert.ok(!arquivos().includes('name="token'), 'apagar deixou o token');
  console.log('ok  guarda o token criptografado, abre com ele e apaga');

  assert.deepEqual(pagina.erros.filter(e => !e.includes('github.com')), []);
  await fechar(pagina);
}

const noite = casca('cmd uimode night').split(': ')[1];
try { adb('uninstall', PACOTE); } catch { /* não estava instalado */ }
try {
  casca('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard');
  adb('install', argumentos[0]);
  casca('cmd uimode night no');
  const webview = Number(casca('dumpsys webviewupdate').match(/Current WebView package.*?, (\d+)\./)[1]);
  if (webview < 103) { // imagem antiga de emulador: a prova aqui é explicar, em vez de abrir em branco
    casca(`am start -W -n ${PACOTE}/com.britossoftware.painelvps.Principal`);
    await ate('aviso de WebView antiga', () => { try { casca('uiautomator dump /sdcard/prova.xml'); return casca('cat /sdcard/prova.xml; rm /sdcard/prova.xml').includes('desatualizado'); } catch { return false; } });
    tela('android-webview-antiga');
    assert.ok(processo(), 'o aplicativo fechou sozinho');
    console.log(`ok  avisa que a WebView ${webview} está desatualizada`);
  } else await provarTudo();
} finally {
  casca('settings put system user_rotation 0');
  casca(`cmd uimode night ${noite}`);
  try { adb('forward', '--remove', `tcp:${PORTA}`); } catch { /* já caiu */ }
  try { adb('uninstall', PACOTE); } catch { /* já saiu */ }
}
process.exit(0);
