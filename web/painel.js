'use strict';

const $ = id => document.getElementById(id);
const MB = 1024 ** 2;
const ESTADOS = { running: 'Ligada', stopped: 'Desligada', suspended: 'Suspensa', starting: 'Ligando', stopping: 'Desligando' };
const CONTEINER = { exited: 'Parado', restarting: 'Reiniciando', paused: 'Pausado', created: 'Nunca iniciado', dead: 'Travado' };
const SITUACOES = { certo: ['bom', 'Certo'], erro: ['critico', 'Erro'], andamento: ['atencao', 'Em andamento'] };
const ROTULO = { bom: 'Normal', atencao: 'Atenção', critico: 'Crítico' };

// Conta grande não gasta o limite de pedidos do serviço só para montar o resumo.
const RESUMOS = 12;

let servicos = [];
let escolhido = null; // serviço marcado na tela do token
let periodo = 'daily';
let maquinas = [];
let maquina = null;
let pontos = [];
let recentes = []; // sempre as últimas 24 h, para os cartões mostrarem o valor de agora em qualquer período
let trafego = null;
let agenda = 0;
let rodada = 0;

// O programa responde { erro, mensagem } quando algo dá errado.
async function chamar(nome, ...argumentos) {
  const r = await window.painel[nome](...argumentos);
  if (r.erro) throw r;
  return r;
}
const pedir = (rota, opcoes = {}, de = maquina) => chamar('pedir', rota, { servico: de?.servico, id: de?.id, ...opcoes });
const servicoDe = m => servicos.find(s => s.id === m.servico);
const chave = m => m.servico + ':' + m.id;

// ---------- cartões ----------
const ultimo = (f, lista = recentes) => { for (let i = lista.length - 1; i >= 0; i--) { const v = f(lista[i]); if (v != null) return v; } return null; };
const maior = f => pontos.reduce((m, p) => { const v = f(p); return v != null && (m == null || v > m) ? v : m; }, null);
const ramDe = (m, lista) => ultimo(p => p.memory?.total, lista) ?? (m?.memoriaMb ? m.memoriaMb * MB : null);
const discoDe = (m, lista) => ultimo(p => p.disk?.total, lista) ?? (m?.discoMb ? m.discoMb * MB : null);
const totalRam = () => ramDe(maquina, recentes), totalDisco = () => discoDe(maquina, recentes);
const parte = (v, total) => v != null && total ? v / total * 100 : null;
const LIMITES = { cpu: [70, 90], memoria: [80, 90], disco: [75, 90] };
const nivelDe = (uso, [atencao, critico]) => uso >= critico ? 'critico' : uso >= atencao ? 'atencao' : 'bom';
function trilho(uso, nivel) {
  const barra = el('i', nivel);
  barra.style.width = Math.min(100, Math.max(0, uso)) + '%';
  return el('div', 'trilho', barra);
}

function cartao(titulo, valor, uso, limites, nota) {
  const topo = el('div', 'topo', titulo);
  const c = el('div', 'cartao', topo, el('div', 'valor', valor));
  if (uso != null) {
    const nivel = nivelDe(uso, limites);
    topo.append(selo(nivel, ROTULO[nivel]));
    c.append(trilho(uso, nivel));
  }
  c.append(el('p', 'fraco', nota));
  return c;
}

// Sem 30 dias de histórico não dá para somar o mês, então o cartão acompanha o período escolhido.
const mensal = () => servicoDe(maquina).periodos.includes('monthly');
function desenharCartoes() {
  const cpu = ultimo(p => p.cpu_usage?.avg), ram = ultimo(p => p.memory?.used_avg), disco = ultimo(p => p.disk?.used_avg);
  const usoRam = parte(ram, totalRam()), usoDisco = parte(disco, totalDisco());
  const cota = maquina.trafegoMb;
  const pico = v => `Pico de ${v} em ${PERIODOS[periodo]}`;
  $('cartoes').replaceChildren(
    cartao('CPU', pct(cpu), cpu, LIMITES.cpu, pico(pct(maior(p => p.cpu_usage?.max)))),
    cartao('Memória', usoRam == null ? bytes(ram) : pct(usoRam), usoRam, LIMITES.memoria,
      `${bytes(ram)} de ${bytes(totalRam())}. ${pico(bytes(maior(p => p.memory?.used_max)))}`),
    cartao('Disco', usoDisco == null ? bytes(disco) : pct(usoDisco), usoDisco, LIMITES.disco,
      usoDisco == null ? '' : `${bytes(disco)} de ${bytes(totalDisco())}, sobram ${bytes(Math.max(0, totalDisco() - disco))}`),
    cartao(mensal() ? 'Tráfego neste mês' : 'Tráfego em ' + PERIODOS[periodo], bytes(trafego), parte(trafego, cota * MB), LIMITES.disco,
      cota ? `Entrada e saída, de ${num(cota / 1024 / 1000)} TB do plano` : 'Entrada e saída somadas'));
}

// ---------- gráficos ----------
const graficos = [
  new Grafico('Uso de CPU', [{ nome: 'Média', valor: p => p.cpu_usage?.avg }, { nome: 'Pico', valor: p => p.cpu_usage?.max }], pct, {
    porcento: true,
    // Em 24 horas cada ponto é uma medição só, com pico igual à média: uma linha basta.
    escolher: (series, pts) => pts.some(p => p.cpu_usage && p.cpu_usage.max !== p.cpu_usage.avg) ? series : [{ ...series[0], nome: 'Uso' }],
    extras: [{ nome: 'Limitada', valor: p => p.cpu_usage_throttled?.avg }],
    referencia: () => { const l = ultimo(p => p.cpu_limit); return l && l < 100 ? { valor: l, nome: `Limite atual: ${l}%` } : null; },
    nota: pts => {
      if (!pts.some(p => p.cpu_usage_throttled)) return ''; // só a Hostinger informa
      const n = pts.filter(p => p.cpu_usage_throttled?.max > 0).length;
      return n ? `CPU limitada em ${n} de ${pts.length} medições.` : 'Nenhuma limitação de CPU no período.';
    },
  }),
  new Grafico('Memória usada', [{ nome: 'Média', valor: p => p.memory?.used_avg }], bytes, {
    extras: [{ nome: 'Pico', valor: p => p.memory?.used_max }],
    referencia: () => totalRam() && { valor: totalRam(), nome: `Total: ${bytes(totalRam())}` },
  }),
  new Grafico('Disco usado', [{ nome: 'Usado', valor: p => p.disk?.used_avg }], bytes, {
    referencia: () => totalDisco() && { valor: totalDisco(), nome: `Total: ${bytes(totalDisco())}` },
  }),
  new Grafico('Tráfego de rede', [{ nome: 'Entrada', valor: p => p.bandwidth?.in }, { nome: 'Saída', valor: p => p.bandwidth?.out }], bytes, {
    nota: pts => pts.length > 1 ? `Volume a cada ${intervalo(pts)}.` : '',
  }),
];
graficos.forEach(g => { g.irmaos = graficos; });
$('graficos').append(...graficos.map(g => g.caixa));

// ---------- resumo ----------
// Uma ficha por VPS, de todos os serviços. Serve de lista para trocar de uma para outra.
const RESUMIDAS = [
  ['CPU', LIMITES.cpu, (m, d) => ultimo(p => p.cpu_usage?.avg, d)],
  ['Memória', LIMITES.memoria, (m, d) => parte(ultimo(p => p.memory?.used_avg, d), ramDe(m, d))],
  ['Disco', LIMITES.disco, (m, d) => parte(ultimo(p => p.disk?.used_avg, d), discoDe(m, d))],
];
const medidas = new Map(); // chave da VPS: últimas 24 h
const seloEstado = m => selo({ running: 'bom', stopped: 'critico', suspended: 'critico' }[m.estado] ?? 'atencao', ESTADOS[m.estado] ?? m.estado);
function ficha(m) {
  const dados = medidas.get(chave(m));
  const f = el('button', 'vps', el('div', 'topo', el('span', '', m.nome), seloEstado(m)), el('p', 'fraco', servicoDe(m).nome),
    el('div', 'medidas', ...RESUMIDAS.map(([nome, limites, valor]) => {
      const uso = dados && valor(m, dados);
      return el('div', 'medida', el('span', 'fraco', nome), trilho(uso ?? 0, nivelDe(uso ?? 0, limites)), el('span', 'numero', dados ? pct(uso) : '...'));
    })));
  f.type = 'button';
  f.setAttribute('aria-pressed', chave(m) === chave(maquina));
  f.addEventListener('click', () => escolher(m));
  return f;
}
function desenharResumo() {
  $('resumo').hidden = maquinas.length < 2;
  if (maquinas.length < 2) return;
  const foco = [...$('resumo').children].indexOf(document.activeElement);
  $('resumo').replaceChildren(...maquinas.map(ficha));
  $('resumo').children[foco]?.focus();
}
async function carregarResumo() {
  if (maquinas.length < 2) return;
  const minha = rodada;
  for (const m of maquinas.slice(0, RESUMOS)) {
    try {
      const { dados } = await pedir('metricas', { periodo: 'daily' }, m);
      medidas.set(chave(m), dados);
    } catch { /* a ficha continua com a leitura anterior */ }
    if (minha !== rodada) return;
    desenharResumo();
  }
}
function escolher(m) {
  maquina = m;
  localStorage.setItem('vps', chave(m));
  atualizar();
}

// ---------- listas ----------
async function lista(id, vazio, montar) {
  const quadro = document.querySelector(`[data-lista=${id}]`);
  quadro.hidden = !servicoDe(maquina).listas.includes(id);
  if (quadro.hidden) return;
  const minha = rodada;
  let conteudo;
  try {
    const { dados } = await pedir(id);
    conteudo = dados.length ? montar(dados) : el('p', 'fraco', vazio);
  } catch (e) {
    conteudo = el('p', 'fraco', e.mensagem ?? 'Não consegui montar esta parte.');
  }
  if (minha === rodada) $(id).replaceChildren(conteudo);
}
function situacaoConteiner(c) {
  if (c.estado === 'running') return c.saude === 'unhealthy' ? selo('critico', 'Com falha') : selo('bom', 'Rodando');
  return selo(['restarting', 'dead'].includes(c.estado) ? 'critico' : 'atencao', CONTEINER[c.estado] ?? c.estado);
}
function carregarListas() {
  lista('docker', 'Nenhum projeto Docker Compose encontrado.', d => tabela(
    [{ titulo: 'Situação' }, { titulo: 'Contêiner' }, { titulo: 'Projeto' }, { titulo: 'Imagem' }, { titulo: 'CPU', numero: true }, { titulo: 'Memória', numero: true }, { titulo: 'Docker' }],
    d.map(c => [situacaoConteiner(c), c.nome, c.projeto, c.imagem, c.cpu == null ? '' : pct(c.cpu), c.memoria == null ? '' : bytes(c.memoria), c.situacao])));
  lista('picos', 'Nenhum pico registrado nos últimos 30 dias.', d => tabela(
    [{ titulo: 'Quando' }, { titulo: 'CPU', numero: true }, { titulo: 'Processo' }],
    d.map(p => [quando(p.quando), pct(p.cpu), p.processo])));
  lista('backups', `Nenhum backup na ${servicoDe(maquina).nome}.`, d => tabela(
    [{ titulo: 'Quando' }, { titulo: 'Tamanho', numero: true }], d.map(b => [quando(b.quando), bytes(b.bytes)])));
  lista('acoes', 'Nenhuma ação registrada.', d => tabela(
    [{ titulo: 'Quando' }, { titulo: 'Ação' }, { titulo: 'Resultado' }],
    d.map(a => [quando(a.quando), a.nome, selo(...SITUACOES[a.situacao])])));
}

// ---------- painel ----------
function avisar(texto) {
  $('aviso').hidden = !texto;
  $('aviso').textContent = texto ?? '';
}
function desenharPeriodos() {
  const { periodos } = servicoDe(maquina);
  // Cada serviço guarda um tanto de histórico. Se este não tem o período escolhido, fica com o mais longo dele.
  if (!periodos.includes(periodo)) periodo = periodos.at(-1);
  if ([...$('periodos').children].map(b => b.dataset.periodo).join() !== periodos.join()) {
    $('periodos').replaceChildren(...periodos.map(id => {
      const b = el('button', '', PERIODOS[id]);
      b.type = 'button';
      b.dataset.periodo = id;
      b.addEventListener('click', () => { periodo = id; atualizar(); });
      return b;
    }));
  }
  for (const b of $('periodos').children) b.setAttribute('aria-pressed', b.dataset.periodo === periodo);
}
function desenharCabecalho() {
  const noAr = ultimo(p => p.uptime);
  $('nome').textContent = maquina.nome;
  $('ficha').textContent = [servicoDe(maquina).nome, maquina.plano, maquina.cpus && maquina.cpus + ' vCPU', maquina.sistema, maquina.ip.join(', '),
    noAr && 'no ar há ' + duracao(noAr)].filter(Boolean).join(' · ');
  $('estado').replaceChildren(seloEstado(maquina));
}

async function atualizar() {
  clearTimeout(agenda);
  const minha = ++rodada;
  $('graficos').classList.add('carregando');
  try {
    const vps = await pedir('maquinas');
    if (minha !== rodada) return;
    maquinas = vps.dados;
    const falhas = vps.falhas.map(f => f.mensagem);
    const preferida = maquina ? chave(maquina) : localStorage.getItem('vps');
    maquina = maquinas.find(m => chave(m) === preferida) ?? maquinas[0] ?? null;
    if (!maquina) {
      $('conteudo').hidden = $('resumo').hidden = true;
      $('nome').textContent = 'Painel VPS';
      avisar(falhas.join(' ') || 'Não há nenhuma VPS nos serviços conectados.');
      return;
    }
    desenharResumo();
    desenharPeriodos();
    avisar(falhas.join(' '));
    const [atual, soma, dia] = await Promise.all([periodo, mensal() ? 'monthly' : periodo, 'daily'].map(p => pedir('metricas', { periodo: p })));
    if (minha !== rodada) return;
    pontos = atual.dados;
    recentes = dia.dados;
    medidas.set(chave(maquina), recentes);
    const hoje = new Date(), inicio = mensal() ? new Date(hoje.getFullYear(), hoje.getMonth(), 1) / 1000 : 0;
    const usados = soma.dados.filter(p => p.timestamp >= inicio && p.bandwidth).map(p => p.bandwidth);
    trafego = usados.length ? usados.reduce((s, b) => s + (b.total ?? (b.in ?? 0) + (b.out ?? 0)), 0) : null;

    $('conteudo').hidden = false;
    desenharResumo();
    desenharCabecalho();
    $('atualizado').textContent = (recentes.length ? 'Última medição ' + quando(recentes.at(-1).timestamp * 1000) + '. ' : '')
      + 'Consulta às ' + data(dia.em, { hour: '2-digit', minute: '2-digit' });
    desenharCartoes();
    graficos.forEach(g => g.desenhar(pontos, periodo));
    const antiga = atual.aviso ?? soma.aviso ?? dia.aviso;
    if (antiga) falhas.push(antiga + ' Mostrando a última leitura boa.');
    else if (ultimo(p => p.cpu_usage?.avg) == null && ultimo(p => p.memory?.used_avg) == null) falhas.push(servicoDe(maquina).semMetricas ?? 'Ainda não há medições desta VPS.');
    avisar([...new Set(falhas)].join(' '));
    carregarListas();
    carregarResumo();
  } catch (e) {
    if (minha !== rodada) return;
    if (e instanceof Error) console.error(e);
    if (['sem_token', 'token_recusado'].includes(e.erro)) return abrirServicos(e.mensagem);
    if (!maquina) $('nome').textContent = 'Painel VPS';
    avisar(e.mensagem ?? 'O painel teve um problema. Feche e abra de novo.');
  } finally {
    if (minha === rodada) {
      $('graficos').classList.remove('carregando');
      if (!$('tela').hidden) agenda = setTimeout(atualizar, 60000);
    }
  }
}

function mostrarPainel(situacao) {
  servicos = situacao.servicos;
  const { modo } = situacao;
  maquina = null;
  maquinas = [];
  medidas.clear();
  $('resumo').hidden = true;
  $('entrada').hidden = true;
  $('tela').hidden = false;
  $('conteudo').hidden = true;
  $('exemplo').hidden = modo !== 'exemplo';
  $('botao-sair').textContent = modo === 'exemplo' ? 'Usar meu token' : 'Serviços';
  $('nome').textContent = 'Carregando...';
  $('ficha').textContent = '';
  $('estado').replaceChildren();
  avisar(null);
  atualizar();
}

// ---------- entrada ----------
function mostrarEntrada(situacao, mensagem) {
  clearTimeout(agenda);
  rodada++;
  servicos = situacao.servicos;
  // O serviço que recusou o token aparece nos dois lados: dá para colar outro ou esquecer dele.
  const ligados = servicos.filter(s => s.ligado || s.recusado), livres = servicos.filter(s => !s.ligado);
  if (!livres.some(s => s.id === escolhido)) escolhido = livres[0]?.id ?? null;
  $('tela').hidden = true;
  $('entrada').hidden = false;

  $('ligados').hidden = !ligados.length;
  $('ligados').replaceChildren(el('h2', '', 'Conectados'), ...ligados.map(s => {
    const sair = el('button', 'link', 'Desconectar');
    sair.type = 'button';
    sair.setAttribute('aria-label', 'Desconectar ' + s.nome);
    sair.addEventListener('click', async () => mostrarEntrada(await chamar('sair', s.id)));
    return el('div', 'conectado', s.recusado ? selo('critico', s.nome + ', token recusado') : selo('bom', s.nome), sair);
  }));
  if (servicos.some(s => s.ligado)) {
    const voltar = el('button', 'principal', 'Voltar ao painel');
    voltar.type = 'button';
    voltar.addEventListener('click', () => mostrarPainel(situacao));
    $('ligados').append(voltar);
  }

  $('formulario').hidden = $('cuidado').hidden = !livres.length;
  $('botao-exemplo').hidden = ligados.length > 0;
  $('servicos').hidden = livres.length < 2;
  $('servicos').replaceChildren(...livres.map(s => {
    const b = el('button', '', s.nome);
    b.type = 'button';
    b.dataset.servico = s.id;
    b.addEventListener('click', () => { escolhido = s.id; desenharEscolhido(); $('token').focus(); });
    return b;
  }));
  desenharEscolhido(mensagem);
  if (livres.length && !ligados.length) $('token').focus();
}
function desenharEscolhido(mensagem) {
  $('erro-entrada').hidden = !mensagem;
  $('erro-entrada').textContent = mensagem ?? '';
  const s = servicos.find(s => s.id === escolhido);
  if (!s) return;
  for (const b of $('servicos').children) b.setAttribute('aria-pressed', b.dataset.servico === s.id);
  $('rotulo-token').textContent = 'Token da API da ' + s.nome;
  $('botao-pagina').textContent = 'Criar um token no site da ' + s.nome;
  $('cuidado').replaceChildren(el('h2', '', 'Antes de colar'), ...s.cuidados.map(c => el('p', '', c)),
    el('p', '', `O painel só faz consultas, guarda o token criptografado neste aparelho e fala direto com a ${s.nome}, sem servidor no meio.`));
}
const abrirServicos = async mensagem => mostrarEntrada(await chamar('inicio'), mensagem);
$('formulario').addEventListener('submit', async e => {
  e.preventDefault();
  const botao = $('botao-entrar');
  botao.disabled = true;
  botao.textContent = 'Conferindo...';
  try {
    const situacao = await chamar('entrar', escolhido, $('token').value, $('lembrar').checked);
    $('token').value = '';
    mostrarPainel(situacao);
  } catch (falha) {
    desenharEscolhido(falha.mensagem ?? 'Não consegui conferir o token.');
    $('token').focus();
  }
  botao.disabled = false;
  botao.textContent = 'Entrar';
});
$('botao-exemplo').addEventListener('click', async () => mostrarPainel(await chamar('exemplo')));
$('botao-sair').addEventListener('click', async () => {
  if ($('exemplo').hidden) abrirServicos();
  else mostrarEntrada(await chamar('sair'));
});
$('botao-pagina').addEventListener('click', () => chamar('abrir', 'token-' + escolhido));
$('botao-projeto').addEventListener('click', () => chamar('abrir', 'projeto'));

let largura = 0;
new ResizeObserver(() => {
  const l = $('graficos').clientWidth;
  if (l && l !== largura) { largura = l; graficos.forEach(g => g.periodo && g.desenhar()); }
}).observe($('graficos'));

chamar('inicio').then(situacao => {
  const { modo, podeLembrar, versao } = situacao;
  $('versao').textContent = 'Painel VPS ' + versao;
  $('lembrar').checked = podeLembrar;
  $('lembrar').closest('label').hidden = !podeLembrar;
  $('sem-cofre').hidden = podeLembrar;
  if (modo === 'fora') mostrarEntrada(situacao); else mostrarPainel(situacao);
});
