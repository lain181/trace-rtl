package dev.rtlpath.tracker;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/** Only the exact synthetic HTTPS origin can read signed app assets. */
final class LinkPolicy {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/assets/index.html";
    private static final Pattern NAME = Pattern.compile("[a-zA-Z0-9._~ -]+");

    static String asset(String url) {
        try {
            URI u = new URI(url);
            if (!"https".equals(u.getScheme()) || !HOST.equals(u.getRawAuthority())) return null;
            String raw = u.getRawPath(), p = u.getPath();
            if (raw == null || !raw.startsWith("/assets/") || !p.startsWith("/assets/")
              || raw.toLowerCase(Locale.ROOT).contains("%2f")) return null;
            String name = p.substring("/assets/".length());
            if (name.length() == 0) return "index.html";
            if (name.length() > 400) return null;
            for (String segment : name.split("/", -1)) {
                if (segment.equals(".") || segment.equals("..") || !NAME.matcher(segment).matches()) return null;
            }
            return name;
        } catch (Exception e) { return null; }
    }

    static boolean external(String url) {
        if (url == null || url.length() > 4096) return false;
        try {
            URI u = new URI(url);
            String h = u.getHost();
            return ("https".equalsIgnoreCase(u.getScheme()) || "http".equalsIgnoreCase(u.getScheme()))
                && h != null && !h.isEmpty() && !HOST.equalsIgnoreCase(h) && u.getRawUserInfo() == null;
        } catch (Exception e) { return false; }
    }

    static String mime(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".js") || n.endsWith(".mjs")) return "text/javascript";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".txt")) return "text/plain";
        if (n.endsWith(".webmanifest")) return "application/manifest+json";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".woff")) return "font/woff";
        if (n.endsWith(".ttf")) return "font/ttf";
        if (n.endsWith(".otf")) return "font/otf";
        return "application/octet-stream";
    }
    private LinkPolicy() {}
}
