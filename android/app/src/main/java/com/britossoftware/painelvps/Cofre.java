package com.britossoftware.painelvps;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Guarda os tokens, um por serviço, criptografados com uma chave do Android Keystore.
 * A chave mora dentro do aparelho e não sai nem para buscar pão: quem copiar o arquivo leva um cadeado sem segredo.
 */
final class Cofre {
    private static final String CHAVE = "token";
    private static final String CIFRA = "AES/GCM/NoPadding";

    private final SharedPreferences gaveta;

    Cofre(Context contexto) {
        gaveta = contexto.getSharedPreferences("cofre", Context.MODE_PRIVATE);
    }

    private static KeyStore chaveiro() throws GeneralSecurityException, IOException {
        KeyStore chaveiro = KeyStore.getInstance("AndroidKeyStore");
        chaveiro.load(null);
        return chaveiro;
    }

    private static synchronized SecretKey chave() throws GeneralSecurityException, IOException {
        SecretKey pronta = (SecretKey) chaveiro().getKey(CHAVE, null);
        if (pronta != null) return pronta;
        KeyGenerator gerador = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gerador.init(new KeyGenParameterSpec.Builder(CHAVE, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return gerador.generateKey();
    }

    boolean disponivel() {
        try {
            return chave() != null;
        } catch (GeneralSecurityException | IOException | RuntimeException semCofre) {
            return false;
        }
    }

    /** A Hostinger fica com o nome sem serviço, da época em que era a única. Mudar pediria o token de novo a quem já usa. */
    private static String nome(String campo, String servico) {
        return servico.equals("hostinger") ? campo : campo + "-" + servico;
    }

    boolean guardar(String servico, String token) {
        try {
            Cipher cifra = Cipher.getInstance(CIFRA);
            cifra.init(Cipher.ENCRYPT_MODE, chave());
            byte[] fechado = cifra.doFinal(token.getBytes(StandardCharsets.UTF_8));
            return gaveta.edit()
                    .putString(nome("iv", servico), Base64.encodeToString(cifra.getIV(), Base64.NO_WRAP))
                    .putString(nome("token", servico), Base64.encodeToString(fechado, Base64.NO_WRAP))
                    .commit();
        } catch (GeneralSecurityException | IOException | RuntimeException falhou) {
            apagar(servico);
            return false;
        }
    }

    /** Devolve null quando não há token ou quando a chave do aparelho mudou. Aí o painel pede de novo. */
    String ler(String servico) {
        String iv = gaveta.getString(nome("iv", servico), null), fechado = gaveta.getString(nome("token", servico), null);
        if (iv == null || fechado == null) return null;
        try {
            Cipher cifra = Cipher.getInstance(CIFRA);
            cifra.init(Cipher.DECRYPT_MODE, chave(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            return new String(cifra.doFinal(Base64.decode(fechado, Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IOException | RuntimeException naoAbriu) {
            return null;
        }
    }

    void apagar(String servico) {
        gaveta.edit().remove(nome("iv", servico)).remove(nome("token", servico)).commit();
        if (!gaveta.getAll().isEmpty()) return; // outro serviço ainda usa a chave
        try {
            chaveiro().deleteEntry(CHAVE);
        } catch (GeneralSecurityException | IOException | RuntimeException semChave) {
            // sem a gaveta, a chave não abre nada
        }
    }
}
