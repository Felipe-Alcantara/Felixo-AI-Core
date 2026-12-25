import { useId, useState } from 'react'
import { Pencil, Plug, Plus, Trash2 } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { publicarSaudeDoMcp } from '../../hooks/useMcpSaude'
import { useMcpServers } from '../../hooks/useMcpServers'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { describeCliStatus, emptyMcpForm, formFromServer, mcpIdFromName, readMcpForm, type McpForm, type McpServer } from '../../services/mcp-servers'
import { McpCodexLogin } from './McpCodexLogin'
import { Context7Uso } from './Context7Uso'
import { McpImportList } from './McpImportList'
import { McpServerSaude } from './McpServerSaude'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import { ExitPresence } from '../../../shared/components/ExitPresence'

const CAMPO = 'felixo-control w-full text-xs'
const BOTAO = 'felixo-btn felixo-settings-btn'

/**
 * Cadastro de MCPs: um servidor guardado aqui é entregue aos agentes quando o
 * terminal abre e gravado na configuração das CLIs do login do sistema.
 */
export function McpServersSection() {
  const { servers, error, nasClis, save, remove, refresh } = useMcpServers()
  const [form, setForm] = useState<McpForm | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [consultando, setConsultando] = useState(false)
  const { t } = useI18n()

  async function consultarContas() {
    setConsultando(true)
    setProblem(null)
    try {
      const result = await window.felixo?.mcp?.accountHealth()
      if (result?.ok) publicarSaudeDoMcp({ contas: result.contas ?? [] })
      else setProblem(result?.message ?? translate('mcp.contas.erroConsultar'))
    } catch (failure) {
      setProblem(mensagemDeFalha(failure, translate('mcp.contas.erroConsultar')))
    } finally {
      setConsultando(false)
    }
  }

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
      setProblem(translate('mcp.servidores.jaExiste', { id: result.server.id }))
      return
    }
    setProblem(null)
    if (await save(result.server, result.secrets)) close()
  }

  function handleRemove(server: McpServer) {
    if (!window.confirm(translate('mcp.servidores.confirmarRemocao', { nome: server.nome }))) return
    void remove(server.id)
  }

  return (
    <section>
      <SettingsHeader
        icon={Plug}
        title={t('mcp.servidores.titulo')}
        action={
          !form && (
            <button type="button" onClick={() => setForm(emptyMcpForm())} className={`${BOTAO} felixo-settings-btn-primary`}>
              <Plus size={13} aria-hidden="true" /> {t('mcp.servidores.cadastrar')}
            </button>
          )
        }
      >
        {t('mcp.servidores.explica')}
      </SettingsHeader>
      <p data-tone="warn" className="felixo-settings-notice mt-3">
        {t('mcp.servidores.avisoClis')}
      </p>

      {servers.length === 0 ? (
        <p className="felixo-settings-notice mt-3 text-center">{t('mcp.servidores.vazio')}</p>
      ) : (
        <ul className="mt-3 space-y-1.5" aria-label={t('mcp.servidores.lista')}>
          {servers.map((server) => {
            const context7 = server.origem === 'catalogo:context7'
            // A chave do Context7 é opcional: sem ela não há o que cobrar, a linha do uso explica.
            const faltando = context7 ? [] : server.segredos.filter((nome) => !server.segredosConfigurados.includes(nome))
            return (
              <li key={server.id} className="flex items-start gap-2 felixo-settings-item">
                <span className="min-w-0 flex-1 text-xs text-zinc-300">
                  <span className="block font-medium break-words text-zinc-100">{server.nome}</span>
                  <span className="block break-all text-zinc-500">
                    {server.transporte === 'http' ? server.url : server.comando}
                    {server.emTodoAgente ? t('mcp.servidores.emTodo') : ''}
                  </span>
                  {faltando.length > 0 && (
                    <span className="block text-(--color-warning)">{t('mcp.servidores.semValor')} {faltando.join(', ')}</span>
                  )}
                  {describeCliStatus(nasClis[server.id]) && (
                    <span className="block text-zinc-500">{describeCliStatus(nasClis[server.id])}</span>
                  )}
                  <McpServerSaude server={server} />
                  {context7 && <Context7Uso key={server.segredosConfigurados.length} />}
                  {server.transporte === 'http' && !server.agentesSemSuporte?.includes('codex') && <McpCodexLogin server={server} />}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setForm(formFromServer(server))
                    setProblem(null)
                  }}
                  aria-label={t('mcp.servidores.editar', { nome: server.nome })}
                  title={t('mcp.editar')}
                  className="rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                >
                  <Pencil size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemove(server)}
                  aria-label={t('mcp.servidores.remover', { nome: server.nome })}
                  title={t('mcp.remover')}
                  className="rounded-sm p-1 text-(--color-error) hover:bg-red-500/10"
                >
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {servers.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" disabled={consultando} onClick={() => void consultarContas()} className={BOTAO}>
            {consultando ? t('mcp.contas.consultando') : t('mcp.contas.verEstado')}
          </button>
        </div>
      )}

      <ExitPresence>
        {form && <McpServerForm form={form} onChange={setForm} onCancel={close} onSave={() => void handleSave(form)} />}
      </ExitPresence>

      <McpImportList onImported={refresh} />

      {(problem ?? error) && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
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
  const { t } = useI18n()
  const id = useId()
  const set = (campos: Partial<McpForm>) => onChange({ ...form, ...campos })
  const campo = (chave: 'nome' | 'comando' | 'args' | 'env' | 'url' | 'cabecalhos' | 'dependencia', rotulo: string, dica: string, linhas = 1) => (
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
      className="felixo-settings-item felixo-anim-settings-in mt-3 space-y-3"
      aria-label={form.original ? t('mcp.form.editarNome', { nome: form.original.nome }) : t('mcp.servidores.cadastrar')}
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      {campo('nome', t('mcp.form.nome'), 'OBS Studio')}
      <p className="text-xs text-zinc-500">
        {t('mcp.form.identificador')} {form.original?.id ?? (mcpIdFromName(form.nome) || '—')}
      </p>
      <div>
        <span id={`${id}-tipo`} className="felixo-field-label">
          {t('mcp.form.comoFala')}
        </span>
        <FelixoSelect
          value={form.transporte}
          onChange={(value) => set({ transporte: value === 'http' ? 'http' : 'stdio' })}
          options={[
            { value: 'stdio', label: t('mcp.form.programa') },
            { value: 'http', label: t('mcp.form.enderecoHttp') },
          ]}
          menuLabel={t('mcp.form.tipo')}
          aria-label={t('mcp.form.comoFalaRotulo')}
        />
      </div>
      {form.transporte === 'stdio' ? (
        <>
          {campo('comando', t('mcp.form.comando'), t('mcp.form.comandoDica'))}
          {campo('args', t('mcp.form.args'), '--porta\n4455', 3)}
          {campo('env', t('mcp.form.env'), 'OBS_HOST=127.0.0.1', 2)}
        </>
      ) : (
        <>
          {campo('url', t('mcp.form.endereco'), 'https://exemplo.com/mcp')}
          {campo('cabecalhos', t('mcp.form.cabecalhos'), 'X-Origem: felixo', 2)}
          {campo('comando', t('mcp.form.comandoNoAr'), t('mcp.form.comandoNoArDica'))}
          {form.comando.trim() && (
            <>
              {campo('args', t('mcp.form.args'), '--porta\n8000', 3)}
              {campo('env', t('mcp.form.env'), 'PORTA=8000', 2)}
              <p className="text-xs text-zinc-500">
                {t('mcp.form.umProcesso')}
              </p>
            </>
          )}
          {campo('dependencia', t('mcp.form.dependencia'), 'http://127.0.0.1:9000/health')}
        </>
      )}

      <fieldset className="space-y-1">
        <legend className="felixo-field-label">
          {t(form.transporte === 'stdio' ? 'mcp.form.segredosVariaveis' : 'mcp.form.segredosCabecalhos')}
        </legend>
        {form.segredos.map((linha, indice) => {
          const trocar = (campos: Partial<typeof linha>) =>
            set({ segredos: form.segredos.map((item, i) => (i === indice ? { ...item, ...campos } : item)) })
          return (
            <div key={indice} className="flex items-center gap-1">
              <input
                value={linha.nome}
                onChange={(event) => trocar({ nome: event.target.value, guardado: false })}
                placeholder={t('mcp.form.nomeMaiusculo')}
                aria-label={t('mcp.form.nomeSegredo', { numero: indice + 1 })}
                spellCheck={false}
                className={`${CAMPO} min-w-0 flex-1`}
              />
              <input
                type="password"
                autoComplete="off"
                value={linha.valor}
                onChange={(event) => trocar({ valor: event.target.value })}
                placeholder={linha.guardado ? t('mcp.form.guardado') : t('mcp.form.valor')}
                aria-label={t('mcp.form.valorSegredo', { numero: indice + 1 })}
                className={`${CAMPO} min-w-0 flex-1`}
              />
              <button
                type="button"
                onClick={() => set({ segredos: form.segredos.filter((_, i) => i !== indice) })}
                aria-label={t('mcp.form.tirarSegredo', { numero: indice + 1 })}
                title={t('mcp.form.tirar')}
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
          <Plus size={11} aria-hidden="true" /> {t('mcp.form.segredo')}
        </button>
      </fieldset>

      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          checked={form.emTodoAgente}
          disabled={!!form.original?.aceite}
          onChange={(event) => set({ emTodoAgente: event.target.checked })}
          className="mt-0.5"
        />
        <span>
          {t('mcp.form.todoAgente')}
          {form.original?.aceite ? t('mcp.form.soQuemPede') : ''}
        </span>
      </label>

      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          checked={form.gravarNasClis}
          onChange={(event) => set({ gravarNasClis: event.target.checked })}
          className="mt-0.5"
        />
        <span>
          {t('mcp.form.gravarClis')}
          <span className="block text-xs text-zinc-500">
            {t('mcp.form.gravarClisAjuda')}
          </span>
        </span>
      </label>

      <div className="flex items-center gap-2">
        <button type="submit" className={`${BOTAO} felixo-settings-btn-primary`}>
          {t('mcp.form.salvar')}
        </button>
        <button type="button" onClick={onCancel} className={BOTAO}>
          {t('mcp.cancelar')}
        </button>
      </div>
    </form>
  )
}
