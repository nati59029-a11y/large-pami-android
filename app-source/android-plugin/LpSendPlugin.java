package com.largepami.finance;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Offline sending (22.12.2026) - the screens' side of LpSendCore / LpSendJob (www/lp-send.js).
 * begin({id}), body({id,k,body}), commit({id,uid,sig,steps,refresh,tokenUrl}): hands an item over.
 * list(): state of every item. del({ids}), clear() (sign-out). Event "sent": something was sent while the screens are alive.
 * Older APKs (live update of the screens) do not have it: the screens check isPluginAvailable('LpSend').
 */
@CapacitorPlugin(name = "LpSend")
public class LpSendPlugin extends Plugin {
    static final long SAFETY = 60_000;
    static volatile LpSendPlugin inst;
    private final ExecutorService ex = Executors.newSingleThreadExecutor();

    private interface Work {
        JSObject run(LpSendCore c) throws Exception;
    }

    /** File work off the bridge thread, in order, never at the same time as a sending run. */
    private void work(PluginCall call, Work w) {
        ex.execute(() -> {
            try {
                JSObject r;
                synchronized (LpSendCore.LOCK) {
                    r = w.run(LpSendJob.core(getContext()));
                }
                if (r == null) call.resolve();
                else call.resolve(r);
            } catch (Exception e) {
                call.reject("lpsend: " + e.getMessage());
            }
        });
    }

    @Override
    public void load() {
        inst = this;
    }

    @Override
    protected void handleOnStart() {
        LpSendJob.visible = true;
        ex.execute(() -> LpSendJob.schedule(getContext(), SAFETY));
    }

    @Override
    protected void handleOnStop() {
        LpSendJob.visible = false;
        ex.execute(() -> LpSendJob.schedule(getContext(), 0));
    }

    @Override
    protected void handleOnDestroy() {
        // a new screen may already be up (re-created activity)
        if (inst == this) {
            inst = null;
            LpSendJob.visible = false;
        }
        ex.shutdown();
    }

    static void sent(String id) {
        LpSendPlugin p = inst;
        if (p != null) p.notifyListeners("sent", new JSObject().put("id", id));
    }

    @PluginMethod
    public void begin(PluginCall call) {
        work(call, c -> {
            c.begin(call.getString("id"));
            return null;
        });
    }

    @PluginMethod
    public void body(PluginCall call) {
        work(call, c -> {
            c.body(call.getString("id"), call.getInt("k", -1), call.getString("body", ""));
            return null;
        });
    }

    @PluginMethod
    public void commit(PluginCall call) {
        work(call, c -> {
            List<String> s = new ArrayList<>();
            JSArray a = call.getArray("steps");
            for (int i = 0; a != null && i < a.length(); i++) s.add(a.getString(i));
            c.auth(call.getString("uid"), call.getString("refresh"), call.getString("tokenUrl"));
            c.commit(call.getString("id"), call.getString("uid"), call.getString("sig", ""), s);
            LpSendJob.schedule(getContext(), LpSendJob.visible ? SAFETY : 0);
            return null;
        });
    }

    @PluginMethod
    public void list(PluginCall call) {
        work(call, c -> {
            JSArray l = new JSArray();
            for (LpSendCore.Item i : c.list()) l.put(new JSObject().put("id", i.id).put("uid", i.uid).put("sig", i.sig).put("st", i.st).put("msg", i.msg).put("step", i.step));
            return new JSObject().put("items", l).put("v", 2);
        });
    }

    @PluginMethod
    public void del(PluginCall call) {
        work(call, c -> {
            JSArray a = call.getArray("ids");
            for (int i = 0; a != null && i < a.length(); i++) c.del(a.getString(i));
            if (!c.waiting()) LpSendJob.cancel(getContext());
            return null;
        });
    }

    @PluginMethod
    public void clear(PluginCall call) {
        LpSendJob.cancel(getContext());
        work(call, c -> {
            c.clear();
            return null;
        });
    }
}
