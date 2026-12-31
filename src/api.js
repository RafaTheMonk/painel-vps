'use strict';
// Conversa com a API da Hostinger. Só faz GET, e só nos caminhos deste arquivo.
// Referência: https://developers.hostinger.com

const BASE = 'https://developers.hostinger.com';
const PERIODOS = ['daily', 'weekly', 'monthly', '6months'];
const MINUTO = 60 * 1000;
const PRAZO = 25 * 1000;

class Falha extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

function criarApi({ buscar, agora = Date.now }) {
  let token = null;
  let cache = new Map();
  let conhecidas = new Set();
  let pausa = null; // { ate, falha }, enquanto a Hostinger pede para esperar

  // A Hostinger responde 429 em dois casos: pedidos demais em um minuto, ou vários tokens errados
  // seguidos, que bloqueiam por até uma hora. Insistir só aumenta a espera.
  function criarPausa(r, mensagem = '') {
    const segundos = Number(r.headers?.get('retry-after')) || 60;
    const minutos = Math.ceil(segundos / 60);
    const espera = minutos === 1 ? '1 minuto' : `${minutos} minutos`;
    const falha = /authentication/i.test(mensagem)
      ? new Falha('bloqueado', `A Hostinger bloqueou novas tentativas depois de vários tokens errados. Confira o token e tente de novo em ${espera}.`)
      : new Falha('limite', `A Hostinger pediu para esperar ${espera}. O painel tenta de novo sozinho.`);
    pausa = { ate: agora() + segundos * 1000, falha };
    return falha;
  }

  async function ler(caminho) {
    if (!token) throw new Falha('sem_token', 'Informe o token da Hostinger.');
    if (pausa && agora() < pausa.ate) throw pausa.falha;
    let r;
    try {
      r = await buscar(BASE + caminho, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        // Seguir um desvio com o token no bolso é entregar a chave de casa a quem só pediu informação.
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(PRAZO),
      });
    } catch {
      throw new Falha('rede', 'Não consegui falar com a Hostinger. Confira a internet.');
    }
    if (r.status === 401) throw new Falha('token_recusado', 'A Hostinger recusou o token. Ele pode ter vencido ou ter sido apagado.');
    let corpo;
    try {
      corpo = await r.json();
    } catch {
      if (r.status === 429) throw criarPausa(r);
      throw new Falha('api', `A Hostinger respondeu algo inesperado (HTTP ${r.status}).`);
    }
    if (r.status === 429) throw criarPausa(r, corpo?.message);
    if (!r.ok) throw new Falha('api', `A Hostinger respondeu HTTP ${r.status}. ${corpo?.message ?? ''}`.trim());
    return corpo;
  }

  const maquina = id => `/api/vps/v1/virtual-machines/${id}`;

  // rota: [função, validade no cache]
  const rotas = {
    maquinas: [async () => {
      const lista = (await ler('/api/vps/v1/virtual-machines')).map(v => ({
        id: v.id, nome: v.hostname, plano: v.plan, estado: v.state, cpus: v.cpus, memoriaMb: v.memory,
        discoMb: v.disk, trafegoMb: v.bandwidth, sistema: v.template?.name, ip: (v.ipv4 ?? []).map(i => i.address),
      }));
      conhecidas = new Set(lista.map(v => v.id));
      return lista;
    }, MINUTO],

    // O campo resolution diz 5m no período de 24 horas, mas os pontos vêm de 30 em 30 minutos.
    // Quem precisa do intervalo mede pela distância entre os pontos.
    metricas: [async (id, periodo) => {
      const r = await ler(`/api/vps/v2/virtual-machines/${id}/metrics?period=${periodo}`);
      return (r.points ?? []).filter(p => p.timestamp).sort((a, b) => a.timestamp - b.timestamp);
    }, 5 * MINUTO],

    docker: [async id => {
      let projetos;
      try {
        projetos = await ler(maquina(id) + '/docker');
      } catch (e) {
        if (e.message.includes('VPS:2044')) {
          throw new Falha('sem_docker', 'O Gerenciador Docker da Hostinger não aceita o sistema instalado nesta VPS, por isso a API não informa os contêineres.');
        }
        throw e;
      }
      const saida = [];
      for (const p of projetos) {
        let lista = p.containers ?? [];
        try {
          lista = await ler(`${maquina(id)}/docker/${encodeURIComponent(p.name)}/containers`);
        } catch (e) {
          if (e.codigo !== 'api') throw e; // sem o consumo, ainda dá para mostrar a lista
        }
        for (const c of lista) {
          saida.push({ projeto: p.name, nome: c.name, imagem: c.image, estado: c.state, saude: c.health, situacao: c.status,
            cpu: c.stats?.cpu_percentage ?? null, memoria: c.stats?.memory_used ?? null });
        }
      }
      return saida;
    }, MINUTO],

    picos: [id => ler(maquina(id) + '/cpu-usage-processes'), 10 * MINUTO],
    backups: [async id => (await ler(maquina(id) + '/backups')).data ?? [], 10 * MINUTO],
    acoes: [async id => ((await ler(maquina(id) + '/actions')).data ?? []).slice(0, 10), 5 * MINUTO],
  };

  // Devolve { dados, em, aviso }. Se a API falhar e houver leitura anterior, usa a anterior e avisa.
  async function pedir(rota, { id, periodo } = {}) {
    if (!Object.hasOwn(rotas, rota)) throw new Falha('pedido', 'Pedido desconhecido.');
    if (rota !== 'maquinas' && !conhecidas.has(id)) throw new Falha('pedido', 'VPS desconhecida.');
    if (rota === 'metricas' && !PERIODOS.includes(periodo)) throw new Falha('pedido', 'Período inválido.');
    const [funcao, validade] = rotas[rota];
    const chave = [rota, id, rota === 'metricas' ? periodo : ''].join('|');
    const meu = cache; // se o token mudar no meio do caminho, a resposta vai para o cache antigo, que já foi descartado
    const item = meu.get(chave) ?? {};
    meu.set(chave, item);
    if (item.em && agora() - item.em < validade) return { dados: item.dados, em: item.em };
    item.andamento ??= funcao(id, periodo)
      .then(dados => { Object.assign(item, { dados, em: agora() }); })
      .finally(() => { item.andamento = null; });
    try {
      await item.andamento;
    } catch (e) {
      if (!(e instanceof Falha)) throw new Falha('api', 'A Hostinger mandou dados num formato que o painel não conhece.');
      if (item.em && ['rede', 'limite', 'bloqueado', 'api'].includes(e.codigo)) return { dados: item.dados, em: item.em, aviso: e.message };
      throw e;
    }
    return { dados: item.dados, em: item.em };
  }

  function definirToken(novo) {
    token = novo;
    cache = new Map();
    conhecidas = new Set();
    pausa = null;
  }

  return { pedir, definirToken };
}

module.exports = { criarApi, Falha, BASE, PERIODOS };
