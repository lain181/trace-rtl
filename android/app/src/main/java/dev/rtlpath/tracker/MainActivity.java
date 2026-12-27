package dev.rtlpath.tracker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Local-first Android edition. The entire signed dashboard loads from assets; no network permission. */
public final class MainActivity extends Activity {
    private static final int EXPORT = 2171, IMPORT = 2172;
    private static final int BG = Color.rgb(246,245,238);
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private FrameLayout root;
    private boolean ready, chooserBusy;
    private String waitingImport;
    private int requestInFlight;
    private File pending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        pending = new File(getCacheDir(), "trace-pending-export-v1.json");
        if (state != null) requestInFlight = state.getInt("trace-chooser", 0);
        chooserBusy = requestInFlight == IMPORT || requestInFlight == EXPORT;
        if (requestInFlight != EXPORT) pending.delete();
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);
        styleBars();
        showDashboard();
    }

    private void styleBars() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT); getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarContrastEnforced(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left,bars.top,bars.right,bars.bottom); return WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        } else {
            getWindow().setStatusBarColor(BG); getWindow().setNavigationBarColor(BG);
        }
    }

    @SuppressWarnings("SetJavaScriptEnabled")
    private void showDashboard() {
        ready = false;
        root.removeAllViews();
        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        // Keep localStorage for upgrades, but never let a prior HTTP cache override the
        // new signed artwork and scripts. The design has its own deliberate light palette.
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            s.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            s.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        s.setDefaultTextEncodingName("UTF-8");
        s.setAllowContentAccess(false); s.setAllowFileAccess(false);
        s.setAllowFileAccessFromFileURLs(false); s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setBlockNetworkLoads(true); s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(true);
        s.setUserAgentString(s.getUserAgentString() + " TRACE-Android/3.0");
        web.addJavascriptInterface(new FileBridge(), "AndroidTracker");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (!"GET".equals(r.getMethod())) return deny();
                String file = LinkPolicy.asset(r.getUrl().toString());
                if (file == null) return deny();
                return localAsset(file);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (r.isForMainFrame() && "index.html".equals(LinkPolicy.asset(url))) return false;
                if (r.isForMainFrame() && r.hasGesture()) openExternal(url);
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (v == web && "index.html".equals(LinkPolicy.asset(url))) {
                    // A very old WebView cannot parse the dashboard. Show a recovery action instead
                    // of leaving the user on "Загружаем маршрут…" forever.
                    v.evaluateJavascript("typeof window.TraceCore==='object' && typeof window.importTrackerProgress==='function'", ok -> {
                        if (v!=web || !alive()) return;
                        if ("true".equals(ok)) { ready=true; flushImport(); }
                        else {
                            ready=false; web=null; root.removeView(v); v.removeJavascriptInterface("AndroidTracker");
                            v.destroy(); showFailure();
                        }
                    });
                }
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                ready = false;
                if (web == v) { web = null; root.removeView(v); v.destroy(); showFailure(); }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message result) {
                if (!userGesture || !(result.obj instanceof WebView.WebViewTransport)) return false;
                // Handle a user-tapped target=_blank URL without ever showing a remote page or bridge.
                final WebView popup = new WebView(MainActivity.this);
                popup.getSettings().setJavaScriptEnabled(false);
                popup.getSettings().setAllowFileAccess(false); popup.getSettings().setAllowContentAccess(false);
                popup.getSettings().setBlockNetworkLoads(true);
                final boolean[] closed = {false};
                final Runnable close = () -> { if (!closed[0]) { closed[0] = true; popup.destroy(); } };
                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                        if (!closed[0] && r.isForMainFrame()) {
                            openExternal(r.getUrl().toString());
                            popup.post(close);
                        }
                        return true;
                    }
                    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return deny(); }
                });
                ((WebView.WebViewTransport)result.obj).setWebView(popup); result.sendToTarget();
                root.postDelayed(close, 5000); return true;
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1,-1));
        web.loadUrl(LinkPolicy.START);
    }

    private void openExternal(String address) {
        if (!LinkPolicy.external(address)) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(address)).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException e) { say("Не найден браузер для этой ссылки."); }
    }
    private WebResourceResponse localAsset(String file) {
        try {
            InputStream body = getAssets().open("ui/"+file, AssetManager.ACCESS_STREAMING);
            String mime=LinkPolicy.mime(file);
            Map<String,String> headers=new HashMap<>();
            headers.put("X-Content-Type-Options","nosniff");
            headers.put("Referrer-Policy","no-referrer");
            headers.put("Cache-Control","no-cache");
            if ("text/html".equals(mime)) headers.put("Content-Security-Policy",
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                + "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
                + "object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'");
            return new WebResourceResponse(mime, mime.startsWith("text/")||mime.contains("json")||mime.contains("svg")?"utf-8":null,200,"OK",headers,body);
        } catch (IOException e) { return deny(); }
    }
    private static WebResourceResponse deny() {
        return new WebResourceResponse("text/plain","utf-8",403,"Forbidden",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }

    /** Methods callable only by the packaged dashboard. Both require Android's visible, user-driven document picker. */
    final class FileBridge {
        @JavascriptInterface public void exportProgress(String json) {
            runOnUiThread(() -> {
                if (!alive() || !ready || chooserBusy) return;
                chooserBusy=true;
                io.execute(() -> {
                    try {
                        Transfer.validate(json);
                        try (FileOutputStream out = new FileOutputStream(pending)) { out.write(json.getBytes(StandardCharsets.UTF_8)); }
                        runOnUiThread(() -> {
                            if (!alive()) return;
                            String date = new SimpleDateFormat("yyyy-MM-dd",Locale.ROOT).format(new Date());
                            Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                                .setType("application/json").putExtra(Intent.EXTRA_TITLE,"trace-progress-"+date+".json");
                            startChooser(picker,EXPORT);
                        });
                    } catch (Exception e) { pending.delete(); failChooser("Экспорт не начат. Нужен файл TRACE до 6 МБ."); }
                });
            });
        }
        @JavascriptInterface public void pickImport() {
            runOnUiThread(() -> {
                if (!alive() || !ready || chooserBusy) return;
                chooserBusy=true;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/json","text/json","text/plain","application/octet-stream"});
                startChooser(i,IMPORT);
            });
        }
    }

    private void startChooser(Intent intent,int code) {
        try { requestInFlight=code; startActivityForResult(intent,code); }
        catch (ActivityNotFoundException e) { pending.delete(); failChooser("Системный выбор файла недоступен."); }
    }
    private void failChooser(String message) {
        runOnUiThread(() -> { if (!alive()) return; requestInFlight=0; chooserBusy=false; say(message); });
    }
    @Override protected void onSaveInstanceState(Bundle out) {
        out.putInt("trace-chooser",requestInFlight); super.onSaveInstanceState(out);
    }

    @Override protected void onActivityResult(int code,int status,Intent data) {
        super.onActivityResult(code,status,data);
        if (code!=EXPORT && code!=IMPORT) return;
        requestInFlight=0;
        if (status!=RESULT_OK || data==null || data.getData()==null || !"content".equals(data.getData().getScheme())) {
            if (code==EXPORT) pending.delete();
            chooserBusy=false; return;
        }
        final Uri uri=data.getData();
        io.execute(() -> {
            try {
                if (code==EXPORT) {
                    try (InputStream src=new FileInputStream(pending); OutputStream dst=getContentResolver().openOutputStream(uri,"wt")) {
                        if (dst==null) throw new IOException("No open document.");
                        byte[] buffer=new byte[16384]; int n;
                        while ((n=src.read(buffer))!=-1) dst.write(buffer,0,n);
                        dst.flush();
                    }
                    runOnUiThread(() -> { if (alive()) { chooserBusy=false; say("Копия сохранена в выбранный файл."); } });
                } else {
                    final String imported=Transfer.read(getContentResolver().openInputStream(uri));
                    runOnUiThread(() -> { if (alive()) { waitingImport=imported; flushImport(); } });
                }
            } catch (Exception e) {
                failChooser(code==EXPORT?"Не удалось записать копию. Прогресс остался в приложении."
                     :"Импорт не начат: нужен UTF-8 JSON от TRACE до 6 МБ. Прогресс не изменён.");
            } finally { if(code==EXPORT) pending.delete(); }
        });
    }

    /** Chunking avoids a multi-MB evaluateJavascript IPC message; only JSON-quoted strings cross this boundary. */
    private void flushImport() {
        if (!ready || waitingImport==null || web==null || !alive()) return;
        final String text=waitingImport; final WebView target=web;
        waitingImport=null;
        target.evaluateJavascript("window.__traceNativeImport=[];true",result -> appendImport(target,text,0));
    }
    private void appendImport(WebView target,String text,int start) {
        if (!alive() || target!=web) { waitingImport=text; return; }
        if (start<text.length()) {
            int end=Math.min(text.length(),start+16384);
            if(end<text.length() && Character.isHighSurrogate(text.charAt(end-1))) end--;
            final int next=end;
            String chunk=Transfer.jsString(text.substring(start,next));
            target.evaluateJavascript("window.__traceNativeImport.push("+chunk+");true",result -> appendImport(target,text,next));
        } else {
            target.evaluateJavascript("(function(){try{var s=window.__traceNativeImport.join('');delete window.__traceNativeImport;"
                +"if(typeof window.importTrackerProgress!=='function')return 'missing';window.importTrackerProgress(s);return 'sent';"
                +"}catch(e){delete window.__traceNativeImport;return 'error';}})()",
                result -> { chooserBusy=false; if (!"\"sent\"".equals(result)) say("Не удалось передать импорт в трекер."); });
        }
    }
    @Override public void onBackPressed() {
        if (web==null || !ready) { super.onBackPressed(); return; }
        final WebView current=web;
        current.evaluateJavascript("(function(){try{return typeof window.handleTrackerBack==='function' && "
            +"window.handleTrackerBack()===true;}catch(e){return false;}})()", handled -> {
                if (!alive() || current!=web || "true".equals(handled)) return;
                if (current.canGoBack()) current.goBack(); else finish();
            });
    }
    private boolean alive(){ return !isFinishing() && !isDestroyed(); }
    private void say(String msg){ if(alive()) Toast.makeText(this,msg,Toast.LENGTH_LONG).show(); }
    private void showFailure(){
        LinearLayout fallback=new LinearLayout(this); fallback.setGravity(Gravity.CENTER); fallback.setPadding(42,36,42,36);
        fallback.setOrientation(LinearLayout.VERTICAL);
        TextView text=new TextView(this); text.setText("TRACE не смог открыть экран. Обнови Android System WebView или Chrome и попробуй снова. Сохранённые данные не удалены."); text.setTextSize(16); fallback.addView(text);
        Button retry=new Button(this); retry.setText("Открыть снова"); retry.setOnClickListener(v -> showDashboard()); fallback.addView(retry); root.addView(fallback);
    }
    @Override protected void onDestroy(){
        ready=false;
        if (web!=null) { web.removeJavascriptInterface("AndroidTracker"); root.removeView(web); web.stopLoading(); web.destroy(); web=null; }
        io.shutdown(); super.onDestroy();
    }
}
