//! Backend real: o chaveiro do sistema pelo crate `keyring` (modo `v1`).
//! Windows Credential Manager, Keychain do macOS, Secret Service no Linux.

use keyring::Entry;
use zeroize::Zeroizing;

use crate::cofre::{Backend, Codigo, ErroCofre, Resultado};

/// Credential Manager: `CRED_MAX_CREDENTIAL_BLOB_SIZE` = 5 * 512 bytes por credencial.
/// Medido no Windows 11 em R2: 2560 bytes gravam, 2561 são recusados (ver o teste
/// `limite_medido_do_windows`). O `keyring` grava o segredo em bytes (`set_secret`), então o
/// limite vale em bytes UTF-8, sem a dobra do UTF-16.
#[cfg(windows)]
const LIMITE_DO_BACKEND: Option<usize> = Some(2560);
#[cfg(not(windows))]
const LIMITE_DO_BACKEND: Option<usize> = None;

#[cfg(windows)]
const NOME: &str = "windows-credential-manager";
#[cfg(target_os = "macos")]
const NOME: &str = "macos-keychain";
#[cfg(not(any(windows, target_os = "macos")))]
const NOME: &str = "linux-secret-service";

pub struct ChaveiroDoSistema;

fn traduzir(erro: keyring::Error) -> ErroCofre {
    use keyring::Error as E;
    // A mensagem do `keyring` descreve a falha da plataforma, nunca o segredo.
    let texto = erro.to_string();
    let codigo = match erro {
        E::BadEncoding(_) | E::BadDataFormat(..) | E::BadStoreFormat(_) | E::Ambiguous(_) => {
            Codigo::Ilegivel
        }
        E::TooLong(..) => Codigo::LimiteDoBackend,
        E::Invalid(..) => Codigo::Interno,
        // PlatformFailure, NoStorageAccess, NoDefaultStore, NotSupportedByStore e o que vier.
        _ => Codigo::Indisponivel,
    };
    ErroCofre::new(codigo, texto)
}

fn entrada(servico: &str, conta: &str) -> Resultado<Entry> {
    Entry::new(servico, conta).map_err(traduzir)
}

impl Backend for ChaveiroDoSistema {
    fn nome(&self) -> &'static str {
        NOME
    }

    fn limite_bytes(&self) -> Option<usize> {
        LIMITE_DO_BACKEND
    }

    fn ler(&self, servico: &str, conta: &str) -> Resultado<Option<Zeroizing<Vec<u8>>>> {
        match entrada(servico, conta)?.get_secret() {
            Ok(bytes) => Ok(Some(Zeroizing::new(bytes))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(erro) => Err(traduzir(erro)),
        }
    }

    fn gravar(&self, servico: &str, conta: &str, bytes: &[u8]) -> Resultado<()> {
        entrada(servico, conta)?.set_secret(bytes).map_err(traduzir)
    }

    fn apagar(&self, servico: &str, conta: &str) -> Resultado<()> {
        match entrada(servico, conta)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(erro) => Err(traduzir(erro)),
        }
    }
}

#[cfg(test)]
mod tests {
    //! Estes testes usam o chaveiro de verdade, num serviço de teste com nome único que é
    //! apagado no fim. Sem chaveiro (Linux sem Secret Service, CI sem sessão), pulam com aviso.
    use super::*;
    use crate::cofre::{Cofre, LIMITE_VALOR_BYTES};
    use std::time::{SystemTime, UNIX_EPOCH};

    /// Prefixo único por teste; o `Drop` apaga tudo o que o teste gravou nele.
    struct Servico {
        prefixo: String,
        areas: Vec<&'static str>,
    }

    impl Servico {
        fn novo(rotulo: &str) -> Option<Self> {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let s = Self {
                prefixo: format!(
                    "felixo-ai-core-teste/{rotulo}-{}-{nanos}",
                    std::process::id()
                ),
                areas: vec!["notion", "mcp"],
            };
            match ChaveiroDoSistema.ler(&format!("{}/notion", s.prefixo), "sonda") {
                Ok(_) => Some(s),
                Err(erro) => {
                    eprintln!(
                        "AVISO: sem chaveiro do sistema neste ambiente, teste pulado ({}).",
                        erro.mensagem
                    );
                    None
                }
            }
        }
        fn cofre(&self) -> Cofre<ChaveiroDoSistema> {
            Cofre::new(ChaveiroDoSistema, self.prefixo.clone())
        }
    }

    impl Drop for Servico {
        fn drop(&mut self) {
            // Apaga valores e índice pelos nomes que o teste usou (a lista vem do próprio cofre).
            let cofre = self.cofre();
            for area in &self.areas {
                for nome in cofre.list(area).unwrap_or_default() {
                    let _ = cofre.delete(area, &nome);
                }
                let _ = ChaveiroDoSistema.apagar(&format!("{}/{area}", self.prefixo), "__indice__");
                for extra in ["limite", "limite+1"] {
                    let _ = ChaveiroDoSistema.apagar(&format!("{}/{area}", self.prefixo), extra);
                }
            }
        }
    }

    #[test]
    fn ida_e_volta_no_chaveiro_real() {
        let Some(s) = Servico::novo("ida-e-volta") else {
            return;
        };
        let c = s.cofre();
        assert_eq!(c.get("notion", "token").unwrap(), None);
        c.set("notion", "token", "segredo-ã-1").unwrap();
        c.set("notion", "outro", "segredo-2").unwrap();
        assert_eq!(
            c.get("notion", "token").unwrap().unwrap().as_str(),
            "segredo-ã-1"
        );
        assert!(c.has("notion", "outro").unwrap());
        assert_eq!(c.list("notion").unwrap(), vec!["outro", "token"]);
        assert_eq!(c.status().areas["notion"], Some(2));
        c.delete("notion", "token").unwrap();
        c.delete("notion", "outro").unwrap();
        assert_eq!(c.get("notion", "token").unwrap(), None);
        assert_eq!(c.list("notion").unwrap(), Vec::<String>::new());
    }

    #[test]
    fn valor_de_4096_bytes_ou_recusa_clara_do_backend() {
        let Some(s) = Servico::novo("4096") else {
            return;
        };
        let c = s.cofre();
        let valor = "a".repeat(LIMITE_VALOR_BYTES);
        match (
            c.set("mcp", "grande", &valor),
            ChaveiroDoSistema.limite_bytes(),
        ) {
            (Ok(()), None) => assert_eq!(
                c.get("mcp", "grande").unwrap().unwrap().len(),
                LIMITE_VALOR_BYTES
            ),
            (Err(erro), Some(_)) => assert_eq!(erro.codigo, Codigo::LimiteDoBackend),
            (resultado, limite) => {
                panic!("combinação inesperada: {resultado:?} com limite {limite:?}")
            }
        }
    }

    /// A medição pedida no plano: acha o maior valor que o chaveiro aceita (só no Windows,
    /// onde há limite conhecido) e confere que `LIMITE_DO_BACKEND` é exatamente ele.
    #[cfg(windows)]
    #[test]
    fn limite_medido_do_windows() {
        let Some(s) = Servico::novo("limite") else {
            return;
        };
        let servico = format!("{}/notion", s.prefixo);
        let limite = LIMITE_DO_BACKEND.unwrap();
        // Direto no backend (sem a pré-checagem do `Cofre`), para ver o que o Windows faz.
        ChaveiroDoSistema
            .gravar(&servico, "limite", &vec![b'x'; limite])
            .unwrap();
        assert_eq!(
            ChaveiroDoSistema
                .ler(&servico, "limite")
                .unwrap()
                .unwrap()
                .len(),
            limite
        );
        let erro = ChaveiroDoSistema
            .gravar(&servico, "limite+1", &vec![b'x'; limite + 1])
            .unwrap_err();
        eprintln!(
            "Windows recusa {} bytes com: {:?} / {}",
            limite + 1,
            erro.codigo,
            erro.mensagem
        );
        assert!(!ChaveiroDoSistema
            .ler(&servico, "limite+1")
            .unwrap()
            .is_some());
    }

    #[test]
    fn traduz_os_erros_do_keyring() {
        use keyring::Error as E;
        assert_eq!(
            traduzir(E::BadEncoding(vec![0xff])).codigo,
            Codigo::Ilegivel
        );
        assert_eq!(
            traduzir(E::TooLong("x".into(), 1)).codigo,
            Codigo::LimiteDoBackend
        );
        assert_eq!(traduzir(E::NoDefaultStore).codigo, Codigo::Indisponivel);
        assert_eq!(
            traduzir(E::Invalid("a".into(), "b".into())).codigo,
            Codigo::Interno
        );
    }
}
