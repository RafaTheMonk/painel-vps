import Foundation
import Security

/// Guarda os tokens no Keychain, um por serviço, só neste aparelho e só com a tela desbloqueada.
struct Cofre {
    private let todos: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.britossoftware.painelvps",
    ]

    private func item(_ conta: String) -> [String: Any] {
        todos.merging([kSecAttrAccount as String: conta]) { $1 }
    }

    /// A Hostinger fica com o nome sem serviço, da época em que era a única. Mudar pediria o token de novo a quem já usa.
    private func base(_ servico: String) -> [String: Any] {
        item(servico == "hostinger" ? "token" : "token-" + servico)
    }

    /// Tem que gravar e ler de verdade: aplicativo sem assinatura completa não tem Keychain.
    func disponivel() -> Bool {
        var prova = item("prova")
        SecItemDelete(prova as CFDictionary)
        prova[kSecValueData as String] = Data([1])
        defer { SecItemDelete(prova.filter { $0.key != kSecValueData as String } as CFDictionary) }
        return SecItemAdd(prova as CFDictionary, nil) == errSecSuccess
    }

    func guardar(_ servico: String, _ token: String) -> Bool {
        apagar(servico)
        var novo = base(servico)
        novo[kSecValueData as String] = Data(token.utf8)
        novo[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(novo as CFDictionary, nil) == errSecSuccess
    }

    func ler(_ servico: String) -> String? {
        var busca = base(servico)
        busca[kSecReturnData as String] = true
        var achado: CFTypeRef?
        guard SecItemCopyMatching(busca as CFDictionary, &achado) == errSecSuccess, let dados = achado as? Data else { return nil }
        return String(data: dados, encoding: .utf8)
    }

    @discardableResult
    func apagar(_ servico: String) -> Bool {
        let r = SecItemDelete(base(servico) as CFDictionary)
        return r == errSecSuccess || r == errSecItemNotFound
    }

    /// O Keychain sobrevive à desinstalação, como inquilino que muda e fica com a cópia da chave.
    /// Na primeira abertura depois de instalar, joga fora o que sobrou.
    func esquecerInstalacaoAnterior(_ lembrete: UserDefaults = .standard) {
        guard !lembrete.bool(forKey: "instalado") else { return }
        SecItemDelete(todos as CFDictionary)
        lembrete.set(true, forKey: "instalado")
    }
}
