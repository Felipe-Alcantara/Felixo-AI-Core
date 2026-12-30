const test = require('node:test')
const assert = require('node:assert/strict')
const { construirTemplateDoMenu } = require('./app-menu.cjs')
const { registerDefaultTheme, registerDefaultThemeShortcut } = require('./default-theme.cjs')

test('"Voltar ao tema padrão" funciona pelo menu e pela tecla, de qualquer janela, e só fala com a principal', () => {
  const enviados = []
  registerDefaultTheme({ getMainWindow: () => ({ isDestroyed: () => false, webContents: { send: (canal) => enviados.push(canal) } }) })

  const exibir = construirTemplateDoMenu({ plataforma: 'win32' }).find((menu) => menu.label === 'Exibir')
  const item = exibir.submenu.find((entrada) => entrada.label === 'Voltar ao tema padrão')
  assert.equal(item.accelerator, 'CmdOrCtrl+Alt+Shift+T')
  // A tecla é do `before-input-event`: registrada também no menu, ela dispararia duas vezes.
  assert.equal(item.registerAccelerator, false)
  item.click()
  assert.deepEqual(enviados, ['settings:reset-theme'])

  let ouvinte
  registerDefaultThemeShortcut({ webContents: { on: (_evento, fn) => { ouvinte = fn } } })
  const apertar = (input) => {
    let impedido = false
    ouvinte({ preventDefault: () => { impedido = true } }, { type: 'keyDown', code: 'KeyT', control: true, alt: true, shift: true, ...input })
    return impedido
  }
  assert.equal(apertar({}), true)
  assert.equal(apertar({ control: false, meta: true }), true)
  assert.equal(enviados.length, 3)
  // Segurar a tecla não repete; Ctrl+Shift+T continua sendo o modo texto.
  assert.equal(apertar({ isAutoRepeat: true }), true)
  assert.equal(apertar({ alt: false }), false)
  assert.equal(apertar({ type: 'keyUp' }), false)
  assert.equal(enviados.length, 3)
})
