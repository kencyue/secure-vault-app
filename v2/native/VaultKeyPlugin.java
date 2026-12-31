package com.jingsyuan.securevault;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.annotation.NonNull;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name="VaultKey")
public class VaultKeyPlugin extends Plugin {
    private final AtomicBoolean inUse = new AtomicBoolean(false);
    private static final String PREFIX = "secure_vault_v2_";
    private SharedPreferences prefs() {return getContext().getSharedPreferences("secure_vault_v2_keys",Context.MODE_PRIVATE);}
    private String id(PluginCall call) {
        String v=call.getString("id");
        if(v==null||!v.matches("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"))throw new IllegalArgumentException();
        return v;
    }
    private KeyStore store() throws Exception {KeyStore k=KeyStore.getInstance("AndroidKeyStore");k.load(null);return k;}
    private SecretKey existing(String v) throws Exception {
        return (SecretKey)store().getKey(PREFIX+v,null);
    }
    private SecretKey create(String v) throws Exception {
        SecretKey old=existing(v);if(old!=null)return old;
        KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        KeyGenParameterSpec.Builder b=new KeyGenParameterSpec.Builder(PREFIX+v,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setRandomizedEncryptionRequired(true).setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if(Build.VERSION.SDK_INT>=30)b.setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG);
        else b.setUserAuthenticationValidityDurationSeconds(-1);
        g.init(b.build());return g.generateKey();
    }
    private boolean capable(){return Build.VERSION.SDK_INT>=24&&BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)==BiometricManager.BIOMETRIC_SUCCESS;}
    @PluginMethod public void available(PluginCall call){
        JSObject out=new JSObject();out.put("available",capable());boolean enrolled=false;
        try{String v=id(call);enrolled=existing(v)!=null&&prefs().contains(v);}catch(Exception ignored){}
        out.put("enrolled",enrolled);call.resolve(out);
    }
    @PluginMethod public void pickJson(PluginCall call){
        if(!inUse.compareAndSet(false,true)){call.reject("已有系統操作進行中");return;}
        getActivity().runOnUiThread(()->{
            try{
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*"); // Some Android providers label JSON as octet-stream.
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(call,intent,"pickedJson");
            }catch(Exception e){inUse.set(false);call.reject("無法開啟檔案選擇器");}
        });
    }
    @ActivityCallback private void pickedJson(PluginCall call, ActivityResult result){
        if(call==null){inUse.set(false);return;}
        if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null){
            inUse.set(false);JSObject out=new JSObject();out.put("cancelled",true);call.resolve(out);return;
        }
        Uri uri=result.getData().getData();
        if(uri==null||!"content".equals(uri.getScheme())){inUse.set(false);call.reject("無效檔案來源");return;}
        new Thread(()->{
            try(InputStream input=getContext().getContentResolver().openInputStream(uri);
                ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
                if(input==null)throw new IllegalStateException();
                byte[] buffer=new byte[8192];int n,total=0;
                while((n=input.read(buffer))!=-1){
                    total+=n;if(total>4*1024*1024)throw new IllegalArgumentException();
                    bytes.write(buffer,0,n);
                }
                JSObject out=new JSObject();out.put("text",new String(bytes.toByteArray(),StandardCharsets.UTF_8));call.resolve(out);
            }catch(Exception e){call.reject("無法讀取備份或檔案超過 4 MB");}
            finally{inUse.set(false);}
        },"vault-json-picker").start();
    }
    @PluginMethod public void protect(PluginCall call){start(call,true);}
    @PluginMethod public void unlock(PluginCall call){start(call,false);}
    private void start(PluginCall call,boolean encrypt){
        if(!inUse.compareAndSet(false,true)){call.reject("Biometric request already active");return;}
        getActivity().runOnUiThread(()->{
            byte[] input=null;
            try{
                if(!capable())throw new IllegalStateException();
                String v=id(call);
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
                if(encrypt){
                    String bundle=call.getString("bundle");
                    if(bundle==null||bundle.length()>512)throw new IllegalArgumentException();
                    input=bundle.getBytes(StandardCharsets.UTF_8);
                    cipher.init(Cipher.ENCRYPT_MODE,create(v));
                }else{
                    SecretKey k=existing(v);String ct=prefs().getString(v,null),iv=prefs().getString(v+"_iv",null);
                    if(k==null||ct==null||iv==null)throw new IllegalStateException();
                    input=Base64.decode(ct,Base64.NO_WRAP);
                    cipher.init(Cipher.DECRYPT_MODE,k,new GCMParameterSpec(128,Base64.decode(iv,Base64.NO_WRAP)));
                }
                final byte[] bytes=input;
                BiometricPrompt prompt=new BiometricPrompt(getActivity(),ContextCompat.getMainExecutor(getContext()),new BiometricPrompt.AuthenticationCallback(){
                    @Override public void onAuthenticationError(int code,@NonNull CharSequence message){
                        Arrays.fill(bytes,(byte)0);inUse.set(false);call.reject("指紋驗證取消或無法使用（系統代碼 "+code+"）");
                    }
                    @Override public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result){
                        byte[] output=null;
                        try{
                            if(result.getCryptoObject()==null||result.getCryptoObject().getCipher()==null)throw new IllegalStateException();
                            Cipher verified=result.getCryptoObject().getCipher();
                            verified.updateAAD(("SecureVault/v2/native/"+v).getBytes(StandardCharsets.UTF_8));
                            output=verified.doFinal(bytes);
                            JSObject out=new JSObject();
                            if(encrypt){
                                boolean ok=prefs().edit().putString(v,Base64.encodeToString(output,Base64.NO_WRAP))
                                    .putString(v+"_iv",Base64.encodeToString(verified.getIV(),Base64.NO_WRAP)).commit();
                                if(!ok)throw new IllegalStateException();
                                out.put("protected",true);
                            }else out.put("bundle",new String(output,StandardCharsets.UTF_8));
                            call.resolve(out);
                        }catch(Exception e){call.reject("金鑰驗證失敗，請使用主密碼");}
                        finally{Arrays.fill(bytes,(byte)0);if(output!=null)Arrays.fill(output,(byte)0);inUse.set(false);}
                    }
                });
                BiometricPrompt.PromptInfo info=new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(encrypt?"啟用生物辨識解鎖":"解鎖密碼庫")
                    .setSubtitle("使用裝置的強生物辨識保護加密金鑰")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .setNegativeButtonText("取消").build();
                prompt.authenticate(info,new BiometricPrompt.CryptoObject(cipher));
            }catch(Exception e){if(input!=null)Arrays.fill(input,(byte)0);inUse.set(false);call.reject("無法使用生物辨識金鑰（"+e.getClass().getSimpleName()+"），請使用主密碼");}
        });
    }
    @PluginMethod public void forget(PluginCall call){
        if(!inUse.compareAndSet(false,true)){call.reject("Biometric request already active");return;}
        try{String v=id(call);store().deleteEntry(PREFIX+v);prefs().edit().remove(v).remove(v+"_iv").commit();call.resolve();}
        catch(Exception e){call.reject("Unable to remove saved key");}finally{inUse.set(false);}
    }
}
