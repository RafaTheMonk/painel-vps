import SwiftUI
import WebKit

/// Uma tela só: a mesma página do computador, numa WKWebView que só abre arquivo de dentro do aplicativo.
@main
struct PainelVPSApp: App {
    var body: some Scene {
        WindowGroup {
            Pagina()
                .ignoresSafeArea(.container, edges: .bottom)
                .ignoresSafeArea(.keyboard) // a página já rola sozinha quando o teclado abre
                .background(Color("Fundo").ignoresSafeArea())
        }
    }
}

struct Pagina: UIViewRepresentable {
    func makeCoordinator() -> Ponte { Ponte() }

    func makeUIView(context: Context) -> WKWebView {
        let ajustes = WKWebViewConfiguration()
        ajustes.setURLSchemeHandler(Arquivos(), forURLScheme: Arquivos.esquema)
        ajustes.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "painel")
        let pagina = WKWebView(frame: .zero, configuration: ajustes)
        pagina.navigationDelegate = context.coordinator
        pagina.isOpaque = false
        pagina.backgroundColor = .clear
        pagina.load(URLRequest(url: Arquivos.inicio))
        return pagina
    }

    func updateUIView(_ pagina: WKWebView, context: Context) {}
}

/// Entrega os arquivos da pasta `pagina`, montada por movel/montar.mjs. O que não existe ali é 404.
final class Arquivos: NSObject, WKURLSchemeHandler {
    static let esquema = "painel"
    static let inicio = URL(string: "painel://aplicativo/web/index.html")!
    private static let tipos = ["html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "png": "image/png"]

    func webView(_ webView: WKWebView, start pedido: WKURLSchemeTask) {
        let endereco = pedido.request.url!
        let caminho = String(endereco.path.dropFirst())
        var dados: Data?
        if caminho.range(of: "^(web|icone)/[a-z0-9-]+\\.[a-z]+$", options: .regularExpression) != nil {
            dados = try? Data(contentsOf: Bundle.main.bundleURL.appendingPathComponent("pagina/" + caminho))
        }
        let tipo = Self.tipos[endereco.pathExtension] ?? "text/plain"
        pedido.didReceive(HTTPURLResponse(url: endereco, statusCode: dados == nil ? 404 : 200, httpVersion: "HTTP/1.1",
                                          headerFields: ["Content-Type": tipo + "; charset=utf-8", "Cache-Control": "no-store"])!)
        pedido.didReceive(dados ?? Data())
        pedido.didFinish()
    }

    func webView(_ webView: WKWebView, stop pedido: WKURLSchemeTask) {}
}
