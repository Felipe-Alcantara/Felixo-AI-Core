//! Envio do áudio do ditado com a chave do cofre (R5): o JS monta o multipart e manda os bytes,
//! a chave entra no cabeçalho aqui e não volta ao JS.

use std::time::Duration;

use ureq::http::Uri;
use zeroize::Zeroizing;

/// O mesmo prazo do envio em JS (`REQUEST_TIMEOUT_MS` em `speech-transcription.cjs`).
pub const PRAZO: Duration = Duration::from_secs(60);

#[derive(Debug)]
pub struct Resposta {
    pub status: u16,
    pub corpo: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Falha {
    Prazo,
    Rede,
}

/// Valor que o ditado guarda no cofre: `<origem>\n<chave>`. `origem` identifica o arquivo cifrado de
/// que a chave foi copiada: entrada de outro perfil ou de uma troca não copiada não serve.
pub fn chave_da_origem<'a>(valor: &'a str, origem: &str) -> Option<&'a str> {
    let (dona, chave) = valor.split_once('\n')?;
    (dona == origem && !chave.is_empty()).then_some(chave)
}

/// Só endereço seguro recebe a chave, a mesma regra do `normalizeBaseUrl` do JS: https, ou http
/// nesta máquina, sem usuário nem senha no endereço.
pub fn endereco_seguro(url: &str) -> bool {
    let Ok(uri) = url.parse::<Uri>() else {
        return false;
    };
    let Some(autoridade) = uri.authority() else {
        return false;
    };
    if autoridade.as_str().contains('@') {
        return false;
    }
    match uri.scheme_str() {
        Some("https") => true,
        Some("http") => matches!(autoridade.host(), "localhost" | "127.0.0.1" | "[::1]"),
        _ => false,
    }
}

fn traduzir(erro: ureq::Error) -> Falha {
    match erro {
        ureq::Error::Timeout(_) => Falha::Prazo,
        _ => Falha::Rede,
    }
}

pub fn enviar(
    url: &str,
    tipo: &str,
    corpo: &[u8],
    chave: &str,
    prazo: Duration,
) -> Result<Resposta, Falha> {
    if !endereco_seguro(url) {
        return Err(Falha::Rede);
    }
    // O ureq vai sem provedor de criptografia; `Err` aqui é "já instalado".
    let _ = rustls::crypto::ring::default_provider().install_default();
    let agente: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(prazo))
        // Status de erro é resposta: o JS escolhe a mensagem.
        .http_status_as_error(false)
        // Como o `fetch` do processo principal: sem `HTTP_PROXY` do ambiente.
        .proxy(None)
        .build()
        .into();
    let autorizacao = Zeroizing::new(format!("Bearer {chave}"));
    // Redirecionamento não leva o `Authorization` (padrão do ureq).
    let mut resposta = agente
        .post(url)
        .header("Authorization", autorizacao.as_str())
        .header("Content-Type", tipo)
        .send(corpo)
        .map_err(traduzir)?;
    let status = resposta.status().as_u16();
    let texto = resposta.body_mut().read_to_string().map_err(traduzir)?;
    Ok(Resposta {
        status,
        // API que ecoa a chave no corpo não a devolve ao JS.
        corpo: texto.replace(chave, "***"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    /// Servidor de uma requisição só: devolve o que recebeu e responde `resposta` (vazia = fica mudo).
    fn servidor(resposta: &'static str) -> (String, thread::JoinHandle<String>) {
        let escuta = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "http://{}/v1/audio/transcriptions",
            escuta.local_addr().unwrap()
        );
        let fio = thread::spawn(move || {
            let (mut conexao, _) = escuta.accept().unwrap();
            let mut pedido = Vec::new();
            let mut parte = [0u8; 1024];
            while !pedido.ends_with(b"audio-de-mentira") {
                let lidos = conexao.read(&mut parte).unwrap();
                if lidos == 0 {
                    break;
                }
                pedido.extend_from_slice(&parte[..lidos]);
            }
            if resposta.is_empty() {
                thread::sleep(Duration::from_millis(600));
            }
            let _ = conexao.write_all(resposta.as_bytes());
            String::from_utf8_lossy(&pedido).to_lowercase()
        });
        (url, fio)
    }

    fn mandar(url: &str, prazo: Duration) -> Result<Resposta, Falha> {
        enviar(
            url,
            "multipart/form-data; boundary=x",
            b"audio-de-mentira",
            "chave-de-mentira",
            prazo,
        )
    }

    #[test]
    fn a_chave_so_vale_para_o_arquivo_de_onde_veio() {
        assert_eq!(chave_da_origem("abc\nchave", "abc"), Some("chave"));
        assert_eq!(chave_da_origem("abc\nchave", "def"), None);
        assert_eq!(chave_da_origem("abc\n", "abc"), None);
        // Cópia antiga (R3), só a chave: não serve.
        assert_eq!(chave_da_origem("chave", ""), None);
    }

    #[test]
    fn so_endereco_seguro_recebe_a_chave() {
        for bom in [
            "https://api.exemplo.com/v1",
            "http://localhost:8080/v1",
            "http://127.0.0.1:9000",
            "http://[::1]:9000/v1",
        ] {
            assert!(endereco_seguro(bom), "{bom}");
        }
        for ruim in [
            "http://api.exemplo.com/v1",
            "http://192.168.0.5/v1",
            "http://localhost.exemplo.com/v1",
            "https://pessoa:senha@exemplo.com/v1",
            "ftp://exemplo.com",
            "exemplo.com",
            "",
        ] {
            assert!(!endereco_seguro(ruim), "{ruim}");
        }
    }

    #[test]
    fn manda_o_corpo_com_a_chave_no_cabecalho_e_a_tira_da_resposta() {
        let (url, fio) = servidor(
            "HTTP/1.1 401 Unauthorized\r\nContent-Length: 23\r\nConnection: close\r\n\r\nruim: chave-de-mentira.",
        );
        let resposta = mandar(&url, PRAZO).unwrap();
        assert_eq!(resposta.status, 401);
        assert_eq!(resposta.corpo, "ruim: ***.");
        let pedido = fio.join().unwrap();
        assert!(pedido.contains("authorization: bearer chave-de-mentira"));
        assert!(pedido.contains("content-type: multipart/form-data; boundary=x"));
        assert!(pedido.ends_with("audio-de-mentira"));
    }

    #[test]
    fn https_tem_provedor_de_criptografia() {
        // Quem responde não fala TLS: sem provedor o ureq entraria em pânico em vez de errar.
        let escuta = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("https://{}/v1", escuta.local_addr().unwrap());
        let fio = thread::spawn(move || {
            let (mut conexao, _) = escuta.accept().unwrap();
            let _ = conexao.read(&mut [0u8; 512]);
            let _ = conexao.write_all(b"nao sou tls");
        });
        assert_eq!(mandar(&url, PRAZO).unwrap_err(), Falha::Rede);
        fio.join().unwrap();
    }

    #[test]
    fn servidor_mudo_vira_prazo_e_porta_fechada_vira_rede() {
        let (url, fio) = servidor("");
        assert_eq!(
            mandar(&url, Duration::from_millis(200)).unwrap_err(),
            Falha::Prazo
        );
        fio.join().unwrap();
        assert_eq!(
            mandar("http://127.0.0.1:1/v1", PRAZO).unwrap_err(),
            Falha::Rede
        );
    }
}
