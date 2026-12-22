/**
 * Faz um bloco do canvas poder ir para a mesa. O conteúdo é desenhado numa
 * caixa que só muda de lugar, sem remontar; o cartão continua no canvas dizendo
 * "Na mesa" (`NaMesa.tsx`).
 */
import { memo, useRef, type ComponentType } from 'react'
import type { NodeProps, NodeTypes } from '@xyflow/react'
import { useEstaNaMesa } from './bloco-na-mesa'
import { NaMesa } from './NaMesa'

export function comMesa(Bloco: ComponentType<NodeProps>) {
  // Todo bloco do canvas passa por aqui: fora da mesa, o custo é uma inscrição e duas caixas.
  function BlocoNaMesa(props: NodeProps) {
    const naMesa = useEstaNaMesa(props.id)
    const casaRef = useRef<HTMLDivElement>(null)
    const caixaRef = useRef<HTMLDivElement>(null)
    return (
      <>
        {/* A casa fica; a caixa vai ao painel e volta. Sem portal: o React liga mais de cem ouvintes em cada um. */}
        <div ref={casaRef} style={{ display: 'contents' }}>
          <div ref={caixaRef} style={{ display: 'contents' }}>
            <Bloco {...props} />
          </div>
        </div>
        {naMesa && <NaMesa id={props.id} type={props.type} corDaMoldura={props.data.frameColor} casaRef={casaRef} caixaRef={caixaRef} />}
      </>
    )
  }
  return memo(BlocoNaMesa)
}

/** O terminal vai para a gaveta pelo xterm e o grupo não vai; todos os outros blocos, por aqui. */
export function comMesaNosBlocos(tipos: NodeTypes): NodeTypes {
  return Object.fromEntries(
    Object.entries(tipos).map(([tipo, Bloco]) => [tipo, tipo === 'terminal' || tipo === 'group' ? Bloco : comMesa(Bloco)]),
  )
}
