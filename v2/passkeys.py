"""WebAuthn verification via python-fido2. PRF outputs never leave the browser."""
import hashlib, json, secrets, time, uuid
from urllib.parse import urlsplit
from fido2.server import Fido2Server, reject_cross_origin
from fido2.utils import websafe_encode, websafe_decode
from fido2.webauthn import (AttestedCredentialData, AuthenticationResponse,
    PublicKeyCredentialRpEntity, PublicKeyCredentialUserEntity,
    ResidentKeyRequirement, UserVerificationRequirement)
from server import Denied, Conflict, valid_box, canon

class Passkeys:
    def __init__(self, store, origin):
        u=urlsplit(origin)
        if not u.hostname or u.path or u.query or u.fragment or u.username or u.password or (u.scheme!='https' and not (u.scheme=='http' and u.hostname=='localhost')):
            raise ValueError('Configure exact HTTPS origin (localhost allowed for tests)')
        self.store=store;self.origin=origin
        self.server=Fido2Server(PublicKeyCredentialRpEntity(id=u.hostname,name='Secure Vault'),
            verify_origin=lambda value:value==origin, verify_top_origin=reject_cross_origin, timeout=120000)
        with store.db() as d:
            d.executescript("""CREATE TABLE IF NOT EXISTS passkey_scoped (
                origin TEXT NOT NULL,
                vault TEXT NOT NULL, credential TEXT NOT NULL, public_data TEXT NOT NULL,
                label TEXT NOT NULL, wrapped TEXT, counter INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY(origin,vault,credential));
                CREATE TABLE IF NOT EXISTS challenge_scoped (
                origin TEXT NOT NULL,
                token TEXT PRIMARY KEY, vault TEXT NOT NULL, mode TEXT NOT NULL,
                state TEXT NOT NULL, credential TEXT, expires INTEGER NOT NULL);""")
    def _rows(self,id,ready=False):
        with self.store.db() as d:
            return d.execute('SELECT credential,public_data,label,wrapped,counter FROM passkey_scoped WHERE origin=? AND vault=?'+(' AND wrapped IS NOT NULL' if ready else ''),(self.origin,id,)).fetchall()
    def _data(self,rows):
        return [AttestedCredentialData(websafe_decode(r[1])) for r in rows]
    def _issue(self,id,mode,options,state,credential=None):
        token=secrets.token_urlsafe(32); now=int(time.time())
        with self.store.db() as d:
            d.execute('BEGIN IMMEDIATE')
            d.execute('DELETE FROM challenge_scoped WHERE expires<?',(now,))
            if d.execute('SELECT count(*) FROM challenge_scoped WHERE origin=? AND vault=?',(self.origin,id,)).fetchone()[0]>=12:raise Denied()
            d.execute('INSERT INTO challenge_scoped VALUES(?,?,?,?,?,?,?)',(self.origin,token,id,mode,canon(state),credential,now+120))
        return {'transaction':token,'options':dict(options)}
    def _consume(self,id,mode,token):
        if not isinstance(token,str) or len(token)>100:raise Denied()
        with self.store.db() as d:
            d.execute('BEGIN IMMEDIATE')
            row=d.execute('SELECT state,credential,expires FROM challenge_scoped WHERE token=? AND origin=? AND vault=? AND mode=?',(token,self.origin,id,mode)).fetchone()
            if row:d.execute('DELETE FROM challenge_scoped WHERE token=?',(token,))
        if not row or row[2]<int(time.time()):raise Denied()
        return json.loads(row[0]),row[1]
    def register_begin(self,id,auth):
        self.store.get(id,auth);rows=self._rows(id)
        if len(rows)>=20:raise Conflict()
        opts,state=self.server.register_begin(PublicKeyCredentialUserEntity(id=uuid.UUID(id).bytes,name='owner',display_name='Secure Vault owner'),
            credentials=self._data(rows),user_verification=UserVerificationRequirement.REQUIRED,resident_key_requirement=ResidentKeyRequirement.PREFERRED)
        return self._issue(id,'register',opts,state)
    def register_finish(self,id,auth,body):
        self.store.get(id,auth);state,_=self._consume(id,'register',body['transaction'])
        label=body.get('label','Passkey')
        if not isinstance(label,str) or not label.strip() or len(label)>80:raise ValueError('label')
        try:
            data=self.server.register_complete(state,body['response']);cred=data.credential_data
            if cred is None:raise ValueError('credential')
            cid=websafe_encode(cred.credential_id)
        except (ValueError,TypeError,KeyError):raise Denied() from None
        with self.store.db() as d:
            d.execute('BEGIN IMMEDIATE')
            if d.execute('SELECT count(*) FROM passkey_scoped WHERE origin=? AND vault=?',(self.origin,id,)).fetchone()[0]>=20:raise Conflict()
            if d.execute('SELECT 1 FROM passkey_scoped WHERE origin=? AND vault=? AND credential=?',(self.origin,id,cid)).fetchone():raise Conflict()
            d.execute('INSERT INTO passkey_scoped VALUES(?,?,?,?,?,NULL,?)',(self.origin,id,cid,websafe_encode(bytes(cred)),label.strip(),data.counter))
        return {'credential':cid}
    def auth_begin(self,id,mode,auth,body):
        if mode=='enroll':
            self.store.get(id,auth);selected=body['credential'];rows=[r for r in self._rows(id) if r[0]==selected and r[3] is None]
        else:
            self.store.envelope(id);selected=None;rows=self._rows(id,True)
        if not rows:raise Denied()
        opts,state=self.server.authenticate_begin(self._data(rows),user_verification=UserVerificationRequirement.REQUIRED)
        return self._issue(id,mode,opts,state,selected)
    def auth_finish(self,id,mode,auth,body):
        if mode=='enroll':self.store.get(id,auth)
        state,selected=self._consume(id,mode,body['transaction'])
        rows=[r for r in self._rows(id,mode=='login') if selected is None or r[0]==selected]
        try:
            response=AuthenticationResponse.from_dict(body['response'])
            cred=self.server.authenticate_complete(state,self._data(rows),response)
            cid=websafe_encode(cred.credential_id);counter=response.response.authenticator_data.counter
        except (ValueError,TypeError,KeyError):raise Denied() from None
        if mode=='enroll':valid_box(body['wrapped'])
        with self.store.db() as d:
            d.execute('BEGIN IMMEDIATE')
            r=d.execute('SELECT wrapped,counter FROM passkey_scoped WHERE origin=? AND vault=? AND credential=?',(self.origin,id,cid)).fetchone()
            if not r or (mode=='login' and r[0] is None) or (mode=='enroll' and r[0] is not None):raise Denied()
            if (r[1] or counter) and counter<=r[1] and not response.response.authenticator_data.is_backup_eligible():raise Denied()
            if mode=='enroll':
                d.execute('UPDATE passkey_scoped SET wrapped=?,counter=? WHERE origin=? AND vault=? AND credential=?',(canon(body['wrapped']),max(counter,r[1]),self.origin,id,cid))
                return {'credential':cid}
            d.execute('UPDATE passkey_scoped SET counter=? WHERE origin=? AND vault=? AND credential=?',(max(counter,r[1]),self.origin,id,cid))
            return {'credential':cid,'wrapped':json.loads(r[0])}
    def list(self,id,auth):
        self.store.get(id,auth)
        return [{'credential':r[0],'label':r[2],'ready':r[3] is not None} for r in self._rows(id)]
    def revoke(self,id,auth,body):
        self.store.get(id,auth)
        with self.store.db() as d:
            d.execute('DELETE FROM passkey_scoped WHERE origin=? AND vault=? AND credential=?',(self.origin,id,body['credential']))
        return {'ok':True}
