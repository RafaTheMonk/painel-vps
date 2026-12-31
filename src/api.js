'use strict';
// Cliente comum a todos os serviços de VPS. Só faz GET, só no endereço do serviço, com cache e respeito à espera.
// O que muda de um serviço para o outro (endereço, caminhos e formato) fica em src/servicos/.

const PRAZO = 25 * 1000;

class Falha extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

function criarApi({ servico, buscar, agora = Date.now }) {
  const { nome, base, periodos } = servico;
  let token = null;
  let cache = new Map();
  let conhecidas = new Set();
  let pausa = null; // { ate, falha }, enquanto o serviço pede para esperar

  // O 429 é pedido demais ou, na Hostinger, vários tokens errados seguidos, que bloqueiam por até uma hora.
  // Insistir só aumenta a espera.
  function criarPausa(r, mensagem = '') {
    const segundos = Number(r.headers?.get('retry-after')) || 60;
    const minutos = Math.ceil(segundos / 60);
    const espera = minutos === 1 ? '1 minuto' : `${minutos} minutos`;
    const falha = /authentication/i.test(mensagem)
      ? new Falha('bloqueado', `A ${nome} bloqueou novas tentativas depois de vários tokens errados. Confira o token e tente de novo em ${espera}.`)
      : new Falha('limite', `A ${nome} pediu para esperar ${espera}. O painel tenta de novo sozinho.`);
    pausa = { ate: agora() + segundos * 1000, falha };
    return falha;
  }

  async function ler(caminho) {
    if (!token) throw new Falha('sem_token', `Informe o token da ${nome}.`);
    if (pausa && agora() < pausa.ate) throw pausa.falha;
    let r;
    try {
      r = await buscar(base + caminho, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        // Seguir um desvio com o token no bolso é entregar a chave de casa a quem só pediu informação.
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(PRAZO),
      });
    } catch {
      throw new Falha('rede', `Não consegui falar com a ${nome}. Confira a internet.`);
    }
    if (r.status === 401) throw new Falha('token_recusado', `A ${nome} recusou o token. Ele pode ter vencido ou ter sido apagado.`);
    let corpo;
    try {
      corpo = await r.json();
    } catch {
      if (r.status === 429) throw criarPausa(r);
      throw new Falha('api', `A ${nome} respondeu algo inesperado (HTTP ${r.status}).`);
    }
    if (r.status === 429) throw criarPausa(r, corpo?.message);
    if (r.status === 403 && servico.permissao) throw new Falha('sem_permissao', servico.permissao);
    if (!r.ok) throw new Falha('api', `A ${nome} respondeu HTTP ${r.status}. ${corpo?.message ?? ''}`.trim());
    return corpo;
  }

  const rotas = servico.rotas(ler, agora);

  // Devolve { dados, em, aviso }. Se a API falhar e houver leitura anterior, usa a anterior e avisa.
  async function pedir(rota, { id, periodo } = {}) {
    if (!Object.hasOwn(rotas, rota)) throw new Falha('pedido', 'Pedido desconhecido.');
    if (rota !== 'maquinas' && !conhecidas.has(id)) throw new Falha('pedido', 'VPS desconhecida.');
    if (rota === 'metricas' && !periodos.includes(periodo)) throw new Falha('pedido', 'Período inválido.');
    const [funcao, validade] = rotas[rota];
    const chave = [rota, id, rota === 'metricas' ? periodo : ''].join('|');
    const meu = cache; // se o token mudar no meio do caminho, a resposta vai para o cache antigo, que já foi descartado
    const item = meu.get(chave) ?? {};
    meu.set(chave, item);
    if (item.em && agora() - item.em < validade) return { dados: item.dados, em: item.em };
    item.andamento ??= funcao(id, periodo)
      .then(dados => {
        Object.assign(item, { dados, em: agora() });
        if (rota === 'maquinas' && meu === cache) conhecidas = new Set(dados.map(v => v.id));
      })
      .finally(() => { item.andamento = null; });
    try {
      await item.andamento;
    } catch (e) {
      if (!(e instanceof Falha)) throw new Falha('api', `A ${nome} mandou dados num formato que o painel não conhece.`);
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

module.exports = { criarApi, Falha };
