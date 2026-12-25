package com.barakabari.app;

import android.content.Context;
import android.graphics.Color;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** An Android web view ignores window.print(), so the site asks for Android's own print and "Save as PDF" screen here. */
@CapacitorPlugin(name = "PagePrint")
public class PagePrint extends Plugin {
    /** Kept while Android draws it, or it could be cleared away before the preview is ready. */
    private WebView sheet;

    /** Prints the page on screen, or the given `html` on a sheet of its own. */
    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html");
        String name = call.getString("name", "BarakaBari");
        getActivity().runOnUiThread(() -> {
            if (html == null) {
                open(getBridge().getWebView(), name);
                call.resolve();
                return;
            }
            sheet = new WebView(getActivity());
            sheet.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    open(view, name);
                    call.resolve();
                }
            });
            sheet.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        });
    }

    private void open(WebView view, String name) {
        PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
        PrintAttributes a4 = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
        // The page's margins take the web view's own colour, which is the app's blue: paper is white.
        view.setBackgroundColor(Color.WHITE);
        PrintDocumentAdapter page = view.createPrintDocumentAdapter(name);
        printer.print(name, new PrintDocumentAdapter() {
            @Override
            public void onStart() {
                page.onStart();
            }

            @Override
            public void onLayout(PrintAttributes was, PrintAttributes now, CancellationSignal stop, LayoutResultCallback done, Bundle extras) {
                page.onLayout(was, now, stop, done, extras);
            }

            @Override
            public void onWrite(PageRange[] pages, ParcelFileDescriptor to, CancellationSignal stop, WriteResultCallback done) {
                page.onWrite(pages, to, stop, done);
            }

            @Override
            public void onFinish() {
                page.onFinish();
                view.setBackgroundColor(getContext().getColor(R.color.page));
            }
        }, a4);
    }
}
