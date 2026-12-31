'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { criarCofre } = require('../src/cofre');

// Cofre de mentira: troca os bytes, o suficiente para provar que o token não vai puro para o disco.
const trocar = b => Buffer.from(b).map(x => x ^ 0x5a);
const falso = (backend, extra) => ({
  getSelectedStorageBackend: () => backend,
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async t => trocar(t),
  decryptStringAsync: async b => ({ result: trocar(b).toString(), shouldReEncrypt: false }),
  ...extra,
});
async function comPasta(t, opcoes) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'painel-vps-'));
  t.after(() => fs.rm(pasta, { recursive: true, force: true }));
  return { pasta, cofre: criarCofre({ pasta, sistema: 'linux', ...opcoes }) };
}

test('guarda criptografado, lê de volta e apaga', async t => {
  const { pasta, cofre } = await comPasta(t, { safeStorage: falso('kwallet6') });
  assert.equal(await cofre.guardar('segredo-de-teste'), true);
  assert.deepEqual(await fs.readdir(pasta), ['token.bin']);
  assert.ok(!(await fs.readFile(path.join(pasta, 'token.bin'))).includes('segredo'));
  assert.equal(await cofre.ler(), 'segredo-de-teste');
  await cofre.apagar();
  assert.equal(await cofre.ler(), null);
});

test('Linux sem cofre de senhas não grava nada', async t => {
  for (const backend of ['basic_text', 'unknown']) {
    const { pasta, cofre } = await comPasta(t, { safeStorage: falso(backend) });
    assert.equal(await cofre.guardar('segredo-de-teste'), false);
    assert.deepEqual(await fs.readdir(pasta), []);
  }
});

test('Windows não consulta o tipo de cofre do Linux', async t => {
  const { cofre } = await comPasta(t, { sistema: 'win32', safeStorage: falso('', { getSelectedStorageBackend: () => { throw new Error('só existe no Linux'); } }) });
  assert.equal(await cofre.guardar('segredo-de-teste'), true);
});

test('arquivo estragado ou falha do cofre pede o token de novo', async t => {
  const quebrar = async () => { throw new Error('quebrou'); };
  const { pasta, cofre } = await comPasta(t, { safeStorage: falso('kwallet6', { decryptStringAsync: quebrar }) });
  await fs.writeFile(path.join(pasta, 'token.bin'), 'lixo');
  assert.equal(await cofre.ler(), null);
  const outro = await comPasta(t, { safeStorage: falso('kwallet6', { encryptStringAsync: quebrar }) });
  assert.equal(await outro.cofre.guardar('segredo-de-teste'), false);
  assert.deepEqual(await fs.readdir(outro.pasta), []);
});
