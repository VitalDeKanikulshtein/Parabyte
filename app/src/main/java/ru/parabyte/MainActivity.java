package ru.parabyte;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.graphics.Color;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import java.io.OutputStream;


import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Offline UI + restricted native HTTPS adapter for public UUST schedule. */
public final class MainActivity extends Activity {
    private WebView webView;
    private static final int REQ_MENU_SAVE = 1801, REQ_MENU_IMPORT = 1802, REQ_IMAGE = 1803;
    private ValueCallback<Uri[]> fileChooserCallback;
    private String pendingMenuExport;
    private boolean pageReady = false;
    private AppUpdater updater;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ExecutorService menuIo = Executors.newSingleThreadExecutor();
    private final RestaurantMenuTransport menuTransport = new RestaurantMenuTransport();
    private static final String BASE = "https://dev.uust-time.ru/api/v/852972";

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        updater = new AppUpdater(this, this::reportUpdate);
        getWindow().setStatusBarColor(Color.rgb(40, 27, 12));
        getWindow().setNavigationBarColor(Color.rgb(255, 250, 242));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(255, 250, 242));
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setAllowFileAccessFromFileURLs(false);
        webView.getSettings().setAllowUniversalAccessFromFileURLs(false);
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> result, FileChooserParams params) {
                if(fileChooserCallback != null) fileChooserCallback.onReceiveValue(null);
                fileChooserCallback = result;
                try {
                    Intent pick=new Intent(Intent.ACTION_GET_CONTENT);
                    pick.setType("image/*");
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(Intent.createChooser(pick,"Фото блюда"),REQ_IMAGE);
                    return true;
                } catch(Exception e) { fileChooserCallback=null; return false; }
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                pageReady=true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // The packaged app never navigates to arbitrary web pages.
            }
        });
        webView.addJavascriptInterface(new ScheduleBridge(), "ParabyteNative");
        setContentView(webView);
        try (InputStream stream = getAssets().open("index.html")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] chunk = new byte[16384];
            int count;
            while ((count = stream.read(chunk)) != -1) bytes.write(chunk, 0, count);
            String html = bytes.toString("UTF-8");
            webView.loadDataWithBaseURL("https://appassets.androidplatform.net/", html,
                    "text/html", "UTF-8", null);
        } catch (Exception error) {
            webView.loadData("<h3>Не удалось открыть ПараБайт</h3>", "text/html", "UTF-8");
        }
    }

    private void reportUpdate(String status) {
        runOnUiThread(()->{if(webView!=null&&pageReady)webView.evaluateJavascript("window.__parabyteUpdateStatus("+JSONObject.quote(status)+");",null);});
    }
    @Override protected void onResume() {
        super.onResume();
        if(updater!=null)updater.resume();
    }
    public final class ScheduleBridge {
        private android.util.AtomicFile stateFile(){return new android.util.AtomicFile(new java.io.File(getFilesDir(),"parabyte-state.json"));}
        @JavascriptInterface public synchronized String loadState(){
            try{return new String(stateFile().readFully(),StandardCharsets.UTF_8);}catch(Exception e){return null;}
        }
        @JavascriptInterface public synchronized boolean saveState(String json){
            if(json==null)return false;
            byte[] data=json.getBytes(StandardCharsets.UTF_8);
            if(data.length>50_000_000)return false;
            android.util.AtomicFile file=stateFile();java.io.FileOutputStream out=null;
            try{
                new JSONObject(json);
                java.io.File original=new java.io.File(getFilesDir(),"parabyte-state.json");
                java.io.File backup=new java.io.File(getFilesDir(),"parabyte-pre-1.0.0.json");
                if(original.exists()&&!backup.exists()){
                    java.io.File temp=new java.io.File(getFilesDir(),"parabyte-pre-1.0.0.tmp");
                    try(java.io.FileInputStream in=new java.io.FileInputStream(original);java.io.FileOutputStream copy=new java.io.FileOutputStream(temp)){
                        byte[] buffer=new byte[65536];int n;while((n=in.read(buffer))!=-1)copy.write(buffer,0,n);copy.getFD().sync();
                    }
                    if(!temp.renameTo(backup))throw new java.io.IOException("Cannot preserve previous state");
                }
                out=file.startWrite();out.write(data);file.finishWrite(out);return true;}
            catch(Exception e){if(out!=null)file.failWrite(out);return false;}
        }
        @JavascriptInterface public String installedFingerprint(){return updater==null?"—":updater.installedFingerprint();}
        @JavascriptInterface public String appVersion() {return updater==null?"—":updater.version();}
        @JavascriptInterface public void checkUpdates(boolean interactive) {if(updater!=null)updater.check(interactive);}
        @JavascriptInterface public void openReleases() {if(updater!=null)updater.openReleases();}
        @JavascriptInterface public void saveMenu(String json) {
            if (json == null || json.isEmpty()) {
                reportExport(false, "Меню пустое: экспортировать нечего");
                return;
            }
            if (json.getBytes(StandardCharsets.UTF_8).length > 25_000_000) {
                reportExport(false, "Меню с фотографиями больше 25 МБ. Уменьши размер фото");
                return;
            }
            runOnUiThread(() -> {
                pendingMenuExport=json;
                try {
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.setType("application/json");
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.putExtra(Intent.EXTRA_TITLE,"parabyte-menu.json");
                    startActivityForResult(intent,REQ_MENU_SAVE);
                } catch (Exception error) {
                    pendingMenuExport=null;
                    reportExport(false, "Не удалось открыть сохранение файла: " + error.getMessage());
                }
            });
        }
        @JavascriptInterface public void openMenu() {
            runOnUiThread(() -> {
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("*/*");
                startActivityForResult(intent,REQ_MENU_IMPORT);
            });
        }

        @JavascriptInterface public void openRestaurantBrowser(String source,String restaurant){
            if(!("bk".equals(source)||"rs".equals(source))||restaurant==null||!restaurant.matches("[0-9]{1,12}"))return;
            runOnUiThread(()->{
                if(isFinishing()||webView==null)return;
                new RestaurantBrowser(MainActivity.this,source,restaurant,(s,r,json)->{
                    if(webView==null)return;
                    webView.evaluateJavascript("window.__parabyteBrowserImportStart("+JSONObject.quote(s)+","+JSONObject.quote(r)+");",null);
                    for(int start=0;start<json.length();){
                        int end=Math.min(start+24000,json.length());
                        if(end<json.length()&&Character.isHighSurrogate(json.charAt(end-1)))end--;
                        webView.evaluateJavascript("window.__parabyteImportChunk("+JSONObject.quote(json.substring(start,end))+","+(start==0)+","+(end==json.length())+");",null);
                        start=end;
                    }
                }).open();
            });
        }

        @JavascriptInterface public void requestMenu(String requestId, String operation, String restaurant, String id, String key) {
            if (requestId == null || !requestId.matches("p[a-z0-9]{6,24}")) return;
            menuIo.submit(() -> {
                try {
                    String result = menuTransport.request(operation, restaurant, id, key);
                    sendMenu(requestId, result);
                } catch (Exception error) {
                    send(requestId, null, "Не удалось получить меню: " + error.getMessage());
                }
            });
        }

        @JavascriptInterface public void request(String requestId, String kind, String groupId) {
            if (requestId == null || !requestId.matches("p[a-z0-9]{6,24}")) return;
            final String url;
            if ("groups".equals(kind)) {
                url = BASE + "/groups?site=schedule";
            } else if ("schedule".equals(kind) && groupId != null && groupId.matches("[0-9]{1,12}")) {
                url = BASE + "/schedule/0/" + groupId + "/semester/241?site=schedule";
            } else {
                send(requestId, null, "Недопустимый запрос");
                return;
            }
            io.submit(() -> {
                try {
                    String result = getJson(url);
                    send(requestId, result, null);
                } catch (Exception error) {
                    send(requestId, null, "Не удалось получить расписание: " + error.getMessage());
                }
            });
        }
    }

    private void reportExport(boolean success, String message) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__parabyteExportResult(" + success + "," + JSONObject.quote(message) + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
        super.onActivityResult(requestCode,resultCode,data);
        if(updater!=null&&updater.onActivityResult(requestCode,resultCode))return;
        Uri uri=data==null?null:data.getData();
        if(requestCode==REQ_IMAGE){
            if(fileChooserCallback!=null){fileChooserCallback.onReceiveValue(resultCode==RESULT_OK&&uri!=null?new Uri[]{uri}:null);fileChooserCallback=null;}
            return;
        }
        if(requestCode==REQ_MENU_SAVE) {
            String json=pendingMenuExport;
            pendingMenuExport=null;
            if(resultCode!=RESULT_OK||uri==null){
                reportExport(false,"Экспорт отменён");
                return;
            }
            if(json==null){
                reportExport(false,"Данные экспорта потеряны. Попробуй ещё раз");
                return;
            }
            try(OutputStream output=getContentResolver().openOutputStream(uri)){
                if(output==null)throw new IllegalStateException("Хранилище недоступно");
                output.write(json.getBytes(StandardCharsets.UTF_8));
                output.flush();
                reportExport(true,"Меню сохранено в выбранный файл");
            }catch(Exception error){
                reportExport(false,"Не удалось сохранить меню: " + error.getMessage());
            }
            return;
        }
        if(requestCode==REQ_MENU_IMPORT){
            if(resultCode!=RESULT_OK||uri==null)return;
            try(InputStream input=getContentResolver().openInputStream(uri);ByteArrayOutputStream output=new ByteArrayOutputStream()) {
                if(input==null)throw new IllegalStateException("Не удалось открыть файл");
                byte[] chunk=new byte[8192];int n;
                while((n=input.read(chunk))!=-1){if(output.size()+n>25_000_000)throw new IllegalStateException("Меню слишком большое (25 МБ)");output.write(chunk,0,n);}
                String text=output.toString("UTF-8");
                for(int start=0;start<text.length();){
                    int end=Math.min(start+24000,text.length());
                    if(end<text.length()&&Character.isHighSurrogate(text.charAt(end-1)))end--;
                    String js="window.__parabyteImportChunk("+JSONObject.quote(text.substring(start,end))+","+(start==0)+","+(end==text.length())+");";
                    webView.evaluateJavascript(js,null);
                    start=end;
                }
                if(text.isEmpty())webView.evaluateJavascript("window.__parabyteImportChunk('',true,true);",null);
            }catch(Exception error){
                String js="window.__parabyteExportResult(false,"+JSONObject.quote("Ошибка чтения меню: "+error.getMessage())+");";
                webView.evaluateJavascript(js,null);
            }
        }
    }

    private static String getJson(String url) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(18000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "Parabyte-Personal (Android)");
            if (connection.getResponseCode() != 200) {
                throw new IllegalStateException("сервер вернул HTTP " + connection.getResponseCode());
            }
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[16384];
                int len;
                while ((len = input.read(buffer)) != -1) {
                    if (output.size() + len > 6_000_000) throw new IllegalStateException("слишком большой ответ");
                    output.write(buffer, 0, len);
                }
                return output.toString("UTF-8");
            }
        } finally { connection.disconnect(); }
    }

    // Large menus exceed the WebView/Binder message budget if quoted in one call.
    private void sendMenu(String requestId, String text) {
        runOnUiThread(() -> {
            if (webView == null) return;
            if (text.isEmpty()) {
                webView.evaluateJavascript("window.__parabyteMenuChunk(" + JSONObject.quote(requestId) + ",\"\" ,true);", null);
                return;
            }
            int start = 0;
            while (start < text.length()) {
                int end = Math.min(start + 24000, text.length());
                if (end < text.length() && Character.isHighSurrogate(text.charAt(end - 1))) end--;
                String part = text.substring(start, end);
                String js = "window.__parabyteMenuChunk(" + JSONObject.quote(requestId) + "," +
                        JSONObject.quote(part) + "," + (end == text.length()) + ");";
                webView.evaluateJavascript(js, null);
                start = end;
            }
        });
    }

    private void send(String requestId, String json, String error) {
        final String r = json == null ? "null" : JSONObject.quote(json);
        final String e = error == null ? "null" : JSONObject.quote(error);
        final String js = "window.__parabyteNativeResult(" + JSONObject.quote(requestId) + "," + r + "," + e + ");";
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    @Override protected void onDestroy() {
        if(updater!=null)updater.close();
        io.shutdownNow();
        menuIo.shutdownNow();
        if (webView != null) { webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
