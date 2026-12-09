package ru.parabyte;

import android.app.Activity;
import android.app.Dialog;
import android.net.Uri;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** A visible, isolated first-party browser. It never has the app's privileged JS bridge.
 * Only normal successful menu responses from the selected official website can be imported.
 * Raw response bodies are temporary and discarded on closing the dialog. */
final class RestaurantBrowser {
    interface Result { void onImport(String source, String restaurant, String json); }
    private final Activity activity;
    private final Result result;
    private final String source, restaurant;
    private final Set<String> origins;
    private final JSONArray entries = new JSONArray();
    private final Set<String> seen = new HashSet<>();
    private Dialog dialog;
    private WebView browser;
    private TextView status;
    private Button importButton;
    private String currentId, currentMime, currentDate;
    private JSONObject currentRequest;
    private StringBuilder buffer;
    private int totalChars;

    RestaurantBrowser(Activity activity, String source, String restaurant, Result result) {
        this.activity=activity;this.source=source;this.restaurant=restaurant;this.result=result;
        origins=new HashSet<>(Arrays.asList("bk".equals(source)
            ? new String[]{"https://burgerkingrus.ru","https://www.burgerkingrus.ru"}
            : new String[]{"https://rostics.ru"}));
    }
    private boolean official(Uri uri) {
        if(uri==null||!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null)return false;
        int port=uri.getPort();
        return (port==-1||port==443)&&origins.contains("https://"+uri.getHost());
    }
    @SuppressWarnings("SetJavaScriptEnabled")
    void open() {
        if(!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)||
           !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Toast.makeText(activity,"Обнови Android System WebView или используй импорт HAR",Toast.LENGTH_LONG).show();
            return;
        }
        try {
            String script;
            try(InputStream in=activity.getAssets().open("restaurant-capture.js");ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] chunk=new byte[8192];int n;while((n=in.read(chunk))!=-1)out.write(chunk,0,n);
                script=out.toString("UTF-8");
            }
            dialog=new Dialog(activity,android.R.style.Theme_Material_Light_NoActionBar);
            LinearLayout layout=new LinearLayout(activity);
            layout.setOrientation(LinearLayout.VERTICAL);
            int pad=(int)(10*activity.getResources().getDisplayMetrics().density);
            status=new TextView(activity);
            status.setPadding(pad,pad,pad,pad);
            status.setText("Выбери ресторан ID "+restaurant+" на официальном сайте. Открой меню, акции и карточки блюд. Не оформляй заказы. Вход в аккаунт не требуется для просмотра общедоступных страниц.");
            layout.addView(status);
            LinearLayout controls=new LinearLayout(activity);
            Button back=new Button(activity);back.setText("Назад");
            Button close=new Button(activity);close.setText("Закрыть");
            importButton=new Button(activity);importButton.setText("Импорт (0)");importButton.setEnabled(false);
            controls.addView(back,new LinearLayout.LayoutParams(0,-2,1));
            controls.addView(importButton,new LinearLayout.LayoutParams(0,-2,2));
            controls.addView(close,new LinearLayout.LayoutParams(0,-2,1));
            layout.addView(controls);
            browser=new WebView(activity);
            browser.getSettings().setJavaScriptEnabled(true);
            browser.getSettings().setDomStorageEnabled(true);
            browser.getSettings().setAllowFileAccess(false);
            browser.getSettings().setAllowContentAccess(false);
            browser.getSettings().setAllowFileAccessFromFileURLs(false);
            browser.getSettings().setAllowUniversalAccessFromFileURLs(false);
            browser.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            CookieManager.getInstance().setAcceptThirdPartyCookies(browser,false);
            browser.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request){
                    return request.isForMainFrame()&&!official(request.getUrl());
                }
                @Override public void onPageFinished(WebView view,String url){
                    if(!official(Uri.parse(url)))view.stopLoading();
                }
                @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,android.webkit.WebResourceResponse response){
                    if(request.isForMainFrame())status.setText("Сайт вернул HTTP "+response.getStatusCode()+". Импорт возможен только из успешно загруженных страниц; ограничения сайта не обходятся.");
                }
            });
            WebViewCompat.addWebMessageListener(browser,"ParabyteCatalog",origins,(view,message,origin,isMainFrame,reply)->{
                if(isMainFrame&&official(origin)&&official(Uri.parse(view.getUrl()==null?"":view.getUrl())))receive(message.getData());
            });
            WebViewCompat.addDocumentStartJavaScript(browser,script,origins);
            layout.addView(browser,new LinearLayout.LayoutParams(-1,0,1));
            back.setOnClickListener(v->{if(browser!=null&&browser.canGoBack())browser.goBack();});
            close.setOnClickListener(v->dialog.dismiss());
            importButton.setOnClickListener(v->{
                try {
                    String json=new JSONObject().put("log",new JSONObject().put("entries",entries)).toString();
                    dialog.dismiss();result.onImport(source,restaurant,json);
                }catch(Exception e){Toast.makeText(activity,"Не удалось подготовить меню",Toast.LENGTH_LONG).show();}
            });
            dialog.setContentView(layout);
            dialog.setOnDismissListener(d->{
                if(browser!=null){
                    browser.stopLoading();browser.removeAllViews();
                    if(browser.getParent() instanceof ViewGroup)((ViewGroup)browser.getParent()).removeView(browser);
                    browser.destroy();browser=null;
                }
                buffer=null;currentRequest=null;seen.clear();
                while(entries.length()>0)entries.remove(entries.length()-1);
            });
            dialog.show();
            if(dialog.getWindow()!=null)dialog.getWindow().setLayout(-1,-1);
            browser.loadUrl("bk".equals(source)?"https://burgerkingrus.ru/":"https://rostics.ru/");
        }catch(Exception e){
            if(dialog!=null)dialog.dismiss();
            Toast.makeText(activity,"Не удалось открыть сайт: "+e.getMessage(),Toast.LENGTH_LONG).show();
        }
    }

    private JSONObject checkedRequest(JSONObject input) throws Exception {
        if(input==null)return null;
        Uri uri=Uri.parse(input.optString("url"));
        if(!"https".equals(uri.getScheme())||uri.getUserInfo()!=null||(uri.getPort()!=-1&&uri.getPort()!=443))return null;
        String host=uri.getHost(),path=uri.getPath(),method=input.optString("method");
        if(path==null)return null;
        JSONObject clean=new JSONObject().put("url","https://"+host+path).put("method",method);
        if("bk".equals(source)){
            if(!"orderapp.burgerkingrus.ru".equals(host)||!"POST".equals(method)||
               !path.matches("/gateway/menu-composition/api/v7/menu(/(group|general_coupon))?"))return null;
            JSONObject p=new JSONObject(input.getJSONObject("postData").getString("text")).getJSONObject("params");
            if(!restaurant.equals(p.optString("restaurant_id"))||!"stay".equals(p.optString("type")))return null;
            clean.put("postData",new JSONObject().put("text",new JSONObject().put("params",new JSONObject().put("restaurant_id",restaurant).put("type","stay")).toString()));
        }else{
            if(!"rostics.ru".equals(host)||!path.matches("/(coupons|promo|category/[0-9]+|product/[0-9]+)?")||
               !("GET".equals(method)||"POST".equals(method)&&"/".equals(path)))return null;
        }
        return clean;
    }
    private void receive(String raw){
        if(raw==null||raw.length()>150000||entries.length()>=300||totalChars>=22000000)return;
        try{
            JSONObject m=new JSONObject(raw);String id=m.optString("id"),chunk=m.optString("chunk");
            if(!id.matches("[a-z0-9-]{1,60}")||chunk.length()>20000)return;
            if(m.optBoolean("first")){
                buffer=null;currentRequest=checkedRequest(m.optJSONObject("request"));
                if(currentRequest==null)return;
                currentId=id;currentMime=m.optString("mimeType");currentDate=m.optString("startedDateTime");
                buffer=new StringBuilder();
            }
            if(buffer==null||!id.equals(currentId)||currentRequest==null)return;
            if(buffer.length()+chunk.length()>8000000||totalChars+buffer.length()+chunk.length()>22000000){buffer=null;return;}
            buffer.append(chunk);
            if(!m.optBoolean("last"))return;
            String text=buffer.toString();buffer=null;
            if(text.isEmpty())return;
            String key=currentRequest.toString()+":"+text.length()+":"+text.hashCode();
            if(!seen.add(key))return;
            entries.put(new JSONObject().put("startedDateTime",currentDate).put("request",currentRequest)
                .put("response",new JSONObject().put("status",200).put("content",new JSONObject().put("text",text).put("mimeType",currentMime))));
            totalChars+=text.length();
            status.setText("Получено ответов меню: "+entries.length()+". Открой нужные категории и купоны, затем нажми «Импорт».");
            importButton.setText("Импорт ("+entries.length()+")");importButton.setEnabled(true);
        }catch(Exception ignored){buffer=null;currentRequest=null;}
    }
}