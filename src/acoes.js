'use strict';
// O que a página pode pedir ao programa, igual no computador e no celular.
// Toda resposta é um objeto simples, inclusive o erro. O token entra por aqui e nunca volta.
const { Falha } = require('./api');

// Únicos endereços que o painel abre no navegador.
const LINKS = {
  token: 'https://hpanel.hostinger.com/profile/api',
  projeto: 'https://github.com/RafaTheMonk/painel-vps',
};

const erro = e => e instanceof Falha
  ? { erro: e.codigo, mensagem: e.message }
  : { erro: 'interno', mensagem: 'O painel teve um problema. Feche e abra de novo.' };

// real e ficticia: clientes de src/api.js. cofre: { disponivel, guardar, ler, apagar }.
function criarAcoes({ real, ficticia, cofre, abrirLink, versao }) {
  let modo = 'fora'; // fora, token ou exemplo

  const acoes = {
    async inicio() {
      const podeLembrar = await cofre.disponivel();
      if (modo === 'fora') {
        const token = await cofre.ler();
        if (token) {
          real.definirToken(token);
          modo = 'token';
        }
      }
      return { modo, podeLembrar, versao };
    },

    async entrar(texto, lembrar) {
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
      modo = 'token';
      if (lembrar === true) return { guardado: await cofre.guardar(token) };
      await cofre.apagar();
      return { guardado: false };
    },

    async exemplo() {
      modo = 'exemplo';
      return {};
    },

    // Sair do exemplo não mexe no token guardado. Sair do painel de verdade apaga.
    async sair() {
      if (modo === 'token') await cofre.apagar();
      real.definirToken(null);
      modo = 'fora';
      return {};
    },

    async pedir(rota, opcoes) {
      if (modo === 'fora') throw new Falha('sem_token', 'Informe o token da Hostinger.');
      const { id, periodo } = opcoes ?? {};
      return (modo === 'exemplo' ? ficticia : real).pedir(rota, { id, periodo });
    },

    async abrir(nome) {
      if (Object.hasOwn(LINKS, nome)) await abrirLink(LINKS[nome]);
      return {};
    },
  };

  return Object.fromEntries(Object.entries(acoes).map(([nome, funcao]) =>
    [nome, (...argumentos) => funcao(...argumentos).catch(erro)]));
}

module.exports = { criarAcoes, LINKS };
