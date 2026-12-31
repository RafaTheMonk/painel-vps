import XCTest
@testable import PainelVPS

final class CofreTests: XCTestCase {
    private let cofre = Cofre()

    override func setUp() { cofre.apagar() }
    override func tearDown() { cofre.apagar() }

    func testGuardaLeTrocaEApaga() {
        XCTAssertTrue(cofre.disponivel())
        XCTAssertNil(cofre.ler())
        XCTAssertTrue(cofre.guardar("token-de-teste-1234567890"))
        XCTAssertEqual(cofre.ler(), "token-de-teste-1234567890")
        XCTAssertTrue(cofre.guardar("outro-token-de-teste-0987"))
        XCTAssertEqual(cofre.ler(), "outro-token-de-teste-0987")
        XCTAssertTrue(cofre.disponivel(), "a prova do cofre não pode mexer no token")
        XCTAssertEqual(cofre.ler(), "outro-token-de-teste-0987")
        XCTAssertTrue(cofre.apagar())
        XCTAssertNil(cofre.ler())
    }

    func testInstalacaoNovaEsqueceOTokenAntigo() {
        let lembrete = UserDefaults(suiteName: "prova-" + UUID().uuidString)!
        XCTAssertTrue(cofre.guardar("token-de-teste-1234567890"))
        cofre.esquecerInstalacaoAnterior(lembrete)
        XCTAssertNil(cofre.ler())
        XCTAssertTrue(cofre.guardar("token-de-teste-1234567890"))
        cofre.esquecerInstalacaoAnterior(lembrete)
        XCTAssertNotNil(cofre.ler())
    }
}
