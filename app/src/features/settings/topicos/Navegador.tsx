import { WebviewSitePermissionsSection } from '../../canvas/components/tools/WebviewSitePermissionsSection'
import { TopicSection } from './comum'

/** Tópico Navegador: as permissões que os sites do bloco Página Web receberam. */
export function Navegador() {
  return (
    <TopicSection id="permissoes-de-sites">
      <WebviewSitePermissionsSection />
    </TopicSection>
  )
}
