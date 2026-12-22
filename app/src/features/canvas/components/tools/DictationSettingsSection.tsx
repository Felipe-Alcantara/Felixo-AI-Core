import { useEffect, useReducer, useState } from 'react'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { Mic } from 'lucide-react'
import { SettingsHeader, ShortcutKeys } from '../../../settings/SettingsSection'
import { useDictationShortcut } from '../../hooks/useDictationShortcut'
import { openSettings } from '../../../settings/settings-events'
import {
  CLOUD_ENDPOINT_SUGGESTION,
  LOCAL_SERVER_SUGGESTION,
  describeDictationCost,
  describeMicrophoneStatus,
  formatShortcut,
  isLoopbackEndpoint,
} from '../../services/dictation'
import { costConsent, dictationCostConsentKey } from '../../services/usage-cost-consent'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { AdvancedOptions } from '../../../settings/topicos/comum'

type Config = { baseUrl: string; model: string; language: string; keyConfigured: boolean; keyRequired: boolean }

const CAMPO = 'felixo-control w-full text-sm'
const ROTULO = 'felixo-field-label'

// A API aceita qualquer código ISO-639-1; a lista traz os comuns e o salvo, se for outro.
const IDIOMAS: readonly FelixoSelectOption[] = [
  { value: '', label: 'Automático (detecta pela fala)' },
  ...[['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['de', 'Alemão'], ['it', 'Italiano'], ['ja', 'Japonês'], ['zh', 'Chinês']].map(
    ([value, nome]) => ({ value, label: `${nome} (${value})` }),
  ),
]

function opcoesDeIdioma(salvo: string): readonly FelixoSelectOption[] {
  return IDIOMAS.some((opcao) => opcao.value === salvo) ? IDIOMAS : [...IDIOMAS, { value: salvo, label: salvo }]
}

/**
 * Ditado por voz: você fala, o áudio é transcrito por uma API compatível com a
 * da OpenAI e o texto entra na linha de entrada do terminal aberto — sem ser
 * enviado. A chave fica cifrada no processo principal; esta tela só sabe SE
 * ela existe.
 */
export function DictationSettingsSection() {
  const platform = window.felixo?.platform ?? 'linux'
  const speech = window.felixo?.speech
  const { shortcut } = useDictationShortcut()
  const [config, setConfig] = useState<Config | null>(null)
  const [keyDraft, setKeyDraft] = useState('')
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [micStatus, setMicStatus] = useState<string | undefined>()
  const [, redraw] = useReducer((count: number) => count + 1, 0)

  useEffect(() => {
    void resultadoDeIpc(() => speech?.getConfig(), 'Não foi possível ler as configurações do ditado.').then((outcome) => {
      if (outcome.ok && outcome.value.config) setConfig(outcome.value.config)
      // Sem a configuração os campos não aceitam digitação e "Salvar" não faria nada: a tela diz por quê.
      else setMessage({ tone: 'error', text: outcome.ok ? 'Não foi possível ler as configurações do ditado.' : outcome.message })
    })
    void speech?.getMicrophoneStatus().then((result) => {
      if (result?.ok) setMicStatus(result.status)
    })
  }, [speech])

  // Captura o próximo atalho digitado; Esc cancela.
  if (!speech) {
    return <p className="text-[11px] text-zinc-500">O ditado por voz só está disponível no aplicativo.</p>
  }

  async function saveConfig() {
    if (!config) return
    const result = await speech!.saveConfig({ baseUrl: config.baseUrl, model: config.model, language: config.language })
    if (result?.ok && result.config) {
      setConfig(result.config)
      setMessage({ tone: 'ok', text: 'Configuração salva.' })
    } else {
      setMessage({ tone: 'error', text: result?.message ?? 'Não foi possível salvar.' })
    }
  }

  async function saveKey() {
    const result = await speech!.setKey(keyDraft)
    if (!result?.ok) return setMessage({ tone: 'error', text: result?.message ?? 'Não foi possível guardar a chave.' })
    setKeyDraft('')
    setConfig((current) => (current ? { ...current, keyConfigured: true } : current))
    setMessage({ tone: 'ok', text: 'Chave guardada com criptografia do sistema.' })
  }

  async function clearKey() {
    const cleared = await resultadoDeIpc(() => speech?.clearKey(), 'Não foi possível remover a chave guardada.')
    // "Chave removida" só se o main confirmou: a chave continuava guardada e a tela dizia o contrário.
    if (!cleared.ok) return setMessage({ tone: 'error', text: cleared.message })
    setConfig((current) => (current ? { ...current, keyConfigured: false } : current))
    setMessage({ tone: 'ok', text: 'Chave removida.' })
  }

  async function allowMic() {
    const asked = await resultadoDeIpc(() => speech?.requestMicrophone(), 'Não foi possível pedir acesso ao microfone.')
    if (asked.ok) setMicStatus(asked.value.status)
    else setMessage({ tone: 'error', text: asked.message })
  }

  const blocked = describeMicrophoneStatus(micStatus, platform)
  // O modo sai do endereço (mesma regra do processo principal): servidor local
  // é o que dispensa a chave e mantém o áudio nesta máquina.
  const local = isLoopbackEndpoint(config?.baseUrl)
  const costKey = config ? dictationCostConsentKey(config.baseUrl, config.model) : ''
  const costRemembered = Boolean(costKey) && costConsent.has(costKey)

  function forgetCost() {
    costConsent.forget(costKey)
    // A escolha mora no costConsent, fora do estado do React: redesenha à mão.
    redraw()
  }

  // Rádio grava ao mudar: o endereço e o Salvar moram nas opções avançadas, e a troca não pode depender deles.
  async function chooseEngine(nextLocal: boolean) {
    if (nextLocal === local || !config) return
    const baseUrl = nextLocal ? LOCAL_SERVER_SUGGESTION : CLOUD_ENDPOINT_SUGGESTION
    const result = await speech!.saveConfig({ baseUrl, model: config.model, language: config.language })
    if (!result?.ok || !result.config) {
      return setMessage({ tone: 'error', text: result?.message ?? 'Não foi possível trocar o motor.' })
    }
    setConfig(result.config)
    setMessage({ tone: 'ok', text: 'Motor salvo. O endereço pode ser ajustado nas opções avançadas.' })
  }

  return (
    <section>
      <SettingsHeader icon={Mic} title="Ditado por voz">
        Aperte o atalho, fale, aperte de novo: o texto entra na linha de entrada do terminal aberto e{' '}
        <strong>não é enviado sozinho</strong>.
      </SettingsHeader>

      <fieldset className="mt-4">
        <legend className={ROTULO}>Motor de transcrição</legend>
        <div className="grid gap-2 md:grid-cols-2">
          <label className="felixo-settings-item felixo-settings-choice">
            <span className="flex items-center gap-2 text-xs font-medium text-zinc-100">
              <input type="radio" name="dictation-engine" checked={!local} onChange={() => void chooseEngine(false)} />
              Nuvem (API com chave)
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-zinc-400">
              Precisa de internet: o áudio sai do computador e vai para uma API compatível com a da OpenAI.
            </span>
          </label>
          <label className="felixo-settings-item felixo-settings-choice">
            <span className="flex items-center gap-2 text-xs font-medium text-zinc-100">
              <input type="radio" name="dictation-engine" checked={local} onChange={() => void chooseEngine(true)} />
              Servidor local (sem chave)
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-zinc-400">
              O áudio não sai desta máquina. Você precisa rodar aqui um servidor de transcrição com a rota
              /v1/audio/transcriptions (por exemplo, o faster-whisper). Veja o guia do usuário, seção Ditado por voz.
            </span>
          </label>
        </div>
      </fieldset>

      {message && (
        <p role="status" data-tone={message.tone} className="felixo-settings-notice felixo-anim-settings-in mt-3">
          {message.text}
        </p>
      )}

      {!local && (
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label htmlFor="dictation-key" className={`${ROTULO} basis-full`}>Chave da API de transcrição</label>
        <input
          id="dictation-key"
          type="password"
          autoComplete="off"
          value={keyDraft}
          onChange={(event) => setKeyDraft(event.target.value)}
          placeholder={config?.keyConfigured ? 'Chave já configurada (digite para trocar)' : 'sk-…'}
          className={`${CAMPO} min-w-40 flex-1`}
        />
        <button type="button" onClick={() => void saveKey()} disabled={!keyDraft.trim()} className="felixo-btn felixo-settings-btn">
          Guardar
        </button>
        {config?.keyConfigured && (
          <button type="button" onClick={() => void clearKey()} className="felixo-btn felixo-settings-btn felixo-settings-btn-danger">
            Remover
          </button>
        )}
      </div>
      )}

      <div className="mt-4 grid gap-2 md:grid-cols-2">
        <div className="felixo-settings-item">
          <p className={ROTULO}>Atalho</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ShortcutKeys shortcut={formatShortcut(shortcut, platform)} />
            <button type="button" onClick={() => openSettings('atalhos', 'atalhos-configuraveis')} className="felixo-btn felixo-settings-btn">
              Mudar em Atalhos
            </button>
          </div>
        </div>
        <div className="felixo-settings-item">
          <p className={ROTULO}>Microfone</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-300">
              {micStatus === 'granted' && 'Acesso permitido pelo sistema.'}
              {micStatus === 'not-determined' && 'O sistema ainda não perguntou. Ele pergunta na primeira gravação.'}
              {blocked}
              {(micStatus === 'unknown' || !micStatus) && 'Este sistema não informa o estado; a permissão é pedida ao gravar.'}
            </p>
            <button type="button" onClick={() => void allowMic()} className="felixo-btn felixo-settings-btn">
              Verificar/permitir microfone
            </button>
          </div>
        </div>
        {!local && config && (
          <div className="felixo-settings-item md:col-span-2">
            <p className={ROTULO}>Custo</p>
            <p className="text-xs leading-relaxed text-zinc-300" data-dictation-cost>
              {describeDictationCost(config)}{' '}
              {costRemembered ? (
                <>
                  Sem confirmação antes de gravar.{' '}
                  <button type="button" onClick={forgetCost} className="font-medium text-zinc-100 underline decoration-dotted underline-offset-2">
                    Voltar a perguntar
                  </button>
                </>
              ) : (
                'O ditado pede confirmação antes de gravar.'
              )}
            </p>
          </div>
        )}
      </div>

      <div className="mt-3">
        <AdvancedOptions>
          <div>
            <label htmlFor="dictation-url" className={ROTULO}>Endereço da API</label>
            <input
              id="dictation-url"
              value={config?.baseUrl ?? ''}
              onChange={(event) => setConfig((current) => (current ? { ...current, baseUrl: event.target.value } : current))}
              placeholder="https://api.openai.com/v1"
              className={`${CAMPO} mb-1`}
            />
            <p className="text-xs text-zinc-500">
              {local
                ? 'Endereço desta máquina: nenhuma chave é enviada.'
                : 'Só https (ou http em localhost) recebe a chave e o áudio.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-40 flex-1">
              <label htmlFor="dictation-model" className={ROTULO}>Modelo</label>
              <input id="dictation-model" value={config?.model ?? ''} onChange={(event) => setConfig((current) => (current ? { ...current, model: event.target.value } : current))} className={CAMPO} />
            </div>
            <div className="w-44">
              <label htmlFor="dictation-lang" className={ROTULO}>Idioma</label>
              <FelixoSelect
                id="dictation-lang"
                aria-label="Idioma do ditado"
                value={config?.language ?? ''}
                options={opcoesDeIdioma(config?.language ?? '')}
                onChange={(language) => setConfig((current) => (current ? { ...current, language } : current))}
                disabled={!config}
              />
            </div>
          </div>
          <button type="button" onClick={() => void saveConfig()} className="felixo-btn felixo-settings-btn self-start">
            Salvar endereço, modelo e idioma
          </button>
        </AdvancedOptions>
      </div>
    </section>
  )
}
