'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('o projeto do iPhone tem a mesma versão do package.json', () => {
  const { version } = require('../package.json');
  const projeto = fs.readFileSync(path.join(__dirname, '../ios/PainelVPS.xcodeproj/project.pbxproj'), 'utf8');
  const valores = nome => [...new Set([...projeto.matchAll(new RegExp(`${nome} = ([^;]+);`, 'g'))].map(m => m[1]))];
  assert.deepEqual(valores('MARKETING_VERSION'), [version]);
  assert.deepEqual(valores('CURRENT_PROJECT_VERSION'), [String(version.split('.').reduce((t, n) => t * 100 + Number(n), 0))]);
});
