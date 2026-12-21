package com.largepami.finance;

import android.app.Dialog;
import android.content.DialogInterface;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebViewDatabase;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * AliExpress PAYMENT screen inside the app (task 2026-12-21, round 1 stage A).
 * All the work (search, choice, cart, request) is done in the app's own screens; this screen is used ONLY to pay:
 * it always opens at the address the app passes (an AliExpress product / cart / checkout page), never at a home page.
 *
 * JS (window.Capacitor.Plugins.ShopBrowser, wrapped by www/aex-browser.js):
 *   open({ url, watch?: [regex strings] }) -> { closed: true, order, seen: [urls] }   resolves when the screen closes
 *   close()   closes the screen (if open)
 *   logout()  -> { ok, n }   deletes the AliExpress / Alibaba cookies and site storage (the "disconnect" button)
 *   event "order" { url }    an AliExpress address matched one of the `watch` patterns ("order placed" - a HINT only)
 *
 * Login: the cookies are KEPT between openings and app restarts (CookieManager, flushed on close) - unlike PayBrowser.
 *
 * Navigation:
 *  - https only; intent:, aliexpress://, tel:, mailto: and the rest are blocked (no AliExpress app, no Chrome).
 *  - AliExpress / Alibaba / Alipay hosts (ALLOWED) open here.
 *  - Another https host in the main frame: blocked when the worker TAPS a link on a regular AliExpress page
 *    (social links, ads...). Allowed when it is a redirect / not tapped, or when the current page is a payment page
 *    or already outside AliExpress - so the bank 3-D Secure page of the payment loads inside the screen.
 *    The address bar shows such a host in a warning colour (never hidden).
 *
 * Security (as PayBrowser): no addJavascriptInterface, no file / content access, no mixed content, no saved form data,
 * excluded from Android Autofill, FLAG_SECURE when the app lock is on, no downloads, no geolocation, one window.
 */
@CapacitorPlugin(name = "ShopBrowser")
public class ShopBrowserPlugin extends Plugin {

    private static final int GOLD = Color.rgb(212, 175, 55);
    private static final int DARK = Color.rgb(18, 18, 18);
    private static final int DIM = Color.rgb(160, 160, 160);
    private static final int WARN = Color.rgb(255, 140, 60);
    private static final int MAX_SEEN = 20;
    private static final int MAX_WATCH = 10;

    /** AliExpress and its login / payment hosts (the host itself or a sub-domain). (not verified on a phone yet) */
    static final String[] ALLOWED = {
        "aliexpress.com", "aliexpress.us", "aliexpress.ru", "alibaba.com", "alipay.com", "alipayplus.com",
        "alicdn.com", "aliyun.com", "aliyuncs.com", "taobao.com", "mmstat.com"
    };
    /** Origins whose cookies / storage logout() deletes. */
    private static final String[] LOGOUT_URLS = {
        "https://aliexpress.com", "https://www.aliexpress.com", "https://he.aliexpress.com", "https://m.aliexpress.com",
        "https://login.aliexpress.com", "https://shoppingcart.aliexpress.com", "https://trade.aliexpress.com",
        "https://aliexpress.us", "https://www.aliexpress.us", "https://alibaba.com", "https://www.alibaba.com",
        "https://login.alibaba.com", "https://passport.alibaba.com", "https://alipay.com", "https://www.alipay.com"
    };
    private static final String[] COOKIE_DOMAINS = { ".aliexpress.com", ".aliexpress.us", ".alibaba.com", ".alipay.com" };
    private static final Pattern PAY_PAGE = Pattern.compile("(?i)/(checkout|payment|pay|cashier|confirm)");
    private static final Pattern ORDER_VAL = Pattern.compile("^[A-Za-z0-9,_-]{1,64}$");

    private Dialog dialog;
    private WebView web;
    private PluginCall pending;
    private TextView addr;
    private ProgressBar prog;
    private LinearLayout offer;
    private final List<Pattern> watch = new ArrayList<>();
    private final List<String> seen = new ArrayList<>();
    private boolean order;

    @PluginMethod
    public void open(final PluginCall call) {
        final String url = call.getString("url");
        Uri u = null;
        try { u = url == null ? null : Uri.parse(url.trim()); } catch (Exception ignored) { /* invalid */ }
        if (!isHttps(u) || !allowed(u.getHost())) { // only an AliExpress address that the app passes
            call.reject("bad url");
            return;
        }
        final List<Pattern> w = new ArrayList<>();
        JSArray arr = call.getArray("watch");
        if (arr != null) {
            for (int i = 0; i < arr.length() && w.size() < MAX_WATCH; i++) {
                String s = arr.optString(i, "");
                if (s.length() == 0 || s.length() > 200) continue;
                try { w.add(Pattern.compile(s, Pattern.CASE_INSENSITIVE)); } catch (Exception ignored) { /* bad pattern: skipped */ }
            }
        }
        final Uri start = u;
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (dialog != null) {
                    call.reject("busy");
                    return;
                }
                try {
                    show(call, start, w);
                } catch (Exception e) {
                    cleanup();
                    call.reject("open failed");
                }
            }
        });
    }

    @PluginMethod
    public void close(final PluginCall call) {
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Dialog d = dialog;
                if (d != null) {
                    try { d.dismiss(); } catch (Exception ignored) { /* gone */ }
                }
                call.resolve();
            }
        });
    }

    @PluginMethod
    public void logout(final PluginCall call) {
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                int n = 0;
                try {
                    CookieManager cm = CookieManager.getInstance();
                    for (String base : LOGOUT_URLS) {
                        String all = cm.getCookie(base);
                        if (all == null || all.length() == 0) continue;
                        for (String part : all.split(";")) {
                            int eq = part.indexOf('=');
                            String name = (eq < 0 ? part : part.substring(0, eq)).trim();
                            if (name.length() == 0) continue;
                            String gone = name + "=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/";
                            cm.setCookie(base, gone);           // host-only cookie
                            cm.setCookie(base, gone + "; Secure");
                            for (String dom : COOKIE_DOMAINS) { // domain cookie (only of the matching domain)
                                if (Uri.parse(base).getHost().endsWith(dom.substring(1))) {
                                    cm.setCookie(base, gone + "; Domain=" + dom);
                                    cm.setCookie(base, gone + "; Domain=" + dom + "; Secure");
                                }
                            }
                            n++;
                        }
                    }
                    cm.flush();
                    WebStorage ws = WebStorage.getInstance();
                    for (String base : LOGOUT_URLS) ws.deleteOrigin(base);
                } catch (Exception e) {
                    call.reject("logout failed");
                    return;
                }
                JSObject r = new JSObject();
                r.put("ok", true);
                r.put("n", n);
                call.resolve(r);
            }
        });
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getContext().getResources().getDisplayMetrics()));
    }

    private Button goldBtn(String text, boolean filled) {
        Button b = new Button(getContext());
        b.setText(text);
        b.setTextColor(filled ? DARK : GOLD);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setBackgroundColor(filled ? GOLD : DARK);
        b.setMinHeight(dp(44));
        b.setMinimumHeight(dp(44));
        b.setMinWidth(dp(56));
        b.setMinimumWidth(dp(56));
        b.setPadding(dp(8), 0, dp(8), 0);
        b.setAllCaps(false);
        return b;
    }

    private void show(PluginCall call, Uri start, List<Pattern> w0) {
        pending = call;
        watch.clear();
        watch.addAll(w0);
        seen.clear();
        order = false;

        final Dialog d = new Dialog(getActivity(), android.R.style.Theme_DeviceDefault_NoActionBar);
        d.requestWindowFeature(Window.FEATURE_NO_TITLE);

        LinearLayout root = new LinearLayout(getContext());
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(DARK);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);

        // top bar, right to left: "סגור" | title + current address | back, reload
        LinearLayout bar = new LinearLayout(getContext());
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(DARK);
        bar.setPadding(dp(8), dp(4), dp(8), dp(4));

        Button close = goldBtn("סגור", true);
        close.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { d.dismiss(); }
        });
        bar.addView(close, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout mid = new LinearLayout(getContext());
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setPadding(dp(10), 0, dp(10), 0);
        TextView title = new TextView(getContext());
        title.setText("תשלום – אליאקספרס");
        title.setTextColor(GOLD);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        title.setSingleLine(true);
        title.setGravity(Gravity.CENTER);
        mid.addView(title);
        addr = new TextView(getContext());
        addr.setTextColor(DIM);
        addr.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        addr.setSingleLine(true);
        addr.setEllipsize(android.text.TextUtils.TruncateAt.END);
        addr.setTextDirection(View.TEXT_DIRECTION_LTR);
        addr.setGravity(Gravity.CENTER);
        mid.addView(addr);
        bar.addView(mid, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Button back = goldBtn("חזרה", false);
        back.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { if (web != null && web.canGoBack()) web.goBack(); }
        });
        bar.addView(back, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Button reload = goldBtn("רענון", false);
        reload.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { if (web != null) web.reload(); }
        });
        bar.addView(reload, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        // thin gold loading bar
        prog = new ProgressBar(getContext(), null, android.R.attr.progressBarStyleHorizontal);
        prog.setMax(100);
        prog.setIndeterminate(false);
        prog.setProgressTintList(ColorStateList.valueOf(GOLD));
        prog.setProgressBackgroundTintList(ColorStateList.valueOf(DARK));
        root.addView(prog, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));

        // "order placed" offer (hidden until a watch pattern matches)
        offer = new LinearLayout(getContext());
        offer.setOrientation(LinearLayout.HORIZONTAL);
        offer.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        offer.setGravity(Gravity.CENTER_VERTICAL);
        offer.setBackgroundColor(Color.rgb(40, 34, 12));
        offer.setPadding(dp(10), dp(6), dp(10), dp(6));
        offer.setVisibility(View.GONE);
        TextView ot = new TextView(getContext());
        ot.setText("נראה שההזמנה בוצעה. לחזור לאפליקציה?");
        ot.setTextColor(Color.WHITE);
        ot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        offer.addView(ot, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        Button oy = goldBtn("חזרה לאפליקציה", true);
        oy.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { d.dismiss(); }
        });
        offer.addView(oy, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Button on = goldBtn("להישאר", false);
        on.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { if (offer != null) offer.setVisibility(View.GONE); }
        });
        offer.addView(on, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(offer, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        final WebView w = new WebView(getContext());
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSaveFormData(false);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false); // target=_blank opens here (and passes the checks below)
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        if (Build.VERSION.SDK_INT >= 26) w.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        // keep the AliExpress login (cookies persist on the phone; nothing is deleted on close)
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(w, true);
        w.setWebChromeClient(new WebChromeClient() { // default alert/confirm dialogs of the site
            @Override
            public void onProgressChanged(WebView view, int p) {
                if (prog == null || view != web) return;
                prog.setProgress(p);
                prog.setVisibility(p >= 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return block(view, request.getUrl(), request.isForMainFrame(), request.hasGesture(),
                        Build.VERSION.SDK_INT >= 24 && request.isRedirect());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return block(view, url == null ? null : Uri.parse(url), true, false, false);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (view == web) shown(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (view == web) shown(url);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload); // single-page sites change the address without a page load
                if (view == web) shown(url);
            }
        });
        root.addView(w, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        d.setContentView(root);
        d.setCancelable(true);
        d.setOnKeyListener(new DialogInterface.OnKeyListener() {
            @Override
            public boolean onKey(DialogInterface di, int keyCode, KeyEvent event) {
                if (keyCode != KeyEvent.KEYCODE_BACK) return false;
                if (event.getAction() == KeyEvent.ACTION_UP) {
                    if (web != null && web.canGoBack()) web.goBack();
                    else d.dismiss();
                }
                return true;
            }
        });
        d.setOnDismissListener(new DialogInterface.OnDismissListener() {
            @Override
            public void onDismiss(DialogInterface di) {
                PluginCall c = pending;
                boolean o = order;
                JSArray list = new JSArray();
                for (String x : seen) list.put(x);
                cleanup();
                if (c != null) {
                    JSObject r = new JSObject();
                    r.put("closed", true);
                    r.put("order", o);
                    r.put("seen", list);
                    c.resolve(r);
                }
            }
        });

        Window win = d.getWindow();
        if (win != null) {
            win.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            win.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            win.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(DARK));
            // the app lock hides the app in "recent apps" (FLAG_SECURE) - the payment page too
            Window aw = getActivity().getWindow();
            if (aw != null && (aw.getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0) {
                win.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
            }
        }
        dialog = d;
        web = w;
        d.show();
        shown(start.toString());
        w.loadUrl(start.toString());
    }

    /** true = do not load. See the class comment for the rules. */
    private boolean block(WebView view, Uri u, boolean mainFrame, boolean gesture, boolean redirect) {
        if (!isHttps(u)) return true;            // intent:, aliexpress://, tel:, http: ... never
        if (!mainFrame) return false;            // https frames (bank 3-D Secure frames)
        if (allowed(u.getHost())) return false;
        if (redirect || !gesture) return false;  // a redirect of the payment flow
        Uri cur = null;
        try { cur = view.getUrl() == null ? null : Uri.parse(view.getUrl()); } catch (Exception ignored) { /* none */ }
        if (cur != null && cur.getHost() != null) {
            if (!allowed(cur.getHost())) return false;                                   // already in the bank flow
            String path = cur.getPath() == null ? "" : cur.getPath();
            String h = cur.getHost().toLowerCase();
            if (h.endsWith("alipay.com") || h.endsWith("alipayplus.com") || PAY_PAGE.matcher(path).find()) return false;
        }
        try {
            Toast.makeText(getContext(), "קישור מחוץ לאליאקספרס לא נפתח כאן", Toast.LENGTH_SHORT).show();
        } catch (Exception ignored) { /* no toast */ }
        return true;
    }

    /** Updates the address line and checks the "order placed" patterns (AliExpress hosts only). */
    private void shown(String url) {
        Uri u = null;
        try { u = url == null ? null : Uri.parse(url); } catch (Exception ignored) { /* none */ }
        if (u == null || u.getHost() == null) return;
        boolean ok = isHttps(u) && allowed(u.getHost());
        if (addr != null) {
            addr.setText(u.getHost() + (u.getPath() == null ? "" : u.getPath()));
            addr.setTextColor(ok ? DIM : WARN);
        }
        if (!ok || watch.isEmpty()) return;
        boolean hit = false;
        for (Pattern p : watch) {
            if (p.matcher(url).find()) { hit = true; break; }
        }
        if (!hit) return;
        String clean = clean(u);
        if (seen.contains(clean)) return;
        if (seen.size() < MAX_SEEN) seen.add(clean);
        order = true;
        if (offer != null) offer.setVisibility(View.VISIBLE);
        JSObject ev = new JSObject();
        ev.put("url", clean);
        notifyListeners("order", ev);
    }

    /** https://host/path + only parameters named like an order id (no tokens, no personal data). */
    static String clean(Uri u) {
        StringBuilder b = new StringBuilder("https://").append(u.getHost().toLowerCase());
        if (u.getPath() != null) b.append(u.getPath());
        char sep = '?';
        try {
            for (String k : u.getQueryParameterNames()) {
                if (!k.toLowerCase().contains("order")) continue;
                String v = u.getQueryParameter(k);
                if (v == null || !ORDER_VAL.matcher(v).matches() || k.length() > 30) continue;
                b.append(sep).append(Uri.encode(k)).append('=').append(Uri.encode(v, ","));
                sep = '&';
            }
        } catch (Exception ignored) { /* opaque uri */ }
        return b.toString();
    }

    private static boolean isHttps(Uri u) {
        return u != null && "https".equalsIgnoreCase(u.getScheme()) && u.getHost() != null && u.getHost().length() > 0;
    }

    static boolean allowed(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        for (String a : ALLOWED) {
            if (h.equals(a) || h.endsWith("." + a)) return true;
        }
        return false;
    }

    private void cleanup() {
        pending = null;
        WebView w = web;
        web = null;
        dialog = null;
        addr = null;
        prog = null;
        offer = null;
        watch.clear();
        if (w != null) {
            try {
                w.stopLoading();
                ViewGroup parent = (ViewGroup) w.getParent();
                if (parent != null) parent.removeView(w);
                w.destroy();
            } catch (Exception ignored) { /* already gone */ }
        }
        try { CookieManager.getInstance().flush(); } catch (Exception ignored) { /* saved later */ }
        try {
            WebViewDatabase.getInstance(getContext()).clearFormData();
        } catch (Exception ignored) { /* nothing saved */ }
    }

    @Override
    protected void handleOnDestroy() {
        Dialog d = dialog;
        if (d != null) {
            try { d.dismiss(); } catch (Exception ignored) { /* activity gone */ }
        }
        cleanup();
        super.handleOnDestroy();
    }
}
