import { useId, useState } from 'react'
import { Pencil, Plug, Plus, Trash2 } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { useMcpServers } from '../../hooks/useMcpServers'
import { describeCliStatus, emptyMcpForm, formFromServer, mcpIdFromName, readMcpForm, type McpForm, type McpServer } from '../../services/mcp-servers'
import { McpCodexLogin } from './McpCodexLogin'
import { McpImportList } from './McpImportList'

const CAMPO = 'felixo-control w-full text-xs'
const BOTAO = 'felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]'

/**
 * Cadastro de MCPs: um servidor guardado aqui é entregue aos agentes quando o
 * terminal abre e gravado na configuração das CLIs do login do sistema.
 */
export function McpServersSection() {
  const { servers, error, nasClis, save, remove, refresh } = useMcpServers()
  const [form, setForm] = useState<McpForm | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const close = () => {
    setForm(null)
    setProblem(null)
  }

  async function handleSave(current: McpForm) {
    const result = readMcpForm(current)
    if (!result.ok) {
      setProblem(result.message)
      return
    }
    if (!current.original && servers.some((server) => server.id === result.server.id)) {
      setProblem(`Já existe um MCP com o identificador "${result.server.id}".`)
      return
    }
    setProblem(null)
    if (await save(result.server, result.secrets)) close()
  }

  function handleRemove(server: McpServer) {
    if (!window.confirm(`Remover o MCP "${server.nome}"? Os segredos dele são apagados do cofre, e o app tira das CLIs o que gravou.`)) return
    void remove(server.id)
  }

  return (
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
        <Plug size={14} aria-hidden="true" />
        MCPs dos agentes
      </div>
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
        Um MCP cadastrado aqui chega ao Claude, ao Codex e ao Gemini quando o terminal abre, em qualquer
        conta. O Gemini só o liga em pasta que ele considera confiável. O agente recebe todas as ferramentas
        dele: no modo sem confirmação, ele as usa sem perguntar.
      </p>
      <p className="mt-1 text-xs leading-relaxed text-amber-300/90">
        Só os marcados em “Também gravar nas CLIs do sistema” vão ainda para a configuração do Claude, do
        Codex e do Gemini do login do sistema, para valer em terminal comum: ali as senhas ficam em texto, e
        todo agente desse login os enxerga. Desmarcar ou remover aqui tira o que o app gravou.
      </p>

      {servers.length === 0 ? (
        <p className="mt-2 text-[11px] text-zinc-500">Nenhum MCP cadastrado.</p>
      ) : (
        <ul className="mt-2 space-y-1" aria-label="MCPs cadastrados">
          {servers.map((server) => {
            const faltando = server.segredos.filter((nome) => !server.segredosConfigurados.includes(nome))
            return (
              <li key={server.id} className="flex items-start gap-2 rounded-lg border border-white/8 px-2 py-1.5">
                <span className="min-w-0 flex-1 text-[11px] text-zinc-300">
                  <span className="block break-words">{server.nome}</span>
                  <span className="block break-all text-zinc-500">
                    {server.transporte === 'http' ? server.url : server.comando}
                    {server.emTodoAgente ? ' · em todo agente' : ''}
                  </span>
                  {faltando.length > 0 && (
                    <span className="block text-amber-300/90">Sem valor: {faltando.join(', ')}</span>
                  )}
                  {describeCliStatus(nasClis[server.id]) && (
                    <span className="block text-zinc-500">{describeCliStatus(nasClis[server.id])}</span>
                  )}
                  {server.transporte === 'http' && <McpCodexLogin server={server} />}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setForm(formFromServer(server))
                    setProblem(null)
                  }}
                  aria-label={`Editar o MCP ${server.nome}`}
                  title="Editar"
                  className="rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                >
                  <Pencil size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemove(server)}
                  aria-label={`Remover o MCP ${server.nome}`}
                  title="Remover"
                  className="rounded-sm p-1 text-red-300 hover:bg-red-500/10"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {form ? (
        <McpServerForm form={form} onChange={setForm} onCancel={close} onSave={() => void handleSave(form)} />
      ) : (
        <button type="button" onClick={() => setForm(emptyMcpForm())} className={`${BOTAO} mt-2`}>
          <Plus size={11} aria-hidden="true" /> Cadastrar MCP
        </button>
      )}

      <McpImportList onImported={refresh} />

      {(problem ?? error) && (
        <p role="alert" className="mt-2 text-[11px] text-red-300">
          {problem ?? error}
        </p>
      )}
    </section>
  )
}

type FormProps = {
  form: McpForm
  onChange: (form: McpForm) => void
  onSave: () => void
  onCancel: () => void
}

function McpServerForm({ form, onChange, onSave, onCancel }: FormProps) {
  const id = useId()
  const set = (campos: Partial<McpForm>) => onChange({ ...form, ...campos })
  const campo = (chave: 'nome' | 'comando' | 'args' | 'env' | 'url' | 'cabecalhos', rotulo: string, dica: string, linhas = 1) => (
    <div>
      <label htmlFor={`${id}-${chave}`} className="felixo-field-label">
        {rotulo}
      </label>
      {linhas > 1 ? (
        <textarea
          id={`${id}-${chave}`}
          rows={linhas}
          value={form[chave]}
          onChange={(event) => set({ [chave]: event.target.value })}
          placeholder={dica}
          spellCheck={false}
          className={`${CAMPO} resize-y`}
        />
      ) : (
        <input
          id={`${id}-${chave}`}
          value={form[chave]}
          onChange={(event) => set({ [chave]: event.target.value })}
          placeholder={dica}
          spellCheck={false}
          className={CAMPO}
        />
      )}
    </div>
  )

  return (
    <form
      className="mt-3 space-y-2 rounded-lg border border-white/10 p-2"
      aria-label={form.original ? `Editar ${form.original.nome}` : 'Cadastrar MCP'}
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      {campo('nome', 'Nome', 'OBS Studio')}
      <p className="text-[11px] text-zinc-500">
        Identificador nos agentes: {form.original?.id ?? (mcpIdFromName(form.nome) || '—')}
      </p>
      <div>
        <span id={`${id}-tipo`} className="felixo-field-label">
          Como o agente fala com ele
        </span>
        <FelixoSelect
          value={form.transporte}
          onChange={(value) => set({ transporte: value === 'http' ? 'http' : 'stdio' })}
          options={[
            { value: 'stdio', label: 'Programa neste computador' },
            { value: 'http', label: 'Endereço (http)' },
          ]}
          menuLabel="Tipo de MCP"
          aria-label="Como o agente fala com o MCP"
        />
      </div>
      {form.transporte === 'stdio' ? (
        <>
          {campo('comando', 'Comando', 'caminho do programa ou nome no PATH')}
          {campo('args', 'Argumentos (um por linha)', '--porta\n4455', 3)}
          {campo('env', 'Variáveis (NOME=valor, uma por linha)', 'OBS_HOST=127.0.0.1', 2)}
        </>
      ) : (
        <>
          {campo('url', 'Endereço', 'https://exemplo.com/mcp')}
          {campo('cabecalhos', 'Cabeçalhos (Nome: valor, um por linha)', 'X-Origem: felixo', 2)}
        </>
      )}

      <fieldset className="space-y-1">
        <legend className="felixo-field-label">
          Segredos ({form.transporte === 'stdio' ? 'variáveis' : 'cabeçalhos'} guardados no cofre)
        </legend>
        {form.segredos.map((linha, indice) => {
          const trocar = (campos: Partial<typeof linha>) =>
            set({ segredos: form.segredos.map((item, i) => (i === indice ? { ...item, ...campos } : item)) })
          return (
            <div key={indice} className="flex items-center gap-1">
              <input
                value={linha.nome}
                onChange={(event) => trocar({ nome: event.target.value, guardado: false })}
                placeholder="NOME"
                aria-label={`Nome do segredo ${indice + 1}`}
                spellCheck={false}
                className={`${CAMPO} min-w-0 flex-1`}
              />
              <input
                type="password"
                autoComplete="off"
                value={linha.valor}
                onChange={(event) => trocar({ valor: event.target.value })}
                placeholder={linha.guardado ? 'guardado (vazio mantém)' : 'valor'}
                aria-label={`Valor do segredo ${indice + 1}`}
                className={`${CAMPO} min-w-0 flex-1`}
              />
              <button
                type="button"
                onClick={() => set({ segredos: form.segredos.filter((_, i) => i !== indice) })}
                aria-label={`Tirar o segredo ${indice + 1}`}
                title="Tirar"
                className="rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
              >
                <Trash2 size={11} aria-hidden="true" />
              </button>
            </div>
          )
        })}
        <button
          type="button"
          onClick={() => set({ segredos: [...form.segredos, { nome: '', valor: '', guardado: false }] })}
          className={BOTAO}
        >
          <Plus size={11} aria-hidden="true" /> Segredo
        </button>
      </fieldset>

      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          checked={form.emTodoAgente}
          onChange={(event) => set({ emTodoAgente: event.target.checked })}
          className="mt-0.5"
        />
        <span>Entregar a todo agente (Claude, Codex e Gemini), sem precisar escolher</span>
      </label>

      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          checked={form.gravarNasClis}
          onChange={(event) => set({ gravarNasClis: event.target.checked })}
          className="mt-0.5"
        />
        <span>
          Também gravar nas CLIs do sistema
          <span className="block text-[11px] text-zinc-500">
            Para o MCP existir num terminal comum, fora do app. As senhas ficam em texto nos arquivos das CLIs.
          </span>
        </span>
      </label>

      <div className="flex items-center gap-2">
        <button type="submit" className={BOTAO}>
          Salvar MCP
        </button>
        <button type="button" onClick={onCancel} className={BOTAO}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
