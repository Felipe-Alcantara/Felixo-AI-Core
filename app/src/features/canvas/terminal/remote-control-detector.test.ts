import { describe, expect, it } from 'vitest'
import { readRemoteControlState } from './remote-control-detector'

const URL = 'https://claude.ai/code/session_012aaaBBBcccDDDeeeFFF000'
const ACTIVE = `/remote-control is active · Continue here, on your phone, or at ${URL}`

function read(lines: string[], cols = 160, rows = lines.length) {
  return readRemoteControlState(
    { cols, length: lines.length, row: (index) => (index < 0 || index >= lines.length ? null : { text: lines[index] }) },
    rows,
  )
}

describe('readRemoteControlState', () => {
  it('acha o link no aviso de ativo, na mesma linha, na seguinte ou cortado na margem', () => {
    expect(read([`  ⎿  ${ACTIVE}`])).toBe(URL)
    expect(read(['/remote-control is active · Continue here, on your phone, or at', `  ${URL}`, '> '])).toBe(URL)
    expect(read([`New /remote-control session is active · Continue here, on your phone, or at ${URL}`])).toBe(URL)
    // 40 colunas: o endereço é partido e a continuação vem com o recuo da TUI.
    expect(read(['/remote-control is active · Continue at', URL.slice(0, 40), `  ${URL.slice(40)}`], 40)).toBe(URL)
  })

  it('vale o último aviso: queda e recusa apagam o link, e a reconexão traz o novo', () => {
    const fall = 'Remote Control disconnected — could not reach the Remote Control server'
    expect(read([ACTIVE, fall])).toBeNull()
    expect(read(['Remote Control requires claude.ai subscription auth.'])).toBeNull()
    expect(read([fall, ACTIVE.replace(URL, `${URL}9`)])).toBe(`${URL}9`)
  })

  it('ignora a frase citada em código ou conversa e links soltos de sessão', () => {
    expect(read([`  12 +  const ACTIVE = '${ACTIVE}'`, `O aviso "${ACTIVE}" apareceu`])).toBeUndefined()
    expect(read([`    Claude-Session: ${URL}`, 'o Remote Control failed ontem'])).toBeUndefined()
    expect(read([`/remote-control is active · https://claude.ai.evil.example/code/session_abc`])).toBeUndefined()
  })

  it('só olha as últimas linhas pedidas', () => {
    expect(read([ACTIVE, 'a', 'b'], 160, 2)).toBeUndefined()
  })
})
