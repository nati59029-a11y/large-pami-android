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
 *   logout()  -> { ok, n, left, sites }   the "disconnect" button: deletes the cookies (every allowed domain, every sub-domain
 *             and first path segment that was opened in this screen - kept in SharedPreferences), the site storage of those
 *             origins and the WebView cache. n = login items found, left = items still there after a wait and a second
 *             try (-1 = not known).
 *   event "order" { url }    the PATH of an AliExpress page matched one of the `watch` patterns ("order placed" - a HINT only)
 *
 * Login: the cookies are KEPT between openings and app restarts (CookieManager, flushed on close) - unlike PayBrowser.
 *
 * Navigation:
 *  - https only; intent:, aliexpress://, tel:, mailto: and the rest are blocked (no AliExpress app, no Chrome).
 *  - Only AliExpress (.com/.us/.ru), Alipay, Alipay+ and the Alibaba login pages (ALLOWED / ALLOWED_EXACT) open freely.
 *  - Leaving them (main frame) is allowed ONLY from an AliExpress payment page (payPage: alipay / alipayplus or a
 *    checkout / payment path) - that starts a "payment flow" (the bank 3-D Secure pages).
 *    Inside the flow (current page outside AliExpress) only redirects / not-tapped moves go on; a tapped link to a third
 *    site is blocked. Coming back to an allowed host ends the flow, and so do FLOW_MAX_PAGES pages outside AliExpress or
 *    FLOW_MAX_MS (flowLive). A payment page = Alipay / Alipay+ or a whole path segment checkout / payment / pay / cashier /
 *    confirm on AliExpress (PAY_RE). Everything else is blocked
 *    (also a redirect from a regular AliExpress page: ads, affiliate and share links).
 *  - A page that still arrives outside AliExpress without a flow (a form POST, which shouldOverrideUrlLoading never sees),
 *    or that is not https, is stopped every time (arrive()) and the screen goes back (or reloads the start address). The rules are pure static functions (nav / arrive), with a JS copy in
 *    www/aex-browser.js and a shared case table (firebase/tests/aex-nav-cases.json).
 *  - The address bar shows a host outside AliExpress in a warning colour (never hidden).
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

    /** AliExpress and its payment hosts (the host itself or a sub-domain). (not verified on a phone yet) */
    static final String[] ALLOWED = { "aliexpress.com", "aliexpress.us", "aliexpress.ru", "alipay.com", "alipayplus.com" };
    /** Alibaba login pages (exact host only - not the rest of alibaba.com). (not verified on a phone yet) */
    static final String[] ALLOWED_EXACT = { "login.alibaba.com", "passport.alibaba.com" };
    /** Sub-domains that logout() always clears, also when they were never opened here. */
    private static final String[] LOGOUT_SUBS = { "", "www.", "he.", "m.", "login.", "passport.", "acs.", "shoppingcart.", "trade.", "order." };
    static final String PAY_RE = "/(checkout|payment|pay|cashier|confirm)(?=[/._?-]|$)"; // a whole path segment (not /payload, /confirmation)
    private static final Pattern PAY_PAGE = Pattern.compile("(?i)" + PAY_RE);
    private static final String PREFS = "lp_shop_browser";
    private static final String PREF_PAGES = "pages";
    private static final int MAX_PAGES = 200;
    /** nav() / arrive() results */
    static final int BLOCK = 0, KEEP = 1, FLOW = 2, HOME = 3;
    /** A payment flow ends after this many pages outside AliExpress, or this long (then outside pages are blocked). */
    static final int FLOW_MAX_PAGES = 8;
    static final long FLOW_MAX_MS = 15L * 60 * 1000;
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
    private boolean flow;      // inside a payment flow (bank pages), started only from an AliExpress payment page
    private String curHost;    // the page now shown (main frame)
    private String curPath;
    private int flowPages;     // pages outside AliExpress in the current flow
    private long flowAt;       // when the current flow started (elapsed real time)
    private String startUrl;   // the address the screen was opened at (fallback when there is no page to go back to)
    private String stopped;    // the last address stopped by arrive() - only to show the message once
    private boolean backing;   // a goBack / reload after a stop is on its way
    private java.util.Set<String> pages; // https://host[/first-segment] opened in this screen (for logout), lazy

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
                final java.util.Set<String> found = new java.util.HashSet<>();
                final java.util.Set<String> urls = logoutUrls();
                final java.util.Set<String> origins = new java.util.HashSet<>();
                final CookieManager cm;
                try {
                    cm = CookieManager.getInstance();
                    wipe(cm, urls, found);
                    cm.flush();
                    for (String url : urls) origins.add("https://" + Uri.parse(url).getHost());
                    WebStorage ws = WebStorage.getInstance();
                    for (String o : origins) ws.deleteOrigin(o);                // localStorage / IndexedDB / cache storage of these origins
                    WebView tmp = web != null ? web : new WebView(getContext());
                    tmp.clearCache(true);                                       // the WebView disk cache (shared; only cached files)
                    if (tmp != web) tmp.destroy();
                } catch (Exception e) {
                    call.reject("logout failed");
                    return;
                }
                // the cookie store applies the deletions asynchronously: count what is left only after a short wait,
                // and if something is left, delete once more and count again (left = still there after the second try)
                final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
                h.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            if (count(cm, urls) == 0) { done(call, found.size(), 0, origins.size()); return; }
                            wipe(cm, urls, found);
                            cm.flush();
                        } catch (Exception e) { call.reject("logout failed"); return; }
                        h.postDelayed(new Runnable() {
                            @Override
                            public void run() {
                                int left;
                                try { left = count(cm, urls); } catch (Exception e) { left = -1; }  // -1 = not known
                                done(call, found.size(), left, origins.size());
                            }
                        }, LOGOUT_WAIT_MS);
                    }
                }, LOGOUT_WAIT_MS);
            }
        });
    }

    private static final long LOGOUT_WAIT_MS = 600;

    private static void done(PluginCall call, int n, int left, int sites) {
        JSObject r = new JSObject();
        r.put("ok", left == 0);
        r.put("n", n);
        r.put("left", left);
        r.put("sites", sites);
        call.resolve(r);
    }

    /** Expires every cookie name found for these addresses (host-only and domain cookies, path "/" and the first segment). */
    private static void wipe(CookieManager cm, java.util.Set<String> urls, java.util.Set<String> found) {
        for (String url : urls) {
            java.util.List<String> names = cookieNames(cm.getCookie(url));
            if (names.isEmpty()) continue;
            Uri u = Uri.parse(url);
            String host = u.getHost();
            String path = u.getPath() == null || u.getPath().length() < 2 ? null : u.getPath();
            java.util.List<String> doms = parentDomains(host);
            for (String name : names) {
                found.add(siteOf(host) + "|" + name);
                for (int pi = 0; pi < (path == null ? 1 : 2); pi++) {
                    String gone = name + "=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=" + (pi == 0 ? "/" : path);
                    cm.setCookie(url, gone);                       // host-only cookie
                    cm.setCookie(url, gone + "; Secure");
                    for (String dom : doms) {                       // domain cookies (this host and its parents)
                        cm.setCookie(url, gone + "; Domain=" + dom);
                        cm.setCookie(url, gone + "; Domain=" + dom + "; Secure");
                    }
                }
            }
        }
    }

    /** How many login items (allowed domain + cookie name) are still there. */
    private static int count(CookieManager cm, java.util.Set<String> urls) {
        java.util.Set<String> left = new java.util.HashSet<>();
        for (String url : urls) {
            for (String name : cookieNames(cm.getCookie(url))) left.add(siteOf(Uri.parse(url).getHost()) + "|" + name);
        }
        return left.size();
    }

    /** Every allowed domain with the usual sub-domains, plus every page opened here (host + first path segment). */
    private java.util.Set<String> logoutUrls() {
        java.util.Set<String> r = new java.util.LinkedHashSet<>();
        for (String a : ALLOWED) for (String sub : LOGOUT_SUBS) r.add("https://" + sub + a);
        for (String a : ALLOWED_EXACT) r.add("https://" + a);
        r.addAll(pages());
        return r;
    }

    private java.util.Set<String> pages() {
        if (pages == null) {
            pages = new java.util.LinkedHashSet<>();
            try {
                java.util.Set<String> p = getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getStringSet(PREF_PAGES, null);
                if (p != null) pages.addAll(p);
            } catch (Exception ignored) { /* none */ }
        }
        return pages;
    }

    /** Remembers an allowed page (for logout). Saved when the screen closes. */
    private void track(Uri u) {
        if (!isHttps(u) || !allowed(u.getHost())) return;
        String path = u.getPath() == null ? "" : u.getPath();
        int i = path.indexOf('/', 1);
        String seg = path.length() > 1 ? (i < 0 ? path : path.substring(0, i)) : "";
        if (seg.length() > 60 || !seg.matches("^[A-Za-z0-9/_.-]*$")) seg = "";
        java.util.Set<String> p = pages();
        if (p.size() >= MAX_PAGES) return;
        p.add("https://" + u.getHost().toLowerCase() + seg);
    }

    private void savePages() {
        if (pages == null) return;
        try {
            getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit()
                    .putStringSet(PREF_PAGES, new java.util.HashSet<>(pages)).apply();
        } catch (Exception ignored) { /* next time */ }
    }

    static java.util.List<String> cookieNames(String all) {
        java.util.List<String> r = new java.util.ArrayList<>();
        if (all == null) return r;
        for (String part : all.split(";")) {
            int eq = part.indexOf('=');
            String name = (eq < 0 ? part : part.substring(0, eq)).trim();
            if (name.length() > 0 && !r.contains(name)) r.add(name);
        }
        return r;
    }

    /** ".a.b.aliexpress.com", ".b.aliexpress.com", ".aliexpress.com" (never a bare top level domain). */
    static java.util.List<String> parentDomains(String host) {
        java.util.List<String> r = new java.util.ArrayList<>();
        if (host == null) return r;
        String h = host.toLowerCase();
        while (h.indexOf('.') > 0) {
            r.add("." + h);
            h = h.substring(h.indexOf('.') + 1);
        }
        return r;
    }

    /** The allowed domain a host belongs to (for counting one login item once). */
    static String siteOf(String host) {
        String h = host == null ? "" : host.toLowerCase();
        for (String a : ALLOWED) if (h.equals(a) || h.endsWith("." + a)) return a;
        return h;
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
        flow = false;
        flowPages = 0;
        curHost = null;
        curPath = null;
        stopped = null;
        backing = false;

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
                return block(request.getUrl(), request.isForMainFrame(), request.hasGesture(),
                        Build.VERSION.SDK_INT >= 24 && request.isRedirect());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                // Android 6 and older: no gesture / redirect info -> treated as "not tapped" (allowed only inside a payment flow)
                return block(url == null ? null : Uri.parse(url), true, false, false);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (view == web) shown(url, true);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (view == web) shown(url, false);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                super.doUpdateVisitedHistory(view, url, isReload); // single-page sites change the address without a page load
                if (view == web) shown(url, false);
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
        startUrl = start.toString();
        shown(startUrl, true);
        w.loadUrl(startUrl);
    }

    /** true = do not load. See the class comment and nav(). */
    private boolean block(Uri u, boolean mainFrame, boolean gesture, boolean redirect) {
        // the link would add one more page outside AliExpress
        boolean live = flowLive(flow, flowPages + 1, flowAt, android.os.SystemClock.elapsedRealtime());
        int r = nav(u == null ? null : u.getScheme(), u == null ? null : u.getHost(), mainFrame, gesture, redirect, curHost, curPath, live);
        if (mainFrame) setFlow(r, live);
        if (r != BLOCK) return false;
        if (mainFrame && u != null && "https".equalsIgnoreCase(u.getScheme())) note();
        return true;
    }

    private void note() {
        try {
            Toast.makeText(getContext(), "קישור מחוץ לאליאקספרס לא נפתח כאן", Toast.LENGTH_SHORT).show();
        } catch (Exception ignored) { /* no toast */ }
    }

    /** FLOW / HOME result -> the flow state (a new flow starts its page count and clock). */
    private void setFlow(int r, boolean live) {
        if (r == FLOW) {
            if (!live) { flowPages = 0; flowAt = android.os.SystemClock.elapsedRealtime(); }
            flow = true;
        } else if (r == HOME) {
            flow = false;
            flowPages = 0;
        }
    }

    /** Pure: is a payment flow still on, counting `pages` pages outside AliExpress (including a new one)?
     *  At most FLOW_MAX_PAGES pages and FLOW_MAX_MS since it started. */
    static boolean flowLive(boolean flow, int pages, long startedMs, long nowMs) {
        return flow && pages <= FLOW_MAX_PAGES && nowMs - startedMs >= 0 && nowMs - startedMs <= FLOW_MAX_MS;
    }

    /** Pure: may the main frame move from (curHost, curPath) to a link (scheme, host)? BLOCK / KEEP / FLOW / HOME. */
    static int nav(String scheme, String host, boolean mainFrame, boolean gesture, boolean redirect,
                   String curHost, String curPath, boolean flow) {
        if (!"https".equalsIgnoreCase(scheme) || host == null || host.length() == 0) return BLOCK;
        if (!mainFrame) return KEEP;                         // https frames (bank 3-D Secure frames); they cannot replace the page
        if (allowed(host)) return HOME;                      // AliExpress / back to AliExpress: ends a payment flow
        if (payPage(curHost, curPath)) return FLOW;          // from an AliExpress payment page to the bank: starts the flow
        if (flow && curHost != null && !allowed(curHost) && (redirect || !gesture)) return FLOW; // the bank's own redirects
        return BLOCK;                                        // regular page links / redirects, taps on a bank page
    }

    /** Pure: a main frame page has started at `host` (also a form POST, never seen by nav()). BLOCK / FLOW / HOME. */
    static int arrive(String host, String prevHost, String prevPath, boolean flow) {
        if (host == null || host.length() == 0) return BLOCK;
        if (allowed(host)) return HOME;
        if (flow || payPage(prevHost, prevPath)) return FLOW;
        return BLOCK;
    }

    /** An AliExpress payment page: Alipay / Alipay+ or a checkout / payment path on AliExpress. */
    static boolean payPage(String host, String path) {
        if (!allowed(host)) return false;
        String h = host.toLowerCase();
        if (h.equals("alipay.com") || h.endsWith(".alipay.com") || h.equals("alipayplus.com") || h.endsWith(".alipayplus.com")) return true;
        return path != null && PAY_PAGE.matcher(path).find();
    }

    /** Updates the address line, the payment flow state, and checks the "order placed" patterns (AliExpress paths only).
     *  started = onPageStarted (counts a page of the payment flow). Every BLOCK stops the page again (safe to repeat). */
    private void shown(String url, boolean started) {
        if (url == null || "about:blank".equals(url)) return; // our own fallback page
        Uri u = null;
        try { u = Uri.parse(url); } catch (Exception ignored) { /* none */ }
        boolean https = isHttps(u);
        String host = https ? u.getHost().toLowerCase() : null; // not https (http:, data:, blob: ...) -> BLOCK
        String path = https && u.getPath() != null ? u.getPath() : "";
        long now = android.os.SystemClock.elapsedRealtime();
        boolean live = flowLive(flow, started ? flowPages + 1 : flowPages, flowAt, now); // a started page is one more
        int a = arrive(host, curHost, curPath, live);
        if (a == BLOCK) {                                     // arrived outside AliExpress without a payment flow: stop
            if (web != null) {
                web.stopLoading();
                boolean again = url.equals(stopped);
                if (!again) note();                           // the message once per address
                stopped = url;
                if (!backing || url.equals(web.getUrl())) {   // go to a safe page (once, or again if the stopped page is still shown)
                    backing = true;
                    if (web.canGoBack() && !again) web.goBack();
                    else web.loadUrl(startUrl != null ? startUrl : "about:blank");
                }
            }
            if (live) { flow = false; flowPages = 0; }        // a stop also ends the flow
            return;
        }
        if (a == FLOW && !live) { flowPages = 0; flowAt = now; } // a new flow (form POST from the payment page)
        if (a == FLOW && started) flowPages++;
        stopped = null;
        backing = false;
        flow = a == FLOW;
        if (a == HOME) flowPages = 0;
        curHost = host;
        curPath = path;
        boolean ok = a == HOME;
        if (ok) track(u);
        if (addr != null) {
            addr.setText(host + path);
            addr.setTextColor(ok ? DIM : WARN);
        }
        if (!ok || watch.isEmpty()) return;
        boolean hit = false;
        for (Pattern p : watch) {
            if (p.matcher(path).find()) { hit = true; break; }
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
        for (String a : ALLOWED_EXACT) {
            if (h.equals(a)) return true;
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
        flow = false;
        flowPages = 0;
        curHost = null;
        curPath = null;
        stopped = null;
        backing = false;
        startUrl = null;
        savePages();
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
