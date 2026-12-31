import UIKit
import WebKit

/// O que a página pode pedir ao iPhone. O token entra por aqui e nunca volta.
@MainActor
final class Ponte: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private static let servidor = "https://developers.hostinger.com"
    private static let formaDoCaminho = "\\A/api/vps/v[12]/virtual-machines[A-Za-z0-9_/?=%.~!*'()-]*\\z"
    private static let formaDoToken = "\\A[\\x21-\\x7e]{16,4096}\\z"
    private static let sites: Set<String> = ["hpanel.hostinger.com", "github.com"]

    private let cofre = Cofre()
    private var token: String?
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
            token = combina(valor, Self.formaDoToken) ? valor : nil
            return true
        case "cofre":
            return cofre.disponivel()
        case "ler":
            token = cofre.ler()
            return token != nil
        case "guardar":
            return token.map(cofre.guardar) ?? false
        case "apagar":
            return cofre.apagar()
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

    /// Só GET, só na API de VPS da Hostinger, sem seguir desvio. Status 0 quer dizer que não houve resposta.
    private func buscar(_ caminho: String) async -> [String: Any] {
        guard let token, combina(caminho, Self.formaDoCaminho), !caminho.contains(".."),
              let url = URL(string: Self.servidor + caminho) else { return ["status": 0] }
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
