import XCTest
@testable import PainelVPS

final class CofreTests: XCTestCase {
    private let cofre = Cofre()

    private func limpar() { ["hostinger", "digitalocean"].forEach { cofre.apagar($0) } }
    override func setUp() { limpar() }
    override func tearDown() { limpar() }

    func testGuardaLeTrocaEApaga() {
        XCTAssertTrue(cofre.disponivel())
        XCTAssertNil(cofre.ler("hostinger"))
        XCTAssertTrue(cofre.guardar("hostinger", "token-de-teste-1234567890"))
        XCTAssertEqual(cofre.ler("hostinger"), "token-de-teste-1234567890")
        XCTAssertTrue(cofre.guardar("hostinger", "outro-token-de-teste-0987"))
        XCTAssertEqual(cofre.ler("hostinger"), "outro-token-de-teste-0987")
        XCTAssertTrue(cofre.disponivel(), "a prova do cofre não pode mexer no token")
        XCTAssertEqual(cofre.ler("hostinger"), "outro-token-de-teste-0987")
        XCTAssertTrue(cofre.apagar("hostinger"))
        XCTAssertNil(cofre.ler("hostinger"))
    }

    func testCadaServicoTemOSeuToken() {
        XCTAssertTrue(cofre.guardar("hostinger", "token-da-hostinger-123456"))
        XCTAssertNil(cofre.ler("digitalocean"))
        XCTAssertTrue(cofre.guardar("digitalocean", "token-da-digitalocean-123"))
        XCTAssertEqual(cofre.ler("hostinger"), "token-da-hostinger-123456")
        XCTAssertTrue(cofre.apagar("hostinger"))
        XCTAssertEqual(cofre.ler("digitalocean"), "token-da-digitalocean-123")
    }

    func testInstalacaoNovaEsqueceOsTokensAntigos() {
        let lembrete = UserDefaults(suiteName: "prova-" + UUID().uuidString)!
        for servico in ["hostinger", "digitalocean"] { XCTAssertTrue(cofre.guardar(servico, "token-de-teste-1234567890")) }
        cofre.esquecerInstalacaoAnterior(lembrete)
        for servico in ["hostinger", "digitalocean"] { XCTAssertNil(cofre.ler(servico)) }
        XCTAssertTrue(cofre.guardar("hostinger", "token-de-teste-1234567890"))
        cofre.esquecerInstalacaoAnterior(lembrete)
        XCTAssertNotNil(cofre.ler("hostinger"))
    }
}
