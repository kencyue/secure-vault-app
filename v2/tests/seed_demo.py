"""Create one synthetic test vault on an empty staging.sqlite; never run on production."""
import base64,json,os,secrets,sys,uuid
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store,Conflict
b64=lambda x:base64.b64encode(x).decode()
def seal(k,value,context):
    iv=os.urandom(12);out=AESGCM(k).encrypt(iv,json.dumps(value,ensure_ascii=False).encode(),context.encode())
    return {'v':2,'iv':b64(iv),'ct':b64(out)}
def field(label,value,hidden=False):return {'id':str(uuid.uuid4()),'label':label,'value':value,'hidden':hidden}
def item(title,fields,favorite=False):return {'id':str(uuid.uuid4()),'title':title,'fields':fields,'favorite':favorite}
def group(name,items):return {'id':str(uuid.uuid4()),'name':name,'items':items}
def main():
    path=Path(sys.argv[1]);assert path.name=='staging.sqlite','staging.sqlite only'
    store=Store(path);vid=str(uuid.uuid4());password='Demo-'+secrets.token_urlsafe(18);salt=os.urandom(16)
    dek,sync,recovery=(os.urandom(32) for _ in range(3))
    master=Argon2id(salt=salt,length=32,iterations=3,lanes=1,memory_cost=65536).derive(password.encode())
    bundle={'dek':b64(dek),'sync':b64(sync)}
    env={'v':2,'id':vid,'salt':b64(salt),'master':seal(master,bundle,'vault:'+vid+':master'),'recovery':seal(recovery,bundle,'vault:'+vid+':recovery')}
    data={'version':2,'groups':[group('個人測試',[item('Demo Mail',[field('帳號','demo@example.invalid'),field('密碼','SYNTHETIC-MAIL-123',True),field('備註','僅供 UI 測試使用')],True),item('Demo Cloud',[field('帳號','demo-cloud'),field('密碼','FAKE-CLOUD-456',True)])]),group('設備測試',[item('Demo Wi-Fi',[field('SSID','TEST-NETWORK'),field('密碼','FAKE-WIFI-789',True)])])]}
    store.setup(store.provision(),env,bundle['sync'],seal(dek,data,'vault:'+vid+':revision:1'))
    print(json.dumps({'test_only':True,'vault_id':vid,'demo_password':password,'demo_recovery':b64(recovery)}))
if __name__=='__main__':main()
