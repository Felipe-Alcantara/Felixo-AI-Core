'use strict'

/**
 * Cópia dos segredos no cofre do sistema (R3; decisão do Felipe, 10/12/2026): o arquivo cifrado de cada área
 * continua sendo o único lido. O cofre recebe uma cópia, para ser provado em uso real antes de assumir.
 * Nada aqui pode atrapalhar a operação da pessoa, e nenhum valor vai para o log.
 */
function createVaultMirror({ vault, log = () => {} }) {
  /** Leva ao cofre a diferença entre dois mapas `nome → segredo`. Só apaga nome que estava em `antes`. */
  function apply(area, antes, depois) {
    const tentar = (operacao) => {
      try {
        operacao()
      } catch (error) {
        log(`cofre (${area}): cópia falhou (${error?.code ?? 'erro'})`)
      }
    }

    tentar(() => {
      // Sem o chaveiro, a reserva só criaria mais um arquivo com o mesmo segredo.
      if (vault.status().modo !== 'nativo') return
      for (const [nome, valor] of Object.entries(depois)) {
        tentar(() => {
          if (vault.get(area, nome) !== valor) vault.set(area, nome, valor)
        })
      }
      for (const nome of Object.keys(antes)) {
        if (!(nome in depois)) tentar(() => vault.delete(area, nome))
      }
    })
  }

  return { apply }
}

/**
 * O que o tópico Privacidade mostra (`vault:status`): se a cópia está ligada, em que cofre e quantas chaves por
 * área. Nunca nomes nem valores; de um erro, só o código (a mensagem pode trazer caminho da máquina).
 * `vault` nulo = cópia desligada nesta instalação, e o cofre nem é aberto.
 */
function resumoDoCofre(vault) {
  if (!vault) return { copia: false }
  try {
    const { modo, disponivel, areas } = vault.status()
    return { copia: true, modo, disponivel: disponivel !== false, areas: areas ?? null }
  } catch (error) {
    return { copia: true, modo: null, disponivel: false, areas: null, erro: error?.code ?? 'VAULT_INTERNO' }
  }
}

module.exports = { createVaultMirror, resumoDoCofre }
