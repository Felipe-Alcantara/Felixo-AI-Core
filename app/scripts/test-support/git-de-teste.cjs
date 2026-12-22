'use strict'

/**
 * Git dos testes sem a configuração da máquina.
 *
 * Por quê: os testes que rodam o git de verdade liam o gitconfig do sistema e o
 * da pessoa (conversão de CRLF, filtros) e as variáveis do terminal de uma conta,
 * e cada commit, fetch e push ainda disparava `git maintenance run --auto
 * --detach` dentro do repositório que o teste seguia usando.
 *
 * O `require` vem depois do de `pasta-do-teste.cjs`: o arquivo de configuração
 * nasce no temporário do teste, e os gits filhos o herdam pelo ambiente.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const config = path.join(os.tmpdir(), 'gitconfig-de-teste')
// `longpaths`: o temporário aninhado da suíte passa perto do limite do Windows.
fs.writeFileSync(config, '[core]\n\tlongpaths = true\n[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n')

process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CONFIG_GLOBAL = config
delete process.env.GIT_CONFIG_COUNT
delete process.env.GIT_CONFIG_PARAMETERS
