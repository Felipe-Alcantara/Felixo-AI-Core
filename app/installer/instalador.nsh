; Ganchos do Felixo AI Core no instalador NSIS do electron-builder
; (`build.nsis.include`). Incluído no cabeçalho do instalador E do
; desinstalador, antes dos templates: macros daqui só expandem na inserção.
;
; Por que existe: a instalação silenciosa (`/S`) por cima de uma instalação cuja
; pasta está gravada com nome curto 8.3 (`C:\Users\RUNNER~1\...`), com o app
; aberto, travava para sempre. Medido em runner Windows (
; acompanhado no gestor de tarefas interno, run 37591182111, cenário I):
;
; 1. A checagem padrão procura o app com `Win32_Process.Path.StartsWith($INSTDIR)`.
;    O Windows devolve o caminho LONGO do processo, que nunca começa com o curto:
;    o app não é visto e não é fechado.
; 2. O desinstalador antigo (já distribuído, não dá para corrigir) falha com os
;    arquivos em uso, e o instalador mostra um MessageBox sem `/SD`: em `/S`
;    ninguém o vê, e o processo (elevado) espera o clique para sempre.

!include "getProcessInfo.nsh"
; A checagem padrão usa `$pid`; o electron-builder só o declara quando o
; projeto NÃO define `customCheckAppRunning`.
Var pid

; Troca `VAR` pela forma longa do caminho quando a pasta existe. Uma pasta que
; ainda não existe (destino de `/D=`) não tem app rodando e fica como veio.
!macro felixoCaminhoLongo VAR
  Push $0
  Push $1
  System::Call 'kernel32::GetLongPathNameW(w "${VAR}", w .r1, i ${NSIS_MAX_STRLEN}) i .r0'
  ${if} $0 > 0
  ${andIf} $0 < ${NSIS_MAX_STRLEN}
    StrCpy ${VAR} $1
  ${endIf}
  Pop $1
  Pop $0
!macroend

; Substitui a checagem padrão de app aberto: a MESMA lógica do electron-builder
; (`_CHECK_APP_RUNNING`, fechar com aviso em `/SD`), rodada com o caminho longo e,
; no instalador, também nas pastas da instalação anterior. Com `/D=` para outra
; pasta, a padrão só olha o destino, e quem esbarra no app aberto é o
; desinstalador antigo. A checagem padrão entra UMA vez (num laço pelas pastas):
; inseri-la de novo na mesma seção duplicaria os rótulos dela.
!macro customCheckAppRunning
  Var /GLOBAL felixoInstDir
  Var /GLOBAL felixoDestinoLongo
  Var /GLOBAL felixoPasso
  StrCpy $felixoInstDir $INSTDIR
  StrCpy $felixoDestinoLongo $INSTDIR
  !insertmacro felixoCaminhoLongo $felixoDestinoLongo
  StrCpy $felixoPasso 0
  !insertmacro IS_POWERSHELL_AVAILABLE
  ; Um `Quit` dentro da checagem (app que não fecha) sai com erro, não com 0.
  SetErrorLevel 1

  !ifndef BUILD_UNINSTALLER
  felixo_proxima_pasta:
  !endif
    ${if} $felixoPasso == 0
      StrCpy $INSTDIR $felixoInstDir
    !ifndef BUILD_UNINSTALLER
    ${elseif} $felixoPasso == 1
      ReadRegStr $INSTDIR HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${else}
      ReadRegStr $INSTDIR HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    !endif
    ${endIf}

    ${if} $INSTDIR != ""
    ${andIf} ${FileExists} "$INSTDIR\*.*"
      !insertmacro felixoCaminhoLongo $INSTDIR
      ; Pasta anterior igual ao destino já foi checada no passo 0.
      ${if} $felixoPasso == 0
      ${orIf} $INSTDIR != $felixoDestinoLongo
        !insertmacro _CHECK_APP_RUNNING
      ${endIf}
    ${endIf}

  !ifndef BUILD_UNINSTALLER
    IntOp $felixoPasso $felixoPasso + 1
    IntCmp $felixoPasso 3 0 felixo_proxima_pasta
  !endif

  StrCpy $INSTDIR $felixoInstDir
  SetErrorLevel 0
!macroend

; Resultado do desinstalador antigo: igual ao padrão, mas o MessageBox ganha
; `/SD IDOK`. Em `/S` a falha vira código de saída 2 em tempo limitado, em vez
; de uma caixa invisível que segura o instalador (elevado) para sempre.
!macro felixoResultadoDaDesinstalacao
  IfErrors 0 +3
  DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  Return

  ${if} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${endif}
!macroend

!macro customUnInstallCheck
  !insertmacro felixoResultadoDaDesinstalacao
!macroend

!macro customUnInstallCheckCurrentUser
  !insertmacro felixoResultadoDaDesinstalacao
!macroend

; O assistente acrescenta `\${APP_FILENAME}` ao destino sem esse nome, inclusive
; ao atualizar quem instalou com `/D=` noutra pasta (o "reiniciar para
; atualizar"): o app mudava de lugar, e o ícone fixado e o "iniciar com o
; Windows" ficavam no caminho antigo. A pasta registrada que já tem o app fica
; como está; a de instalação nova continua ganhando a subpasta. Este é o último
; ponto antes da página de instalação, por isso troca o `PRE` dela.
!macro customPageAfterChangeDir
  !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  !define MUI_PAGE_CUSTOMFUNCTION_PRE felixoInstFilesPre

  Function felixoInstFilesPre
    ${if} $installMode == "all"
      StrCpy $0 $perMachineInstallationFolder
    ${else}
      StrCpy $0 $perUserInstallationFolder
    ${endIf}
    ; Só a registrada: a desinstalação apaga a pasta inteira.
    ${if} $INSTDIR != $0
    ${orIfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      Call instFilesPre
    ${endIf}
  FunctionEnd
!macroend

; Tira de %TEMP% uma instalação que nasceu lá (um release smoke antigo rodava o
; instalador com `/S /D=%TEMP%\...`). O atualizador instala por cima da pasta
; gravada em `InstallLocation`, então cada versão nova mantinha o lugar errado,
; e a limpeza automática do Windows podia apagar o app.
;
; Roda no fim da seção de instalação, com a pasta antiga já atualizada e
; registrada: se a cópia falhar (disco, permissão, arquivo em uso), a pessoa
; continua com ela, que abre, e a próxima atualização tenta de novo. A pasta
; antiga não é apagada aqui: o app faz isso ao abrir da pasta nova, depois de
; corrigir o que é da pessoa (`electron/core/mudanca-de-pasta.cjs`).
!macro customInstall
  Var /GLOBAL felixoAnterior
  Var /GLOBAL felixoPadrao
  Var /GLOBAL felixoPadraoExistia
  Var /GLOBAL felixoPastaLonga
  Var /GLOBAL felixoTempLongo

  ; O mesmo tipo de instalação, na pasta padrão dele. A pasta anterior foi lida
  ; do registro pelo electron-builder antes da desinstalação.
  ${if} $installMode == "all"
    StrCpy $felixoAnterior $perMachineInstallationFolder
    StrCpy $felixoPadrao "$PROGRAMFILES64\${APP_FILENAME}"
  ${else}
    StrCpy $felixoAnterior $perUserInstallationFolder
    StrCpy $felixoPadrao "$LOCALAPPDATA\Programs\${APP_FILENAME}"
  ${endIf}

  StrCpy $felixoPastaLonga $INSTDIR
  !insertmacro felixoCaminhoLongo $felixoPastaLonga
  StrCpy $felixoTempLongo $TEMP
  !insertmacro felixoCaminhoLongo $felixoTempLongo

  ; Atualização no mesmo lugar: a pasta de agora é a anterior (o assistente pode
  ; acrescentar `\${APP_FILENAME}`). Instalação nova com `/D=` fica onde pediram.
  StrLen $0 $felixoAnterior
  StrCpy $0 $INSTDIR $0
  ; `$TEMP` é de quem roda o instalador: elevado por outra conta, é a pasta dela,
  ; e o que reconhece a da pessoa é o trecho padrão do Windows.
  StrLen $1 "$felixoTempLongo\"
  StrCpy $1 $felixoPastaLonga $1
  ${StrContains} $2 "\AppData\Local\Temp\" $felixoPastaLonga

  ${if} $felixoAnterior != ""
  ${andIf} $0 == $felixoAnterior
    ${if} $1 == "$felixoTempLongo\"
    ${orIf} $2 != ""
      StrCpy $felixoPadraoExistia "0"
      ${if} ${FileExists} "$felixoPadrao\*.*"
        StrCpy $felixoPadraoExistia "1"
      ${endIf}

      ; O pacote extraído não serve mais: sem ele, a cópia não pede mais disco
      ; do que a atualização já pediu.
      RMDir /r "$PLUGINSDIR\7z-out"
      ClearErrors
      CreateDirectory "$felixoPadrao"
      CopyFiles /SILENT "$INSTDIR\*.*" "$felixoPadrao"

      ${if} ${Errors}
      ${orIfNot} ${FileExists} "$felixoPadrao\${APP_EXECUTABLE_FILENAME}"
      ${orIfNot} ${FileExists} "$felixoPadrao\resources\app.asar"
        ${if} $felixoPadraoExistia == "0"
          RMDir /r "$felixoPadrao"
        ${endIf}
        ClearErrors
      ${else}
        ; Os bilhetes que o app lê, em UTF-16: o caminho pode ter acento.
        FileOpen $0 "$felixoPadrao\instalacao-anterior.txt" w
        FileWriteUTF16LE $0 $felixoAnterior
        FileClose $0
        FileOpen $0 "$INSTDIR\instalacao-nova.txt" w
        FileWriteUTF16LE $0 "$felixoPadrao\${APP_EXECUTABLE_FILENAME}"
        FileClose $0

        StrCpy $INSTDIR $felixoPadrao
        StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        SetOutPath $INSTDIR
        !insertmacro registryAddInstallInfo
        !insertmacro registerFileAssociations
        ; Só os atalhos que existem: quem apagou o da Área de Trabalho não o quer de volta.
        StrCpy $keepShortcuts "false"
        ${if} ${FileExists} "$newStartMenuLink"
          !insertmacro addStartMenuLink $keepShortcuts
        ${else}
          StrCpy $launchLink $appExe
        ${endIf}
        ${if} ${FileExists} "$newDesktopLink"
          !insertmacro addDesktopLink $keepShortcuts
        ${endIf}
      ${endIf}
    ${endIf}
  ${endIf}
!macroend

; Desinstalar tira do Agendador as rotinas que o app criou (pasta própria). Na
; atualização o desinstalador antigo também roda (`isUpdated`): aí elas ficam.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "Get-ScheduledTask -TaskPath '\Felixo AI Core\' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$$false"`
    Pop $R0
  ${endIf}
!macroend
