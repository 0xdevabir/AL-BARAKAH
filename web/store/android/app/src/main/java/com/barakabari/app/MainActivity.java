package com.barakabari.app;

import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    /** On a slow network the mark gives way to the page's own background instead of looking frozen. */
    private static final long SPLASH_LIMIT_MS = 6000;
    private boolean shown;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        splash.setKeepOnScreenCondition(() -> !shown);
        new Handler(Looper.getMainLooper()).postDelayed(() -> shown = true, SPLASH_LIMIT_MS);
        registerPlugin(PagePrint.class);
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                shown = true;
            }
        });
        super.onCreate(savedInstanceState);
        if (bridge == null) {
            shown = true;
            return;
        }

        WebView webView = bridge.getWebView();
        webView.setBackgroundColor(Color.parseColor("#E4EFF8"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        WebSettings settings = webView.getSettings();
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
    }
}
