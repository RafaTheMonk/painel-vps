import Foundation
import Security

/// Guarda o token no Keychain, só neste aparelho e só com a tela desbloqueada.
struct Cofre {
    private let base: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.britossoftware.painelvps",
        kSecAttrAccount as String: "token",
    ]

    /// Tem que gravar e ler de verdade: aplicativo sem assinatura completa não tem Keychain.
    func disponivel() -> Bool {
        var prova = base
        prova[kSecAttrAccount as String] = "prova"
        SecItemDelete(prova as CFDictionary)
        prova[kSecValueData as String] = Data([1])
        defer { SecItemDelete(prova.filter { $0.key != kSecValueData as String } as CFDictionary) }
        return SecItemAdd(prova as CFDictionary, nil) == errSecSuccess
    }

    func guardar(_ token: String) -> Bool {
        apagar()
        var novo = base
        novo[kSecValueData as String] = Data(token.utf8)
        novo[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(novo as CFDictionary, nil) == errSecSuccess
    }

    func ler() -> String? {
        var busca = base
        busca[kSecReturnData as String] = true
        var achado: CFTypeRef?
        guard SecItemCopyMatching(busca as CFDictionary, &achado) == errSecSuccess, let dados = achado as? Data else { return nil }
        return String(data: dados, encoding: .utf8)
    }

    @discardableResult
    func apagar() -> Bool {
        let r = SecItemDelete(base as CFDictionary)
        return r == errSecSuccess || r == errSecItemNotFound
    }

    /// O Keychain sobrevive à desinstalação, como inquilino que muda e fica com a cópia da chave.
    /// Na primeira abertura depois de instalar, joga fora o que sobrou.
    func esquecerInstalacaoAnterior(_ lembrete: UserDefaults = .standard) {
        guard !lembrete.bool(forKey: "instalado") else { return }
        apagar()
        lembrete.set(true, forKey: "instalado")
    }
}
