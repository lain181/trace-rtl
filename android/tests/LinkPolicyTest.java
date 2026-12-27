package dev.rtlpath.tracker;
public final class LinkPolicyTest {
    private static int checked;
    private static void is(boolean ok) { checked++; if (!ok) throw new AssertionError("case "+checked); }
    public static void main(String[] args) {
        String base = "https://"+LinkPolicy.HOST+"/assets/";
        is("index.html".equals(LinkPolicy.asset(base)));
        is("index.html".equals(LinkPolicy.asset(base+"index.html#tasks")));
        is("core.js".equals(LinkPolicy.asset(base+"core.js?version=1")));
        is("fonts/manrope.woff".equals(LinkPolicy.asset(base+"fonts/manrope.woff")));
        is("fonts/OFL-manrope.txt".equals(LinkPolicy.asset(base+"fonts/OFL-manrope.txt")));
        is("font/woff".equals(LinkPolicy.mime("fonts/manrope.woff")));
        is("font/woff2".equals(LinkPolicy.mime("fonts/display.woff2")));
        is("text/plain".equals(LinkPolicy.mime("fonts/OFL-manrope.txt")));
        is("fonts/sans.woff2".equals(LinkPolicy.asset(base+"fonts/sans.woff2")));
        for (String bad : new String[]{null,"","https://example.com/assets/index.html","http://"+LinkPolicy.HOST+"/assets/index.html",base+"../index.html",base+"%2e%2e/index.html",base+"a%2fb.js",base+"a%5cb.js",base+"a//b.js",base+"%252e%252e/index.html",base+"a%00.js","javascript:alert(1)","content://any","file:///etc/hosts","https://"+LinkPolicy.HOST+"@example.com/assets/core.js","https://evil."+LinkPolicy.HOST+"/assets/app.js"})
            is(LinkPolicy.asset(bad)==null);
        for (String good : new String[]{"https://hdlbits.01xz.net/wiki/Exams/ece241_2013_q12","http://example.org/pdf?title=2#1","https://github.com/x/y","https://example.com/%D1%82%D0%B5%D1%81%D1%82","HTTPS://A.ORG/a"})
            is(LinkPolicy.external(good));
        for (String bad : new String[]{base,"http://"+LinkPolicy.HOST+"/","javascript:alert(1)","intent://open#Intent;end","market://details?id=other","file:///sdcard/data","content://local/a","data:text/html,test","https://user:password@example.org","//example.org","https://","https://bad\\@host/path"," https://github.com",null})
            is(!LinkPolicy.external(bad));
        is("text/javascript".equals(LinkPolicy.mime("bundle.mjs"))); is("application/octet-stream".equals(LinkPolicy.mime("xyz")));
        System.out.println("OK — "+checked+" Android origin/link/MIME cases");
    }
}
