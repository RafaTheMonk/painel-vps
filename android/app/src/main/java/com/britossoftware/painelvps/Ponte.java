package com.britossoftware.painelvps;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;

/** O que a página pode pedir ao celular. O token entra por aqui e nunca volta. */
final class Ponte {
    private static final String SERVIDOR = "https://developers.hostinger.com";
    private static final Pattern CAMINHO = Pattern.compile("/api/vps/v[12]/virtual-machines[\\w/?=%.~!*'()-]*");
    private static final Pattern TOKEN = Pattern.compile("[\\x21-\\x7e]{16,4096}");
    private static final Set<String> SITES = Set.of("hpanel.hostinger.com", "github.com");
    private static final int MAIOR_RESPOSTA = 8 * 1024 * 1024;

    private final Activity tela;
    private final WebView pagina;
    private final Cofre cofre;
    private final String programa;
    private final ExecutorService fila = Executors.newFixedThreadPool(4);
    private volatile String token;

    Ponte(Activity tela, WebView pagina) {
        this.tela = tela;
        this.pagina = pagina;
        cofre = new Cofre(tela);
        programa = "PainelVPS/" + versao(tela) + " (Android)";
    }

    private static String versao(Activity tela) {
        try {
            return tela.getPackageManager().getPackageInfo(tela.getPackageName(), 0).versionName;
        } catch (android.content.pm.PackageManager.NameNotFoundException impossivel) {
            return "0";
        }
    }

    void fechar() {
        fila.shutdownNow();
    }

    @JavascriptInterface
    public void chamar(int id, String nome, String valor) {
        if (nome.equals("token")) { // na hora, porque o próximo pedido já depende dele
            token = TOKEN.matcher(valor).matches() ? valor : null;
            responder(id, true);
            return;
        }
        fila.execute(() -> responder(id, atender(nome, valor)));
    }

    private Object atender(String nome, String valor) {
        switch (nome) {
            case "cofre":
                return cofre.disponivel();
            case "ler":
                token = cofre.ler();
                return token != null;
            case "guardar":
                String atual = token;
                return atual != null && cofre.guardar(atual);
            case "apagar":
                cofre.apagar();
                return true;
            case "abrir":
                return abrir(Uri.parse(valor));
            case "buscar":
                return buscar(valor);
            default:
                return false;
        }
    }

    private void responder(int id, Object resposta) {
        pagina.post(() -> pagina.evaluateJavascript("painelResposta(" + id + "," + resposta + ")", null));
    }

    private boolean abrir(Uri endereco) {
        if (!"https".equals(endereco.getScheme()) || !SITES.contains(endereco.getHost())) return false;
        try {
            tela.startActivity(new Intent(Intent.ACTION_VIEW, endereco));
            return true;
        } catch (ActivityNotFoundException semNavegador) {
            return false;
        }
    }

    /** Só GET, só na API de VPS da Hostinger, sem seguir desvio. Status 0 quer dizer que não houve resposta. */
    private JSONObject buscar(String caminho) {
        JSONObject resposta = new JSONObject();
        HttpsURLConnection ligacao = null;
        try {
            resposta.put("status", 0);
            String atual = token;
            if (atual == null || !CAMINHO.matcher(caminho).matches() || caminho.contains("..")) return resposta;
            ligacao = (HttpsURLConnection) new URL(SERVIDOR + caminho).openConnection();
            ligacao.setInstanceFollowRedirects(false);
            ligacao.setUseCaches(false);
            ligacao.setConnectTimeout(15_000);
            ligacao.setReadTimeout(25_000);
            ligacao.setRequestProperty("Authorization", "Bearer " + atual);
            ligacao.setRequestProperty("Accept", "application/json");
            ligacao.setRequestProperty("User-Agent", programa);
            int status = ligacao.getResponseCode();
            try (InputStream corpo = status < 400 ? ligacao.getInputStream() : ligacao.getErrorStream()) {
                resposta.put("corpo", corpo == null ? "" : texto(corpo));
            }
            resposta.put("espera", ligacao.getHeaderField("Retry-After"));
            resposta.put("status", status);
        } catch (IOException | JSONException semResposta) {
            // o status continua 0
        } finally {
            if (ligacao != null) ligacao.disconnect();
        }
        return resposta;
    }

    private static String texto(InputStream entrada) throws IOException {
        ByteArrayOutputStream saida = new ByteArrayOutputStream();
        byte[] parte = new byte[16 * 1024];
        for (int n; (n = entrada.read(parte)) > 0; ) {
            saida.write(parte, 0, n);
            if (saida.size() > MAIOR_RESPOSTA) throw new IOException("resposta grande demais");
        }
        return new String(saida.toByteArray(), StandardCharsets.UTF_8);
    }
}
