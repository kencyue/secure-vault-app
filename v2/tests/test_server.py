import tempfile, unittest, base64, uuid, threading, json, urllib.request, urllib.error
from pathlib import Path
from server import Store, Denied, Conflict, Gateway, TrustedDevices, Handler, ThreadingHTTPServer

def b64(x):return base64.b64encode(x).decode()
BOX={'v':2,'iv':b64(b'0'*12),'ct':b64(b'0'*32)}
class StoreTest(unittest.TestCase):
 def test_auth_and_conflict(self):
  with tempfile.TemporaryDirectory() as d:
   s=Store(Path(d)/'vault.sqlite');t=s.provision();i=str(uuid.uuid4());sync=b64(b'x'*32);env={'v':2,'id':i,'salt':b64(b's'*16),'master':BOX,'recovery':BOX}
   with self.assertRaises(Denied):s.setup('wrong',env,sync,BOX)
   s.setup(t,env,sync,BOX)
   with self.assertRaises(Denied):s.setup(t,env,sync,BOX)
   with self.assertRaises(Denied):s.get(i,'bad')
   self.assertEqual(s.get(i,sync)['revision'],1)
   self.assertEqual(s.put(i,sync,1,BOX)['revision'],2)
   with self.assertRaises(Conflict):s.put(i,sync,1,BOX)
   with self.assertRaises(Conflict):s.provision()
   new_salt=b64(b'n'*16);new_master={**BOX,'iv':b64(b'1'*12)}
   with self.assertRaises(Denied):s.change_master(i,'bad',env['salt'],BOX,new_salt,new_master)
   changed=s.change_master(i,sync,env['salt'],BOX,new_salt,new_master)
   self.assertEqual(changed['master'],new_master);self.assertEqual(changed['recovery'],BOX)
   self.assertEqual(s.get(i,sync)['revision'],2)
   with self.assertRaises(Conflict):s.change_master(i,sync,env['salt'],BOX,new_salt,new_master)
   self.assertNotIn(sync,(Path(d)/'vault.sqlite').read_bytes().decode('latin1'))
 def test_gateway_change(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'htpasswd';p.write_text('ken:'+Gateway.hash('fictional-old-only-123')+'\n')
   g=Gateway(p);original=p.read_bytes()
   with self.assertRaises(Denied):g.change('ken','wrong','test','fictional-new-only-123')
   self.assertEqual(p.read_bytes(),original)
   self.assertEqual(g.change('ken','fictional-old-only-123','test','fictional-new-only-123'),{'changed':True})
   self.assertTrue(p.read_text().startswith('test:$6$'));self.assertNotIn('fictional-new-only-123',p.read_text())
   with self.assertRaises(Denied):g.change('ken','fictional-old-only-123','test','fictional-new-only-456')
 def test_trusted_devices(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'htpasswd';p.write_text('fake:'+Gateway.hash('fictional-only-1234')+'\n')
   g=Gateway(p);t=TrustedDevices(Path(d)/'devices.sqlite',g)
   cookie=t.issue('');header=cookie.split(';')[0]
   self.assertIn('Secure; HttpOnly; SameSite=Strict',cookie)
   self.assertTrue(t.valid(header));self.assertFalse(t.valid(''));self.assertFalse(t.valid(header+'bogus'))
   self.assertNotIn(t.parse(header).encode(),(Path(d)/'devices.sqlite').read_bytes())
   self.assertTrue(TrustedDevices(t.path,g).valid(header))
   t.revoke(header);self.assertFalse(t.valid(header))
   header=t.issue('').split(';')[0];other=t.issue('').split(';')[0]
   t.revoke('',True);self.assertFalse(t.valid(header));self.assertFalse(t.valid(other))
   header=t.issue('').split(';')[0]
   with t.db() as db:db.execute('UPDATE device SET expires=0')
   self.assertFalse(t.valid(header))
   header=t.issue('').split(';')[0]
   g.change('fake','fictional-only-1234','fake','fictional-new-only-5678')
   self.assertFalse(t.valid(header))
 def test_trusted_http(self):
  with tempfile.TemporaryDirectory() as d:
   s=Store(Path(d)/'vault.sqlite');i=str(uuid.uuid4());sync=b64(b'x'*32);env={'v':2,'id':i,'salt':b64(b's'*16),'master':BOX,'recovery':BOX};s.setup(s.provision(),env,sync,BOX)
   p=Path(d)/'htpasswd';p.write_text('mock:'+Gateway.hash('synthetic-only-12345')+'\n')
   class TestHandler(Handler):pass
   TestHandler.store=s;TestHandler.trusted=TrustedDevices(Path(d)/'trusted.sqlite',Gateway(p));TestHandler.origin='https://example.invalid'
   srv=ThreadingHTTPServer(('127.0.0.1',0),TestHandler);th=threading.Thread(target=srv.serve_forever,daemon=True);th.start()
   base='http://127.0.0.1:'+str(srv.server_port)
   def req(path,action=None,token=sync,origin=TestHandler.origin,cookie=''):
    h={'Origin':origin,'X-Vault-Authorization':'Bearer '+token,'Cookie':cookie}
    if action is not None:h['Content-Type']='application/json'
    request=urllib.request.Request(base+path,headers=h,data=json.dumps({'action':action}).encode() if action is not None else None)
    try:return urllib.request.urlopen(request)
    except urllib.error.HTTPError as e:return e
   route='/api/trusted-device/'+i
   try:
    self.assertEqual(req(route,'remember',token='fake').code,403)
    self.assertEqual(req(route,'remember',origin='https://other.invalid').code,403)
    self.assertEqual(req('/internal/trusted-device').code,403)
    status='/api/trusted-device/status'
    self.assertEqual(json.load(req(status,token='')) , {'remembered':False,'expiresAt':None})
    r=req(route,'remember');self.assertEqual(r.code,200);cookie=r.headers['Set-Cookie'].split(';')[0]
    self.assertEqual(req('/internal/trusted-device',cookie=cookie).code,200)
    state=json.load(req(status,token='',cookie=cookie));self.assertTrue(state['remembered']);self.assertIsInstance(state['expiresAt'],int)
    self.assertFalse(json.load(req(status,token='',cookie=cookie+'invalid'))['remembered'])
    self.assertEqual(req('/api/vault/'+i,token='fake',cookie=cookie).code,403)
    self.assertEqual(req(route,'forget-all',cookie=cookie).code,200)
    self.assertEqual(req('/internal/trusted-device',cookie=cookie).code,403)
    self.assertEqual(json.load(req(status,token='',cookie=cookie)),{'remembered':False,'expiresAt':None})
   finally:srv.shutdown();srv.server_close();th.join()
if __name__=='__main__':unittest.main()
