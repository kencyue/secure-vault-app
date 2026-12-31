"""Single-tenant encrypted blob store. Development only; bind loopback."""
import argparse, base64, hashlib, hmac, json, os, re, secrets, sqlite3, uuid, sys, time, threading, subprocess, tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from http.cookies import SimpleCookie, CookieError

MAX=8*1024*1024
UUID=re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
class Conflict(Exception): pass
class Denied(Exception): pass

def digest(v):
    if not isinstance(v,str) or len(v)>256: raise Denied()
    return hashlib.sha256(v.encode()).hexdigest()

def valid_box(b):
    if not isinstance(b,dict) or set(b)!={'v','iv','ct'} or b['v']!=2: raise ValueError('envelope')
    if len(base64.b64decode(b['iv'],validate=True))!=12 or len(base64.b64decode(b['ct'],validate=True))<16: raise ValueError('envelope')

def canon(v): return json.dumps(v,separators=(',',':'),ensure_ascii=True)

class Store:
    def __init__(self,path):
        self.path=path
        with self.db() as d:
            d.executescript('CREATE TABLE IF NOT EXISTS setup (id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL); CREATE TABLE IF NOT EXISTS vault (singleton INTEGER PRIMARY KEY CHECK(singleton=1), id TEXT UNIQUE NOT NULL, auth TEXT NOT NULL, envelope TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL);')
    def db(self): return sqlite3.connect(self.path,timeout=10)
    def provision(self):
        token=secrets.token_urlsafe(32)
        with self.db() as d:
            d.execute('BEGIN IMMEDIATE')
            if d.execute('SELECT 1 FROM vault').fetchone(): raise Conflict()
            d.execute('INSERT OR REPLACE INTO setup VALUES(1,?)',(digest(token),))
        return token
    def setup(self,token,env,sync,box):
        if set(env)!={'v','id','salt','master','recovery'} or env['v']!=2 or not UUID.fullmatch(env['id']): raise ValueError('schema')
        if len(base64.b64decode(env['salt'],validate=True))!=16 or len(base64.b64decode(sync,validate=True))!=32: raise ValueError('schema')
        valid_box(env['master']);valid_box(env['recovery']);valid_box(box)
        with self.db() as d:
            d.execute('BEGIN IMMEDIATE')
            row=d.execute('SELECT token FROM setup WHERE id=1').fetchone()
            if not row or not hmac.compare_digest(row[0],digest(token)): raise Denied()
            if d.execute('SELECT 1 FROM vault').fetchone(): raise Conflict()
            d.execute('INSERT INTO vault VALUES(1,?,?,?,?,?)',(env['id'],digest(sync),canon(env),1,canon(box)))
            d.execute('DELETE FROM setup')
    def envelope(self,id):
        with self.db() as d:
            row=d.execute('SELECT envelope FROM vault WHERE id=?',(id,)).fetchone()
            if not row: raise Denied()
            return json.loads(row[0])
    def get(self,id,token):
        with self.db() as d:
            row=d.execute('SELECT auth,revision,payload FROM vault WHERE id=?',(id,)).fetchone()
            if not row or not hmac.compare_digest(row[0],digest(token)): raise Denied()
            return {'revision':row[1],'payload':json.loads(row[2])}
    def authorize(self,id,token):
        with self.db() as d:
            row=d.execute('SELECT auth FROM vault WHERE id=?',(id,)).fetchone()
            if not row or not hmac.compare_digest(row[0],digest(token)):raise Denied()
    def change_master(self,id,token,old_salt,old_master,salt,master):
        if len(base64.b64decode(salt,validate=True))!=16:raise ValueError('salt')
        valid_box(master);valid_box(old_master)
        with self.db() as d:
            d.execute('BEGIN IMMEDIATE')
            row=d.execute('SELECT auth,envelope FROM vault WHERE id=?',(id,)).fetchone()
            if not row or not hmac.compare_digest(row[0],digest(token)):raise Denied()
            env=json.loads(row[1])
            if env['salt']!=old_salt or env['master']!=old_master:raise Conflict()
            env.update(salt=salt,master=master)
            d.execute('UPDATE vault SET envelope=? WHERE id=?',(canon(env),id))
        return env
    def put(self,id,token,revision,box):
        if type(revision)!=int or not 1<=revision<2**53-1: raise ValueError('revision')
        valid_box(box)
        with self.db() as d:
            d.execute('BEGIN IMMEDIATE')
            row=d.execute('SELECT auth,revision FROM vault WHERE id=?',(id,)).fetchone()
            if not row or not hmac.compare_digest(row[0],digest(token)): raise Denied()
            if row[1]!=revision: raise Conflict()
            d.execute('UPDATE vault SET revision=?,payload=? WHERE id=?',(revision+1,canon(box),id))
            return {'revision':revision+1}

class Gateway:
    """One externally provisioned HTTP Basic account; never create new accounts."""
    def __init__(self,path):
        self.path=Path(path);self.lock=threading.Lock()
    @staticmethod
    def hash(password,salt=None):
        cmd=['openssl','passwd','-6','-stdin']
        if salt is not None:cmd+=['-salt',salt]
        return subprocess.run(cmd,input=password+'\n',text=True,capture_output=True,check=True,timeout=10).stdout.strip()
    def change(self,old_user,old_password,new_user,new_password):
        if not all(isinstance(v,str) for v in (old_user,old_password,new_user,new_password)):raise ValueError('credentials')
        if not re.fullmatch(r'[A-Za-z0-9_.@-]{1,64}',old_user) or not re.fullmatch(r'[A-Za-z0-9_.@-]{1,64}',new_user):raise ValueError('username')
        if not re.fullmatch(r'[!-~]{1,128}',old_password) or not re.fullmatch(r'[!-~]{16,128}',new_password):raise ValueError('password')
        with self.lock:
            current=self.path.read_text().strip().split(':',1)
            if len(current)!=2 or not hmac.compare_digest(current[0],old_user):raise Denied()
            match=re.fullmatch(r'\$6\$([./A-Za-z0-9]{1,16})\$[./A-Za-z0-9]{86}',current[1])
            if not match or not hmac.compare_digest(self.hash(old_password,match[1]),current[1]):raise Denied()
            hashed=self.hash(new_password)
            fd,tmp=tempfile.mkstemp(prefix='.gateway-',dir=self.path.parent)
            try:
                with os.fdopen(fd,'w') as f:
                    os.fchmod(f.fileno(),0o640);f.write(new_user+':'+hashed+'\n');f.flush();os.fsync(f.fileno())
                os.replace(tmp,self.path)
            finally:
                if os.path.exists(tmp):os.unlink(tmp)
        return {'changed':True}

class TrustedDevices:
    """Revocable outer-gateway sessions; never store vault keys or passwords."""
    NAME='__Host-vault_device'
    TTL=30*24*60*60
    def __init__(self,path,gateway):
        self.path=path;self.gateway=gateway
        with self.db() as d:
            d.execute('CREATE TABLE IF NOT EXISTS device (token TEXT PRIMARY KEY, expires INTEGER NOT NULL, gateway TEXT NOT NULL)')
    def db(self):return sqlite3.connect(self.path,timeout=5)
    def fingerprint(self):return hashlib.sha256(self.gateway.path.read_bytes()).hexdigest()
    def parse(self,header):
        try:
            c=SimpleCookie();c.load(header or '');v=c.get(self.NAME)
            return v.value if v and re.fullmatch(r'[A-Za-z0-9_-]{43}',v.value) else ''
        except (CookieError,ValueError):return ''
    def expiry(self,header):
        token=self.parse(header)
        if not token:return None
        with self.db() as d:
            row=d.execute('SELECT expires,gateway FROM device WHERE token=?',(digest(token),)).fetchone()
        return row[0] if row and row[0]>time.time() and hmac.compare_digest(row[1],self.fingerprint()) else None
    def valid(self,header):return self.expiry(header) is not None
    def issue(self,header):
        token=secrets.token_urlsafe(32);now=int(time.time());fp=self.fingerprint()
        with self.db() as d:
            d.execute('BEGIN IMMEDIATE')
            d.execute('DELETE FROM device WHERE expires<=? OR gateway!=? OR token=?',(now,fp,digest(self.parse(header))))
            d.execute('INSERT INTO device VALUES(?,?,?)',(digest(token),now+self.TTL,fp))
            d.execute('DELETE FROM device WHERE token IN (SELECT token FROM device ORDER BY expires DESC,rowid DESC LIMIT -1 OFFSET 20)')
        return self.cookie(token,self.TTL)
    def revoke(self,header,all_devices=False):
        with self.db() as d:
            if all_devices:d.execute('DELETE FROM device')
            else:d.execute('DELETE FROM device WHERE token=?',(digest(self.parse(header)),))
        return self.cookie('',0)
    @classmethod
    def cookie(cls,token,age):
        return f'{cls.NAME}={token}; Max-Age={age}; Path=/; Secure; HttpOnly; SameSite=Strict'

class Handler(BaseHTTPRequestHandler):
    store=None
    passkeys=None
    gateway=None
    trusted=None
    origin=None
    rate_lock=threading.Lock()
    rates={}
    def rate(self):
        now=time.monotonic()
        with self.rate_lock:
            if len(self.rates)>1000:self.rates.clear()
            recent=[t for t in self.rates.get(self.client_address[0],[]) if now-t<60]
            if len(recent)>=100:return False
            self.rates[self.client_address[0]]=recent+[now]
        return True
    web=Path(__file__).parent/'web'
    def log_message(self,*args): pass # never log URLs or credentials
    def reply(self,code,body,ctype='application/json',cookie=None):
        raw=canon(body).encode() if ctype=='application/json' else body
        self.send_response(code);self.send_header('Content-Type',ctype);self.send_header('Content-Length',str(len(raw)))
        if cookie:self.send_header('Set-Cookie',cookie)
        self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");self.end_headers();self.wfile.write(raw)
    def auth(self):
        s=self.headers.get('X-Vault-Authorization') or self.headers.get('Authorization','');return s[7:] if s.startswith('Bearer ') else ''
    def body(self):
        if self.headers.get('Content-Type','').split(';')[0]!='application/json': raise ValueError('content type')
        n=int(self.headers.get('Content-Length',0));
        if not 0<n<=MAX: raise ValueError('size')
        return json.loads(self.rfile.read(n))
    def dispatch(self):
        path=self.path.split('?')[0]; method=self.command
        try:
            if method=='GET' and path=='/internal/trusted-device':
                valid=self.trusted and self.trusted.valid(self.headers.get('Cookie'))
                return self.reply(200 if valid else 403,{})
            if method=='GET' and path=='/health': return self.reply(200,{'status':'development'})
            if method=='GET' and path in ('/','/index.html','/style.css','/app.mjs','/crypto.mjs','/model.mjs','/argon2.umd.min.js','/sortable.min.js','/passkey.mjs','/cache.mjs','/native.mjs','/native-config.mjs','/sw.js','/manifest.json'):
                name='index.html' if path=='/' else path[1:]; f=self.web/name
                if not f.is_file():return self.reply(404,{'error':'not found'})
                mime={'html':'text/html; charset=utf-8','css':'text/css','mjs':'text/javascript','js':'text/javascript','json':'application/manifest+json'}[name.split('.')[-1]]
                return self.reply(200,f.read_bytes(),mime)
            if path.startswith('/api/') and not self.rate():return self.reply(429,{'error':'rate limit'})
            # This endpoint only reports the current browser's cookie status, not vault data.
            if path=='/api/trusted-device/status':
                if method!='GET':return self.reply(405,{'error':'method'})
                if self.headers.get('Sec-Fetch-Site')=='cross-site':raise Denied()
                expiry=self.trusted.expiry(self.headers.get('Cookie')) if self.trusted else None
                return self.reply(200,{'remembered':expiry is not None,'expiresAt':expiry})
            td=re.fullmatch(r'/api/trusted-device/([0-9a-f-]+)',path)
            if td and UUID.fullmatch(td[1]):
                if not self.trusted:return self.reply(503,{'error':'not configured'})
                if method!='POST':return self.reply(405,{'error':'method'})
                if self.headers.get('Origin')!=self.origin:raise Denied()
                self.store.authorize(td[1],self.auth())
                action=self.body()['action'];header=self.headers.get('Cookie')
                if action=='status':return self.reply(200,{'remembered':self.trusted.valid(header)})
                if action=='remember':return self.reply(200,{'remembered':True},cookie=self.trusted.issue(header))
                if action in ('forget','forget-all'):return self.reply(200,{'remembered':False},cookie=self.trusted.revoke(header,action=='forget-all'))
                raise ValueError('action')
            pm=re.fullmatch(r'/api/passkey/([0-9a-f-]+)/(register-begin|register-finish|enroll-begin|enroll-finish|login-begin|login-finish|list|revoke)',path)
            if pm and UUID.fullmatch(pm[1]):
                if not self.passkeys:return self.reply(503,{'error':'passkey not configured'})
                if method!='POST':return self.reply(405,{'error':'method'})
                id,action=pm.groups();auth=self.auth();b=self.body();pk=self.passkeys
                if action=='register-begin':result=pk.register_begin(id,auth)
                elif action=='register-finish':result=pk.register_finish(id,auth,b)
                elif action=='list':result=pk.list(id,auth)
                elif action=='revoke':result=pk.revoke(id,auth,b)
                else:
                    mode,phase=action.split('-')
                    result=pk.auth_begin(id,mode,auth,b) if phase=='begin' else pk.auth_finish(id,mode,auth,b)
                return self.reply(200,result)
            if method=='POST' and path=='/api/setup':
                b=self.body();self.store.setup(self.auth(),b['envelope'],b['sync'],b['payload']);return self.reply(201,{'revision':1})
            change=re.fullmatch(r'/api/(master|gateway)/([0-9a-f-]+)',path)
            if change and UUID.fullmatch(change[2]):
                if method!='POST':return self.reply(405,{'error':'method'})
                kind,id=change.groups()
                self.store.authorize(id,self.auth())
                b=self.body()
                if kind=='master':return self.reply(200,self.store.change_master(id,self.auth(),b['oldSalt'],b['oldMaster'],b['salt'],b['master']))
                if not self.gateway:return self.reply(503,{'error':'gateway not configured'})
                result=self.gateway.change(b['oldUser'],b['oldPassword'],b['newUser'],b['newPassword'])
                cookie=self.trusted.revoke('',True) if self.trusted else None
                return self.reply(200,result,cookie=cookie)
            m=re.fullmatch(r'/api/(envelope|vault)/([0-9a-f-]+)',path)
            if not m or not UUID.fullmatch(m[2]):return self.reply(404,{'error':'not found'})
            if method=='GET' and m[1]=='envelope':return self.reply(200,self.store.envelope(m[2]))
            if method=='GET' and m[1]=='vault':return self.reply(200,self.store.get(m[2],self.auth()))
            if method=='PUT' and m[1]=='vault':
                b=self.body();return self.reply(200,self.store.put(m[2],self.auth(),b['revision'],b['payload']))
            self.reply(405,{'error':'method'})
        except Denied:self.reply(403,{'error':'denied'})
        except Conflict:self.reply(409,{'error':'conflict'})
        except (ValueError,KeyError,TypeError,AttributeError):self.reply(400,{'error':'invalid request'})
        except Exception:self.reply(500,{'error':'internal error'})
    do_GET=do_POST=do_PUT=dispatch

if __name__=='__main__':
    os.umask(0o077)
    p=argparse.ArgumentParser();p.add_argument('--db',required=True);p.add_argument('--provision',action='store_true');p.add_argument('--port',type=int,default=8765);p.add_argument('--origin');p.add_argument('--gateway-file');a=p.parse_args();s=Store(a.db)
    if a.provision:print(s.provision())
    else:
        Handler.store=s
        if a.gateway_file:
            Handler.gateway=Gateway(a.gateway_file)
            if a.origin:
                Handler.origin=a.origin
                Handler.trusted=TrustedDevices(Path(a.db).with_name("trusted-devices.sqlite"),Handler.gateway)
        if a.origin:
            sys.modules['server']=sys.modules[__name__]
            from passkeys import Passkeys
            Handler.passkeys=Passkeys(s,a.origin)
        ThreadingHTTPServer(('127.0.0.1',a.port),Handler).serve_forever()
