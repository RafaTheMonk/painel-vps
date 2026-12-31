package com.britossoftware.painelvps;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Map;

/** Uma tela só: a mesma página do computador, numa WebView que não tem acesso à internet. */
public final class Principal extends Activity {
    // Endereço que o Google reserva para página local. Nada sai para ele: arquivo() responde tudo.
    private static final String ORIGEM = "https://appassets.androidplatform.net/";
    private static final Map<String, String> TIPOS = Map.of(
            "html", "text/html", "js", "text/javascript", "css", "text/css", "svg", "image/svg+xml", "png", "image/png");

    private static final int WEBVIEW_MINIMA = 103; // a primeira com tudo o que a página usa

    private FrameLayout moldura;
    private WebView pagina;
    private Ponte ponte;

    @Override
    @SuppressLint("SetJavaScriptEnabled") // só roda o que vem dentro do aplicativo
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        if (webviewAntiga()) return;
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        pagina = new WebView(this);
        WebSettings ajustes = pagina.getSettings();
        ajustes.setJavaScriptEnabled(true);
        ajustes.setDomStorageEnabled(true);
        ajustes.setAllowFileAccess(false);
        ajustes.setAllowContentAccess(false);
        pagina.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        pagina.setWebViewClient(new Local());
        ponte = new Ponte(this, pagina);
        pagina.addJavascriptInterface(ponte, "PainelAndroid");

        moldura = new FrameLayout(this);
        moldura.addView(pagina);
        setContentView(moldura);
        respeitarBarras();
        aplicarTema();
        pagina.loadUrl(ORIGEM + "web/index.html");
    }

    /** Com a WebView desatualizada a tela ficaria em branco, sem explicar o motivo. */
    private boolean webviewAntiga() {
        PackageInfo webview = WebView.getCurrentWebViewPackage();
        if (webview != null && Integer.parseInt(webview.versionName.split("\\D")[0]) >= WEBVIEW_MINIMA) return false;
        TextView aviso = new TextView(this);
        aviso.setText(R.string.webview_antiga);
        aviso.setTextSize(18);
        aviso.setGravity(Gravity.CENTER);
        aviso.setPadding(64, 64, 64, 64);
        setContentView(aviso);
        return true;
    }

    /** A página fica entre a barra de cima, a de baixo, o recorte da câmera e o teclado. */
    private void respeitarBarras() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return; // antes disso o sistema já faz
        getWindow().setDecorFitsSystemWindows(false);
        moldura.setOnApplyWindowInsetsListener((v, barras) -> {
            Insets i = barras.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    private void aplicarTema() {
        boolean escuro = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int fundo = getColor(R.color.pagina);
        moldura.setBackgroundColor(fundo);
        pagina.setBackgroundColor(fundo);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            int icones = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(escuro ? 0 : icones, icones);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration nova) {
        super.onConfigurationChanged(nova);
        if (pagina != null) aplicarTema();
    }

    @Override
    protected void onPause() {
        if (pagina != null) {
            pagina.onPause();
            pagina.pauseTimers(); // sem consulta de minuto em minuto com o aplicativo fora da tela
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pagina != null) {
            pagina.resumeTimers();
            pagina.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (pagina != null) {
            ponte.fechar();
            moldura.removeAllViews();
            pagina.destroy();
        }
        super.onDestroy();
    }

    private WebResourceResponse arquivo(Uri endereco) {
        String texto = endereco.toString();
        if (texto.startsWith(ORIGEM)) {
            String caminho = texto.substring(ORIGEM.length());
            String tipo = TIPOS.get(caminho.substring(caminho.lastIndexOf('.') + 1));
            if (tipo != null && caminho.matches("(web|icone)/[a-z0-9-]+\\.[a-z]+")) {
                try {
                    return new WebResourceResponse(tipo, "utf-8", 200, "OK", Map.of("Cache-Control", "no-store"), getAssets().open(caminho));
                } catch (IOException naoExiste) {
                    // cai no 404
                }
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0]));
    }

    private final class Local extends WebViewClient {
        /** Nunca devolve null, que seria deixar a WebView buscar na internet. */
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest pedido) {
            return arquivo(pedido.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
            return true;
        }

        /** O sistema pode encerrar a página para liberar memória. Abre de novo em vez de fechar. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detalhe) {
            recreate();
            return true;
        }
    }
}
