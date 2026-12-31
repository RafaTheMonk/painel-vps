'use strict';
// O que a página pode pedir ao programa, igual no computador e no celular.
// Toda resposta é um objeto simples, inclusive o erro. O token entra por aqui e nunca volta.
const { Falha } = require('./api');

const PROJETO = 'https://github.com/RafaTheMonk/painel-vps';

const erro = e => e instanceof Falha
  ? { erro: e.codigo, mensagem: e.message }
  : { erro: 'interno', mensagem: 'O painel teve um problema. Feche e abra de novo.' };

// clientes: [{ servico, real, ficticia }], um por serviço, com os clientes de src/api.js.
// cofre: { disponivel(), guardar(servico, token), ler(servico), apagar(servico) }.
function criarAcoes({ clientes, cofre, abrirLink, versao }) {
  const porId = new Map(clientes.map(c => [c.servico.id, c]));
  const links = new Map([['projeto', PROJETO], ...clientes.map(({ servico }) => ['token-' + servico.id, servico.link])]);
  const ligados = new Set();
  // Serviço que recusou o token: guarda a falha e não pergunta de novo, porque errar muitas vezes bloqueia a conta.
  const recusados = new Map();
  let exemplo = false;

  const achar = id => {
    const c = porId.get(id);
    if (!c) throw new Falha('pedido', 'Serviço desconhecido.');
    return c;
  };
  const situacao = () => ({
    modo: exemplo ? 'exemplo' : ligados.size || recusados.size ? 'token' : 'fora',
    servicos: clientes.map(({ servico: { id, nome, periodos, listas, cuidados, semMetricas } }) =>
      ({ id, nome, periodos, listas, cuidados, semMetricas, ligado: exemplo || ligados.has(id), recusado: !exemplo && recusados.has(id) })),
  });

  // As VPS de todos os serviços numa lista só. Um serviço com problema não esconde os outros.
  async function maquinas() {
    const dados = [], falhas = [], horas = [];
    const usados = clientes.filter(({ servico }) => exemplo || ligados.has(servico.id) || recusados.has(servico.id));
    if (!usados.length) throw new Falha('sem_token', 'Informe o token de um serviço.');
    const respostas = await Promise.all(usados.map(async ({ servico, real, ficticia }) => {
      if (!exemplo && recusados.has(servico.id)) return { falha: recusados.get(servico.id) };
      try {
        return await (exemplo ? ficticia : real).pedir('maquinas');
      } catch (falha) {
        if (falha instanceof Falha && falha.codigo === 'token_recusado' && ligados.delete(servico.id)) recusados.set(servico.id, falha);
        return { falha };
      }
    }));
    respostas.forEach((r, i) => {
      const { id } = usados[i].servico;
      if (r.falha) { falhas.push({ servico: id, ...erro(r.falha) }); return; }
      dados.push(...r.dados.map(m => ({ ...m, servico: id })));
      horas.push(r.em);
      if (r.aviso) falhas.push({ servico: id, erro: 'antiga', mensagem: r.aviso + ' Mostrando a última leitura boa.' });
    });
    if (!horas.length) throw respostas[0].falha;
    return { dados, em: Math.min(...horas), falhas };
  }

  const acoes = {
    async inicio() {
      const podeLembrar = await cofre.disponivel();
      if (situacao().modo === 'fora') {
        for (const { servico, real } of clientes) {
          const token = await cofre.ler(servico.id);
          if (!token) continue;
          real.definirToken(token);
          ligados.add(servico.id);
        }
      }
      return { ...situacao(), podeLembrar, versao };
    },

    async entrar(id, texto, lembrar) {
      const { real } = achar(id);
      if (ligados.has(id)) throw new Falha('pedido', 'Este serviço já está conectado. Desconecte antes de trocar o token.');
      const token = typeof texto === 'string' ? texto.trim() : '';
      if (!/^[\x21-\x7e]{16,4096}$/.test(token)) {
        throw new Falha('token_invalido', 'Isso não parece um token. Copie de novo, inteiro e sem espaços.');
      }
      real.definirToken(token);
      try {
        await real.pedir('maquinas');
      } catch (e) {
        real.definirToken(null);
        throw e;
      }
      ligados.add(id);
      recusados.delete(id);
      exemplo = false;
      let guardado = false;
      if (lembrar === true) guardado = await cofre.guardar(id, token);
      else await cofre.apagar(id);
      return { ...situacao(), guardado };
    },

    async exemplo() {
      exemplo = true;
      return situacao();
    },

    // Sair do exemplo não mexe em token nenhum. Sair de um serviço apaga o token dele.
    async sair(id) {
      if (exemplo) {
        exemplo = false;
        return situacao();
      }
      const { real } = achar(id);
      await cofre.apagar(id);
      real.definirToken(null);
      ligados.delete(id);
      recusados.delete(id);
      return situacao();
    },

    async pedir(rota, opcoes) {
      if (rota === 'maquinas') return maquinas();
      const { servico, id, periodo } = opcoes ?? {};
      const { real, ficticia, servico: { nome } } = achar(servico);
      if (!exemplo && !ligados.has(servico)) throw new Falha('sem_token', `Informe o token da ${nome}.`);
      return (exemplo ? ficticia : real).pedir(rota, { id, periodo });
    },

    async abrir(nome) {
      if (links.has(nome)) await abrirLink(links.get(nome));
      return {};
    },
  };

  return Object.fromEntries(Object.entries(acoes).map(([nome, funcao]) =>
    [nome, (...argumentos) => funcao(...argumentos).catch(erro)]));
}

module.exports = { criarAcoes };
