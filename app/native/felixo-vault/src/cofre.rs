//! Núcleo do cofre: regras da API (áreas, validação, índice, códigos de erro) sobre um
//! `Backend` qualquer. Não conhece napi nem `keyring`, por isso é testável com um
//! backend em memória (`cargo test` sem chaveiro real).

use std::collections::BTreeMap;
use std::sync::Mutex;

use zeroize::Zeroizing;

/// Áreas válidas (o contrato do plano, seção 4.2). Qualquer outra é erro.
pub const AREAS: [&str; 4] = ["cli-accounts", "notion", "mcp", "speech"];

/// Teto do valor, em bytes UTF-8. É o mesmo da reserva em JS (item 0.7 do plano).
pub const LIMITE_VALOR_BYTES: usize = 4096;

/// Teto do nome, em caracteres.
pub const LIMITE_NOME_CHARS: usize = 128;

/// Nome reservado: guarda a lista de nomes da área (o chaveiro não sabe listar).
pub(crate) const NOME_DO_INDICE: &str = "__indice__";

/// Nome reservado da sonda de disponibilidade do `status()`. Nunca é gravado.
const NOME_DA_SONDA: &str = "__sonda__";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Codigo {
    /// Área fora de `AREAS`.
    AreaInvalida,
    /// Nome vazio, grande demais, com caractere de controle, com espaço nas pontas ou reservado.
    NomeInvalido,
    /// Valor vazio. Vazio não é segredo: para apagar, use `delete`.
    ValorInvalido,
    /// Valor acima de `LIMITE_VALOR_BYTES`.
    ValorGrande,
    /// Existe, mas não dá para ler (bytes que não são UTF-8, formato inesperado, entrada ambígua,
    /// índice corrompido). NUNCA se trata como "ausente".
    Ilegivel,
    /// O chaveiro do sistema não responde (travado, sem Secret Service, sem acesso).
    Indisponivel,
    /// O valor (ou o índice) cabe no teto do cofre mas passa do limite do chaveiro (Windows:
    /// 2560 bytes por credencial). A fachada JS cai para a reserva.
    LimiteDoBackend,
    /// Panic capturado na borda, ou erro que não devia acontecer.
    Interno,
}

impl Codigo {
    /// O texto que vira `error.code` no JS.
    pub fn como_str(self) -> &'static str {
        match self {
            Codigo::AreaInvalida => "VAULT_AREA_INVALIDA",
            Codigo::NomeInvalido => "VAULT_NOME_INVALIDO",
            Codigo::ValorInvalido => "VAULT_VALOR_INVALIDO",
            Codigo::ValorGrande => "VAULT_VALOR_GRANDE",
            Codigo::Ilegivel => "VAULT_ILEGIVEL",
            Codigo::Indisponivel => "VAULT_INDISPONIVEL",
            Codigo::LimiteDoBackend => "VAULT_LIMITE_DO_BACKEND",
            Codigo::Interno => "VAULT_INTERNO",
        }
    }
}

/// Erro do cofre. A mensagem nunca carrega o valor de um segredo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErroCofre {
    pub codigo: Codigo,
    pub mensagem: String,
}

impl ErroCofre {
    pub fn new(codigo: Codigo, mensagem: impl Into<String>) -> Self {
        Self {
            codigo,
            mensagem: mensagem.into(),
        }
    }
}

pub type Resultado<T> = Result<T, ErroCofre>;

/// Onde os bytes realmente ficam. `servico` já vem com o prefixo e a área.
pub trait Backend: Send + Sync {
    /// Nome estável para o `status()`.
    fn nome(&self) -> &'static str;
    /// Maior número de bytes por entrada que o chaveiro aceita, se houver teto conhecido.
    fn limite_bytes(&self) -> Option<usize>;
    /// `Ok(None)` só quando a entrada NÃO existe; qualquer outra falha é erro.
    fn ler(&self, servico: &str, conta: &str) -> Resultado<Option<Zeroizing<Vec<u8>>>>;
    fn gravar(&self, servico: &str, conta: &str, bytes: &[u8]) -> Resultado<()>;
    /// Apagar o que não existe é sucesso.
    fn apagar(&self, servico: &str, conta: &str) -> Resultado<()>;
}

/// Contagem de uma área no `status()`: `None` quando o índice não pôde ser lido.
pub type Contagens = BTreeMap<String, Option<u32>>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StatusCofre {
    pub backend: String,
    pub disponivel: bool,
    /// Código do erro que tornou o chaveiro indisponível; `None` quando disponível.
    pub motivo: Option<String>,
    pub limite_valor_bytes: u32,
    pub limite_do_backend_bytes: Option<u32>,
    pub areas: Contagens,
}

pub struct Cofre<B: Backend> {
    backend: B,
    prefixo: String,
    /// Serializa o ler-alterar-gravar do índice dentro do processo.
    trava: Mutex<()>,
}

impl<B: Backend> Cofre<B> {
    pub fn new(backend: B, prefixo: impl Into<String>) -> Self {
        Self {
            backend,
            prefixo: prefixo.into(),
            trava: Mutex::new(()),
        }
    }

    fn servico(&self, area: &str) -> String {
        format!("{}/{}", self.prefixo, area)
    }

    fn travar(&self) -> std::sync::MutexGuard<'_, ()> {
        // Um panic em outra chamada não invalida o chaveiro: segue com a trava.
        self.trava.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn has(&self, area: &str, nome: &str) -> Resultado<bool> {
        validar_area(area)?;
        validar_nome(nome)?;
        Ok(self.backend.ler(&self.servico(area), nome)?.is_some())
    }

    /// `Ok(None)` = ausente. Bytes que não são UTF-8 = `Ilegivel`.
    pub fn get(&self, area: &str, nome: &str) -> Resultado<Option<Zeroizing<String>>> {
        validar_area(area)?;
        validar_nome(nome)?;
        let Some(bytes) = self.backend.ler(&self.servico(area), nome)? else {
            return Ok(None);
        };
        let texto = std::str::from_utf8(&bytes).map_err(|_| {
            ErroCofre::new(
                Codigo::Ilegivel,
                format!("O segredo '{nome}' em '{area}' existe, mas não é texto UTF-8 válido."),
            )
        })?;
        Ok(Some(Zeroizing::new(texto.to_owned())))
    }

    pub fn set(&self, area: &str, nome: &str, valor: &str) -> Resultado<()> {
        validar_area(area)?;
        validar_nome(nome)?;
        if valor.is_empty() {
            return Err(ErroCofre::new(
                Codigo::ValorInvalido,
                "Valor vazio não é um segredo; use delete para apagar.",
            ));
        }
        if valor.len() > LIMITE_VALOR_BYTES {
            return Err(ErroCofre::new(
                Codigo::ValorGrande,
                format!(
                    "O valor passa de {LIMITE_VALOR_BYTES} bytes ({} bytes).",
                    valor.len()
                ),
            ));
        }
        let limite = self.backend.limite_bytes();
        if let Some(limite) = limite {
            if valor.len() > limite {
                return Err(ErroCofre::new(
                    Codigo::LimiteDoBackend,
                    format!(
                        "O valor ({} bytes) passa do limite do chaveiro do sistema ({limite} bytes).",
                        valor.len()
                    ),
                ));
            }
        }

        let _trava = self.travar();
        let servico = self.servico(area);
        // O índice é lido ANTES de gravar o valor: índice ilegível aborta sem escrever nada,
        // e um índice que estouraria o limite do chaveiro também.
        let mut nomes = self.ler_indice(&servico, area)?;
        let novo = match nomes.binary_search_by(|n| n.as_str().cmp(nome)) {
            Ok(_) => false,
            Err(posicao) => {
                nomes.insert(posicao, nome.to_owned());
                true
            }
        };
        let indice = serializar_indice(&nomes);
        if novo {
            if let Some(limite) = limite {
                if indice.len() > limite {
                    return Err(ErroCofre::new(
                        Codigo::LimiteDoBackend,
                        format!("A lista de nomes de '{area}' passaria do limite do chaveiro ({limite} bytes)."),
                    ));
                }
            }
        }

        // Valor primeiro, índice depois: uma queda no meio deixa um valor sem nome na lista
        // (invisível ao `list`, achado por `has`/`get`), nunca um nome sem valor.
        self.backend.gravar(&servico, nome, valor.as_bytes())?;
        if novo {
            self.backend
                .gravar(&servico, NOME_DO_INDICE, indice.as_bytes())?;
        }
        Ok(())
    }

    pub fn delete(&self, area: &str, nome: &str) -> Resultado<()> {
        validar_area(area)?;
        validar_nome(nome)?;
        let _trava = self.travar();
        let servico = self.servico(area);
        // Índice primeiro, valor depois (o inverso do `set`), pelo mesmo motivo. Se o índice
        // está ilegível, o valor é apagado mesmo assim: um segredo não pode ficar preso.
        if let Ok(mut nomes) = self.ler_indice(&servico, area) {
            if let Ok(posicao) = nomes.binary_search_by(|n| n.as_str().cmp(nome)) {
                nomes.remove(posicao);
                if nomes.is_empty() {
                    self.backend.apagar(&servico, NOME_DO_INDICE)?;
                } else {
                    self.backend.gravar(
                        &servico,
                        NOME_DO_INDICE,
                        serializar_indice(&nomes).as_bytes(),
                    )?;
                }
            }
        }
        self.backend.apagar(&servico, nome)
    }

    /// Só os nomes, em ordem. Índice ilegível = erro, nunca lista vazia.
    pub fn list(&self, area: &str) -> Resultado<Vec<String>> {
        validar_area(area)?;
        let _trava = self.travar();
        self.ler_indice(&self.servico(area), area)
    }

    /// Nunca devolve valores. Chaveiro indisponível não é erro: vira `disponivel: false`.
    pub fn status(&self) -> StatusCofre {
        let mut status = StatusCofre {
            backend: self.backend.nome().to_owned(),
            disponivel: true,
            motivo: None,
            limite_valor_bytes: LIMITE_VALOR_BYTES as u32,
            limite_do_backend_bytes: self.backend.limite_bytes().map(|n| n as u32),
            areas: AREAS.iter().map(|a| ((*a).to_owned(), None)).collect(),
        };
        let _trava = self.travar();
        if let Err(erro) = self.backend.ler(&self.servico(AREAS[0]), NOME_DA_SONDA) {
            status.disponivel = false;
            status.motivo = Some(erro.codigo.como_str().to_owned());
            return status;
        }
        for area in AREAS {
            let contagem = self
                .ler_indice(&self.servico(area), area)
                .ok()
                .map(|nomes| nomes.len() as u32);
            status.areas.insert(area.to_owned(), contagem);
        }
        status
    }

    fn ler_indice(&self, servico: &str, area: &str) -> Resultado<Vec<String>> {
        let Some(bytes) = self.backend.ler(servico, NOME_DO_INDICE)? else {
            return Ok(Vec::new());
        };
        let ilegivel = || {
            ErroCofre::new(
                Codigo::Ilegivel,
                format!("A lista de nomes da área '{area}' está corrompida."),
            )
        };
        let texto = std::str::from_utf8(&bytes).map_err(|_| ilegivel())?;
        let mut nomes: Vec<String> = Vec::new();
        for nome in texto.split('\n') {
            // Cada linha passa pela mesma validação do `set`; ordem estrita e sem repetição.
            if validar_nome(nome).is_err()
                || nomes.last().is_some_and(|ultimo| ultimo.as_str() >= nome)
            {
                return Err(ilegivel());
            }
            nomes.push(nome.to_owned());
        }
        Ok(nomes)
    }
}

/// Um nome por linha: o formato mais compacto (o Windows aceita só 2560 bytes por entrada)
/// e sem ambiguidade, porque `validar_nome` proíbe caractere de controle.
fn serializar_indice(nomes: &[String]) -> Zeroizing<String> {
    Zeroizing::new(nomes.join("\n"))
}

pub fn validar_area(area: &str) -> Resultado<()> {
    if AREAS.contains(&area) {
        Ok(())
    } else {
        Err(ErroCofre::new(
            Codigo::AreaInvalida,
            format!(
                "Área desconhecida '{}'. Válidas: {}.",
                area.escape_debug(),
                AREAS.join(", ")
            ),
        ))
    }
}

pub fn validar_nome(nome: &str) -> Resultado<()> {
    let invalido = |motivo: &str| {
        Err(ErroCofre::new(
            Codigo::NomeInvalido,
            format!("Nome inválido: {motivo}."),
        ))
    };
    if nome.is_empty() {
        return invalido("vazio");
    }
    if nome.chars().count() > LIMITE_NOME_CHARS {
        return invalido("passa de 128 caracteres");
    }
    if nome.chars().any(char::is_control) {
        return invalido("tem caractere de controle");
    }
    if nome != nome.trim() {
        return invalido("tem espaço no começo ou no fim");
    }
    if nome == NOME_DO_INDICE || nome == NOME_DA_SONDA {
        return invalido("nome reservado");
    }
    Ok(())
}

#[cfg(test)]
pub(crate) mod teste {
    //! Backend em memória, com falhas injetáveis, para os testes do núcleo.
    use super::*;
    use std::collections::HashMap;

    #[derive(Default)]
    pub struct Memoria {
        pub itens: Mutex<HashMap<(String, String), Vec<u8>>>,
        pub limite: Option<usize>,
        /// Se `Some`, toda operação falha com este código.
        pub falha: Mutex<Option<Codigo>>,
    }

    impl Memoria {
        fn checar(&self) -> Resultado<()> {
            match *self.falha.lock().unwrap() {
                Some(codigo) => Err(ErroCofre::new(codigo, "falha injetada")),
                None => Ok(()),
            }
        }
        pub fn plantar(&self, servico: &str, conta: &str, bytes: &[u8]) {
            self.itens
                .lock()
                .unwrap()
                .insert((servico.to_owned(), conta.to_owned()), bytes.to_vec());
        }
        pub fn existe(&self, servico: &str, conta: &str) -> bool {
            self.itens
                .lock()
                .unwrap()
                .contains_key(&(servico.to_owned(), conta.to_owned()))
        }
    }

    impl Backend for Memoria {
        fn nome(&self) -> &'static str {
            "memoria"
        }
        fn limite_bytes(&self) -> Option<usize> {
            self.limite
        }
        fn ler(&self, servico: &str, conta: &str) -> Resultado<Option<Zeroizing<Vec<u8>>>> {
            self.checar()?;
            Ok(self
                .itens
                .lock()
                .unwrap()
                .get(&(servico.to_owned(), conta.to_owned()))
                .map(|b| Zeroizing::new(b.clone())))
        }
        fn gravar(&self, servico: &str, conta: &str, bytes: &[u8]) -> Resultado<()> {
            self.checar()?;
            self.plantar(servico, conta, bytes);
            Ok(())
        }
        fn apagar(&self, servico: &str, conta: &str) -> Resultado<()> {
            self.checar()?;
            self.itens
                .lock()
                .unwrap()
                .remove(&(servico.to_owned(), conta.to_owned()));
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::teste::Memoria;
    use super::*;

    fn cofre() -> Cofre<Memoria> {
        Cofre::new(Memoria::default(), "teste")
    }

    fn codigo<T: std::fmt::Debug>(r: Resultado<T>) -> Codigo {
        r.unwrap_err().codigo
    }

    #[test]
    fn ausente_e_none_e_has_falso() {
        let c = cofre();
        assert_eq!(c.get("notion", "x").unwrap(), None);
        assert!(!c.has("notion", "x").unwrap());
        assert_eq!(c.list("notion").unwrap(), Vec::<String>::new());
    }

    #[test]
    fn set_get_has_list_delete_de_ida_e_volta() {
        let c = cofre();
        c.set("mcp", "b", "valor-b").unwrap();
        c.set("mcp", "a", "valor-a").unwrap();
        assert_eq!(
            c.get("mcp", "a").unwrap().as_deref().map(String::as_str),
            Some("valor-a")
        );
        assert!(c.has("mcp", "b").unwrap());
        assert_eq!(c.list("mcp").unwrap(), vec!["a", "b"]);
        c.delete("mcp", "a").unwrap();
        assert_eq!(c.get("mcp", "a").unwrap(), None);
        assert_eq!(c.list("mcp").unwrap(), vec!["b"]);
        c.delete("mcp", "b").unwrap();
        assert_eq!(c.list("mcp").unwrap(), Vec::<String>::new());
        // Lista vazia apaga o índice, não deixa entrada solta.
        assert!(!c.backend.existe("teste/mcp", NOME_DO_INDICE));
    }

    #[test]
    fn regravar_nao_duplica_o_nome_no_indice() {
        let c = cofre();
        c.set("speech", "chave", "um").unwrap();
        c.set("speech", "chave", "dois").unwrap();
        assert_eq!(c.list("speech").unwrap(), vec!["chave"]);
        assert_eq!(c.get("speech", "chave").unwrap().unwrap().as_str(), "dois");
    }

    #[test]
    fn areas_sao_isoladas() {
        let c = cofre();
        c.set("notion", "x", "n").unwrap();
        c.set("mcp", "x", "m").unwrap();
        assert_eq!(c.get("notion", "x").unwrap().unwrap().as_str(), "n");
        assert_eq!(c.list("speech").unwrap(), Vec::<String>::new());
    }

    #[test]
    fn delete_do_que_nao_existe_e_sucesso() {
        let c = cofre();
        c.delete("notion", "nada").unwrap();
    }

    #[test]
    fn area_invalida_em_todas_as_operacoes() {
        let c = cofre();
        assert_eq!(codigo(c.has("outra", "x")), Codigo::AreaInvalida);
        assert_eq!(codigo(c.get("", "x")), Codigo::AreaInvalida);
        assert_eq!(codigo(c.set("NOTION", "x", "v")), Codigo::AreaInvalida);
        assert_eq!(codigo(c.delete("notion ", "x")), Codigo::AreaInvalida);
        assert_eq!(codigo(c.list("../notion")), Codigo::AreaInvalida);
    }

    #[test]
    fn nomes_invalidos() {
        let c = cofre();
        for nome in [
            "",
            " x",
            "x ",
            "a\nb",
            "a\u{0}b",
            NOME_DO_INDICE,
            NOME_DA_SONDA,
        ] {
            assert_eq!(
                codigo(c.set("notion", nome, "v")),
                Codigo::NomeInvalido,
                "{nome:?}"
            );
            assert_eq!(
                codigo(c.get("notion", nome)),
                Codigo::NomeInvalido,
                "{nome:?}"
            );
        }
        assert_eq!(
            codigo(c.set("notion", &"n".repeat(129), "v")),
            Codigo::NomeInvalido
        );
        c.set("notion", &"n".repeat(128), "v").unwrap();
        c.set("notion", "conexão/ação:1", "v").unwrap();
    }

    #[test]
    fn valor_vazio_e_grande_demais_sao_recusados_sem_gravar() {
        let c = cofre();
        assert_eq!(codigo(c.set("notion", "x", "")), Codigo::ValorInvalido);
        c.set("notion", "x", &"a".repeat(4096)).unwrap();
        assert_eq!(
            codigo(c.set("notion", "y", &"a".repeat(4097))),
            Codigo::ValorGrande
        );
        // O teto é em bytes, não em caracteres: 2049 'ã' (2 bytes) passam de 4096.
        assert_eq!(
            codigo(c.set("notion", "z", &"ã".repeat(2049))),
            Codigo::ValorGrande
        );
        assert_eq!(c.list("notion").unwrap(), vec!["x"]);
    }

    #[test]
    fn limite_do_backend_e_erro_proprio_e_nao_grava() {
        let c = Cofre::new(
            Memoria {
                limite: Some(100),
                ..Memoria::default()
            },
            "teste",
        );
        c.set("notion", "ok", &"a".repeat(100)).unwrap();
        assert_eq!(
            codigo(c.set("notion", "grande", &"a".repeat(101))),
            Codigo::LimiteDoBackend
        );
        assert_eq!(c.list("notion").unwrap(), vec!["ok"]);
        assert!(!c.has("notion", "grande").unwrap());
    }

    #[test]
    fn indice_que_estouraria_o_limite_nao_grava_nem_o_valor() {
        let c = Cofre::new(
            Memoria {
                limite: Some(20),
                ..Memoria::default()
            },
            "teste",
        );
        c.set("mcp", "aaaaaaaa", "v").unwrap();
        c.set("mcp", "bbbbbbbb", "v").unwrap(); // índice: 8 + 1 + 8 = 17
        assert_eq!(
            codigo(c.set("mcp", "cccccccc", "v")),
            Codigo::LimiteDoBackend
        );
        assert!(!c.has("mcp", "cccccccc").unwrap());
        // Regravar um nome que já está na lista não precisa de espaço novo.
        c.set("mcp", "aaaaaaaa", "w").unwrap();
    }

    #[test]
    fn bytes_que_nao_sao_utf8_sao_ilegiveis_nunca_ausentes() {
        let c = cofre();
        c.backend.plantar("teste/notion", "x", &[0xff, 0xfe, 0x00]);
        assert_eq!(codigo(c.get("notion", "x")), Codigo::Ilegivel);
        // `has` só diz que existe.
        assert!(c.has("notion", "x").unwrap());
    }

    #[test]
    fn indice_corrompido_e_ilegivel_e_set_nao_o_sobrescreve() {
        let c = cofre();
        c.set("mcp", "a", "1").unwrap();
        for lixo in [&[0xff, 0xfe][..], b"b\na", b"a\na", b"a\n\nb", b"a\nb\x07"] {
            c.backend.plantar("teste/mcp", NOME_DO_INDICE, lixo);
            assert_eq!(codigo(c.list("mcp")), Codigo::Ilegivel, "{lixo:?}");
            assert_eq!(codigo(c.set("mcp", "novo", "v")), Codigo::Ilegivel);
            assert!(
                !c.has("mcp", "novo").unwrap(),
                "set com índice ilegível não grava o valor"
            );
            // O índice ilegível continua como estava (não foi trocado por uma lista vazia).
            assert_eq!(
                c.backend.itens.lock().unwrap()
                    [&("teste/mcp".to_owned(), NOME_DO_INDICE.to_owned())],
                lixo
            );
        }
    }

    #[test]
    fn delete_apaga_o_valor_mesmo_com_indice_ilegivel() {
        let c = cofre();
        c.set("mcp", "a", "1").unwrap();
        c.backend.plantar("teste/mcp", NOME_DO_INDICE, &[0xff]);
        c.delete("mcp", "a").unwrap();
        assert!(!c.has("mcp", "a").unwrap());
    }

    #[test]
    fn backend_indisponivel_propaga_e_nao_vira_vazio() {
        let c = cofre();
        c.set("notion", "x", "v").unwrap();
        *c.backend.falha.lock().unwrap() = Some(Codigo::Indisponivel);
        assert_eq!(codigo(c.get("notion", "x")), Codigo::Indisponivel);
        assert_eq!(codigo(c.has("notion", "x")), Codigo::Indisponivel);
        assert_eq!(codigo(c.list("notion")), Codigo::Indisponivel);
        assert_eq!(codigo(c.set("notion", "y", "v")), Codigo::Indisponivel);
        assert_eq!(codigo(c.delete("notion", "x")), Codigo::Indisponivel);
        *c.backend.falha.lock().unwrap() = None;
        assert_eq!(c.get("notion", "x").unwrap().unwrap().as_str(), "v");
    }

    #[test]
    fn status_conta_por_area_e_nunca_traz_valores() {
        let c = cofre();
        c.set("notion", "a", "SEGREDO-1").unwrap();
        c.set("notion", "b", "SEGREDO-2").unwrap();
        c.set("mcp", "m", "SEGREDO-3").unwrap();
        let s = c.status();
        assert!(s.disponivel);
        assert_eq!(s.backend, "memoria");
        assert_eq!(s.areas["notion"], Some(2));
        assert_eq!(s.areas["mcp"], Some(1));
        assert_eq!(s.areas["speech"], Some(0));
        assert_eq!(s.areas.len(), 4);
        assert!(!format!("{s:?}").contains("SEGREDO"));
        assert_eq!(s.limite_valor_bytes, 4096);
    }

    #[test]
    fn status_com_chaveiro_fora_diz_indisponivel_sem_lancar() {
        let c = cofre();
        *c.backend.falha.lock().unwrap() = Some(Codigo::Indisponivel);
        let s = c.status();
        assert!(!s.disponivel);
        assert_eq!(s.motivo.as_deref(), Some("VAULT_INDISPONIVEL"));
        assert!(s.areas.values().all(Option::is_none));
    }

    #[test]
    fn status_marca_area_com_indice_ilegivel_como_none() {
        let c = cofre();
        c.set("notion", "a", "1").unwrap();
        c.backend.plantar("teste/mcp", NOME_DO_INDICE, &[0xff]);
        let s = c.status();
        assert!(s.disponivel);
        assert_eq!(s.areas["mcp"], None);
        assert_eq!(s.areas["notion"], Some(1));
    }

    #[test]
    fn codigos_tem_texto_estavel() {
        assert_eq!(Codigo::Ilegivel.como_str(), "VAULT_ILEGIVEL");
        assert_eq!(Codigo::Indisponivel.como_str(), "VAULT_INDISPONIVEL");
        assert_eq!(
            Codigo::LimiteDoBackend.como_str(),
            "VAULT_LIMITE_DO_BACKEND"
        );
    }
}
