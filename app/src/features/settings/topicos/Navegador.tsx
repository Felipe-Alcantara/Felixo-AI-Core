import { UserScriptsSection } from '../../canvas/components/tools/UserScriptsSection'
import { WebviewSitePermissionsSection } from '../../canvas/components/tools/WebviewSitePermissionsSection'
import { TopicSection } from './comum'

/** Tópico Navegador: permissões dos sites e scripts de usuário do bloco Página Web. */
export function Navegador() {
  return (
    <>
      <TopicSection id="permissoes-de-sites">
        <WebviewSitePermissionsSection />
      </TopicSection>
      <TopicSection id="scripts-de-usuario">
        <UserScriptsSection />
      </TopicSection>
    </>
  )
}
