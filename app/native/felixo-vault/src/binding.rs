//! Cola com o Node-API. Sem regra de negócio: cada função expõe o `Cofre` por `executar`
//! (que inclui o `catch_unwind`) e traduz `ErroCofre` em exceção JS com `error.code`
//! (`VAULT_*`, ver `Codigo`) e a mensagem em português.

use std::collections::HashMap;
use std::sync::OnceLock;

use napi::{Error, Result};
use napi_derive::napi;
use zeroize::Zeroizing;

use crate::backend::ChaveiroDoSistema;
use crate::cofre::{Cofre, ErroCofre};
use crate::{executar, guard, ABI_VERSION};

fn para_js(erro: ErroCofre) -> Error<String> {
    Error::new(erro.codigo.como_str().to_owned(), erro.mensagem)
}

/// Serviço do chaveiro: `<prefixo>/<área>`. `FELIXO_VAULT_PREFIXO` existe só para testes
/// (apontar para um serviço descartável); o app não define.
fn cofre() -> &'static Cofre<ChaveiroDoSistema> {
    static COFRE: OnceLock<Cofre<ChaveiroDoSistema>> = OnceLock::new();
    COFRE.get_or_init(|| {
        let prefixo = std::env::var("FELIXO_VAULT_PREFIXO")
            .ok()
            .filter(|p| !p.trim().is_empty())
            .unwrap_or_else(|| "felixo-ai-core".to_owned());
        Cofre::new(ChaveiroDoSistema, prefixo)
    })
}

/// Versão da ABI deste addon (JS: `abiVersion()`).
#[napi]
pub fn abi_version() -> Result<u32, String> {
    guard(|| ABI_VERSION).map_err(|mensagem| Error::new("VAULT_INTERNO".to_owned(), mensagem))
}

/// `true` se a entrada existe (não lê o valor para o JS).
#[napi]
pub fn has(area: String, nome: String) -> Result<bool, String> {
    executar(|| cofre().has(&area, &nome)).map_err(para_js)
}

/// O valor, ou `null` se não existe. Existe e não dá para ler: lança `VAULT_ILEGIVEL`.
#[napi]
pub fn get(area: String, nome: String) -> Result<Option<String>, String> {
    // O `Zeroizing<String>` do núcleo é apagado ao sair; só a cópia entregue ao JS sobrevive.
    executar(|| {
        cofre()
            .get(&area, &nome)
            .map(|v| v.map(|z| z.as_str().to_owned()))
    })
    .map_err(para_js)
}

#[napi]
pub fn set(area: String, nome: String, valor: String) -> Result<(), String> {
    let valor = Zeroizing::new(valor);
    executar(|| cofre().set(&area, &nome, &valor)).map_err(para_js)
}

/// Apagar o que não existe é sucesso.
#[napi]
pub fn delete(area: String, nome: String) -> Result<(), String> {
    executar(|| cofre().delete(&area, &nome)).map_err(para_js)
}

/// Só os nomes, em ordem.
#[napi]
pub fn list(area: String) -> Result<Vec<String>, String> {
    executar(|| cofre().list(&area)).map_err(para_js)
}

#[napi(object)]
pub struct StatusDoCofre {
    /// `windows-credential-manager`, `macos-keychain` ou `linux-secret-service`.
    pub backend: String,
    pub disponivel: bool,
    /// Código `VAULT_*` de por que o chaveiro está indisponível.
    pub motivo: Option<String>,
    pub limite_valor_bytes: u32,
    /// Teto por entrada do chaveiro (Windows: 2560); ausente quando não há teto conhecido.
    pub limite_do_backend_bytes: Option<u32>,
    /// Quantos nomes cada área tem; `null` se o índice da área não pôde ser lido.
    pub areas: HashMap<String, Option<u32>>,
}

/// Backend e contagem por área. NUNCA devolve valores.
#[napi]
pub fn status() -> Result<StatusDoCofre, String> {
    executar(|| {
        let s = cofre().status();
        Ok(StatusDoCofre {
            backend: s.backend,
            disponivel: s.disponivel,
            motivo: s.motivo,
            limite_valor_bytes: s.limite_valor_bytes,
            limite_do_backend_bytes: s.limite_do_backend_bytes,
            areas: s.areas.into_iter().collect(),
        })
    })
    .map_err(para_js)
}
