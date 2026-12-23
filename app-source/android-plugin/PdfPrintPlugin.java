package com.largepami.finance;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.util.Base64;

import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.FileOutputStream;

/** Sends a PDF to Android's system print dialog (network printers, Bluetooth printers, save as PDF). */
@CapacitorPlugin(name = "PdfPrint")
public class PdfPrintPlugin extends Plugin {

    @PluginMethod
    public void print(final PluginCall call) {
        final String b64 = call.getString("data");
        final String name = call.getString("name", "shelf");
        if (b64 == null || b64.length() == 0) {
            call.reject("no data");
            return;
        }
        final byte[] pdf = Base64.decode(b64, Base64.DEFAULT);
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                        @Override
                        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                             CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
                            if (cancellationSignal.isCanceled()) {
                                callback.onLayoutCancelled();
                                return;
                            }
                            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name)
                                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                                    .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                                    .build();
                            callback.onLayoutFinished(info, true);
                        }

                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                                            CancellationSignal cancellationSignal, WriteResultCallback callback) {
                            try {
                                FileOutputStream out = new FileOutputStream(destination.getFileDescriptor());
                                out.write(pdf);
                                out.flush();
                                callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
                            } catch (Exception e) {
                                callback.onWriteFailed(e.getMessage());
                            }
                        }
                    };
                    PrintAttributes attrs = new PrintAttributes.Builder()
                            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                            .build();
                    pm.print(name, adapter, attrs);
                    call.resolve();
                } catch (Exception e) {
                    call.reject(String.valueOf(e.getMessage()));
                }
            }
        });
    }

    /** Prints an HTML document (mail / WhatsApp conversation). JavaScript and network stay off in this WebView. */
    private android.webkit.WebView printView; // kept until the print job took its content

    @PluginMethod
    public void printHtml(final PluginCall call) {
        final String html = call.getString("html");
        final String name = call.getString("name", "document");
        if (html == null || html.length() == 0) {
            call.reject("no data");
            return;
        }
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    final android.webkit.WebView w = new android.webkit.WebView(getActivity());
                    w.getSettings().setJavaScriptEnabled(false);
                    w.getSettings().setBlockNetworkLoads(true);
                    w.getSettings().setAllowFileAccess(false);
                    w.getSettings().setAllowContentAccess(false);
                    w.setWebViewClient(new android.webkit.WebViewClient() {
                        private boolean done = false;

                        @Override
                        public void onPageFinished(android.webkit.WebView view, String url) {
                            if (done) return;
                            done = true;
                            try {
                                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                                pm.print(name, view.createPrintDocumentAdapter(name), new PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                                call.resolve();
                            } catch (Exception e) {
                                call.reject(String.valueOf(e.getMessage()));
                            }
                        }
                    });
                    printView = w;
                    w.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
                } catch (Exception e) {
                    call.reject(String.valueOf(e.getMessage()));
                }
            }
        });
    }
}
