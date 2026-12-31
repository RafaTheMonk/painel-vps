'use strict';
// Formatos, montagem de elementos e o gráfico de linha em SVG. Sem dependências.

const PERIODOS = { daily: '24 horas', weekly: '7 dias', biweekly: '14 dias', monthly: '30 dias', '6months': '6 meses' };
const UNIDADES = ['B', 'KB', 'MB', 'GB', 'TB'];

// ---------- formatos ----------
const num = (v, casas = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: casas });
const pct = v => v == null ? 'sem dado' : num(v) + '%';
function bytes(v) {
  if (v == null) return 'sem dado';
  let i = 0;
  while (v >= 1024 && i < UNIDADES.length - 1) { v /= 1024; i++; }
  return num(v, v < 10 ? 2 : 1) + ' ' + UNIDADES[i];
}
const data = (d, formato) => new Date(d).toLocaleString('pt-BR', formato);
const quando = d => data(d, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function duracao(s) {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return (d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`).replaceAll(' ', '\u00a0'); // não quebra no meio da linha
}

// ---------- montagem ----------
// Tudo que vem da API entra como texto, nunca como HTML.
function el(tag, classe, ...filhos) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  e.append(...filhos.filter(f => f != null));
  return e;
}
function svg(tag, atributos, texto) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v);
  if (texto != null) e.textContent = texto;
  return e;
}
// Cada nível tem forma e palavra próprias, para não depender só da cor.
function selo(nivel, texto) {
  const i = svg('svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': 'true', class: nivel });
  i.append(nivel === 'bom' ? svg('circle', { cx: 6, cy: 6, r: 5 })
    : nivel === 'atencao' ? svg('path', { d: 'M6 .8 11.6 11H.4Z' })
    : svg('rect', { x: 1, y: 1, width: 10, height: 10, rx: 1 }));
  return el('span', 'selo', i, texto);
}
function tabela(colunas, linhas) {
  const classe = c => c.numero ? 'numero' : '';
  const cabeca = el('tr', '', ...colunas.map(c => el('th', classe(c), c.titulo)));
  const corpo = linhas.map(l => el('tr', '', ...l.map((v, i) => el('td', classe(colunas[i]), v ?? ''))));
  return el('div', 'rolagem', el('table', '', el('thead', '', cabeca), el('tbody', '', ...corpo)));
}

// ---------- eixos ----------
function passoLimpo(maximo, partes) {
  const bruto = maximo / partes, base = 10 ** Math.floor(Math.log10(bruto));
  return [1, 2, 2.5, 5, 10].map(m => m * base).find(p => p >= bruto);
}
function marcasX(periodo, t0, t1) {
  const d = new Date(t0), marcas = [];
  const andar = {
    daily: () => d.setHours(d.getHours() + 4), weekly: () => d.setDate(d.getDate() + 1), biweekly: () => d.setDate(d.getDate() + 2),
    monthly: () => d.setDate(d.getDate() + 5), '6months': () => d.setMonth(d.getMonth() + 1),
  }[periodo];
  if (periodo === 'daily') d.setHours(Math.ceil((d.getHours() + 1) / 4) * 4, 0, 0, 0);
  else if (periodo === '6months') { d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + 1, 1); }
  else { d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1); }
  const formato = periodo === 'daily' ? t => new Date(t).getHours() + 'h'
    : periodo === '6months' ? t => data(t, { month: 'short' }).replace('.', '')
    : t => data(t, { day: '2-digit', month: '2-digit' });
  for (; +d <= t1; andar()) marcas.push([+d, formato(+d)]);
  return marcas;
}
// Intervalo real entre medições, pela distância mais comum entre os pontos.
function intervalo(pontos) {
  const d = pontos.slice(1).map((p, i) => p.timestamp - pontos[i].timestamp).sort((a, b) => a - b);
  const s = d[d.length >> 1] ?? 0;
  return s >= 86400 ? 'dia' : s >= 3600 ? 'hora' : Math.round(s / 60) + ' minutos';
}

// ---------- gráfico ----------
class Grafico {
  // series: [{ nome, valor(ponto) }], no máximo duas.
  // opcoes: porcento, referencia() -> { valor, nome }, nota(), extras (só na dica e na tabela), escolher(series, pontos)
  constructor(titulo, series, formato, opcoes = {}) {
    Object.assign(this, { todas: series, series, extras: [], formato, opcoes, pontos: [], irmaos: [this] });
    this.area = el('div', 'area');
    this.area.tabIndex = 0;
    this.area.setAttribute('role', 'group');
    this.area.setAttribute('aria-label', titulo + '. Use as setas para percorrer os pontos.');
    this.legenda = el('div', 'legenda');
    this.nota = el('p', 'fraco');
    this.detalhes = el('details', '', el('summary', '', 'Ver tabela'));
    this.caixa = el('div', 'bloco', el('div', 'titulo', el('h2', '', titulo), this.legenda), this.nota, this.area, this.detalhes);
    this.detalhes.addEventListener('toggle', () => this.montarTabela());
    this.area.addEventListener('pointerdown', e => this.apontar(e));
    this.area.addEventListener('pointermove', e => this.apontar(e));
    // No toque, a mira fica onde o dedo saiu. Com mouse, some junto com ele.
    this.area.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') this.mirarTodos(null); });
    this.area.addEventListener('blur', () => this.mirarTodos(null));
    this.area.addEventListener('keydown', e => {
      const passo = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!passo || !this.pontos.length) return;
      e.preventDefault();
      this.mirarTodos(Math.min(this.pontos.length - 1, Math.max(0, (this.atual ?? this.pontos.length) + passo)));
    });
  }

  desenhar(pontos = this.pontos, periodo = this.periodo) {
    Object.assign(this, { pontos, periodo, x: null });
    const L = this.area.clientWidth, A = this.area.clientHeight;
    if (!L) return;
    this.series = this.opcoes.escolher?.(this.todas, pontos) ?? this.todas;
    this.extras = (this.opcoes.extras ?? []).filter(s => pontos.some(p => s.valor(p) != null));
    this.legenda.replaceChildren(...(this.series.length > 1
      ? this.series.map((s, i) => el('span', '', el('i', 'risco s' + (i + 1)), s.nome)) : []));
    this.nota.textContent = this.opcoes.nota?.(pontos) ?? '';
    const valores = pontos.flatMap(p => this.series.map(s => s.valor(p))).filter(v => v != null);
    if (!valores.length || pontos.length < 2) {
      this.area.replaceChildren(el('p', 'fraco', 'Sem dados neste período.'));
      this.montarTabela();
      return;
    }

    const ref = this.opcoes.referencia?.();
    const maximo = valores.reduce((a, b) => Math.max(a, b), 0);
    let divisor = 1, unidade = '%', passo = 25, teto = 100;
    if (!this.opcoes.porcento) {
      const alvo = Math.max(maximo * 1.05, ref?.valor ?? 0, 1);
      const i = Math.min(4, Math.floor(Math.log(alvo) / Math.log(1024)));
      divisor = 1024 ** i;
      unidade = ' ' + UNIDADES[i];
      passo = passoLimpo(alvo / divisor, 4);
      teto = Math.ceil(alvo / divisor / passo - 1e-9) * passo;
    }
    const m = { e: 62, d: 14, t: 18, b: 24 };
    const t0 = pontos[0].timestamp, t1 = pontos.at(-1).timestamp;
    const x = t => m.e + (t - t0) / (t1 - t0) * (L - m.e - m.d);
    const y = v => A - m.b - v / divisor / teto * (A - m.b - m.t);
    const s = svg('svg', { viewBox: `0 0 ${L} ${A}`, 'aria-hidden': 'true' });

    for (let v = 0; v <= teto + 1e-9; v += passo) {
      const py = y(v * divisor);
      s.append(svg('line', { x1: m.e, x2: L - m.d, y1: py, y2: py, class: v ? 'grade' : 'base' }),
        svg('text', { x: m.e - 8, y: py + 4, 'text-anchor': 'end' }, num(v, 2) + unidade));
    }
    for (const [t, rotulo] of marcasX(periodo, t0 * 1000, t1 * 1000)) {
      const px = x(t / 1000);
      if (px > m.e + 12 && px < L - 18) s.append(svg('text', { x: px, y: A - 6, 'text-anchor': 'middle' }, rotulo));
    }
    if (ref) {
      const py = y(ref.valor);
      s.append(svg('line', { x1: m.e, x2: L - m.d, y1: py, y2: py, class: 'referencia' }),
        svg('text', { x: L - m.d, y: py - 5, 'text-anchor': 'end' }, ref.nome));
    }
    this.series.forEach((serie, n) => {
      // Falha na coleta corta a linha. Ligar os dois lados seria desenhar ponte onde o rio não foi medido.
      const trechos = [[]];
      for (const p of pontos) {
        const v = serie.valor(p);
        if (v != null) trechos.at(-1).push([x(p.timestamp), y(v)]);
        else if (trechos.at(-1).length) trechos.push([]);
      }
      for (const t of trechos.filter(t => t.length)) {
        const d = 'M' + t.map(c => c.map(k => k.toFixed(1)).join(' ')).join('L') + (t.length === 1 ? 'h.1' : '');
        if (this.series.length === 1) s.append(svg('path', { class: 'mancha', d: `${d}V${y(0)}H${t[0][0]}Z` }));
        s.append(svg('path', { class: 'linha s' + (n + 1), d }));
      }
    });
    this.camada = svg('g', {});
    s.append(this.camada);
    this.dica = el('div', 'dica');
    this.dica.hidden = true;
    this.area.replaceChildren(s, this.dica);
    Object.assign(this, { x, y, L, A, m });
    this.montarTabela();
  }

  apontar(e) {
    if (!this.x) return;
    const px = e.clientX - this.area.getBoundingClientRect().left;
    const longe = p => Math.abs(this.x(p.timestamp) - px);
    this.mirarTodos(this.pontos.reduce((melhor, p, i) => longe(p) < longe(this.pontos[melhor]) ? i : melhor, 0));
  }

  // A mira anda junta nos gráficos irmãos, para comparar o mesmo instante.
  mirarTodos(i) {
    this.atual = i;
    this.irmaos.forEach(g => g.mirar(i, g === this));
  }

  mirar(i, comDica) {
    if (!this.x) return;
    this.camada.replaceChildren();
    this.dica.hidden = true;
    const p = i == null ? null : this.pontos[i];
    if (!p) return;
    const px = this.x(p.timestamp);
    this.camada.append(svg('line', { x1: px, x2: px, y1: this.m.t, y2: this.A - this.m.b, class: 'mira' }));
    this.series.forEach((s, n) => {
      const v = s.valor(p);
      if (v != null) this.camada.append(svg('circle', { cx: px, cy: this.y(v), r: 5, class: 'ponto s' + (n + 1) }));
    });
    if (!comDica) return;
    const linha = (s, risco) => el('div', '', risco, el('strong', '', this.formato(s.valor(p))), s.nome);
    this.dica.replaceChildren(el('p', '', quando(p.timestamp * 1000)),
      ...this.series.map((s, n) => linha(s, el('i', 'risco s' + (n + 1)))),
      ...this.extras.map(s => linha(s)));
    const ref = this.opcoes.referencia?.();
    if (ref) this.dica.append(el('p', '', ref.nome));
    this.dica.hidden = false;
    const w = this.dica.offsetWidth;
    this.dica.style.left = Math.max(0, px + 14 + w > this.L ? px - 14 - w : px + 14) + 'px';
  }

  montarTabela() {
    this.detalhes.querySelector('.rolagem')?.remove();
    if (!this.detalhes.open) return;
    const colunas = [...this.series, ...this.extras];
    this.detalhes.append(tabela([{ titulo: 'Quando' }, ...colunas.map(c => ({ titulo: c.nome, numero: true }))],
      [...this.pontos].reverse().map(p => [quando(p.timestamp * 1000), ...colunas.map(c => this.formato(c.valor(p)))])));
  }
}
