'use strict'

/**
 * Assinatura do pacote do macOS (`build.mac.sign`). Só muda alguma coisa na
 * assinatura ad-hoc (`identity: "-"`, sem certificado da Apple). Com Developer
 * ID as opções do electron-builder passam como vieram.
 */

const { sign } = require('app-builder-lib/out/codeSign/macCodeSign')
const { build } = require('../package.json')

function adHocOptions(opts) {
  const base = opts.optionsForFile
  return {
    ...opts,
    optionsForFile: (file) => ({
      ...base?.(file),
      // Sem runtime reforçado o app continua como antes de ser selado: ele não
      // barra permissões que os programas abertos nos terminais pedem ao macOS.
      hardenedRuntime: false,
      // O requisito padrão da ad-hoc é o hash da versão, e o Squirrel recusaria
      // toda atualização seguinte. Só no app; as peças de dentro ficam como estão.
      ...(file === opts.app && { requirements: `=designated => identifier "${build.appId}"` }),
    }),
  }
}

module.exports = (opts) => sign(opts.identity === '-' ? adHocOptions(opts) : opts)
module.exports.adHocOptions = adHocOptions
