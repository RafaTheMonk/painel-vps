'use strict';

const $ = id => document.getElementById(id);
const MB = 1024 ** 2;
const ESTADOS = { running: 'Ligada', stopped: 'Desligada', suspended: 'Suspensa', starting: 'Ligando', stopping: 'Desligando' };
const CONTEINER = { exited: 'Parado', restarting: 'Reiniciando', paused: 'Pausado', created: 'Nunca iniciado', dead: 'Travado' };
const ACOES = { backup_create: 'Backup criado', backup_delete: 'Backup apagado' };
const ROTULO = { bom: 'Normal', atencao: 'Atenção', critico: 'Crítico' };

let periodo = 'daily';
let maquinas = [];
let maquina = null;
let pontos = [];
let recentes = []; // sempre as últimas 24 h, para os cartões mostrarem o valor de agora em qualquer período
let trafegoMes = null;
let agenda = 0;
let rodada = 0;

// O programa responde { erro, mensagem } quando algo dá errado.
async function chamar(nome, ...argumentos) {
  const r = await window.painel[nome](...argumentos);
  if (r.erro) throw r;
  return r;
}
const pedir = (rota, opcoes = {}) => chamar('pedir', rota, { id: maquina?.id, ...opcoes });

// ---------- cartões ----------
const ultimo = f => { for (let i = recentes.length - 1; i >= 0; i--) { const v = f(recentes[i]); if (v != null) return v; } return null; };
const maior = f => pontos.reduce((m, p) => { const v = f(p); return v != null && (m == null || v > m) ? v : m; }, null);
const totalRam = () => ultimo(p => p.memory?.total) ?? (maquina?.memoriaMb ? maquina.memoriaMb * MB : null);
const totalDisco = () => maquina?.discoMb ? maquina.discoMb * MB : null;
const parte = (v, total) => v != null && total ? v / total * 100 : null;

function cartao(titulo, valor, uso, [atencao, critico], nota) {
  const topo = el('div', 'topo', titulo);
  const c = el('div', 'cartao', topo, el('div', 'valor', valor));
  if (uso != null) {
    const nivel = uso >= critico ? 'critico' : uso >= atencao ? 'atencao' : 'bom';
    topo.append(selo(nivel, ROTULO[nivel]));
    const barra = el('i', nivel);
    barra.style.width = Math.min(100, Math.max(0, uso)) + '%';
    c.append(el('div', 'trilho', barra));
  }
  c.append(el('p', 'fraco', nota));
  return c;
}

function desenharCartoes() {
  const cpu = ultimo(p => p.cpu_usage?.avg), ram = ultimo(p => p.memory?.used_avg), disco = ultimo(p => p.disk?.used_avg);
  const usoRam = parte(ram, totalRam()), usoDisco = parte(disco, totalDisco());
  const cota = maquina.trafegoMb;
  const pico = v => `Pico de ${v} em ${PERIODOS[periodo]}`;
  $('cartoes').replaceChildren(
    cartao('CPU', pct(cpu), cpu, [70, 90], pico(pct(maior(p => p.cpu_usage?.max)))),
    cartao('Memória', usoRam == null ? bytes(ram) : pct(usoRam), usoRam, [80, 90],
      `${bytes(ram)} de ${bytes(totalRam())}. ${pico(bytes(maior(p => p.memory?.used_max)))}`),
    cartao('Disco', usoDisco == null ? bytes(disco) : pct(usoDisco), usoDisco, [75, 90],
      usoDisco == null ? '' : `${bytes(disco)} de ${bytes(totalDisco())}, sobram ${bytes(Math.max(0, totalDisco() - disco))}`),
    cartao('Tráfego neste mês', bytes(trafegoMes), parte(trafegoMes, cota * MB), [75, 90],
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

// ---------- listas ----------
async function lista(id, vazio, montar) {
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
    d.map(p => [quando(p.created_at), pct(p.percentage), p.command])));
  lista('backups', 'Nenhum backup na Hostinger.', d => tabela(
    [{ titulo: 'Quando' }, { titulo: 'Tamanho', numero: true }], d.map(b => [quando(b.created_at), bytes(b.size * 1024)])));
  lista('acoes', 'Nenhuma ação registrada.', d => tabela(
    [{ titulo: 'Quando' }, { titulo: 'Ação' }, { titulo: 'Resultado' }],
    d.map(a => [quando(a.created_at), ACOES[a.name] ?? a.name, a.state === 'success' ? selo('bom', 'Certo') : a.state === 'error' ? selo('critico', 'Erro') : a.state])));
}

// ---------- painel ----------
function avisar(texto) {
  $('aviso').hidden = !texto;
  $('aviso').textContent = texto ?? '';
}
function desenharMaquinas() {
  const s = $('maquinas');
  s.replaceChildren(...maquinas.map(m => { const o = el('option', '', m.nome); o.value = m.id; return o; }));
  s.value = maquina.id;
  s.hidden = maquinas.length < 2;
}
function desenharCabecalho() {
  const noAr = ultimo(p => p.uptime);
  $('nome').textContent = maquina.nome;
  $('ficha').textContent = [maquina.plano, maquina.cpus && maquina.cpus + ' vCPU', maquina.sistema, maquina.ip.join(', '),
    noAr && 'no ar há ' + duracao(noAr)].filter(Boolean).join(' · ');
  $('estado').replaceChildren(selo({ running: 'bom', stopped: 'critico', suspended: 'critico' }[maquina.estado] ?? 'atencao', ESTADOS[maquina.estado] ?? maquina.estado));
}

async function atualizar() {
  clearTimeout(agenda);
  const minha = ++rodada;
  $('graficos').classList.add('carregando');
  try {
    const vps = await pedir('maquinas');
    if (minha !== rodada) return;
    maquinas = vps.dados;
    const preferida = maquina?.id ?? Number(localStorage.getItem('vps'));
    maquina = maquinas.find(m => m.id === preferida) ?? maquinas[0] ?? null;
    if (!maquina) {
      $('conteudo').hidden = true;
      $('nome').textContent = 'Painel VPS';
      avisar('Esta conta da Hostinger não tem nenhuma VPS.');
      return;
    }
    const [atual, mes, dia] = await Promise.all([periodo, 'monthly', 'daily'].map(p => pedir('metricas', { periodo: p })));
    if (minha !== rodada) return;
    pontos = atual.dados;
    recentes = dia.dados;
    const hoje = new Date(), inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1) / 1000;
    const usados = mes.dados.filter(p => p.timestamp >= inicioMes && p.bandwidth).map(p => p.bandwidth);
    trafegoMes = usados.length ? usados.reduce((s, b) => s + (b.total ?? (b.in ?? 0) + (b.out ?? 0)), 0) : null;

    $('conteudo').hidden = false;
    desenharMaquinas();
    desenharCabecalho();
    $('atualizado').textContent = (recentes.length ? 'Última medição ' + quando(recentes.at(-1).timestamp * 1000) + '. ' : '')
      + 'Consulta às ' + data(dia.em, { hour: '2-digit', minute: '2-digit' });
    desenharCartoes();
    graficos.forEach(g => g.desenhar(pontos, periodo));
    const aviso = vps.aviso ?? atual.aviso ?? mes.aviso ?? dia.aviso;
    avisar(aviso && aviso + ' Mostrando a última leitura boa.');
    carregarListas();
  } catch (e) {
    if (minha !== rodada) return;
    if (e instanceof Error) console.error(e);
    if (['sem_token', 'token_recusado'].includes(e.erro)) return mostrarEntrada(e.mensagem);
    if (!maquina) $('nome').textContent = 'Painel VPS';
    avisar(e.mensagem ?? 'O painel teve um problema. Feche e abra de novo.');
  } finally {
    if (minha === rodada) {
      $('graficos').classList.remove('carregando');
      if (!$('tela').hidden) agenda = setTimeout(atualizar, 60000);
    }
  }
}

function mostrarPainel(modo) {
  $('entrada').hidden = true;
  $('tela').hidden = false;
  $('conteudo').hidden = true;
  $('exemplo').hidden = modo !== 'exemplo';
  $('botao-sair').textContent = modo === 'exemplo' ? 'Usar meu token' : 'Trocar token';
  $('nome').textContent = 'Carregando...';
  $('ficha').textContent = '';
  $('estado').replaceChildren();
  avisar(null);
  atualizar();
}

// ---------- entrada ----------
function mostrarEntrada(mensagem) {
  clearTimeout(agenda);
  rodada++;
  maquina = null;
  $('tela').hidden = true;
  $('entrada').hidden = false;
  $('erro-entrada').hidden = !mensagem;
  $('erro-entrada').textContent = mensagem ?? '';
  $('token').focus();
}
$('formulario').addEventListener('submit', async e => {
  e.preventDefault();
  const botao = $('botao-entrar');
  botao.disabled = true;
  botao.textContent = 'Conferindo...';
  try {
    await chamar('entrar', $('token').value, $('lembrar').checked);
    $('token').value = '';
    mostrarPainel('token');
  } catch (falha) {
    mostrarEntrada(falha.mensagem ?? 'Não consegui conferir o token.');
  }
  botao.disabled = false;
  botao.textContent = 'Entrar';
});
$('botao-exemplo').addEventListener('click', async () => { await chamar('exemplo'); mostrarPainel('exemplo'); });
$('botao-sair').addEventListener('click', async () => { await chamar('sair'); mostrarEntrada(); });
$('botao-pagina').addEventListener('click', () => chamar('abrir', 'token'));
$('botao-projeto').addEventListener('click', () => chamar('abrir', 'projeto'));

// ---------- filtros ----------
$('maquinas').addEventListener('change', e => {
  maquina = maquinas.find(m => m.id === Number(e.target.value));
  localStorage.setItem('vps', maquina.id);
  atualizar();
});
for (const [id, nome] of Object.entries(PERIODOS)) {
  const b = el('button', '', nome);
  b.type = 'button';
  b.setAttribute('aria-pressed', id === periodo);
  b.addEventListener('click', () => {
    periodo = id;
    [...$('periodos').children].forEach(o => o.setAttribute('aria-pressed', o === b));
    atualizar();
  });
  $('periodos').append(b);
}
let largura = 0;
new ResizeObserver(() => {
  const l = $('graficos').clientWidth;
  if (l && l !== largura) { largura = l; graficos.forEach(g => g.periodo && g.desenhar()); }
}).observe($('graficos'));

chamar('inicio').then(({ modo, podeLembrar, versao }) => {
  $('versao').textContent = 'Painel VPS ' + versao;
  $('lembrar').checked = podeLembrar;
  $('lembrar').closest('label').hidden = !podeLembrar;
  $('sem-cofre').hidden = podeLembrar;
  if (modo === 'fora') mostrarEntrada(); else mostrarPainel(modo);
});
