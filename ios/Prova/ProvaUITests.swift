import XCTest

/// Usa o aplicativo como uma pessoa: toca, digita e confere o que aparece.
final class ProvaUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() { continueAfterFailure = false }

    private func foto(_ nome: String) {
        let anexo = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        anexo.name = nome
        anexo.lifetime = .keepAlways
        add(anexo)
    }

    private func texto(_ trecho: String) -> XCUIElement {
        app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", trecho)).firstMatch
    }

    private func esperar(_ elemento: XCUIElement, _ oQue: String, _ prazo: TimeInterval = 40) {
        XCTAssertTrue(elemento.waitForExistence(timeout: prazo), "não apareceu: " + oQue)
    }

    private func tentar(_ token: String) {
        let campo = app.webViews.secureTextFields.firstMatch
        esperar(campo, "campo do token")
        campo.tap()
        campo.typeText(token + "\n")
    }

    func testTelas() {
        XCUIDevice.shared.appearance = .light
        app.launch()
        esperar(texto("Token da API da Hostinger"), "tela do token")
        esperar(texto("Um produto Brito's Software"), "assinatura")
        foto("ios-entrada")

        tentar("curto")
        esperar(texto("não parece um token"), "aviso de texto curto")

        // Token sorteado: a Hostinger recusa ou diz que houve erros demais. As duas respostas provam a ligação.
        app.terminate()
        app.launch()
        tentar("token-falso-" + UUID().uuidString.lowercased())
        let recusa = NSPredicate(format: "label CONTAINS 'recusou o token' OR label CONTAINS 'vários tokens errados'")
        esperar(app.webViews.staticTexts.matching(recusa).firstMatch, "resposta da Hostinger")
        foto("ios-recusado")

        app.terminate()
        app.launch()
        let exemplo = app.webViews.buttons["Não tenho VPS, quero ver com dados de exemplo"]
        esperar(exemplo, "botão do exemplo")
        exemplo.tap()
        esperar(texto("loja.exemplo"), "painel de exemplo")
        for periodo in ["30 dias", "6 meses", "24 horas", "7 dias"] {
            app.webViews.switches[periodo].tap() // é assim que o iOS lê um botão com aria-pressed
            esperar(texto("% em " + periodo), "cartões de " + periodo)
        }
        foto("ios-painel")

        XCUIDevice.shared.appearance = .dark
        sleep(2)
        XCTAssertTrue(texto("loja.exemplo").exists, "mudar o tema não pode recarregar a página")
        app.swipeUp()
        sleep(1)
        foto("ios-escuro")
        XCUIDevice.shared.appearance = .light
        app.swipeDown()
        app.swipeDown()
        app.webViews.buttons["Usar meu token"].tap()
        esperar(texto("Token da API da Hostinger"), "volta para a tela do token")
    }
}
