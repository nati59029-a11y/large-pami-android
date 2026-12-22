package com.largepami.finance;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.ProtocolException;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Offline sending (22.12.2026): feedback pages and documents saved without internet are sent by Android itself, also when the app
 * is closed. Plain Java on purpose (no Android classes), so the same file is tested on a computer
 * (firebase/tests/lp-send-core.unit.test.js). LpSendJob runs it when there is a network; LpSendPlugin connects it to the screens.
 *
 * On disk (private to the app, not in backups): dir/auth, and one folder per item:
 *   0.body, 1.body ... ready request bodies, meta (written last = the item is complete), step (how many were sent), done / err (result).
 * An item is a list of requests sent in order: a "create" with a fixed document id, an update to fixed values, or (v2) a delete -
 * so sending twice never doubles.
 * step flags: T = put the current time in the body (NOW); S = soft: a refusal (4xx) does not stop the item, it is only reported.
 *   A 403 may mean "already there" (the answer to an earlier try was lost). Look before giving up: O / U = the document's
 *   owner / uid field is me, E = it exists.
 *   R = the server accepts this part only for a short time after the first request: when it is too late, start again under a new
 *   document id (RID in the addresses).
 * Requests go only to the two Google addresses the app itself uses (ALLOWED).
 */
class LpSendCore {
    static final String NOW = "__LP_NOW__";
    static final String RID = "__LP_ID__";
    static final Pattern ID = Pattern.compile("[A-Za-z0-9_.-]{1,120}");
    /** Changed only by the test. */
    static String[] ALLOWED = {"https://firestore.googleapis.com/v1/projects/", "https://securetoken.googleapis.com/v1/token?"};
    /** One runner at a time in the process; put / delete / clear also take it. */
    static final Object LOCK = new Object();

    interface Stop {
        boolean now();
    }

    interface Sent {
        void on(String id);
    }

    final File dir;
    private String token;
    private long off; // server clock minus phone clock

    LpSendCore(File dir) {
        this.dir = dir;
    }

    static boolean idOk(String id) {
        return id != null && ID.matcher(id).matches() && !id.startsWith(".");
    }

    static boolean urlOk(String u) {
        if (u == null || u.indexOf('\n') >= 0 || u.indexOf('\t') >= 0) return false;
        for (String a : ALLOWED) if (u.startsWith(a)) return true;
        return false;
    }

    // ---------- writing (from the screens) ----------

    void auth(String uid, String refresh, String tokenUrl) throws IOException {
        if (uid == null || refresh == null || uid.isEmpty() || refresh.isEmpty() || !urlOk(tokenUrl) || (uid + refresh).indexOf('\n') >= 0) throw new IOException("auth");
        write(new File(dir, "auth"), uid + "\n" + refresh + "\n" + tokenUrl);
    }

    /** Starts (or replaces) an item. It is not sent until commit(). */
    void begin(String id) throws IOException {
        if (!idOk(id)) throw new IOException("id");
        del(id);
        if (!new File(dir, id).mkdirs()) throw new IOException("mkdir");
    }

    void body(String id, int k, String body) throws IOException {
        if (!idOk(id) || k < 0 || k > 40) throw new IOException("id");
        write(new File(new File(dir, id), k + ".body"), body);
    }

    /** steps: "METHOD\tflags\turl" */
    void commit(String id, String uid, String sig, List<String> steps) throws IOException {
        if (!idOk(id) || steps.isEmpty()) throw new IOException("id");
        StringBuilder b = new StringBuilder();
        b.append(uid.replace('\n', ' ')).append('\n').append(sig.replace('\n', ' ')).append('\n').append(System.currentTimeMillis());
        for (int k = 0; k < steps.size(); k++) {
            String[] p = steps.get(k).split("\t", -1);
            if (p.length != 3 || !(p[0].equals("POST") || p[0].equals("PATCH") || p[0].equals("DELETE")) || !urlOk(p[2])) throw new IOException("step");
            if (!new File(new File(dir, id), k + ".body").isFile()) throw new IOException("body");
            b.append('\n').append(steps.get(k));
        }
        write(new File(new File(dir, id), "meta"), b.toString());
    }

    void del(String id) {
        if (!idOk(id)) return;
        File d = new File(dir, id);
        // meta first: an item that is half deleted is never sent
        new File(d, "meta").delete();
        File[] l = d.listFiles();
        if (l != null) for (File f : l) f.delete();
        d.delete();
    }

    void clear() {
        new File(dir, "auth").delete();
        File[] l = dir.listFiles();
        if (l != null) for (File f : l) if (f.isDirectory()) del(f.getName());
    }

    // ---------- state ----------

    static class Item {
        String id, uid, sig, st, msg;
        long at;
        int step;
        List<String> steps;
    }

    List<Item> list() {
        List<Item> r = new ArrayList<>();
        File[] l = dir.listFiles();
        if (l == null) return r;
        for (File d : l) {
            if (!d.isDirectory()) continue;
            try {
                File m = new File(d, "meta");
                if (!m.isFile()) continue;
                String[] p = read(m).split("\n", -1);
                Item i = new Item();
                i.id = d.getName();
                i.uid = p[0];
                i.sig = p[1];
                i.at = Long.parseLong(p[2]);
                i.steps = Arrays.asList(p).subList(3, p.length);
                File s = new File(d, "step"), ok = new File(d, "done"), er = new File(d, "err");
                i.step = s.isFile() ? Integer.parseInt(read(s).trim()) : 0;
                i.st = ok.isFile() ? "done" : er.isFile() ? "err" : "wait";
                i.msg = ok.isFile() ? read(ok) : er.isFile() ? read(er) : "";
                r.add(i);
            } catch (Exception e) {
                // unreadable item: the screens still have it in their own queue
            }
        }
        Collections.sort(r, (a, b) -> a.at != b.at ? Long.compare(a.at, b.at) : a.id.compareTo(b.id));
        return r;
    }

    boolean waiting() {
        for (Item i : list()) if ("wait".equals(i.st)) return true;
        return false;
    }

    // ---------- sending ----------

    /** Sends everything that waits. true = something is left and should be tried again later. */
    boolean run(Stop stop, Sent sent) {
        synchronized (LOCK) {
            token = null;
            for (Item i : list()) {
                if (!"wait".equals(i.st)) continue;
                if (stop.now()) return true;
                int r;
                try {
                    r = item(i, stop);
                } catch (IOException e) {
                    return true; // no connection
                }
                if (r == 2) return true;
                if (r == 3) return false; // sign-in is not valid any more: only opening the app can help
                if (sent != null) sent.on(i.id);
            }
            return false;
        }
    }

    /** 1 = finished (done or err), 2 = try later, 3 = sign-in problem */
    private int item(Item i, Stop stop) throws IOException {
        String[] a;
        try {
            a = read(new File(dir, "auth")).split("\n", -1);
        } catch (IOException e) {
            return 3;
        }
        File d = new File(dir, i.id);
        // an item of another user is never sent with this sign-in
        if (!a[0].equals(i.uid)) {
            write(new File(d, "err"), "0 user");
            return 1;
        }
        String soft = "";
        int restarts = 0;
        File rf = new File(d, "rid");
        String rid = rf.isFile() ? read(rf) : i.id.substring(i.id.indexOf('-') + 1);
        for (int k = i.step; k < i.steps.size(); k++) {
            if (stop.now()) return 2;
            if (token == null) {
                int t = login(a);
                if (t != 1) return t;
            }
            String[] p = i.steps.get(k).split("\t", -1);
            p[2] = p[2].replace(RID, rid);
            String b = read(new File(d, k + ".body"));
            if (p[0].equals("DELETE")) b = null;
            else if (p[1].contains("T")) b = stamp(b, System.currentTimeMillis() + off);
            Res r = http(p[0], p[2], b, "application/json", token);
            if (r.code == 401) {
                int t = login(a);
                if (t != 1) return t;
                r = http(p[0], p[2], b, "application/json", token);
            }
            boolean ok = r.code >= 200 && r.code < 300 || r.code == 409 || r.code == 404 && p[0].equals("DELETE");
            if (!ok && (r.code == 401 || r.code == 408 || r.code == 429 || r.code >= 500 || r.code < 400)) return 2;
            if (!ok && r.code == 403) ok = there(p[1], p[2], i.uid);
            if (!ok && r.code == 403 && p[1].contains("R") && k > 0 && rid.length() < 70) {
                rid += "r";
                write(rf, rid);
                write(new File(d, "step"), "0");
                k = -1;
                // refused again right away = not a matter of time
                if (++restarts > 1) {
                    write(new File(d, "err"), "403 0");
                    return 1;
                }
                continue;
            }
            if (!ok && p[1].contains("S")) {
                soft = "soft " + r.code;
                ok = true;
            }
            if (!ok) {
                write(new File(d, "err"), r.code + " " + k);
                return 1;
            }
            write(new File(d, "step"), String.valueOf(k + 1));
        }
        write(new File(d, "done"), soft.isEmpty() ? "id " + rid : soft);
        // the pictures are not needed any more; the small files stay until the screens read the result
        File[] l = d.listFiles();
        if (l != null) for (File f : l) if (f.getName().endsWith(".body")) f.delete();
        return 1;
    }

    /** create url ".../chunks?documentId=X" -> is ".../chunks/X" already there (and mine)? */
    private boolean there(String fl, String url, String uid) throws IOException {
        String f = fl.contains("O") ? "owner" : fl.contains("U") ? "uid" : "";
        int q = url.indexOf("?documentId=");
        if (q < 0 || f.isEmpty() && !fl.contains("E")) return false;
        Res r = http("GET", url.substring(0, q) + "/" + url.substring(q + 12) + "?mask.fieldPaths=" + (f.isEmpty() ? "none" : f), null, null, token);
        if (r.code != 200) return false;
        return f.isEmpty() || Pattern.compile("\"" + f + "\"\\s*:\\s*\\{\\s*\"stringValue\"\\s*:\\s*\"" + Pattern.quote(uid) + "\"").matcher(r.body).find();
    }

    /** NOW+123__ = the time of sending plus 123 ms; LATE:t__ = "1" when t has passed, else "" ; NOW = the time of sending. */
    static String stamp(String b, long now) {
        Matcher m = Pattern.compile("__LP_NOW__\\+(\\d{1,15})__|__LP_LATE:(\\d{1,15})__").matcher(b);
        StringBuffer s = new StringBuffer();
        while (m.find()) m.appendReplacement(s, m.group(1) != null ? String.valueOf(now + Long.parseLong(m.group(1))) : now > Long.parseLong(m.group(2)) ? "1" : "");
        m.appendTail(s);
        return s.toString().replace(NOW, String.valueOf(now));
    }

    private int login(String[] a) throws IOException {
        Res r = http("POST", a[2], "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(a[1], "UTF-8"), "application/x-www-form-urlencoded", null);
        if (r.code == 200) {
            Matcher m = Pattern.compile("\"id_token\"\\s*:\\s*\"([^\"]+)\"").matcher(r.body);
            if (!m.find()) return 2;
            token = m.group(1);
            // the server rules accept only a time close to the server's clock, so a phone with a wrong clock still works
            off = r.date > 0 ? r.date - System.currentTimeMillis() : 0;
            if (Math.abs(off) < 5000) off = 0;
            return 1;
        }
        return r.code == 400 || r.code == 401 || r.code == 403 ? 3 : 2;
    }

    static class Res {
        int code;
        long date;
        String body = "";
    }

    private static Res http(String method, String url, String body, String type, String token) throws IOException {
        if (!urlOk(url)) throw new IOException("url");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15_000);
            c.setReadTimeout(60_000);
            try {
                c.setRequestMethod(method);
            } catch (ProtocolException e) {
                // Android knows PATCH; desktop Java (the test) does not
                c.setRequestMethod("POST");
                c.setRequestProperty("X-HTTP-Method-Override", method);
            }
            if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                byte[] o = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", type);
                c.setFixedLengthStreamingMode(o.length);
                try (OutputStream s = c.getOutputStream()) {
                    s.write(o);
                }
            }
            Res r = new Res();
            r.code = c.getResponseCode();
            r.date = c.getHeaderFieldDate("Date", 0);
            InputStream in = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
            // the answer to a create repeats the whole picture: only the beginning is needed
            if (in != null) r.body = str(in, 64 * 1024);
            return r;
        } finally {
            c.disconnect();
        }
    }

    // ---------- files ----------

    private static String str(InputStream in, int max) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        int n;
        try (InputStream s = in) {
            while (o.size() < max && (n = s.read(b)) > 0) o.write(b, 0, n);
        }
        return new String(o.toByteArray(), StandardCharsets.UTF_8);
    }

    static String read(File f) throws IOException {
        return str(new FileInputStream(f), Integer.MAX_VALUE);
    }

    /** Through a temporary file, so a file is either whole or missing. */
    static void write(File f, String s) throws IOException {
        File p = f.getParentFile();
        if (p != null) p.mkdirs();
        File t = new File(p, f.getName() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(t)) {
            o.write(s.getBytes(StandardCharsets.UTF_8));
            o.getFD().sync();
        }
        if (!t.renameTo(f)) throw new IOException("rename");
    }
}
