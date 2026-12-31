import base64, hashlib, tempfile, unittest, uuid
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes
from fido2.cose import ES256
from fido2.utils import websafe_encode
from fido2.webauthn import AttestedCredentialData, AuthenticatorData, AttestationObject, CollectedClientData
from server import Store, Denied
from passkeys import Passkeys

def b64(b):return base64.b64encode(b).decode()
BOX={'v':2,'iv':b64(b'0'*12),'ct':b64(b'x'*32)}
ORIGIN='http://localhost:8765'
class PasskeyTest(unittest.TestCase):
 def test_register_assert_replay_revoke(self):
  with tempfile.TemporaryDirectory() as tmp:
   store=Store(Path(tmp)/'db.sqlite');id=str(uuid.uuid4());token=b64(b'z'*32)
   store.setup(store.provision(),{'v':2,'id':id,'salt':b64(b's'*16),'master':BOX,'recovery':BOX},token,BOX)
   pk=Passkeys(store,ORIGIN);key=ec.generate_private_key(ec.SECP256R1());cid=b'fictional-credential';raw_id=websafe_encode(cid)
   data=AttestedCredentialData.create(b'\0'*16,cid,ES256.from_cryptography_key(key.public_key()));rp=hashlib.sha256(b'localhost').digest();flags=AuthenticatorData.FLAG
   def response(req,kind,counter=0,origin=ORIGIN,uv=True):
    c=CollectedClientData.create(kind,req['options']['publicKey']['challenge'],origin)
    a=AuthenticatorData.create(rp,flags.UP|(flags.UV if uv else 0)|(flags.AT if kind=='webauthn.create' else 0),counter,data if kind=='webauthn.create' else b'')
    r={'clientDataJSON':websafe_encode(bytes(c))}
    if kind=='webauthn.create':r['attestationObject']=websafe_encode(bytes(AttestationObject.create('none',a,{})))
    else:r.update(authenticatorData=websafe_encode(bytes(a)),signature=websafe_encode(key.sign(bytes(a)+c.hash,ec.ECDSA(hashes.SHA256()))),userHandle=None)
    return {'id':raw_id,'rawId':raw_id,'type':'public-key','response':r,'clientExtensionResults':{}}
   with self.assertRaises(Denied):pk.register_begin(id,'bad')
   reg=pk.register_begin(id,token)
   self.assertEqual(pk.register_finish(id,token,{'transaction':reg['transaction'],'response':response(reg,'webauthn.create'),'label':'Mock'})['credential'],raw_id)
   with self.assertRaises(Denied):pk.register_finish(id,token,{'transaction':reg['transaction'],'response':response(reg,'webauthn.create')})
   with self.assertRaises(Denied):pk.auth_begin(id,'login','',{})
   enroll=pk.auth_begin(id,'enroll',token,{'credential':raw_id})
   pk.auth_finish(id,'enroll',token,{'transaction':enroll['transaction'],'response':response(enroll,'webauthn.get',1),'wrapped':BOX})
   for origin,uv in [('https://evil.example',True),(ORIGIN,False)]:
    login=pk.auth_begin(id,'login','',{});body={'transaction':login['transaction'],'response':response(login,'webauthn.get',2,origin,uv)}
    with self.assertRaises(Denied):pk.auth_finish(id,'login','',body)
   login=pk.auth_begin(id,'login','',{});body={'transaction':login['transaction'],'response':response(login,'webauthn.get',2)}
   self.assertEqual(pk.auth_finish(id,'login','',body)['wrapped'],BOX)
   with self.assertRaises(Denied):pk.auth_finish(id,'login','',body)
   login=pk.auth_begin(id,'login','',{});body={'transaction':login['transaction'],'response':response(login,'webauthn.get',2)}
   with self.assertRaises(Denied):pk.auth_finish(id,'login','',body)
   self.assertTrue(pk.list(id,token)[0]['ready']);pk.revoke(id,token,{'credential':raw_id})
   self.assertFalse(pk.list(id,token))
   with self.assertRaises(Denied):pk.auth_begin(id,'login','',{})
