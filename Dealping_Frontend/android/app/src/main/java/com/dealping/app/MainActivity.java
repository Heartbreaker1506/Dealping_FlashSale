package com.dealping.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Main Capacitor entry Activity for DealPing APK.
 * Proactively requests CAMERA + RECORD_AUDIO runtime permissions and exposes a JS bridge
 * for re-requesting permissions or triggering native Android voice recognition if WebView ASR is unavailable.
 */
public class MainActivity extends BridgeActivity {

    private ActivityResultLauncher<String[]> runtimePermissionLauncher;
    private ActivityResultLauncher<Intent> speechLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        runtimePermissionLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            results -> notifyWebPermissionStatus()
        );

        speechLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                String transcript = "";
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    ArrayList<String> matches = result
                        .getData()
                        .getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                    if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                        transcript = matches.get(0);
                    }
                }
                emitJsEvent("window.__onDealPingNativeSpeechResult", JSONObject.quote(transcript));
            }
        );

        super.onCreate(savedInstanceState);

        configureWebViewForMedia();
        requestMissingCameraAndMicPermissions();
    }

    private void configureWebViewForMedia() {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;

        WebSettings settings = webView.getSettings();
        if (settings != null) {
            settings.setMediaPlaybackRequiresUserGesture(false);
        }
        webView.addJavascriptInterface(new DealPingNativeBridge(), "DealPingNativeBridge");
    }

    private String[] collectMissingMediaPermissions() {
        List<String> missing = new ArrayList<>();
        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.CAMERA);
        }
        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.RECORD_AUDIO);
        }
        return missing.toArray(new String[0]);
    }

    private void requestMissingCameraAndMicPermissions() {
        String[] missing = collectMissingMediaPermissions();
        if (missing.length > 0 && runtimePermissionLauncher != null) {
            runtimePermissionLauncher.launch(missing);
        }
    }

    private void notifyWebPermissionStatus() {
        boolean cameraGranted =
            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED;
        boolean micGranted =
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED;
        emitJsEvent(
            "window.__onDealPingNativePermissionResult",
            cameraGranted + ", " + micGranted
        );
    }

    private void emitJsEvent(final String fnName, final String argLiteral) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        final WebView webView = this.bridge.getWebView();
        runOnUiThread(() -> {
            String js =
                "if (typeof " +
                fnName +
                " === 'function') { " +
                fnName +
                "(" +
                argLiteral +
                "); }";
            webView.evaluateJavascript(js, null);
        });
    }

    public class DealPingNativeBridge {

        @JavascriptInterface
        public String hasCameraAndMicPermissions() {
            boolean cam =
                ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED;
            boolean mic =
                ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED;
            return "{\"camera\":" + cam + ",\"microphone\":" + mic + "}";
        }

        @JavascriptInterface
        public void requestCameraAndMicPermissions() {
            runOnUiThread(() -> {
                String[] missing = collectMissingMediaPermissions();
                if (missing.length > 0 && runtimePermissionLauncher != null) {
                    runtimePermissionLauncher.launch(missing);
                } else {
                    notifyWebPermissionStatus();
                }
            });
        }

        @JavascriptInterface
        public boolean isSpeechRecognitionAvailable() {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            return intent.resolveActivity(getPackageManager()) != null;
        }

        @JavascriptInterface
        public boolean startSpeechRecognition(String languageTag) {
            final String lang =
                languageTag != null && !languageTag.trim().isEmpty()
                    ? languageTag.trim()
                    : "vi-VN";
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    intent.putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    );
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
                    intent.putExtra(
                        RecognizerIntent.EXTRA_PROMPT,
                        "Gọi 'DealPing ơi' hoặc đọc tên món bạn muốn tìm..."
                    );
                    speechLauncher.launch(intent);
                } catch (ActivityNotFoundException ex) {
                    emitJsEvent("window.__onDealPingNativeSpeechResult", "\"\"");
                }
            });
            return true;
        }
    }
}
