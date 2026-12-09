package ru.parabyte;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/** Read-only restaurant catalog requests; no account or captured session credentials. */
final class RestaurantMenuTransport {
    private static final String BK = "https://orderapp.burgerkingrus.ru/gateway/menu-composition/api/v7/menu";
    private static final String ROSTICS = "https://rostics.ru";
    // Public Next.js action observed for restaurant selection, not an authentication token.
    // The site can rotate it on deployment; fail visibly rather than using another restaurant.
    private static final String SELECT_ACTION = "409e0d30450d664fce61071cd2b533ce51c41af297";
    private static final String TREE = "%5B%22%22%2C%7B%22children%22%3A%5B%22(site)%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C0%5D%7D%2Cnull%2Cnull%2C4%5D%7D%2Cnull%2Cnull%2C24%5D";
    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ORIGINAL_SERVER);

    private static String numeric(String s) {
        if (s == null || !s.matches("[0-9]{1,12}")) throw new IllegalArgumentException("Неверный ID ресторана или блюда");
        return s;
    }

    String request(String op, String restaurant, String id, String key) throws Exception {
        numeric(restaurant);
        if ("bk-menu".equals(op) || "bk-group".equals(op) || "bk-coupon".equals(op)) {
            JSONObject params = new JSONObject().put("restaurant_id", Long.parseLong(restaurant))
                    .put("type", "stay").put("source", "web");
            String suffix = "";
            if ("bk-menu".equals(op)) {
                params.put("keys", JSONObject.NULL);
            } else {
                if (key == null || !key.matches("[a-zA-Z0-9_-]{1,150}")) throw new IllegalArgumentException("Не получен ключ цен");
                suffix = "bk-group".equals(op) ? "/group" : "/general_coupon";
                params.put("id", Long.parseLong(numeric(id))).put("keys", new JSONObject().put("prices_key", key));
            }
            return http(BK + suffix, new JSONObject().put("params",params).toString(), false, false);
        }
        if ("rs-select".equals(op)) {
            cookies.getCookieStore().removeAll();
            return http(ROSTICS + "/", "[\"" + restaurant + "\"]", true, true);
        }
        if ("rs-menu".equals(op)) return http(ROSTICS + "/", null, true, false);
        if ("rs-coupons".equals(op)) return http(ROSTICS + "/coupons", null, true, false);
        if ("rs-promo".equals(op)) return http(ROSTICS + "/promo", null, true, false);
        if ("rs-product".equals(op)) return http(ROSTICS + "/product/" + numeric(id), null, true, false);
        throw new IllegalArgumentException("Неизвестный запрос меню");
    }

    private static final class HttpError extends Exception {
        final int code;
        HttpError(int code, String address) {
            super((address.contains("rostics.ru") ? "Ростикс" : "Бургер Кинг") +
                ": HTTP " + code + (code == 403 ? " — сервер отклонил гостевой запрос" :
                code == 503 ? " — сервис временно недоступен" : ""));
            this.code=code;
        }
    }

    private String http(String address, String body, boolean rostics, boolean select) throws Exception {
        try {
            return httpOnce(address,body,rostics,select);
        } catch (HttpError e) {
            // Do not retry access denials. A single delayed retry for transient failures.
            if (e.code == 503 || e.code == 502 || e.code == 504) {
                Thread.sleep(1500);
                return httpOnce(address,body,rostics,select);
            }
            throw e;
        }
    }

    private String httpOnce(String address, String body, boolean rostics, boolean select) throws Exception {
        URL url = new URL(address);
        URI uri = url.toURI();
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(12000);
            c.setReadTimeout(18000);
            c.setRequestMethod(body == null ? "GET" : "POST");
            c.setRequestProperty("Accept-Language",rostics?"ru-RU,ru;q=0.9":"ru");
            c.setRequestProperty("User-Agent","Parabyte/1.1.1 Android");
            c.setRequestProperty("Accept", rostics ? "text/x-component" : "application/json");
            if (rostics) {
                if (select) {
                    c.setRequestProperty("next-action", SELECT_ACTION);
                    c.setRequestProperty("next-router-state-tree", TREE);
                    c.setRequestProperty("Origin", ROSTICS);
                    c.setRequestProperty("Content-Type","text/plain;charset=UTF-8");
                } else {
                    c.setRequestProperty("RSC","1");
                    c.setRequestProperty("next-router-state-tree", TREE);
                    c.setRequestProperty("next-url", "/");
                }
                for (Map.Entry<String,List<String>> h : cookies.get(uri, java.util.Collections.emptyMap()).entrySet())
                    for (String value : h.getValue()) c.addRequestProperty(h.getKey(),value);
            } else {
                c.setRequestProperty("x-burgerking-platform","web_mobile");
                c.setRequestProperty("Content-Type","application/json");
            }
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(bytes.length);
                try (java.io.OutputStream out = c.getOutputStream()) { out.write(bytes); }
            }
            int status = c.getResponseCode();
            if (rostics) cookies.put(uri,c.getHeaderFields());
            if (status != 200) throw new HttpError(status,address);
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) != -1) {
                    if (out.size() + n > 8_000_000) throw new IllegalStateException("Слишком большой ответ меню");
                    out.write(buf,0,n);
                }
                return out.toString("UTF-8");
            }
        } finally { c.disconnect(); }
    }
}
