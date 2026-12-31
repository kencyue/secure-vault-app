"""Generate a disposable Android test project. Never modify existing app or install it."""
import argparse,json,shutil
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('repo');p.add_argument('destination');p.add_argument('--origin',default='');p.add_argument('--gateway-user',default='');a=p.parse_args()
src=Path(a.repo).resolve();dest=Path(a.destination).resolve()
if dest.exists():raise SystemExit('Refusing existing destination')
if a.origin and not a.origin.startswith('https://'):raise SystemExit('HTTPS required')
dest.mkdir(parents=True)
for n in ('package.json','package-lock.json','capacitor.config.json'):
    shutil.copy2(src/n,dest/n)
shutil.copytree(src/'android',dest/'android',ignore=shutil.ignore_patterns('.gradle','build','local.properties','.idea'))
shutil.copytree(src/'v2/web',dest/'www')
(dest/'www/native-config.mjs').write_text('export const ORIGIN='+json.dumps(a.origin)+';\nexport const GATEWAY_USER='+json.dumps(a.gateway_user)+';\n')
cfg=dest/'capacitor.config.json';c=json.loads(cfg.read_text());c['appName']='Secure Vault 測試版';c['loggingBehavior']='none';cfg.write_text(json.dumps(c,ensure_ascii=False))
app=dest/'android/app'
gradle=app/'build.gradle';s=gradle.read_text().replace('versionCode 1','versionCode 3').replace('versionName "1.0"','versionName "2.0.1-dev"').replace('debug {','debug {\n            applicationIdSuffix ".v2test"')
# test suffix on both debug/release, no package replacement on devices
s=s.replace('applicationId "com.jingsyuan.securevault"','applicationId "com.jingsyuan.securevault.v2test"').replace('applicationIdSuffix ".v2test"','')
s=s.replace('dependencies {','dependencies {\n    implementation "androidx.biometric:biometric:1.1.0"',1)
gradle.write_text(s)
m=app/'src/main/AndroidManifest.xml';s=m.read_text().replace('android:allowBackup="true"','android:allowBackup="false" android:usesCleartextTraffic="false"').replace('<uses-permission android:name="android.permission.INTERNET" />','<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.USE_BIOMETRIC" />');m.write_text(s)
j=app/'src/main/java/com/jingsyuan/securevault';shutil.copy2(src/'v2/native/VaultKeyPlugin.java',j/'VaultKeyPlugin.java')
(j/'MainActivity.java').write_text('''package com.jingsyuan.securevault;
import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
 @Override public void onCreate(Bundle state) {
  registerPlugin(VaultKeyPlugin.class);
  super.onCreate(state);
  getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
 }
}
''')
strings=app/'src/main/res/values/strings.xml';strings.write_text(strings.read_text().replace('密碼快捷面板','Secure Vault 測試版'))
# POCO AAPT2 supports API 34. Keep original compile/target API, bump AGP for JDK 21.
v=dest/'android/variables.gradle';v.write_text(v.read_text().replace('minSdkVersion = 22','minSdkVersion = 24'))
g=dest/'android/build.gradle';g.write_text(g.read_text().replace('com.android.tools.build:gradle:8.2.1','com.android.tools.build:gradle:8.6.1'))
w=dest/'android/gradle/wrapper/gradle-wrapper.properties';w.write_text(w.read_text().replace('gradle-8.2.1-all.zip','gradle-8.7-bin.zip'))
print(dest)
