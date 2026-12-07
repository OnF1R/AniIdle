package com.animeidle.game;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private static final int PICK_IMPORT = 10;
    private static final int PICK_EXPORT = 11;
    private static final String APP_URL = "https://appassets.androidplatform.net/assets/index.html";
    private WebView web;
    private ValueCallback<Uri[]> pendingImport;
    private String pendingExport;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true);
        web.getSettings().setSupportZoom(false);
        web.addJavascriptInterface(new ExportBridge(), "Android");

        web.setWebViewClient(new WebViewClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!isAppAsset(url)) return null;
                String path = url.getPath().substring("/assets/".length());
                if (path.isEmpty() || path.contains("..") || path.contains("\\")) return missingAsset();
                try {
                    return new WebResourceResponse(mimeType(path), "utf-8", getAssets().open(path));
                } catch (Exception ignored) {
                    return missingAsset();
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isAppAsset(request.getUrl());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingImport != null) pendingImport.onReceiveValue(null);
                pendingImport = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*"); // The game validates the JSON and its version before replacing progress.
                try { startActivityForResult(intent, PICK_IMPORT); }
                catch (android.content.ActivityNotFoundException e) {
                    pendingImport.onReceiveValue(null);
                    pendingImport = null;
                }
                return true;
            }
        });
        setContentView(web);
        if (state == null || web.restoreState(state) == null) web.loadUrl(APP_URL);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_IMPORT && pendingImport != null) {
            pendingImport.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            pendingImport = null;
        } else if (requestCode == PICK_EXPORT) {
            String result = resultCode == RESULT_OK && data != null && pendingExport != null ? "saved" : "cancelled";
            if (resultCode == RESULT_OK && data != null && pendingExport != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out == null) throw new IllegalStateException("No output stream");
                    out.write(pendingExport.getBytes(StandardCharsets.UTF_8));
                } catch (Exception ignored) { result = "error"; }
            }
            pendingExport = null;
            dispatchExportResult(result);
        }
    }

    @Override protected void onPause() { if (web != null) web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onSaveInstanceState(Bundle state) { if (web != null) web.saveState(state); super.onSaveInstanceState(state); }

    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.aniBack && window.aniBack()", handled -> {
            if (!"true".equals(handled)) onBackPressedFallback();
        });
    }

    private void onBackPressedFallback() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (pendingImport != null) pendingImport.onReceiveValue(null);
        if (web != null) { web.removeJavascriptInterface("Android"); web.destroy(); }
        super.onDestroy();
    }

    private static boolean isAppAsset(Uri url) {
        return "https".equals(url.getScheme())
                && "appassets.androidplatform.net".equals(url.getHost())
                && url.getPath().startsWith("/assets/");
    }

    private static WebResourceResponse missingAsset() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private void dispatchExportResult(String result) {
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new CustomEvent('native-export', {detail:{status:'" + result + "'}}))", null);
    }

    private static String mimeType(String path) {
        String lower = path.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private final class ExportBridge {
        @JavascriptInterface public void exportText(String name, String content, String mimeType) {
            runOnUiThread(() -> {
                pendingExport = content;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(mimeType == null || mimeType.isEmpty() ? "application/octet-stream" : mimeType);
                intent.putExtra(Intent.EXTRA_TITLE, name == null || name.isEmpty() ? "anime-idle-save.json" : name);
                try { startActivityForResult(intent, PICK_EXPORT); }
                catch (Exception ignored) { pendingExport = null; dispatchExportResult("error"); }
            });
        }
    }
}
