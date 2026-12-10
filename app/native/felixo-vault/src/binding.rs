//! Cola com o Node-API. Sem lógica: cada função expõe o núcleo de `lib.rs` por `guard`.

use napi::{Error, Result, Status};
use napi_derive::napi;

use crate::{guard, ABI_VERSION};

/// Versão da ABI deste addon (JS: `abiVersion()`).
#[napi]
pub fn abi_version() -> Result<u32> {
    guard(|| ABI_VERSION).map_err(|mensagem| Error::new(Status::GenericFailure, mensagem))
}
