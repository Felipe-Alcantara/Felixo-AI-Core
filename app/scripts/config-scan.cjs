#!/usr/bin/env node
'use strict'
/*
 * config-scan: resumo por arquivo de tudo que toca configuração/estado persistente.
 * Serve para medir o antes e o depois de uma refatoração das configurações.
 * Uso:  node scripts/config-scan.cjs [pasta do app=a deste script] [pastaDeSaida]
 * Imprime o resumo e a conferência contra uma busca crua; com pastaDeSaida, grava
 * também config-scan.md e config-scan.json nela. Sem dependências; só lê o código.
 * Heurística por regex sobre o texto SEM comentários (strings preservadas, linhas intactas).
 */
const fs = require('fs')
const path = require('path')

const SCAN_DIRS = ['src', 'electron']
const SKIP_DIRS = new Set(['node_modules', 'dist', '__fixtures__', 'inventory'])
const EXT = /\.[cm]?[jt]sx?$/
const TEST_FILE = /\.(?:test|spec)\./

// ---------- tokenizer mínimo: apaga comentários, preserva strings e quebras de linha ----------
function skipStr(s, i) {
  const q = s[i]
  let j = i + 1
  while (j < s.length) {
    const c = s[j]
    if (c === '\\') { j += 2; continue }
    if (c === '\n') return j // string não atravessa linha: texto JSX com apóstrofo não engole o arquivo
    if (c === q) return j + 1
    j++
  }
  return j
}
function skipTpl(s, i) {
  let j = i + 1
  while (j < s.length) {
    const c = s[j]
    if (c === '\\') { j += 2; continue }
    if (c === '`') return j + 1
    if (c === '$' && s[j + 1] === '{') {
      let d = 1
      j += 2
      while (j < s.length && d > 0) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++ }
      continue
    }
    j++
  }
  return j
}
const REGEX_PREV = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^'])
const REGEX_KW = new Set(['return', 'typeof', 'case', 'delete', 'void', 'throw', 'in', 'of', 'new', 'else', 'do', 'yield', 'await'])
function stripComments(s) {
  const n = s.length
  const out = s.split('')
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ' }
  let prev = ''
  let word = ''
  function tpl(i) {
    let j = i + 1
    while (j < n) {
      const c = s[j]
      if (c === '\\') { j += 2; continue }
      if (c === '`') return j + 1
      if (c === '$' && s[j + 1] === '{') { j = code(j + 2, true); continue }
      j++
    }
    return j
  }
  function code(i, nested) {
    let depth = 0
    while (i < n) {
      const c = s[i]
      const d = s[i + 1]
      if (c === '/' && d === '/') { let j = s.indexOf('\n', i); if (j < 0) j = n; blank(i, j); i = j; continue }
      if (c === '/' && d === '*') { let j = s.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; blank(i, j); i = j; continue }
      if (c === '"' || c === "'") { i = skipStr(s, i); prev = 'a'; word = ''; continue }
      if (c === '`') { i = tpl(i); prev = 'a'; word = ''; continue }
      if (c === '/') {
        if (REGEX_PREV.has(prev) || REGEX_KW.has(word)) {
          let j = i + 1
          let inClass = false
          while (j < n) {
            const ch = s[j]
            if (ch === '\n') { j = -1; break }
            if (ch === '\\') { j += 2; continue }
            if (ch === '[') inClass = true
            else if (ch === ']') inClass = false
            else if (ch === '/' && !inClass) break
            j++
          }
          if (j > 0 && j < n && s[j] === '/') {
            j++
            while (/[a-z]/i.test(s[j] || '')) j++
            i = j; prev = 'a'; word = ''
            continue
          }
        }
        prev = '/'; word = ''; i++
        continue
      }
      if (/[\w$]/.test(c)) {
        let j = i
        while (j < n && /[\w$]/.test(s[j])) j++
        word = s.slice(i, j); prev = 'a'; i = j
        continue
      }
      if (c === '{') depth++
      else if (c === '}') { if (nested && depth === 0) return i + 1; depth-- }
      if (!/\s/.test(c)) { prev = c; word = '' }
      i++
    }
    return i
  }
  code(0, false)
  return out.join('')
}

// argumentos de uma chamada (nível 0); i = índice logo após o '('. Serve também para lista de parâmetros.
function splitArgs(code, i) {
  const args = []
  let depth = 0
  let j = i
  let from = i
  while (j < code.length) {
    const c = code[j]
    if (c === '"' || c === "'") { j = skipStr(code, j); continue }
    if (c === '`') { j = skipTpl(code, j); continue }
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) { if (depth === 0) break; depth-- }
    else if (c === ',' && depth === 0) { args.push(code.slice(from, j).trim()); from = j + 1 }
    j++
  }
  args.push(code.slice(from, j).trim())
  return args
}
const firstArg = (code, i) => splitArgs(code, i)[0]

// função que declara `ident` como parâmetro, a mais próxima antes de `off`: { name, idx } ou null
function traceParam(code, off, ident) {
  const re = /(?:\bfunction\s+([\w$]+)\s*\(|(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\s*)?\()/g
  let last = null
  for (const m of code.slice(0, off).matchAll(re)) {
    const idx = splitArgs(code, m.index + m[0].length).findIndex((p) => p.replace(/[:=?].*$/s, '').trim() === ident)
    if (idx >= 0) last = { name: m[1] || m[2], idx }
  }
  return last
}
// valores resolvidos do argumento idx nas chamadas de `helper(...)` (fora da declaração)
function callArgs(code, helper, idx, local, global, lineOf, all) {
  const out = []
  const re = new RegExp(`(?<![\\w$.])${helper.replace(/\$/g, '\\$')}\\s*\\(`, 'g')
  for (const m of code.matchAll(re)) {
    if (/\bfunction\s+$/.test(code.slice(Math.max(0, m.index - 12), m.index))) continue
    const a = splitArgs(code, m.index + m[0].length)[idx]
    if (a === undefined) continue
    const r = resolveArg(a, local, global)
    if (all || r.kind === 'literal' || r.kind.startsWith('const')) out.push({ line: lineOf(m.index), off: m.index, r })
  }
  return out
}

// ---------- utilidades ----------
function walk(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), acc) }
    else if (EXT.test(e.name) && !TEST_FILE.test(e.name)) acc.push(path.join(dir, e.name))
  }
  return acc
}
function lineIndex(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return (off) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= off) lo = m; else hi = m - 1 } return lo + 1 }
}
const CONST_RE = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(['"`])((?:\\.|(?!\2|\$\{)[^\\\n])*)\2\s*(?:as const)?\s*(?:[;,\n]|$)/g
function collectConsts(code) {
  const m = new Map()
  for (const x of code.matchAll(CONST_RE)) m.set(x[1], x[3])
  return m
}
function resolveArg(expr, local, global) {
  let m = /^(['"])((?:\\.|(?!\1)[^\\])*)\1$/.exec(expr) || /^(`)((?:\\.|[^\\`$]|\$(?!\{))*)`$/.exec(expr)
  if (m) return { kind: 'literal', value: m[2] }
  if (/^`/.test(expr)) return { kind: 'dynamic', value: expr.replace(/\s+/g, ' ').slice(0, 90) }
  if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
    if (local.has(expr)) return { kind: 'const', value: local.get(expr), name: expr }
    const g = global.get(expr)
    if (g && g.size === 1) return { kind: 'const-importada', value: [...g][0], name: expr }
    return { kind: 'não resolvida', value: expr, name: expr }
  }
  return { kind: 'expressão', value: expr.replace(/\s+/g, ' ').slice(0, 90) }
}
// chave que é parâmetro: default `name = CONST|'lit'` no próprio arquivo (feixo.*), e chamadas do helper em OUTROS arquivos
let ALL = [] // { rel, code, consts }
function candidatesByName(code, name, globalConsts) {
  const out = new Set()
  const re = new RegExp(String.raw`(?<![\w$.])` + name.replace(/\$/g, '\\$') + String.raw`\s*=\s*(?:(["'\x60])([^"'\x60\n$]+)\1|([A-Z][A-Z0-9_]+)\b)`, 'g')
  for (const m of code.matchAll(re)) {
    const v = m[2] ?? (globalConsts.get(m[3]) && globalConsts.get(m[3]).size === 1 ? [...globalConsts.get(m[3])][0] : null)
    if (v && /^felixo/.test(v)) out.add(v)
  }
  return [...out]
}
function jsxPropValues(name, globalConsts) {
  const out = new Set()
  const re = new RegExp(String.raw`(?<![\w$.])` + name.replace(/\$/g, '\\$') + String.raw`=(?:"([^"]+)"|\{([A-Z][A-Z0-9_]+)\})`, 'g')
  for (const f of ALL) for (const m of f.code.matchAll(re)) {
    const v = m[1] ?? (globalConsts.get(m[2]) && globalConsts.get(m[2]).size === 1 ? [...globalConsts.get(m[2])][0] : null)
    if (v && /^felixo/.test(v)) out.add(v)
  }
  return [...out]
}
function keysFromParam(code, local, rel, off, ident, depth, keys, globalConsts, lineOf) {
  const tp = traceParam(code, off, ident)
  if (!tp) return
  for (const c of callArgs(code, tp.name, tp.idx, local, globalConsts, lineOf, true)) {
    if (c.r.kind === 'literal' || c.r.kind.startsWith('const')) keys.set(c.r.value, `via ${tp.name}()`)
    else if (c.r.kind === 'não resolvida' && depth < 3) {
      if (traceParam(code, c.off, c.r.value)) keysFromParam(code, local, rel, c.off, c.r.value, depth + 1, keys, globalConsts, lineOf)
      else for (const v of jsxPropValues(c.r.value, globalConsts)) keys.set(v, `prop JSX ${c.r.value}= (por nome)`) // prop desestruturada
    }
  }
  for (const v of otherFileCalls(rel, tp.name, tp.idx, globalConsts)) keys.set(v, `via ${tp.name}() (outro arquivo)`)
  for (const v of candidatesByName(code, ident, globalConsts)) if (!keys.has(v)) keys.set(v, `default de ${ident}`)
}
function otherFileCalls(rel, helper, idx, globalConsts) {
  const out = []
  for (const f of ALL) {
    if (f.rel === rel || !f.code.includes(helper)) continue
    for (const c of callArgs(f.code, helper, idx, f.consts, globalConsts, () => 0)) out.push(c.r.value)
  }
  return out
}
const RESOLVED = /^(literal|const|via|default|prop)/
const group = (arr, keyFn) => { const m = new Map(); for (const x of arr) { const k = keyFn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x) } return m }
const uniq = (a) => [...new Set(a)]

// ---------- análise de um arquivo ----------
const HARD_RELOAD = [
  [/(?:\b(?:window\.|document\.)?location\s*\.\s*(reload|assign|replace)\s*\()/g, (m) => `location.${m[1]}`],
  [/\bhistory\s*\.\s*go\s*\(\s*0\s*\)/g, () => 'history.go(0)'],
  [/([\w$]+(?:\??\.[\w$]+)*?)\s*\??\.\s*(reload|reloadIgnoringCache)\s*\(/g, (m) => (/location$/.test(m[1]) ? null : `${m[1].split('.').slice(-1)[0]}.${m[2]}`)],
  [/\b([\w$]*[aA]pp)\s*\.\s*(relaunch|exit|quit)\s*\(/g, (m) => `app.${m[2]}`],
  [/\bprocess\s*\.\s*exit\s*\(/g, () => 'process.exit'],
  [/\.\s*(loadURL|loadFile)\s*\(/g, (m) => `${m[1]} (navegação)`],
]
const SECRET_TERMS = {
  safeStorage: /\bsafeStorage\b/,
  keytar: /\bkeytar\b/,
  encrypt: /(?:en|de)crypt/i,
  token: /token/i,
  apiKey: /api[_-]?key/i,
  secret: /secret/i,
}

function analyze(rel, raw, globalConsts, atomicHelpers) {
  const code = stripComments(raw.replace(/^\uFEFF/, ''))
  const lineOf = lineIndex(code)
  const lines = code.split('\n')
  const local = collectConsts(code)
  const res = { file: rel, area: /preload/.test(rel) ? 'preload' : rel.includes('app/electron') ? 'main' : 'renderer' }
  const consumed = new Set() // offsets de literais já classificados (evita virar "ref")

  // localStorage / sessionStorage
  const aliases = [...code.matchAll(/\b([A-Za-z_$][\w$]*)\s*=\s*(?:window\.|globalThis\.)?(localStorage|sessionStorage)\b(?!\s*[.?])/g)].map((m) => [m[1], m[2]])
  const storeOf = new Map(aliases)
  const names = uniq(['localStorage', 'sessionStorage', ...aliases.map((a) => a[0])])
  const lsRe = new RegExp(`\\b(${names.join('|')})\\s*\\??\\.\\s*(getItem|setItem|removeItem)\\s*\\(`, 'g')
  res.localStorage = []
  for (const m of code.matchAll(lsRe)) {
    const start = m.index + m[0].length
    const expr = firstArg(code, start)
    const r = resolveArg(expr, local, globalConsts)
    const store = storeOf.get(m[1]) || m[1]
    for (const q of expr.matchAll(/['"`]felixo[:.][^'"`]*['"`]/g)) consumed.add(start + q.index)
    const base = { op: m[2].replace('Item', ''), store: store === 'sessionStorage' ? 'session' : 'local' }
    const tp = r.kind === 'não resolvida' ? traceParam(code, m.index, expr) : null
    if (tp) { // chave vem de parâmetro: literais das chamadas (neste e em outros arquivos, até 3 níveis de repasse) + default do parâmetro
      const keys = new Map()
      keysFromParam(code, local, rel, m.index, expr, 0, keys, globalConsts, lineOf)
      if (keys.size) { for (const [k, kind] of keys) res.localStorage.push({ ...base, line: lineOf(m.index), key: k, keyKind: kind, expr }); continue }
    }
    res.localStorage.push({ ...base, line: lineOf(m.index), key: r.value, keyKind: r.kind, expr })
  }

  // eventos felixo:*
  res.events = []
  const evCalls = [[/\baddEventListener\s*\(/g, 'listen'], [/\bremoveEventListener\s*\(/g, 'unlisten'], [/\bnew\s+(?:Custom)?Event\s*(?:<[^()]*?>)?\s*\(/g, 'dispatch']]
  for (const [re, role] of evCalls) {
    for (const m of code.matchAll(re)) {
      const start = m.index + m[0].length
      const expr = firstArg(code, start)
      const r = resolveArg(expr, local, globalConsts)
      if (typeof r.value === 'string' && r.value.startsWith('felixo:')) {
        res.events.push({ line: lineOf(m.index), role, name: r.value, via: r.kind })
        const q = code.indexOf(expr, start)
        if (q >= 0) consumed.add(q + (expr[0] === '"' || expr[0] === "'" || expr[0] === '`' ? 0 : -1))
      }
    }
  }
  const seenEv = new Set(res.events.map((e) => `${e.line}|${e.name}`))
  for (const m of code.matchAll(/(['"`])(felixo:[^'"`\s$]*)\1/g)) {
    if (consumed.has(m.index)) continue
    const line = lineOf(m.index)
    if (seenEv.has(`${line}|${m[2]}`)) continue
    const before = lines[line - 1].slice(0, lines[line - 1].indexOf(m[0]))
    const role = /(?:const|let|var)\s+[\w$]+\s*(?::[^=]+)?=\s*$/.test(before) ? 'def' : 'ref'
    res.events.push({ line, role, name: m[2], via: 'literal' })
  }

  // window.felixo.<area>.<metodo>
  res.api = []
  const rootAlias = new Set()
  const areaAlias = new Map()
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*window\.felixo\s*(?:\??\.\s*([\w$]+))?\s*(?![\w$(.?])/g)) {
    if (m[2]) areaAlias.set(m[1], m[2]); else rootAlias.add(m[1])
  }
  for (const m of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*window\.felixo\b(?!\s*\??\.)/g)) {
    for (const p of m[1].split(',')) { const [a, b] = p.split(':').map((x) => x.trim()); if (a) areaAlias.set(b || a, a) }
  }
  for (const m of code.matchAll(/\bwindow\.felixo\s*\??\.\s*([\w$]+)\s*\??\.\s*([\w$]+)/g)) res.api.push({ line: lineOf(m.index), area: m[1], method: m[2], via: 'direto' })
  for (const a of rootAlias) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${a.replace(/\$/g, '\\$')}\\s*\\??\\.\\s*([\\w$]+)\\s*\\??\\.\\s*([\\w$]+)`, 'g'))) res.api.push({ line: lineOf(m.index), area: m[1], method: m[2], via: `alias ${a}` })
  }
  for (const [a, area] of areaAlias) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${a.replace(/\$/g, '\\$')}\\s*\\??\\.\\s*([\\w$]+)`, 'g'))) res.api.push({ line: lineOf(m.index), area, method: m[1], via: `alias ${a}` })
  }

  // IPC main / preload
  res.ipc = []
  const ipcHelpers = [] // linhas de definição de helper, trocadas pelas chamadas: a conferência as conta como cobertas
  const ipcPats = [
    [/\b(?![\w$]*Renderer)[\w$]*[iI]pc[\w$]*\s*\??\.\s*(handle|handleOnce|on|once)\s*(?:\?\.)?\s*\(/g, (m) => (m[1].startsWith('handle') ? 'main.handle' : 'main.on')],
    [/\bipcRenderer\s*\.\s*(invoke|send|sendSync|on|once|sendToHost)\s*\(/g, (m) => `renderer.${m[1]}`],
    [/\b(?:webContents|sender|contents)\s*\??\.\s*send\s*\(/g, () => 'webContents.send'],
  ]
  for (const [re, kindFn] of ipcPats) {
    for (const m of code.matchAll(re)) {
      const expr = firstArg(code, m.index + m[0].length)
      const r = resolveArg(expr, local, globalConsts)
      const item = { line: lineOf(m.index), kind: kindFn(m), channel: r.value, channelKind: r.kind }
      if (r.kind === 'não resolvida' && res.area !== 'renderer') { // canal é parâmetro de helper local: usa os literais das chamadas
        const tp = traceParam(code, m.index, expr)
        const via = tp ? callArgs(code, tp.name, tp.idx, local, globalConsts, lineOf) : []
        if (via.length) { ipcHelpers.push(item.line); for (const v of via) res.ipc.push({ line: v.line, kind: item.kind, channel: v.r.value, channelKind: `via ${tp.name}()` }); continue }
      }
      if (res.area === 'preload') {
        // área/método pela indentação do objeto exposto: área a 2 espaços, método a 4; chave a 2 espaços sem bloco é método de raiz
        let area = null
        let method = null
        let root = null
        for (let k = item.line - 1; k >= 0; k--) {
          const l = lines[k]
          if (method === null) { const mt = /^ {4}([\w$]+)\s*:/.exec(l); if (mt) method = mt[1] }
          const r2 = /^ {2}([\w$]+)\s*:\s*(\{)?/.exec(l)
          if (r2) { if (r2[2]) area = r2[1]; else root = r2[1]; break }
        }
        item.expose = area ? `${area}.${method ?? '?'}` : root
      }
      res.ipc.push(item)
    }
  }

  // reload / relaunch / restart
  res.reload = []
  for (const [re, labelFn] of HARD_RELOAD) {
    for (const m of code.matchAll(re)) {
      const label = labelFn(m)
      if (!label) continue
      const line = lineOf(m.index)
      res.reload.push({ line, kind: label, hard: true, text: lines[line - 1].trim().slice(0, 110) })
    }
  }
  for (const m of code.matchAll(/[\w$]*(?:[Rr]estart|[Rr]elaunch)[\w$]*/g)) {
    const line = lineOf(m.index)
    if (res.reload.some((r) => r.line === line && r.kind === `restart:${m[0]}`)) continue
    res.reload.push({ line, kind: `restart:${m[0]}`, hard: false, text: lines[line - 1].trim().slice(0, 110) })
  }

  // segredos
  res.secrets = {}
  for (const [term, re] of Object.entries(SECRET_TERMS)) {
    const ls = []
    lines.forEach((l, i) => { if (re.test(l)) ls.push(i + 1) })
    if (ls.length) res.secrets[term] = ls
  }

  // disco
  const atomicNames = [...atomicHelpers]
  const writeRe = new RegExp(`(?:\\.\\s*(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|outputFile|outputJson|writeJson\\w*)|\\b(?:write[\\w$]*Atomic[\\w$]*${atomicNames.length ? '|' + atomicNames.join('|') : ''}))\\s*\\(`, 'g')
  res.disk = { userData: [], write: [], rename: [], atomicHelperCalls: [] }
  lines.forEach((l, i) => { if (/userData/.test(l)) res.disk.userData.push(i + 1) })
  for (const m of code.matchAll(writeRe)) {
    const ln = lines[lineOf(m.index) - 1]
    if (/\bfunction\s+[\w$]+\s*\(/.test(ln) && !/\.\s*write/.test(ln)) continue // definição do helper
    res.disk.write.push(lineOf(m.index))
    if (!/^\./.test(m[0].trim()) && atomicNames.some((a) => m[0].includes(a))) res.disk.atomicHelperCalls.push(lineOf(m.index))
  }
  for (const m of code.matchAll(/(?:\.\s*rename(?:Sync)?|\brenameSync)\s*\(/g)) res.disk.rename.push(lineOf(m.index))
  const tempEvidence = /(?:\.tmp\b|\btmp\b|[Tt]emporar[yi]\w*|\b[tT]emp\w*|\.part\b|\.new\b)/.test(code)
  res.disk.write = uniq(res.disk.write)
  res.disk.rename = uniq(res.disk.rename)
  const w = res.disk.write.length > 0
  const r = res.disk.rename.length > 0
  res.disk.atomic = w && r && tempEvidence ? 'sim (temp+rename)'
    : w && res.disk.atomicHelperCalls.length ? 'sim (helper atômico)'
    : w && !r ? 'não (grava direto)'
    : !w && r ? 'só rename'
    : w ? 'rename sem temp?' : null
  if (!w && !r && !res.disk.userData.length) delete res.disk
  if (res.disk) delete res.disk.atomicHelperCalls
  if (ipcHelpers.length) res.ipcHelpers = ipcHelpers

  const has = res.localStorage.length || res.events.length || res.api.length || res.ipc.length || res.reload.length || Object.keys(res.secrets).length || res.disk
  return has ? res : null
}

// ---------- relatório ----------
// canal "de configuração" = nome sugere config/preferência/credencial/cadastro persistido (filtro por nome; o apêndice lista todos)
const CONFIG_CH = /(config|settings?|prefs?|preference|theme|onboarding|autostart|graphics|appearance|shortcut|account|limit|mcp|model|preset|orchestrator|profile|credential|secret|key|terminal-defaults|webview-permissions|^updates:|^hardware:|^window:|^notes:|^projects:|^automations:|^chats:)/i
const fmtLines = (a, cap = 14) => { const u = uniq(a).sort((x, y) => x - y); return u.length > cap ? `${u.slice(0, cap).join(', ')} (+${u.length - cap})` : u.join(', ') }
const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/`/g, "'")
const tbl = (head, rows) => (rows.length ? `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n` : '')

function buildSummary(files, scanned) {
  const sm = {}
  sm.arquivosVarridos = scanned
  sm.arquivosComAchados = files.length
  const cat = { localStorage: 0, eventos: 0, 'window.felixo': 0, ipc: 0, reload: 0, 'segredos (todos)': 0, 'segredos sem "token"': 0, disco: 0 }
  for (const f of files) {
    if (f.localStorage.length) cat.localStorage++
    if (f.events.length) cat.eventos++
    if (f.api.length) cat['window.felixo']++
    if (f.ipc.length) cat.ipc++
    if (f.reload.length) cat.reload++
    if (Object.keys(f.secrets).length) cat['segredos (todos)']++
    if (Object.keys(f.secrets).some((k) => k !== 'token')) cat['segredos sem "token"']++
    if (f.disk) cat.disco++
  }
  sm.arquivosPorCategoria = cat
  // localStorage
  const keys = new Map()
  sm.localStorageNaoResolvidos = files.flatMap((f) => f.localStorage.filter((e) => !RESOLVED.test(e.keyKind) && e.keyKind !== 'dynamic').map((e) => ({ file: f.file, line: e.line, op: e.op, expr: e.expr, kind: e.keyKind })))
  for (const f of files) for (const e of f.localStorage) {
    if (!RESOLVED.test(e.keyKind) && e.keyKind !== 'dynamic') continue
    const id = `${e.store === 'session' ? '[session] ' : ''}${e.key}`
    if (!keys.has(id)) keys.set(id, { key: id, kind: e.keyKind, get: new Set(), set: new Set(), remove: new Set() })
    keys.get(id)[e.op].add(f.file)
  }
  sm.localStorageKeys = [...keys.values()].map((k) => ({ key: k.key, kind: k.kind, leem: [...k.get], gravam: [...k.set], removem: [...k.remove], flag: !k.get.size && (k.set.size || k.remove.size) ? 'só gravada' : k.get.size && !k.set.size ? 'só lida' : '' })).sort((a, b) => a.key.localeCompare(b.key))
  // IPC
  const ch = new Map()
  for (const f of files) for (const i of f.ipc) {
    const k = RESOLVED.test(i.channelKind) ? i.channel : `‹${i.channel}›`
    if (!ch.has(k)) ch.set(k, { channel: k, kind: i.channelKind, handle: new Set(), call: new Set(), emit: new Set(), listen: new Set(), expose: new Set() })
    const c = ch.get(k)
    if (i.kind === 'main.handle' || i.kind === 'main.on') c.handle.add(f.file)
    else if (i.kind === 'webContents.send') c.emit.add(f.file)
    else if (i.kind === 'renderer.on' || i.kind === 'renderer.once') c.listen.add(f.file)
    else c.call.add(f.file)
    if (i.expose) c.expose.add(i.expose)
  }
  sm.ipcChannels = [...ch.values()].map((c) => ({ channel: c.channel, kind: c.kind, config: CONFIG_CH.test(c.channel), handle: [...c.handle], chamam: [...c.call], emitem: [...c.emit], escutam: [...c.listen], expostoComo: [...c.expose] })).sort((a, b) => a.channel.localeCompare(b.channel))
  // eventos felixo:* (disparo/escuta) e literais felixo:* sem chamada direta (provável chave de storage acessada por wrapper, ou prefixo)
  const ev = new Map()
  for (const f of files) for (const e of f.events) {
    if (!ev.has(e.name)) ev.set(e.name, { name: e.name, dispara: new Set(), escuta: new Set(), outros: new Set() })
    const o = ev.get(e.name)
    ;(e.role === 'dispatch' ? o.dispara : e.role === 'listen' || e.role === 'unlisten' ? o.escuta : o.outros).add(`${f.file}:${e.line}`)
  }
  const evs = [...ev.values()]
  sm.eventos = evs.filter((o) => o.dispara.size || o.escuta.size).map((o) => ({ evento: o.name, dispara: [...o.dispara], escuta: [...o.escuta], flag: !o.escuta.size ? 'só disparado' : !o.dispara.size ? 'só escutado' : '' })).sort((a, b) => a.evento.localeCompare(b.evento))
  sm.literaisFelixoSemChamadaDireta = evs.filter((o) => !o.dispara.size && !o.escuta.size).map((o) => ({ literal: o.name, prefixo: /[:.-]$/.test(o.name), onde: [...o.outros] })).sort((a, b) => a.literal.localeCompare(b.literal))
  sm.reload = files.flatMap((f) => f.reload.map((r) => ({ file: f.file, ...r })))
  return sm
}

function renderMd(files, sm) {
  const o = []
  const short = (p) => p.replace(/^app\//, '')
  o.push('# config-scan: configuração e estado persistente, por arquivo\n')
  o.push(`Gerado por \`config-scan.cjs\`. Varridos ${sm.arquivosVarridos} arquivos de \`app/src\` e \`app/electron\` (sem testes, fixtures, inventory, dist, node_modules). Regex sobre o código sem comentários; veja as limitações no fim.\n`)
  o.push('## Resumo\n')
  o.push(`- **Arquivos com achados: ${sm.arquivosComAchados}** de ${sm.arquivosVarridos}.`)
  o.push('\n' + tbl(['categoria', 'arquivos'], Object.entries(sm.arquivosPorCategoria).map(([k, v]) => [k, v])))
  const ks = sm.localStorageKeys
  o.push(`### Chaves de storage (${ks.length} únicas; ${ks.filter((k) => k.flag === 'só gravada').length} só gravadas, ${ks.filter((k) => k.flag === 'só lida').length} só lidas)\n`)
  o.push('Contagem em arquivos distintos. A coluna "origem" no detalhe por arquivo diz se a chave veio de literal, constante ou foi inferida por parâmetro/prop; `${}` indica chave dinâmica.\n')
  if (sm.localStorageNaoResolvidos.length) o.push(`Acessos com chave NÃO resolvida (${sm.localStorageNaoResolvidos.length}, fora da tabela): ${sm.localStorageNaoResolvidos.map((u) => `\`${short(u.file)}:${u.line}\` ${u.op}(${esc(u.expr)})`).join('; ')}\n`)
  o.push(tbl(['chave', 'lê', 'grava', 'remove', 'alerta', 'arquivos'], ks.map((k) => [`\`${esc(k.key)}\``, k.leem.length, k.gravam.length, k.removem.length, k.flag ? `**${k.flag}**` : '', esc(uniq([...k.leem, ...k.gravam, ...k.removem]).map((p) => path.basename(p)).join(', ').slice(0, 120))])))
  o.push(`### Eventos felixo:* (${sm.eventos.length})
`)
  o.push(tbl(['evento', 'disparam', 'escutam', 'alerta'], sm.eventos.map((e) => [e.evento, esc(uniq(e.dispara.map((x) => path.basename(x.split(':')[0]))).join(', ')) || '—', esc(uniq(e.escuta.map((x) => path.basename(x.split(':')[0]))).join(', ')) || '—', e.flag ? `**${e.flag}**` : ''])))
  o.push(`### Literais felixo:* sem disparo/escuta direta (${sm.literaisFelixoSemChamadaDireta.length}): provável chave de storage acessada por wrapper, ou prefixo de chave dinâmica
`)
  o.push(tbl(['literal', 'tipo', 'onde'], sm.literaisFelixoSemChamadaDireta.map((e) => [esc(e.literal), e.prefixo ? 'prefixo' : 'constante', esc(e.onde.map((x) => short(x)).join('; '))])))
  const cc = sm.ipcChannels.filter((c) => c.config)
  o.push(`### Canais IPC de configuração (${cc.length} de ${sm.ipcChannels.length} canais; filtro por nome, lista completa no apêndice)\n`)
  o.push(tbl(['canal', 'handler (main)', 'expostos no preload como', 'quem chama/escuta'], cc.map((c) => [`\`${esc(c.channel)}\``, esc(c.handle.map((p) => path.basename(p)).join(', ')) || '—', esc(c.expostoComo.join(', ')) || '—', esc(uniq([...c.chamam, ...c.escutam, ...c.emitem]).map((p) => path.basename(p)).join(', ').slice(0, 100)) || '—'])))
  const hard = sm.reload.filter((r) => r.hard)
  o.push(`### Pontos de reload/relaunch/saída (${hard.length}, todos)\n`)
  o.push(tbl(['arquivo:linha', 'tipo', 'trecho'], hard.map((r) => [`\`${short(r.file)}:${r.line}\``, r.kind, `\`${esc(r.text)}\``])))
  const soft = sm.reload.filter((r) => !r.hard)
  const softBy = group(soft, (r) => r.file)
  o.push(`### Identificadores restart/relaunch (${soft.length} ocorrências em ${softBy.size} arquivos; muitos são reinício de terminal/agente, não do app)\n`)
  o.push(tbl(['arquivo', 'identificadores (linhas)'], [...softBy].map(([f, a]) => [`\`${short(f)}\``, esc([...group(a, (r) => r.kind.slice(8))].map(([k, v]) => `${k} (${fmtLines(v.map((r) => r.line), 6)})`).join('; ').slice(0, 260))])))

  o.push('## Por arquivo\n')
  const byDir = group(files, (f) => path.dirname(f.file))
  for (const dir of [...byDir.keys()].sort()) {
    o.push(`### ${short(dir)}/\n`)
    for (const f of byDir.get(dir)) {
      o.push(`#### \`${path.basename(f.file)}\` (${f.area})\n`)
      if (f.localStorage.length) {
        const g = group(f.localStorage, (e) => `${e.store}|${e.key}|${e.keyKind}`)
        o.push(tbl(['storage', 'chave', 'origem', 'get', 'set', 'remove'], [...g].map(([, a]) => {
          const ln = (op) => fmtLines(a.filter((e) => e.op === op).map((e) => e.line)) || '—'
          return [a[0].store, `\`${esc(a[0].key)}\``, a[0].keyKind === 'literal' ? 'literal' : esc(a[0].keyKind), ln('get'), ln('set'), ln('remove')]
        })))
      }
      if (f.events.length) {
        const g = group(f.events, (e) => `${e.name}|${e.role}`)
        o.push(tbl(['evento', 'papel', 'linhas'], [...g].map(([, a]) => [`\`${esc(a[0].name)}\``, a[0].role, fmtLines(a.map((e) => e.line))])))
      }
      if (f.api.length) {
        const g = group(f.api, (e) => `${e.area}.${e.method}`)
        o.push(tbl(['window.felixo', 'linhas'], [...g].map(([k, a]) => [`\`${esc(k)}\``, fmtLines(a.map((e) => e.line))])))
      }
      if (f.ipc.length) {
        const g = group(f.ipc, (e) => `${e.kind}|${e.channel}`)
        o.push(tbl(['IPC', 'canal', 'preload expõe', 'linhas'], [...g].map(([, a]) => [a[0].kind, `\`${esc(RESOLVED.test(a[0].channelKind) ? a[0].channel : '‹' + a[0].channel + '›')}\``, esc(uniq(a.map((e) => e.expose).filter(Boolean)).join(', ')) || '—', fmtLines(a.map((e) => e.line))])))
      }
      if (f.reload.length) {
        o.push(tbl(['reload/restart', 'linha', 'trecho'], f.reload.filter((r) => r.hard).map((r) => [r.kind, r.line, `\`${esc(r.text)}\``])))
        const s = f.reload.filter((r) => !r.hard)
        if (s.length) o.push(`restart/relaunch (identificadores): ${esc([...group(s, (r) => r.kind.slice(8))].map(([k, v]) => `${k} (${fmtLines(v.map((r) => r.line), 6)})`).join('; '))}\n`)
      }
      const sk = Object.entries(f.secrets)
      if (sk.length) o.push(tbl(['termo', 'linhas', 'qtd'], sk.map(([k, v]) => [k, fmtLines(v, 10), v.length])))
      if (f.disk) {
        const d = f.disk
        o.push(`Disco: userData ${d.userData.length ? 'L' + fmtLines(d.userData, 8) : '—'}; gravação ${d.write.length ? 'L' + fmtLines(d.write, 8) : '—'}; rename ${d.rename.length ? 'L' + fmtLines(d.rename, 8) : '—'}; atômico: **${d.atomic || '—'}**\n`)
      }
    }
  }
  o.push('## Apêndice: todos os canais IPC\n')
  o.push(tbl(['canal', 'handler', 'chamam', 'main emite', 'preload/renderer escutam'], sm.ipcChannels.map((c) => [`\`${esc(c.channel)}\``, esc(c.handle.map((p) => path.basename(p)).join(', ')) || '—', esc(c.chamam.map((p) => path.basename(p)).join(', ')) || '—', esc(c.emitem.map((p) => path.basename(p)).join(', ')) || '—', esc(c.escutam.map((p) => path.basename(p)).join(', ')) || '—'])))
  o.push('## Limitações\n')
  o.push([
    '- Regex, não AST: só vê chamadas literais `localStorage.getItem(...)`, `window.felixo.area.metodo`, `ipcMain.handle(...)`. Wrappers (`readJson(KEY)`, `useLocalStorage`, `storage.get(...)` de lib) não aparecem; uma chave "só gravada/lida" pode ser lida/gravada por um wrapper.',
    '- Constantes resolvidas só se forem `const X = \'literal\'`; objeto de chaves (`KEYS.tema`), concatenação e ternário viram expressão. Constante importada vale se o nome é único no projeto.',
    '- Alias de `window.felixo` só por `const x = window.felixo[.area]` ou desestruturação; `felixo` passado como parâmetro, `getApi()` ou `const { a } = props.api` não entra.',
    '- Eventos `felixo:*` só quando o nome é literal/constante resolvida; `new CustomEvent(nome)` com nome montado em runtime não entra. Literais sem chamada ao lado aparecem como `ref`/`def`.',
    '- Canais montados por template (`foo:${id}`) aparecem como dinâmicos; o mapa preload área.método é heurístico por indentação.',
    '- `token`, `secret` etc. contam qualquer menção (inclusive tokens de LLM, nomes de variáveis, strings de UI).',
    '- Sem análise de fluxo: "temp+rename" é por arquivo (escrita + rename + palavra tmp/temp no mesmo arquivo), não garante que a escrita e o rename sejam do mesmo caminho. Escritas via helper de outro módulo só contam se o helper tiver "Atomic" no nome.',
    '- JSX com apóstrofo/regex ambíguo pode confundir o removedor de comentários naquele trecho (heurística de linha).',
  ].join('\n') + '\n')
  return o.join('\n')
}

// ---------- conferência: o que uma busca crua acha (fora de comentário) e o relatório não cobriu ----------
const CHECKS = [
  ['localStorage', /Storage\s*\??\.\s*(get|set|remove)Item\s*\(/, (f) => f.localStorage.map((e) => e.line)],
  ['ipc', /\b(ipcMain|ipcRenderer|[\w$]*[iI]pc[\w$]*)\s*\??\.\s*(handle|handleOnce|on|once|invoke|send|sendSync)\s*(\?\.)?\s*\(|webContents\s*\??\.\s*send\s*\(/, (f) => [...f.ipc.map((e) => e.line), ...(f.ipcHelpers ?? [])]],
  ['reload', /\.reload\w*\(|\.relaunch\(|app\.(exit|quit)\(/, (f) => f.reload.map((e) => e.line)],
  ['window.felixo', /window\.felixo\s*\??\.\s*\w+\s*\??\.\s*\w+/, (f) => f.api.map((e) => e.line)],
]
function crosscheck(texts, files) {
  const byFile = new Map(files.map((f) => [f.file, f]))
  return CHECKS.map(([categoria, re, linesOf]) => {
    const result = { categoria, cruas: 0, fora: [] }
    for (const [rel, text] of texts) {
      const found = new Set(byFile.has(rel) ? linesOf(byFile.get(rel)) : [])
      text.split('\n').forEach((line, i) => {
        if (!re.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line)) return
        result.cruas++
        if (!found.has(i + 1)) result.fora.push(`${rel}:${i + 1}`)
      })
    }
    return result
  })
}

// `root` é a pasta do app; os caminhos do relatório saem como `app/...`.
function scan(root) {
  ALL = []
  const paths = SCAN_DIRS.flatMap((d) => (fs.existsSync(path.join(root, d)) ? walk(path.join(root, d), []) : []))
  const texts = paths.map((p) => [`app/${path.relative(root, p).replace(/\\/g, '/')}`, fs.readFileSync(p, 'utf8')])
  const globalConsts = new Map()
  const atomicHelpers = new Set()
  for (const [rel, t] of texts) {
    const c = stripComments(t)
    ALL.push({ rel, code: c, consts: collectConsts(c) })
    for (const [k, v] of collectConsts(c)) { if (!globalConsts.has(k)) globalConsts.set(k, new Set()); globalConsts.get(k).add(v) }
    for (const m of c.matchAll(/\b(?:function\s+|const\s+)([\w$]*[Aa]tomic[\w$]*)/g)) atomicHelpers.add(m[1])
  }
  const files = []
  for (const [rel, t] of texts) { const r = analyze(rel, t, globalConsts, atomicHelpers); if (r) files.push(r) }
  files.sort((a, b) => path.dirname(a.file).localeCompare(path.dirname(b.file)) || path.basename(a.file).localeCompare(path.basename(b.file)))
  // 'felixo:*' que também é chave de storage não é evento
  const storageKeys = new Set(files.flatMap((f) => f.localStorage.map((e) => e.key)))
  for (const f of files) f.events = f.events.filter((e) => !((e.role === 'def' || e.role === 'ref') && storageKeys.has(e.name)))
  const kept = files.filter((f) => f.localStorage.length || f.events.length || f.api.length || f.ipc.length || f.reload.length || Object.keys(f.secrets).length || f.disk)
  return { varridos: paths.length, files: kept, sm: buildSummary(kept, paths.length), conferencia: crosscheck(texts, kept) }
}

function main() {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..'))
  const { varridos, files, sm, conferencia } = scan(root)
  if (!varridos) {
    console.error(`[config-scan] nenhum código em ${SCAN_DIRS.join(' ou ')} de ${root}: passe a pasta do app`)
    process.exit(1)
  }
  console.log(`varridos ${varridos}; com achados ${files.length}; chaves ${sm.localStorageKeys.length}; canais ${sm.ipcChannels.length}; reload duros ${sm.reload.filter((r) => r.hard).length}`)
  for (const c of conferencia) {
    console.log(`conferência ${c.categoria}: ${c.cruas} linhas cruas, ${c.fora.length} fora do relatório`)
    for (const onde of c.fora) console.log(`  ${onde}`)
  }
  if (!process.argv[3]) return
  const outDir = path.resolve(process.argv[3])
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'config-scan.json'), JSON.stringify({ geradoEm: new Date().toISOString(), resumo: sm, conferencia, arquivos: files }, null, 1))
  fs.writeFileSync(path.join(outDir, 'config-scan.md'), renderMd(files, sm))
  console.log(`relatório em ${outDir}`)
}

module.exports = { stripComments, firstArg, resolveArg, scan }

if (require.main === module) main()
