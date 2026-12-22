import tseslint from 'typescript-eslint'

// Texto da interface escrito no componente, em vez de vir do catálogo (`src/features/i18n/areas/`).
const LETRAS = '[A-Za-zÀ-ú]{2,}'
const ATRIBUTOS = '^(aria-label|aria-description|aria-roledescription|title|placeholder|alt|label|description)$'
const mensagem = 'Texto fixo na tela: use t() com uma chave de src/features/i18n/areas/.'

export default [
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/**/*.test.tsx', 'src/**/benchmarks/**', 'src/features/i18n/**'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `JSXText[value=/${LETRAS}/]`, message: mensagem },
        // Só o texto do próprio atributo: a chave dentro de t('...') também é um Literal.
        { selector: `JSXAttribute[name.name=/${ATRIBUTOS}/] > Literal[value=/${LETRAS}/]`, message: mensagem },
        { selector: `JSXAttribute[name.name=/${ATRIBUTOS}/] > JSXExpressionContainer > :matches(Literal[value=/${LETRAS}/], TemplateLiteral > TemplateElement[value.raw=/${LETRAS}/])`, message: mensagem },
        { selector: `JSXAttribute[name.name=/${ATRIBUTOS}/] > JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression) > Literal[value=/${LETRAS}/]`, message: mensagem },
        { selector: `JSXExpressionContainer > ConditionalExpression > Literal[value=/${LETRAS}/]`, message: mensagem },
      ],
    },
  },
]
