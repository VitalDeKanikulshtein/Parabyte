package ru.parabyte;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The updater talks only to this repository. The OS installer retains control of APK installation. */
final class AppUpdater {
    private static final String REPO = "VitalDeKanikulshtein/Parabyte";
    private static final String API = "https://api.github.com/repos/" + REPO;
    private static final String RELEASES = "https://github.com/" + REPO + "/releases";
    private static final Pattern APK_NAME = Pattern.compile("Parabyte-([1-9][0-9]{0,8})\\.apk");
    private final Activity activity;
    private final Consumer<String> status;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy = new AtomicBoolean(false);
    private File pendingInstall;
    static final int REQ_UPDATE_PERMISSION=1810, REQ_UPDATE_INSTALL=1811;
    private boolean waitingForPermission;

    AppUpdater(Activity activity, Consumer<String> status) {
        this.activity = activity;
        this.status = status;
        activity.getSharedPreferences("parabyte_updates", android.content.Context.MODE_PRIVATE).edit().clear().apply();
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry("parabyte.update.token.v1"); } catch(Exception ignored) {}
    }
    private long code(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }
    private int signatureFlags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }
    private Signature[] signatures(PackageInfo p) {
        if (Build.VERSION.SDK_INT >= 28) {
            return p.signingInfo == null ? null : p.signingInfo.getApkContentsSigners();
        }
        return p.signatures;
    }
    private String fingerprint(Signature[] signatures) {
        if(signatures==null||signatures.length==0)return "не определён";
        try {
            byte[] digest=java.security.MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray());
            StringBuilder out=new StringBuilder();
            for(byte value:digest)out.append(String.format(java.util.Locale.ROOT,"%02X",value&255));
            return out.toString();
        } catch(Exception e){return "не определён";}
    }
    String installedFingerprint(){try{return fingerprint(signatures(installed()));}catch(Exception e){return "не определён";}}
    private PackageInfo installed() throws Exception {
        return activity.getPackageManager().getPackageInfo(activity.getPackageName(), signatureFlags());
    }
    String version() {
        try { return installed().versionName; } catch (Exception e) { return "—"; }
    }
    private void ui(Runnable task) {
        activity.runOnUiThread(() -> { if (!activity.isFinishing() && !activity.isDestroyed()) task.run(); });
    }
    private void message(String text) { ui(() -> status.accept(text)); }
    private void notifyUser(String text) { ui(() -> Toast.makeText(activity,text,Toast.LENGTH_LONG).show()); }

    void openReleases() {
        ui(() -> {
            try {activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(RELEASES)));}
            catch(Exception e){notifyUser("Не удалось открыть GitHub");}
        });
    }
    private HttpURLConnection connection(URL url,String accept) throws Exception {
        if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null)throw new SecurityException("Небезопасный адрес");
        String host=url.getHost();
        if(!host.equals("api.github.com")&&!host.equals("github.com")&&!host.endsWith(".githubusercontent.com"))
            throw new SecurityException("Неизвестный сервер обновления");
        HttpURLConnection c=(HttpURLConnection)url.openConnection();
        c.setInstanceFollowRedirects(false);
        c.setRequestMethod("GET");
        c.setConnectTimeout(15000);c.setReadTimeout(30000);
        c.setRequestProperty("Accept",accept);
        c.setRequestProperty("User-Agent","Parabyte-Android");
        if(host.equals("api.github.com")) {
            c.setRequestProperty("X-GitHub-Api-Version","2022-11-28");
        }
        return c;
    }
    private byte[] read(InputStream input,int max) throws Exception {
        try(InputStream in=input;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buffer=new byte[16384];int n;
            while((n=in.read(buffer))!=-1){if(out.size()+n>max)throw new Exception("Слишком большой ответ");out.write(buffer,0,n);}
            return out.toByteArray();
        }
    }
    void check(boolean interactive) {
        if(!busy.compareAndSet(false,true))return;
        message("Проверяем обновления…");
        worker.execute(()->{
            try{
                HttpURLConnection c=connection(new URL(API+"/releases/latest"),"application/vnd.github+json");
                JSONObject release;
                try {
                    int http=c.getResponseCode();
                    if(http==404||http==401||http==403) {
                        String msg=http==404?"Нет доступного публичного релиза.":"GitHub отказал в доступе (HTTP "+http+").";
                        message(msg);
                        if(interactive)ui(()->new AlertDialog.Builder(activity).setTitle("Обновления").setMessage(msg)
                            .setNegativeButton("GitHub", (d,w)->openReleases()).setPositiveButton("Закрыть",null).show());
                        return;
                    }
                    if(http!=200)throw new Exception("HTTP "+http);
                    release=new JSONObject(new String(read(c.getInputStream(),2_000_000),StandardCharsets.UTF_8));
                }finally{c.disconnect();}
                long current=code(installed()),newest=current,assetId=0;
                JSONArray assets=release.optJSONArray("assets");
                if(assets!=null) for(int i=0;i<assets.length();i++){
                    JSONObject asset=assets.optJSONObject(i);if(asset==null)continue;
                    Matcher matcher=APK_NAME.matcher(asset.optString("name"));
                    if(!matcher.matches())continue;
                    long version=Long.parseLong(matcher.group(1)),id=asset.optLong("id",0);
                    if(version>newest&&id>0&&asset.optLong("size",0)>0&&asset.optLong("size")<=100_000_000){newest=version;assetId=id;}
                }
                if(assetId==0){message("Новой подписанной версии нет");if(interactive)notifyUser("Установлена актуальная версия или релиз без APK");return;}
                final long id=assetId,version=newest;
                final String tag=release.optString("tag_name","новая версия");
                message("Доступно обновление "+tag);
                ui(()->new AlertDialog.Builder(activity).setTitle("Доступно обновление "+tag)
                    .setMessage("Скачать и установить поверх текущего приложения? Данные сохранятся при совпадении подписи. Android запросит подтверждение установки.")
                    .setNegativeButton("Позже",null).setPositiveButton("Скачать",(d,w)->download(id,version)).show());
            }catch(Exception e){message("Не удалось проверить обновления: "+e.getMessage());if(interactive)notifyUser("Ошибка проверки обновлений");}
            finally{busy.set(false);}
        });
    }
    private void download(long id,long expectedVersion) {
        if(!busy.compareAndSet(false,true))return;
        message("Скачиваем APK…");
        worker.execute(()->{
            File target=null;
            try{
                File dir=new File(activity.getCacheDir(),"updates");
                if(!dir.isDirectory()&&!dir.mkdirs())throw new Exception("Не удалось создать папку");
                target=new File(dir,"parabyte-update.apk");
                URL address=new URL(API+"/releases/assets/"+id);
                boolean complete=false;
                for(int i=0;i<5&&!complete;i++){
                    HttpURLConnection c=connection(address,"application/octet-stream");
                    try {
                        int http=c.getResponseCode();
                        if(http>=300&&http<400){
                            String redirect=c.getHeaderField("Location");
                            if(redirect==null)throw new Exception("Недействительная ссылка");
                            address=new URL(address,redirect);continue;
                        }
                        if(http!=200)throw new Exception("HTTP "+http);
                        try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(target)){
                            byte[] buffer=new byte[32768];int n;long total=0;
                            while((n=in.read(buffer))!=-1){total+=n;if(total>100_000_000)throw new Exception("APK слишком большой");out.write(buffer,0,n);}
                        }
                        complete=true;
                    }finally{c.disconnect();}
                }
                if(!complete)throw new Exception("Не удалось скачать APK");
                PackageInfo candidate=activity.getPackageManager().getPackageArchiveInfo(target.getAbsolutePath(),signatureFlags());
                PackageInfo existing=installed();
                if(candidate==null||!activity.getPackageName().equals(candidate.packageName)||code(candidate)!=expectedVersion||code(candidate)<=code(existing))
                    throw new Exception("APK не соответствует приложению или версии");
                Signature[] a=signatures(existing),b=signatures(candidate);
                if(a==null||b==null||!Arrays.equals(a,b))
                    throw new Exception("Подписи APK отличаются: установленный "+fingerprint(a)+", скачанный "+fingerprint(b)+". Android не разрешает обновление поверх. Не удаляй приложение без резервной копии.");
                File ready=target;
                message("APK проверен. Подтверди установку Android.");
                ui(()->install(ready));
            }catch(Exception e){if(target!=null)target.delete();message("Обновление не установлено: "+e.getMessage());notifyUser("Ошибка обновления: "+e.getMessage());}
            finally{busy.set(false);}
        });
    }
    private void install(File file) {
        pendingInstall=file;
        if(!activity.getPackageManager().canRequestPackageInstalls()){
            try{
                waitingForPermission=true;
                activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.getPackageName())),REQ_UPDATE_PERMISSION);
            }catch(Exception e){waitingForPermission=false;notifyUser("Разреши установку из неизвестных источников в настройках Android");}
            return;
        }
        try{
            Uri uri=FileProvider.getUriForFile(activity,activity.getPackageName()+".updates",file);
            Intent intent=new Intent(Intent.ACTION_INSTALL_PACKAGE);
            intent.setDataAndType(uri,"application/vnd.android.package-archive");
            intent.setClipData(android.content.ClipData.newRawUri("APK",uri));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.putExtra(Intent.EXTRA_RETURN_RESULT,true);
            activity.startActivityForResult(intent,REQ_UPDATE_INSTALL);
        }catch(Exception e){notifyUser("Не удалось открыть установщик Android");}
    }
    void resume() {}
    boolean onActivityResult(int request,int result) {
        if(request==REQ_UPDATE_PERMISSION){
            waitingForPermission=false;
            if(pendingInstall!=null&&activity.getPackageManager().canRequestPackageInstalls())install(pendingInstall);
            else message("Установка не разрешена. Разреши установку из ПараБайт в настройках Android и повтори проверку.");
            return true;
        }
        if(request==REQ_UPDATE_INSTALL){
            if(result==Activity.RESULT_OK)message("Установщик подтвердил обновление.");
            else message("Установка отменена или отклонена Android. Проверь системное сообщение; можно скачать APK вручную из Releases.");
            pendingInstall=null;return true;
        }
        return false;
    }
    void close(){worker.shutdownNow();}
}
