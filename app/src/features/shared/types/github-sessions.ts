/** Sessão do GitHub cadastrada no app (conta logada pelo `gh`, com pasta própria). Nunca carrega token. */
export type GithubSession = {
  id: string
  login: string | null
  name: string | null
  avatarUrl: string | null
  commitName: string | null
  commitEmail: string | null
  loggedIn: boolean
  isGlobal: boolean
}
