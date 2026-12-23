/**
 * Regra do projeto: texto de tela vem do catálogo (`src/features/i18n/areas/`), não do componente.
 * Marca, comando e termo igual nos dois idiomas ficam na lista; frase nova, não.
 */
const ATRIBUTOS = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'title', 'placeholder', 'alt', 'label', 'description'])
const IGUAIS_NOS_DOIS = [
  'Felixo AI Core', 'Excalidraw Embedded Content', 'Picture-in-picture', 'Source Control', 'System Design', 'Shift + Enter', 'Django REST',
  'QA Logger', 'Codex CLI', 'GitHub.com', 'Diff stat', 'Fetch All', 'AI Core', 'GitHub', 'Felixo', 'Superprompt', 'Scratchpad', 'Workspace',
  'Interface', 'Terminal', 'Markdown', 'Explorer', 'Unstage', 'Plugins', 'Presets', 'Prompts', 'Preset', 'Prompt', 'Skills', 'Effort', 'Status', 'Branch',
  'Commit', 'Canvas', 'Delete', 'Stage', 'Login', 'Chat', 'Code', 'Fast', 'Yolo', 'Zoom', 'Pull', 'Push', 'docs', 'runs', 'Run', 'CLI', 'MCP', 'Esc', 'est.', 'ID', 'Online', 'skill(s)', 'MCP(s)',
]
const iguais = new RegExp(IGUAIS_NOS_DOIS.map((termo) => `(?<![\\wÀ-ú])${termo.replace(/[.+*?()]/g, '\\$&')}(?![\\wÀ-ú])`).join('|'), 'gi')

/** Sobra alguma palavra depois de tirar endereço, chave de exemplo e os termos iguais nos dois idiomas? */
const temFrase = (texto) => /[A-Za-zÀ-ú]{2,}/.test(texto.replace(/https?:\S+|\bsk-\S*|\{\{\w+\}\}/g, '').replace(iguais, ''))

const textoDe = (no) => (no?.type === 'Literal' && typeof no.value === 'string' ? no.value : no?.type === 'TemplateElement' ? no.value.raw : '')

export default {
  rules: {
    'sem-texto-fixo': {
      meta: { type: 'problem', schema: [], messages: { fixo: 'Texto fixo na tela: use t() com uma chave de src/features/i18n/areas/ ("{{texto}}").' } },
      create(contexto) {
        const conferir = (no, texto) => {
          if (temFrase(texto)) contexto.report({ node: no, messageId: 'fixo', data: { texto: texto.trim().slice(0, 60) } })
        }
        /** Os textos que uma expressão pode mostrar: ela mesma, os dois lados de um ternário ou de um `&&`, e o template. */
        const expressao = (no) => {
          if (!no) return
          if (no.type === 'ConditionalExpression') [no.consequent, no.alternate].forEach(expressao)
          else if (no.type === 'LogicalExpression') expressao(no.right)
          else if (no.type === 'TemplateLiteral') no.quasis.forEach((parte) => conferir(parte, textoDe(parte)))
          else conferir(no, textoDe(no))
        }
        const dentroDeCode = (no) => no.parent?.type === 'JSXElement' && no.parent.openingElement.name.name === 'code'
        return {
          JSXText: (no) => { if (!dentroDeCode(no)) conferir(no, no.value) },
          JSXAttribute(no) {
            if (ATRIBUTOS.has(no.name.name)) expressao(no.value?.type === 'JSXExpressionContainer' ? no.value.expression : no.value)
          },
          JSXExpressionContainer(no) {
            if (['JSXElement', 'JSXFragment'].includes(no.parent.type)) expressao(no.expression)
          },
        }
      },
    },
    'sem-texto-congelado': {
      meta: { type: 'problem', schema: [], messages: { congelado: 'translate() no carregamento do arquivo congela o idioma da abertura: guarde a chave e traduza na hora de mostrar.' } },
      create: (contexto) => ({
        "CallExpression[callee.name='translate']"(no) {
          for (let pai = no.parent; pai; pai = pai.parent) if (/Function/.test(pai.type)) return
          contexto.report({ node: no, messageId: 'congelado' })
        },
      }),
    },
  },
}
