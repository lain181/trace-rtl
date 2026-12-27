package dev.rtlpath.tracker;

import android.util.JsonReader;
import android.util.JsonToken;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Small, explicit I/O boundary. Schema-level merge/validation lives in the common web core. */
final class Transfer {
    static final int CAP = 6_000_000;
    static final String FORMAT = "rtl-journey.progress/1";
    static String read(InputStream input) throws IOException {
        if (input == null) throw new IOException("Не удалось открыть выбранный файл.");
        try (InputStream in = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (out.size() + n > CAP) throw new IOException("Резервная копия должна быть не больше 6 МБ.");
                out.write(buf, 0, n);
            }
            String text = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(out.toByteArray())).toString();
            if (text.startsWith("\uFEFF")) text = text.substring(1);
            validate(text);
            return text;
        }
    }
    static void validate(String text) throws IOException {
        if (text == null || text.length() > CAP || text.getBytes(StandardCharsets.UTF_8).length > CAP)
            throw new IOException("Резервная копия должна быть не больше 6 МБ.");
        boolean quoted = false, escaped = false;
        int depth = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quoted) {
                if (escaped) escaped = false;
                else if (c == '\\') escaped = true;
                else if (c == '"') quoted = false;
            } else if (c == '"') quoted = true;
            else if (c == '{' || c == '[') {
                if (++depth > 48) throw new IOException("Слишком глубокая вложенность JSON.");
            } else if (c == '}' || c == ']') {
                if (--depth < 0) throw new IOException("Некорректный файл JSON.");
            }
        }
        try (JsonReader r = new JsonReader(new StringReader(text))) {
            r.setLenient(false);
            boolean valid = false, seen = false;
            r.beginObject();
            while (r.hasNext()) {
                if ("format".equals(r.nextName())) {
                    if (seen || r.peek() != JsonToken.STRING) throw new IOException("Нужен экспорт TRACE версии 1.");
                    seen = true;
                    valid = FORMAT.equals(r.nextString());
                } else r.skipValue();
            }
            r.endObject();
            if (!valid || r.peek() != JsonToken.END_DOCUMENT) throw new IOException("Нужен экспорт TRACE версии 1.");
        } catch (IllegalStateException | NumberFormatException e) {
            throw new IOException("Выбранный файл не является экспортом TRACE.", e);
        }
    }
    static String jsString(String text) {
        return JSONObject.quote(text).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }
    private Transfer() {}
}
