import { expect, it } from 'vitest'
import { codigoComTextos } from './codigo-com-textos'

it('põe o texto do catálogo no lugar da chave, no atributo, na string e com parâmetro', () => {
  expect(codigoComTextos(`<b title={t('idioma.rotulo')}>`)).toContain('<b title="Idioma">')
  expect(codigoComTextos(`setError(translate('autostart.erroLer'))`)).toContain(`setError('Não foi possível ler a preferência de autostart.')`)
  expect(codigoComTextos(`t('chave.que.nao.existe')`)).toContain(`t('chave.que.nao.existe')`)
})
