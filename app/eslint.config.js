import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import textoFixo from './eslint-texto-fixo.js'

export default defineConfig([
  // Artefatos gerados pelo build/empacotamento não são código do projeto.
  // Em especial, o npm empacotado traz regras ESLint incompatíveis com este
  // conjunto de plugins e não deve entrar na análise da aplicação.
  globalIgnores(['dist', 'build', 'release']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/**/*.test.tsx', 'src/**/benchmarks/**', 'src/features/i18n/**'],
    plugins: { felixo: textoFixo },
    rules: { 'felixo/sem-texto-fixo': 'error' },
  },
  {
    // `main.tsx` fica de fora: o que ele escreve é a espera da bancada, montada uma vez só.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}', 'src/main.tsx'],
    plugins: { felixo: textoFixo },
    rules: { 'felixo/sem-texto-congelado': 'error' },
  },
  {
    // O TypeScript não confere estes arquivos: sem a regra, uma função apagada por engano só aparece ao rodar.
    // `browser` porque os smokes passam funções que rodam na página.
    files: ['**/*.{cjs,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-undef': 'error' },
  },
  {
    // No Node 25, `fs.rmSync` volta sem erro e não apaga em caminho com acento.
    // Os testes ficam de fora: limpam dentro do temporário que o runner remove.
    files: ['scripts/**/*.cjs'],
    ignores: ['scripts/**/*.test.cjs'],
    rules: {
      'no-restricted-properties': ['error', {
        property: 'rmSync',
        message: 'Use removeTreeSync (scripts/build-output.cjs) ou fs.promises.rm.',
      }],
    },
  },
])
