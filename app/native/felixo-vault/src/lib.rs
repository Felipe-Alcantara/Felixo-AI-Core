//! Cofre de segredos do Felixo AI Core (addon napi-rs, carregado só no processo principal).
//!
//! R1 (pipeline): só `abiVersion()`. A API do cofre (`has/get/set/delete/list/status`,
//! `keyring`, `zeroize`) chega no R2; `guard` já é o padrão de borda que ela vai usar.

use std::panic::{catch_unwind, AssertUnwindSafe};

/// Contrato entre o addon e `electron/core/native-loader.cjs` (`ABI_ESPERADA`).
/// Sobe quando a API exposta ao JS muda de forma incompatível; o loader recusa o
/// addon com versão diferente e o app segue pela reserva em JS.
pub const ABI_VERSION: u32 = 1;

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
        assert_eq!(ABI_VERSION, 1);
    }

    #[test]
    fn guard_devolve_o_valor_quando_nao_ha_panic() {
        assert_eq!(guard(|| ABI_VERSION), Ok(1));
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
}
