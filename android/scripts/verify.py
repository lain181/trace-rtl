#!/usr/bin/env python3
"""Verify the shipped APK and the actual dashboard, not just a successful compiler exit."""
import argparse, hashlib, json, os, re, subprocess, zipfile
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlparse
p=argparse.ArgumentParser()
p.add_argument('apk',type=Path); p.add_argument('web',type=Path); p.add_argument('sdk_tools',type=Path)
p.add_argument('--report',type=Path,required=True)
p.add_argument('--expected-signer',help='Expected certificate SHA-256 for an in-place update')
p.add_argument('--previous-apk',type=Path,help='Require same package/certificate and increasing versionCode')
a=p.parse_args()
def run(cmd): return subprocess.check_output([str(x) for x in cmd],stderr=subprocess.STDOUT,text=True).strip()
def sha(x): return hashlib.sha256(x).hexdigest()
badging=run([a.sdk_tools/'aapt','dump','badging',a.apk])
signer=run([a.sdk_tools/'apksigner','verify','--verbose','--print-certs',a.apk])
alignment=run([a.sdk_tools/'zipalign','-c','-v','4',a.apk])
perms=run([a.sdk_tools/'aapt','dump','permissions',a.apk])
for v in ["package: name='dev.rtlpath.tracker'","sdkVersion:'26'","targetSdkVersion:'35'","launchable-activity: name='dev.rtlpath.tracker.MainActivity'"]:
    if v not in badging: raise SystemExit('Missing Android metadata: '+v)
if "uses-permission:" in perms or "uses-permission-sdk" in perms: raise SystemExit('Unexpected Android permission: '+perms)
if "Verified using v2 scheme (APK Signature Scheme v2): true" not in signer:
    raise SystemExit('APK not verified/aligned')
def package_meta(b):
    meta=re.search(r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']*)'", b, re.M)
    if not meta: raise SystemExit('APK version metadata missing')
    return {'package':meta[1],'versionCode':int(meta[2]),'versionName':meta[3]}
def fingerprint(s):
    f=re.findall(r"^Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-f]{64})$",s,re.I|re.M)
    if len(f)!=1: raise SystemExit('Expected exactly one SHA-256 signer fingerprint')
    return f[0].lower()
meta=package_meta(badging)
cert=fingerprint(signer)
if a.expected_signer and cert!=a.expected_signer.replace(':','').lower():
    raise SystemExit('Signing identity mismatch: installation would not be an in-place update')
update=None
if a.previous_apk:
    prev_meta=package_meta(run([a.sdk_tools/'aapt','dump','badging',a.previous_apk]))
    prev_cert=fingerprint(run([a.sdk_tools/'apksigner','verify','--verbose','--print-certs',a.previous_apk]))
    if prev_meta['package']!=meta['package'] or prev_cert!=cert or prev_meta['versionCode']>=meta['versionCode']:
        raise SystemExit('Not update-compatible: package, certificate, or versionCode differs')
    update={'previousSha256':sha(a.previous_apk.read_bytes()),'previousVersionCode':prev_meta['versionCode'],
            'previousVersionName':prev_meta['versionName'],'samePackage':True,'sameCertificate':True,'versionCodeIncreased':True}
class HTMLDeps(HTMLParser):
    def __init__(self): super().__init__();self.dep=[]
    def handle_starttag(self,k,attrs):
        at=dict(attrs); attr={'script':'src','img':'src','link':'href'}.get(k)
        if attr and at.get(attr): self.dep.append(at[attr])
with zipfile.ZipFile(a.apk) as z:
    if z.testzip() is not None: raise SystemExit('Damaged ZIP')
    public={s.relative_to(a.web).as_posix():s for s in a.web.rglob('*') if s.is_file() and not any(x.startswith('.') for x in s.relative_to(a.web).parts)}
    bundled={n[len('assets/ui/'):] for n in z.namelist() if n.startswith('assets/ui/') and not n.endswith('/')}
    if bundled!=set(public): raise SystemExit('Mismatch APK vs web asset list '+str(set(public)^bundled))
    for k,path in public.items():
        if z.read('assets/ui/'+k)!=path.read_bytes(): raise SystemExit('Content mismatch '+k)
    for k in ('index.html','app.js','core.js','catalog.js'):
        if k not in bundled: raise SystemExit('Missing required app asset '+k)
    if not z.read('classes.dex').startswith(b'dex\n'): raise SystemExit('Compiled Android code absent')
    raw=z.read('assets/ui/catalog.js').decode('utf-8')
    match=re.match(r"^\s*window\.RTL_CATALOG\s*=\s*",raw)
    if not match: raise SystemExit('Missing canonical catalogue')
    catalog,used=json.JSONDecoder().raw_decode(raw[match.end():])
    if raw[match.end()+used:].strip() not in ('',';'): raise SystemExit('Unexpected trailing catalogue bytes')
    counts={kind:len(catalog.get(kind,[])) for kind in ('tasks','skills','levels')}
    if any(n==0 for n in counts.values()) or catalog.get('version') not in (1,2): raise SystemExit('Incomplete catalogue')
    task_ids=[t.get('id') for t in catalog['tasks']]
    if None in task_ids or len(set(task_ids))!=len(task_ids): raise SystemExit('Invalid or duplicate task id')
    html=HTMLDeps();html.feed(z.read('assets/ui/index.html').decode('utf-8'))
    for src in html.dep:
        u=urlparse(src)
        if u.scheme or u.netloc: raise SystemExit('Remote page dependency '+src)
        key=u.path.removeprefix('./').lstrip('/')
        if key and key not in bundled: raise SystemExit('Missing HTML dependency: '+src)
    fonts={}
    for k in sorted(bundled):
        if k.lower().endswith(('.woff','.woff2')):
            binary=z.read('assets/ui/'+k)
            expected=b'wOF2' if k.lower().endswith('.woff2') else b'wOFF'
            if len(binary)<44 or binary[:4]!=expected or int.from_bytes(binary[8:12],'big')!=len(binary):
                raise SystemExit('Invalid web font package: '+k)
            fonts[k]={'sizeBytes':len(binary),'mime':'font/woff2' if expected==b'wOF2' else 'font/woff','sha256':sha(binary)}
    if fonts and not any('OFL' in k and k.endswith('.txt') for k in bundled):
        raise SystemExit('Bundled web fonts lack their accompanying license text')
    assets={k:sha(z.read('assets/ui/'+k)) for k in sorted(bundled)}
result={
    'apk':a.apk.name,**meta,'certificateSha256':cert,'updateCompatibility':update,'minSdk':26,'targetSdk':35,
    'androidPermissions':[],'catalogCounts':counts,'catalogVersion':catalog['version'],'bundledWebFonts':fonts,'sizeBytes':a.apk.stat().st_size,'sha256':sha(a.apk.read_bytes()),'assetsSha256':assets,
    'signatureAndCertificate':signer.splitlines(),'zipAligned':True,'compiledDex':True,
}
a.report.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f"{a.apk.name}: {len(assets)} web assets exactly match source; v2 signature and alignment OK; no permissions. SHA-256 {result['sha256']}")
