'use strict';
// Liga a página à casca do celular. A casca guarda o token, põe ele no cabeçalho e faz o pedido:
// daqui sai só o caminho, e o token guardado nunca volta para a página.
const { criarApi, BASE } = require('../src/api');
const { criarAcoes } = require('../src/acoes');
const exemplo = require('../src/exemplo');
const { version } = require('../package.json');

const GUARDADO = 'guardado-na-casca'; // fica no lugar do token do lado da página

// iPhone: a mensagem já devolve uma promessa. Android: a casca responde chamando painelResposta.
const iphone = window.webkit?.messageHandlers?.painel;
const esperando = new Map();
let n = 0;
window.painelResposta = (id, resposta) => {
  esperando.get(id)?.(resposta);
  esperando.delete(id);
};
const casca = (nome, valor = '') => iphone
  ? iphone.postMessage({ nome, valor })
  : new Promise(ok => {
    esperando.set(++n, ok);
    window.PainelAndroid.chamar(n, nome, valor);
  });

// Mesmo formato do fetch, só com o que src/api.js usa. Desvio conta como falha, igual no computador.
async function buscar(endereco) {
  const { status, corpo, espera } = await casca('buscar', endereco.slice(BASE.length));
  if (!status || (status >= 300 && status < 400)) throw new Error('sem resposta');
  return {
    status, ok: status < 300,
    headers: new Headers(espera ? { 'retry-after': espera } : {}),
    json: async () => JSON.parse(corpo),
  };
}

const api = criarApi({ buscar });
const real = {
  pedir: api.pedir,
  definirToken(token) {
    if (token !== GUARDADO) casca('token', token ?? '');
    api.definirToken(token && GUARDADO);
  },
};
const ficticia = criarApi({ buscar: exemplo });
ficticia.definirToken('exemplo');

window.painel = criarAcoes({
  real, ficticia, versao: version,
  cofre: {
    disponivel: () => casca('cofre'),
    ler: async () => await casca('ler') ? GUARDADO : null,
    guardar: () => casca('guardar'),
    apagar: () => casca('apagar'),
  },
  abrirLink: endereco => casca('abrir', endereco),
});
