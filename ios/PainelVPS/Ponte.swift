import UIKit
import WebKit

/// Cada serviço tem o seu endereço, os caminhos que o painel usa e o seu token, que só vai para ele.
private struct Servico {
    let servidor: String
    let caminho: String
    var token: String?

    func aceita(_ endereco: String) -> Bool {
        endereco.hasPrefix(servidor) && !endereco.contains("..")
            && String(endereco.dropFirst(servidor.count)).range(of: caminho, options: .regularExpression) != nil
    }
}

/// O que a página pode pedir ao iPhone. Os tokens entram por aqui e nunca voltam.
@MainActor
final class Ponte: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private static let formaDoToken = "\\A[\\x21-\\x7e]{16,4096}\\z"
    private static let sites: Set<String> = ["hpanel.hostinger.com", "cloud.digitalocean.com", "github.com"]

    private let cofre = Cofre()
    private var servicos = [
        "hostinger": Servico(servidor: "https://developers.hostinger.com",
                             caminho: "\\A/api/vps/v[12]/virtual-machines[A-Za-z0-9_/?=%.~!*'()-]*\\z"),
        "digitalocean": Servico(servidor: "https://api.digitalocean.com",
                                caminho: "\\A/v2/(droplets|monitoring/metrics/droplet/)[A-Za-z0-9_/?=&]*\\z"),
    ]
    private let rede: URLSession = {
        let ajustes = URLSessionConfiguration.ephemeral // sem cache, cookie nem senha em disco
        ajustes.timeoutIntervalForRequest = 25
        ajustes.httpShouldSetCookies = false
        ajustes.urlCache = nil
        let versao = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        ajustes.httpAdditionalHeaders = ["User-Agent": "PainelVPS/\(versao) (iOS)", "Accept": "application/json"]
        return URLSession(configuration: ajustes, delegate: SemDesvio(), delegateQueue: nil)
    }()

    override init() {
        super.init()
        cofre.esquecerInstalacaoAnterior()
    }

    func userContentController(_ controle: WKUserContentController, didReceive mensagem: WKScriptMessage) async -> (Any?, String?) {
        guard mensagem.frameInfo.isMainFrame, mensagem.frameInfo.securityOrigin.protocol == Arquivos.esquema,
              let corpo = mensagem.body as? [String: String], let nome = corpo["nome"] else { return (false, nil) }
        return (await atender(nome, corpo["valor"] ?? ""), nil)
    }

    private func atender(_ nome: String, _ valor: String) async -> Any {
        switch nome {
        case "token":
            let partes = valor.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: false).map(String.init) // serviço e token
            guard servicos[partes[0]] != nil else { return false }
            servicos[partes[0]]?.token = partes.count > 1 && combina(partes[1], Self.formaDoToken) ? partes[1] : nil
            return true
        case "cofre":
            return cofre.disponivel()
        case "ler":
            guard servicos[valor] != nil else { return false }
            servicos[valor]?.token = cofre.ler(valor)
            return servicos[valor]?.token != nil
        case "guardar":
            guard let token = servicos[valor]?.token else { return false }
            return cofre.guardar(valor, token)
        case "apagar":
            return servicos[valor] != nil && cofre.apagar(valor)
        case "abrir":
            guard let url = URL(string: valor), url.scheme == "https", Self.sites.contains(url.host ?? "") else { return false }
            return await UIApplication.shared.open(url)
        case "buscar":
            return await buscar(valor)
        default:
            return false
        }
    }

    private func combina(_ texto: String, _ forma: String) -> Bool {
        texto.range(of: forma, options: .regularExpression) != nil
    }

    /// Só GET, só nos caminhos de VPS dos serviços, sem seguir desvio. Status 0 quer dizer que não houve resposta.
    private func buscar(_ endereco: String) async -> [String: Any] {
        guard let token = servicos.values.first(where: { $0.aceita(endereco) })?.token,
              let url = URL(string: endereco) else { return ["status": 0] }
        var pedido = URLRequest(url: url)
        pedido.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        guard let (dados, resposta) = try? await rede.data(for: pedido), let resposta = resposta as? HTTPURLResponse else { return ["status": 0] }
        var saida: [String: Any] = ["status": resposta.statusCode, "corpo": String(decoding: dados, as: UTF8.self)]
        saida["espera"] = resposta.value(forHTTPHeaderField: "Retry-After")
        return saida
    }

    /// A página não navega para lugar nenhum: links saem pelo `abrir`.
    func webView(_ webView: WKWebView, decidePolicyFor acao: WKNavigationAction) async -> WKNavigationActionPolicy {
        acao.request.url == Arquivos.inicio ? .allow : .cancel
    }

    /// O sistema pode encerrar a página para liberar memória.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.load(URLRequest(url: Arquivos.inicio))
    }
}

private final class SemDesvio: NSObject, URLSessionTaskDelegate {
    func urlSession(_ sessao: URLSession, task: URLSessionTask, willPerformHTTPRedirection resposta: HTTPURLResponse,
                    newRequest pedido: URLRequest) async -> URLRequest? {
        nil
    }
}
