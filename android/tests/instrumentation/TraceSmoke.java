package dev.rtlpath.tracker.smoke;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

/** Emulator only: launches the actual signed APK, native activity and bundled WebView.
 * SAF user selection is simulated by instrumentation; real ContentResolver reads/writes execute. */
public final class TraceSmoke extends Instrumentation {
    private int checks;
    private Activity activity;
    private WebView web;
    private Uri document;
    @Override public void onCreate(Bundle b) { super.onCreate(b); start(); }
    private void check(boolean yes,String label) { if (!yes) throw new AssertionError(label); checks++; }
    private WebView findWeb(View v) {
        if (v instanceof WebView) return (WebView)v;
        if (v instanceof ViewGroup) for(int i=0;i<((ViewGroup)v).getChildCount();i++){WebView w=findWeb(((ViewGroup)v).getChildAt(i));if(w!=null)return w;}
        return null;
    }
    private void launch() {
        Intent i=new Intent(Intent.ACTION_MAIN).setClassName("dev.rtlpath.tracker","dev.rtlpath.tracker.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);
        activity=startActivitySync(i);
        runOnMainSync(()->web=findWeb(activity.getWindow().getDecorView()));
        check(web!=null,"native WebView missing");
    }
    private String js(String script) throws Exception {
        CountDownLatch latch=new CountDownLatch(1);
        AtomicReference<String> result=new AtomicReference<>();
        runOnMainSync(()->web.evaluateJavascript(script,v->{result.set(v);latch.countDown();}));
        if(!latch.await(45,TimeUnit.SECONDS)) throw new IllegalStateException("WebView JavaScript timeout");
        return result.get();
    }
    private void until(String expression,String label) throws Exception {
        long end=SystemClock.uptimeMillis()+120000;
        while(SystemClock.uptimeMillis()<end){if("true".equals(js(expression))){checks++;return;}SystemClock.sleep(350);}
        throw new AssertionError(label);
    }
    private String fileContents() throws Exception {
        try(InputStream i=getTargetContext().getContentResolver().openInputStream(document);ByteArrayOutputStream b=new ByteArrayOutputStream()) {
            byte[] buf=new byte[4096];int n;while((n=i.read(buf))!=-1) b.write(buf,0,n);return b.toString("UTF-8");
        }
    }
    private static String click(String name) {return "(function(){var x=document.querySelector('[data-action="+name+"]');if(!x)return false;x.click();return true;})()";}
    @Override public void onStart() {
        Bundle report=new Bundle(); int result=Activity.RESULT_CANCELED;
        try {
            check(getTargetContext().checkSelfPermission(android.Manifest.permission.INTERNET)==PackageManager.PERMISSION_DENIED,"Internet permission present");
            launch();
            until("typeof window.TraceCore==='object' && typeof window.RTL_CATALOG==='object' && window.RTL_CATALOG.tasks.length>=400 && document.querySelectorAll('#nav a,#nav button').length>0","offline dashboard did not render");
            until("typeof AndroidTracker==='object'&&typeof AndroidTracker.exportProgress==='function'&&typeof AndroidTracker.pickImport==='function'","native transfer bridge absent");
            check("true".equals(js(click("data"))),"My data action absent");
            until("document.getElementById('detail').open===true","data modal closed");
            runOnMainSync(()->activity.onBackPressed()); until("!document.getElementById('detail').open","Android Back did not close dialog");
            check("true".equals(js(click("data"))),"My data action absent after Back");
            ContentValues meta=new ContentValues();
            meta.put(MediaStore.MediaColumns.DISPLAY_NAME,"trace-instrumentation-fixture.json");meta.put(MediaStore.MediaColumns.MIME_TYPE,"application/json");
            meta.put(MediaStore.MediaColumns.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/TraceQA");
            document=getTargetContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,meta);
            check(document!=null,"No temporary document");
            final CountDownLatch exported=new CountDownLatch(1), imported=new CountDownLatch(1);
            final ActivityMonitor picker=new ActivityMonitor(){
                @Override public ActivityResult onStartActivity(Intent i) {
                    if(Intent.ACTION_CREATE_DOCUMENT.equals(i.getAction())&&i.hasCategory(Intent.CATEGORY_OPENABLE)&&"application/json".equals(i.getType())){
                        exported.countDown();return new ActivityResult(Activity.RESULT_OK,new Intent().setData(document));
                    }
                    if(Intent.ACTION_OPEN_DOCUMENT.equals(i.getAction())&&i.hasCategory(Intent.CATEGORY_OPENABLE)){
                        imported.countDown();return new ActivityResult(Activity.RESULT_OK,new Intent().setData(document));
                    }
                    return null;
                }
            };
            addMonitor(picker);
            check("true".equals(js(click("export"))),"export action absent");
            check(exported.await(45,TimeUnit.SECONDS),"No ACTION_CREATE_DOCUMENT");
            String contents="";long stop=SystemClock.uptimeMillis()+20000;
            do{SystemClock.sleep(150);contents=fileContents();}while(!contents.contains("rtl-journey.progress/1")&&SystemClock.uptimeMillis()<stop);
            JSONObject json=new JSONObject(contents);check("rtl-journey.progress/1".equals(json.getString("format")),"wrong export format");
            String row="smoke-"+System.currentTimeMillis(), sample="FIFO: \"пусто\"; ↈ\u2028строка\nвторая строка";
            JSONObject review=new JSONObject().put("win",sample).put("next","Повтор").put("block","").put("date","2026-12-27").put("updatedAt","2026-12-27T12:00:00.000Z");
            json.getJSONObject("reviews").put(row,review);
            try(OutputStream o=getTargetContext().getContentResolver().openOutputStream(document,"wt")){o.write(json.toString().getBytes(StandardCharsets.UTF_8));}
            check("true".equals(js(click("import"))),"import action absent");check(imported.await(45,TimeUnit.SECONDS),"No ACTION_OPEN_DOCUMENT");
            until("!!document.querySelector('[data-action=confirmimport]')","import preview absent");
            String stored="(function(){try{return JSON.parse(localStorage.getItem(window.TraceCore.KEY)||'{}').reviews["+JSONObject.quote(row)+"].win;}catch(e){return null;}})()";
            check("null".equals(js(stored)),"import mutated before user confirmation");
            check("true".equals(js(click("confirmimport"))),"missing explicit merge confirmation");
            until("("+stored+")!==null","import did not persist");
            check(sample.equals(new org.json.JSONTokener(js(stored)).nextValue()),"import changed escaped Unicode/text");
            removeMonitor(picker);
            runOnMainSync(()->activity.finish());waitForIdleSync();launch();
            until("typeof window.TraceCore==='object'&&document.querySelectorAll('#nav a,#nav button').length>0","dashboard did not reopen");
            check(sample.equals(new org.json.JSONTokener(js(stored)).nextValue()),"state did not survive reopening");
            report.putString("stream","OK "+checks+" checks: actual Android 15 WebView, offline dashboard, Android Back, native JSON export/import through ContentResolver, preview and persistent Unicode data (simulated SAF selection).");
            result=Activity.RESULT_OK;
        }catch(Throwable failure){report.putString("stream","FAIL after "+checks+" checks: "+failure);}
        finally{
            try{if(document!=null)getTargetContext().getContentResolver().delete(document,null,null);}catch(Exception ignored){}
            finish(result,report);
        }
    }
}
