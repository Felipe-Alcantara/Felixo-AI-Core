//! Cola com o Node-API. Sem regra de negócio: cada função expõe o `Cofre` por `executar`
//! (que inclui o `catch_unwind`) e traduz `ErroCofre` em exceção JS com `error.code`
//! (`VAULT_*`, ver `Codigo`) e a mensagem em português.

use std::collections::HashMap;
use std::sync::OnceLock;

use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Env, Error, Result, Task};
use napi_derive::napi;
use zeroize::Zeroizing;

use crate::backend::ChaveiroDoSistema;
use crate::cofre::{Cofre, ErroCofre};
use crate::envio::{self, chave_da_origem, Falha};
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

/// A chave do ditado, se a cópia no cofre é a do arquivo cifrado `origem`.
fn chave_do_ditado(origem: &str) -> Option<Zeroizing<String>> {
    let valor = executar(|| cofre().get("speech", "apiKey"))
        .ok()
        .flatten()?;
    chave_da_origem(&valor, origem).map(|chave| Zeroizing::new(chave.to_owned()))
}

/// O cofre tem a chave copiada do arquivo cifrado `origem`? O valor não passa pelo JS.
#[napi]
pub fn speech_key_ready(origem: String) -> Result<bool, String> {
    guard(|| chave_do_ditado(&origem).is_some())
        .map_err(|mensagem| Error::new("VAULT_INTERNO".to_owned(), mensagem))
}

#[napi(object)]
pub struct RespostaDoDitado {
    pub status: u32,
    pub body: String,
    /// `SEM_CHAVE` (nada saiu da máquina), `PRAZO` ou `REDE`; ausente quando a API respondeu.
    pub error: Option<String>,
}

pub struct EnvioDoDitado {
    origem: String,
    url: String,
    tipo: String,
    corpo: Vec<u8>,
}

fn falhou(codigo: &str) -> RespostaDoDitado {
    RespostaDoDitado {
        status: 0,
        body: String::new(),
        error: Some(codigo.to_owned()),
    }
}

impl Task for EnvioDoDitado {
    type Output = RespostaDoDitado;
    type JsValue = RespostaDoDitado;

    /// Roda fora da thread principal: a requisição pode levar até o prazo inteiro.
    fn compute(&mut self) -> Result<Self::Output> {
        let resposta = guard(|| {
            let Some(chave) = chave_do_ditado(&self.origem) else {
                return falhou("SEM_CHAVE");
            };
            match envio::enviar(&self.url, &self.tipo, &self.corpo, &chave, envio::PRAZO) {
                Ok(r) => RespostaDoDitado {
                    status: r.status.into(),
                    body: r.corpo,
                    error: None,
                },
                Err(Falha::Prazo) => falhou("PRAZO"),
                Err(Falha::Rede) => falhou("REDE"),
            }
        });
        // Um panic pode ter vindo depois do envio: `REDE` não reenvia.
        Ok(resposta.unwrap_or_else(|_| falhou("REDE")))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

/// Envia `body` (o multipart montado no JS) com `Authorization: Bearer <chave do cofre>`.
#[napi]
pub fn speech_transcribe(
    origem: String,
    url: String,
    content_type: String,
    body: Buffer,
) -> AsyncTask<EnvioDoDitado> {
    AsyncTask::new(EnvioDoDitado {
        origem,
        url,
        tipo: content_type,
        corpo: body.to_vec(),
    })
}
