//! Cofre de segredos do Felixo AI Core (addon napi-rs, carregado só no processo principal).
//!
//! API (a mesma da reserva em JS, `electron/services/secret-vault.cjs`): `has`, `get`,
//! `set`, `delete`, `list` (só nomes), `status` (backend e contagem por área, nunca
//! valores) e `abiVersion`. Valores ficam no chaveiro do sistema (`keyring`); o valor é
//! apagado da memória do Rust depois do uso (`zeroize`); toda função exportada passa por
//! `catch_unwind` (`guard`), então um panic vira exceção JS.
//!
//! - `cofre`: as regras (áreas, validação, índice de nomes, códigos de erro), sem napi.
//! - `backend`: o chaveiro real.
//! - `envio`: a requisição do ditado, com a chave lida do cofre sem passar pelo JS (R5).
//! - `binding`: a cola com o Node-API.

use std::panic::{catch_unwind, AssertUnwindSafe};

mod backend;
mod cofre;
// Só a cola do napi usa o envio: no `cargo test` fica como código sem chamador.
#[cfg_attr(test, allow(dead_code))]
mod envio;

pub use cofre::{Codigo, ErroCofre};

/// Contrato entre o addon e `electron/core/native-loader.cjs` (`ABI_ESPERADA`).
/// Sobe quando a API exposta ao JS muda de forma incompatível; o loader recusa o
/// addon com versão diferente e o app segue pela reserva em JS.
/// 1 = só `abiVersion` (R1). 2 = API do cofre (R2). 3 = envio do ditado (R5).
pub const ABI_VERSION: u32 = 3;

/// Borda do addon: um `panic` vira `Err(mensagem)` em vez de derrubar o processo
/// principal. Toda função exposta ao JS passa por aqui.
pub(crate) fn guard<T>(f: impl FnOnce() -> T) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(f)).map_err(|causa| {
        let texto = causa
            .downcast_ref::<&str>()
            .map(|s| (*s).to_string())
            .or_else(|| causa.downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "panic sem mensagem".to_string());
        format!("panic no cofre nativo: {texto}")
    })
}

/// `guard` para operações do cofre: o panic vira `ErroCofre` com código `VAULT_INTERNO`.
#[cfg_attr(test, allow(dead_code))]
pub(crate) fn executar<T>(f: impl FnOnce() -> cofre::Resultado<T>) -> cofre::Resultado<T> {
    guard(f)
        .map_err(|mensagem| ErroCofre::new(Codigo::Interno, mensagem))
        .and_then(|resultado| resultado)
}

// A cola do napi fica fora do `cargo test`: o binário de teste não é carregado pelo
// Node, então não existem os símbolos `napi_*` e o linker (Linux/macOS) falharia.
// A cola é exercitada pelo carregamento real (`node -e`, CI e release-smoke).
#[cfg(not(test))]
mod binding;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn abi_version_e_a_esperada_pelo_loader() {
        assert_eq!(ABI_VERSION, 3);
    }

    #[test]
    fn guard_devolve_o_valor_quando_nao_ha_panic() {
        assert_eq!(guard(|| ABI_VERSION), Ok(ABI_VERSION));
    }

    #[test]
    fn guard_converte_panic_de_str_em_erro() {
        let erro = guard(|| -> u32 { panic!("falhou aqui") }).unwrap_err();
        assert_eq!(erro, "panic no cofre nativo: falhou aqui");
    }

    #[test]
    fn guard_converte_panic_formatado_em_erro() {
        let n = 7;
        let erro = guard(|| -> u32 { panic!("valor {n}") }).unwrap_err();
        assert_eq!(erro, "panic no cofre nativo: valor 7");
    }

    #[test]
    fn executar_converte_panic_em_erro_interno() {
        let erro = executar(|| -> cofre::Resultado<u32> { panic!("explodiu") }).unwrap_err();
        assert_eq!(erro.codigo, Codigo::Interno);
        assert_eq!(erro.mensagem, "panic no cofre nativo: explodiu");
    }

    #[test]
    fn executar_preserva_ok_e_erro_do_cofre() {
        assert_eq!(executar(|| Ok(3)), Ok(3));
        let erro =
            executar(|| -> cofre::Resultado<()> { Err(ErroCofre::new(Codigo::Ilegivel, "x")) });
        assert_eq!(erro.unwrap_err().codigo, Codigo::Ilegivel);
    }
}
