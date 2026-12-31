'use strict';
// Guarda os tokens, um por serviço, criptografados com a chave do cofre do sistema: DPAPI no Windows,
// KWallet ou GNOME Keyring no Linux. Sem cofre de verdade, não grava nada em disco.
const fs = require('node:fs/promises');
const path = require('node:path');

function criarCofre({ safeStorage, pasta, sistema = process.platform }) {
  // O nome sem serviço vem da época em que só existia a Hostinger. Mudar pediria o token de novo a quem já usa.
  const arquivoDe = servico => path.join(pasta, servico === 'hostinger' ? 'token.bin' : `token-${servico}.bin`);

  async function disponivel() {
    // Sem cofre, o Electron no Linux usa uma senha fixa, igual em todo computador. É tranca com a chave na porta.
    if (sistema === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())) return false;
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch {
      return false;
    }
  }

  async function guardar(servico, token) {
    if (!await disponivel()) return false;
    const arquivo = arquivoDe(servico);
    const provisorio = arquivo + '.novo';
    try {
      await fs.mkdir(pasta, { recursive: true });
      await fs.writeFile(provisorio, await safeStorage.encryptStringAsync(token), { mode: 0o600 });
      await fs.rename(provisorio, arquivo);
      return true;
    } catch {
      await fs.rm(provisorio, { force: true });
      return false;
    }
  }

  async function ler(servico) {
    let dados;
    try {
      dados = await fs.readFile(arquivoDe(servico));
    } catch {
      return null;
    }
    if (!await disponivel()) return null;
    try {
      return (await safeStorage.decryptStringAsync(dados)).result || null;
    } catch {
      return null;
    }
  }

  const apagar = servico => fs.rm(arquivoDe(servico), { force: true });

  return { disponivel, guardar, ler, apagar };
}

module.exports = { criarCofre };
