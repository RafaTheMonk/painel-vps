// O que as provas dos aplicativos prontos têm em comum: a ligação com a página e o roteiro das telas.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

export const dormir = ms => new Promise(r => setTimeout(r, ms));

export async function ate(descricao, funcao, prazo = 30000) {
  for (const fim = Date.now() + prazo; Date.now() < fim; await dormir(150)) {
    const r = await funcao();
    if (r) return r;
  }
  throw new Error('demorou demais: ' + descricao);
}

// Liga na página pelo protocolo de depuração do Chromium, o mesmo no Electron e na WebView.
export async function ligar(porta, { fotos, vivo = () => true } = {}) {
  const alvo = await ate('abrir a página', async () => {
    assert.ok(vivo(), 'o programa fechou sozinho');
    try {
      return (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find(t => t.type === 'page' && t.url.endsWith('index.html'));
    } catch { return null; }
  });
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((ok, falhou) => { ws.onopen = ok; ws.onerror = falhou; });
  let n = 0;
  const espera = {}, erros = [];
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) espera[d.id]?.(d);
    else if (d.method === 'Runtime.exceptionThrown') erros.push(d.params.exceptionDetails.exception?.description);
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') erros.push(d.params.entry.text);
  };
  const cdp = (method, params = {}) => new Promise(ok => { espera[++n] = ok; ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async expression => {
    const { result } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? expression);
    return result.result.value;
  };
  const foto = async nome => {
    if (!fotos) return;
    await mkdir(fotos, { recursive: true });
    const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(fotos, nome + '.png'), Buffer.from(result.data, 'base64'));
  };
  const visivel = id => js(`!document.getElementById('${id}').hidden`);
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  return { cdp, js, foto, visivel, erros, soltar: () => ws.close() };
}

export async function provarEntrada({ js, foto, visivel }) {
  await ate('tela do token', () => visivel('entrada'));
  await dormir(400);
  await foto('entrada');
  assert.equal(await js(`[...document.querySelectorAll('.marca')].filter(m => m.textContent.includes("Brito's Software") && m.querySelector('img').naturalWidth).length`), 2, 'falta a assinatura');
  assert.equal(await js('typeof require + typeof process'), 'undefinedundefined', 'a página não pode enxergar o Node');
  assert.equal(await js(`fetch('https://github.com/').then(() => 'abriu', () => 'barrado')`), 'barrado', 'a página não pode falar com a internet');
  console.log('ok  abre na tela do token, com a página isolada');

  const enviar = t => js(`(document.getElementById('token').value=${JSON.stringify(t)},document.getElementById('formulario').requestSubmit())`);
  const mensagem = () => js(`document.getElementById('erro-entrada').textContent`);
  await enviar('curto');
  await ate('recusar texto curto', async () => /não parece um token/.test(await mensagem()));
  // Token sorteado, porque a Hostinger bloqueia por um tempo o que erra muitas vezes. As duas respostas provam a ligação.
  await enviar('token-falso-' + crypto.randomUUID());
  await ate('a Hostinger recusar o token falso', async () => /recusou o token|vários tokens errados/.test(await mensagem()));
  console.log('ok  fala com a Hostinger e trata token recusado');
}

export async function provarPainel({ js, foto, visivel }) {
  await js(`document.getElementById('botao-exemplo').click()`);
  for (const [i, periodo] of ['24 horas', '7 dias', '30 dias', '6 meses'].entries()) {
    await js(`document.querySelectorAll('#periodos button')[${i}].click()`);
    await ate('gráficos de ' + periodo, () => js(`document.querySelectorAll('.area .linha').length >= 4
      && !document.getElementById('graficos').classList.contains('carregando') && document.getElementById('cartoes').textContent.includes('em ${periodo}')`));
  }
  await js(`document.querySelectorAll('#periodos button')[1].click()`);
  await ate('contêineres', () => js(`document.querySelectorAll('#docker tbody tr').length === 4`));
  await dormir(500);
  await foto('painel');
  assert.ok(await js('document.documentElement.scrollWidth <= innerWidth'), 'a página ficou mais larga que a tela');
  await js(`(s=>{s.value='2';s.dispatchEvent(new Event('change'))})(document.getElementById('maquinas'))`);
  await ate('trocar de VPS', () => js(`document.getElementById('nome').textContent === 'testes.exemplo'`));
  console.log('ok  painel de exemplo, quatro períodos e troca de VPS');

  await js(`document.getElementById('botao-sair').click()`);
  await ate('voltar para o token', () => visivel('entrada'));
  console.log('ok  volta para a tela do token');
}
